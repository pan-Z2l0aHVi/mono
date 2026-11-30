package core

import (
	"context"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/normalize"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

// PendingPreviewStore 是待添加文件短期媒体预览授权的窄 port。
// 由 library.NewRuntime 注入包装 *media.PendingPreviewRegistry 与 media.URLBuilder 的 adapter，
// 保证 core 零 media 导入、零循环依赖。
type PendingPreviewStore interface {
	Register(location string) (token string, mediaURL string, thumbnailURL string, err error)
	Release(token string) bool
	ReleaseMany(tokens []string)
}

// Library 聚合资源库核心领域规则（Resource、Source、Tag、Map 与找回扫描）。
// 存储实现留在 storage，监听协调由 watch 通过窄接口接入。
type Library struct {
	db         *storage.DB
	ingest     *ingestion
	views      viewAssembler
	resources  storage.ResourceStore
	sources    storage.SourceStore
	tags       storage.TagStore
	taggings   storage.TaggingStore
	mapQueries storage.MapStore
	sync       storage.SyncStore
	// indexSync、previews、onSyncFolderChanged、onLibraryChanged、safeFetcher 与 protectedDirs 只在装配期注入一次（runtime.go），运行期只读。
	indexSync           SourceIndexSync
	previews            PendingPreviewStore
	onSyncFolderChanged func(folderID string)
	onLibraryChanged    func(LibraryChangeEvent)
	safeFetcher         *remote.Fetcher
	protectedDirs       []string
	// recovery 拥有找回扫描的会话状态机；扫描算法是本服务的 ScanRecovery。
	recovery *RecoveryScanRunner
	// hashBackfill 是独立可取消的低优先级增量哈希回填协程。
	hashBackfill *HashBackfillRunner
	syncState    *syncState
}

// NewLibrary 构造核心资源库领域服务，保持领域规则与持久化实现解耦。
func NewLibrary(db *storage.DB, fetcher *remote.Fetcher) *Library {
	lib := &Library{
		db:         db,
		ingest:     newIngestion(db, fetcher),
		views:      viewAssembler{},
		resources:  storage.ResourceStore{},
		sources:    storage.SourceStore{},
		tags:       storage.TagStore{},
		taggings:   storage.TaggingStore{},
		mapQueries: storage.MapStore{},
	}
	lib.recovery = NewRecoveryScanRunner(lib.ScanRecovery)
	lib.hashBackfill = NewHashBackfillRunner(lib.ingest.fingerprints.BackfillMissingHashes)
	lib.safeFetcher = remote.NewSSRFSafeFetcher(8 * time.Second)
	lib.syncState = newSyncState()
	return lib
}

// SetIndexSync 注入入口集合的对账回调，使增删改 Resource / Source 后监听集合能异步重建。
func (s *Library) SetIndexSync(h SourceIndexSync) {
	s.indexSync = h
}

// SetPendingPreviews 注入待添加文件短期媒体预览授权存储，由 library.NewRuntime 装配。
func (s *Library) SetPendingPreviews(store PendingPreviewStore) {
	s.previews = store
}

// StartRecoveryScan 启动一次可取消的找回扫描并返回扫描 ID。
func (s *Library) StartRecoveryScan(sourceIDs []string, directory string) (string, error) {
	return s.recovery.Start(sourceIDs, directory)
}

// PollRecoveryScan 取出并消费自上次轮询以来累计的找回候选与进度。
func (s *Library) PollRecoveryScan(scanID string) (RecoveryScanUpdate, error) {
	return s.recovery.Poll(scanID)
}

// CancelRecoveryScan 请求取消指定找回扫描。
func (s *Library) CancelRecoveryScan(scanID string) error {
	return s.recovery.Cancel(scanID)
}

// DiscardRecoveryScan 取消并释放指定找回扫描会话。
func (s *Library) DiscardRecoveryScan(scanID string) {
	s.recovery.Discard(scanID)
}

// ShutdownRecoveryScans 取消并等待全部在途找回扫描退出，由 library.Runtime.Close 唯一驱动。
func (s *Library) ShutdownRecoveryScans() {
	s.recovery.Shutdown()
}

// 入口集合变化后非阻塞地请求监听重建；对账由外部监听协程异步合并执行。
func (s *Library) resyncIndex() {
	if s.indexSync == nil {
		return
	}
	s.indexSync.RequestSync()
}

// SetSyncFolderChangedHandler 注入同步目录配置/排除规则变更通知钩子，由装配层接向前端事件。
func (s *Library) SetSyncFolderChangedHandler(fn func(folderID string)) {
	s.onSyncFolderChanged = fn
}

func (s *Library) notifySyncFolderChanged(folderID string) {
	if s.onSyncFolderChanged != nil && folderID != "" {
		s.onSyncFolderChanged(folderID)
	}
}

// SetLibraryChangedHandler 注入资源/来源/标签写事务提交后的粗粒度变更通知钩子。
// 仅在事务 Commit 且释放 writeMu 后非阻塞调用，禁止在事务内触发。
func (s *Library) SetLibraryChangedHandler(fn func(LibraryChangeEvent)) {
	s.onLibraryChanged = fn
}

func (s *Library) notifyLibraryChanged(ev LibraryChangeEvent) {
	if s.onLibraryChanged != nil {
		s.onLibraryChanged(ev)
	}
}

// SetSafeFetcher 注入受限 SSRF 安全 Fetcher，供 MCP 触发的 URL 探测使用。
func (s *Library) SetSafeFetcher(fetcher *remote.Fetcher) {
	s.safeFetcher = fetcher
}

// SetInternalProtectedDirs 注入应用内部数据与缓存目录清单，供同步目录准入执行双向包含拒绝。
func (s *Library) SetInternalProtectedDirs(dirs []string) {
	cleaned := make([]string, 0, len(dirs))
	for _, d := range dirs {
		if d == "" {
			continue
		}
		if abs, err := normalize.FilePath(d); err == nil {
			d = abs
		}
		cleaned = append(cleaned, ResolvePathForSyncComparison(d))
	}
	s.protectedDirs = cleaned
}

// StartHashBackfill 启动独立的增量哈希回填协程并立即触发一次启动期补齐。
func (s *Library) StartHashBackfill() {
	s.hashBackfill.Start()
	s.hashBackfill.Trigger()
}

// TriggerHashBackfill 非阻塞请求一轮增量哈希回填（仅处理 hash=” 的文件 Source）。
func (s *Library) TriggerHashBackfill() {
	s.hashBackfill.Trigger()
}

// StopHashBackfill 取消并等待增量哈希回填协程退出，由 Runtime.Close 在 db.Close 前调用。
func (s *Library) StopHashBackfill() {
	s.hashBackfill.Stop()
}

// BackfillMissingHashes 同步执行一次增量哈希回填（仅处理缺哈希子集），供测试与独立协程调用。
func (s *Library) BackfillMissingHashes(ctx context.Context) {
	s.ingest.fingerprints.BackfillMissingHashes(ctx)
}
