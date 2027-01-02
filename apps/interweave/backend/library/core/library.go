package core

import (
	"context"
	"sync"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/normalize"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

// MutationOrigin 标明库内领域变更的发起方，供前端防抖合并与日志观测区分来源。
type MutationOrigin string

const (
	MutationOriginGUI       MutationOrigin = "gui"
	MutationOriginMCP       MutationOrigin = "mcp"
	MutationOriginSync      MutationOrigin = "sync"
	MutationOriginRSS       MutationOrigin = "rss"
	MutationOriginExtension MutationOrigin = "extension"
)

// LibraryChangeScope 描述粗粒度 library:changed 事件的影响范围。
type LibraryChangeScope string

const (
	LibraryChangeScopeResources LibraryChangeScope = "resources"
	LibraryChangeScopeTags      LibraryChangeScope = "tags"
	LibraryChangeScopeAll       LibraryChangeScope = "all"
)

// LibraryChangeEvent 是 core 写事务提交并在释放 writeMu 后向外非阻塞发射的领域变更事件。
type LibraryChangeEvent struct {
	Scope       LibraryChangeScope
	ResourceIDs []string
	Origin      MutationOrigin
}

type mutationConfig struct {
	origin MutationOrigin
}

type createConfig struct {
	origin                MutationOrigin
	enforceUniqueLocation bool
}

// MutationOption 承载全写路径通用的变更选项（当前仅来源 Origin）。
type MutationOption interface {
	applyMutation(*mutationConfig)
}

// CreateOption 承载支持归一化位置唯一性校验的写入选项（CreateResource / AddSource）。
// WithOrigin 同时满足 MutationOption 与 CreateOption，WithUniqueLocation 仅满足 CreateOption，
// 从编译期杜绝对不支持唯一性校验的写方法误传该选项。
type CreateOption interface {
	applyCreate(*createConfig)
}

type originOption MutationOrigin

func (o originOption) applyMutation(cfg *mutationConfig) { cfg.origin = MutationOrigin(o) }
func (o originOption) applyCreate(cfg *createConfig)     { cfg.origin = MutationOrigin(o) }

type uniqueLocationOption struct{}

func (uniqueLocationOption) applyCreate(cfg *createConfig) { cfg.enforceUniqueLocation = true }

// WithOrigin 指定写操作的发起方；省略时默认归为 MutationOriginGUI。
func WithOrigin(origin MutationOrigin) interface {
	MutationOption
	CreateOption
} {
	return originOption(origin)
}

// WithUniqueLocation 要求在写事务内校验归一化位置唯一性，冲突时返回 *LocationConflictError。
func WithUniqueLocation() CreateOption {
	return uniqueLocationOption{}
}

func resolveMutationOrigin(opts []MutationOption) MutationOrigin {
	var cfg mutationConfig
	for _, opt := range opts {
		if opt != nil {
			opt.applyMutation(&cfg)
		}
	}
	return defaultOrigin(cfg.origin)
}

func resolveCreateConfig(opts []CreateOption) createConfig {
	cfg := createConfig{enforceUniqueLocation: true}
	for _, opt := range opts {
		if opt != nil {
			opt.applyCreate(&cfg)
		}
	}
	cfg.origin = defaultOrigin(cfg.origin)
	return cfg
}

func defaultOrigin(origin MutationOrigin) MutationOrigin {
	if origin == "" {
		return MutationOriginGUI
	}
	return origin
}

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
	db             *storage.DB
	ingest         *ingestion
	views          viewAssembler
	resources      storage.ResourceStore
	sources        storage.SourceStore
	tags           storage.TagStore
	taggings       storage.TaggingStore
	mapQueries     storage.MapStore
	sync           storage.SyncStore
	rss            storage.RSSStore
	extStore       storage.ExtensionStore
	hooksMu        sync.RWMutex
	nextHookID     uint64
	lifecycleHooks map[uint64]LifecycleHooks
	// indexSync、previews、onLibraryChanged、safeFetcher 与 protectedDirs 只在装配期注入一次（runtime.go），运行期只读。
	indexSync              SourceIndexSync
	previews               PendingPreviewStore
	onLibraryChanged       func(LibraryChangeEvent)
	thumbnailInvalidator   func(sourceID string)
	remoteImageInvalidator func(sourceID string)
	safeFetcher            *remote.Fetcher
	protectedDirs          []string
	// recovery 拥有找回扫描的会话状态机；扫描算法是本服务的 ScanRecovery。
	recovery *RecoveryScanRunner
	// hashBackfill 是独立可取消的低优先级增量哈希回填协程。
	hashBackfill      *HashBackfillRunner
	mediaMetaBackfill *HashBackfillRunner
	syncState         *syncState
	// mediaMetaGuard 保护回填 attempted 集合与 on-open 负缓存；只在进程内生效，重启即清空。
	mediaMetaMu        sync.Mutex
	mediaMetaAttempted map[string]struct{}
	onOpenProbeMiss    map[string]time.Time
	urlArtworkMiss     map[string]struct{}
	urlProber          *pendingURLProber
}

// NewLibrary 构造核心资源库领域服务，保持领域规则与持久化实现解耦。
func NewLibrary(db *storage.DB, fetcher *remote.Fetcher) *Library {
	lib := &Library{
		db:             db,
		ingest:         newIngestion(db, fetcher),
		views:          viewAssembler{},
		resources:      storage.ResourceStore{},
		sources:        storage.SourceStore{},
		tags:           storage.TagStore{},
		taggings:       storage.TaggingStore{},
		mapQueries:     storage.MapStore{},
		lifecycleHooks: make(map[uint64]LifecycleHooks),
	}
	lib.recovery = NewRecoveryScanRunner(lib.ScanRecovery)
	lib.hashBackfill = NewHashBackfillRunner(lib.ingest.fingerprints.BackfillMissingHashes)
	lib.mediaMetaBackfill = NewHashBackfillRunner(lib.BackfillMissingMediaMeta)
	lib.safeFetcher = remote.NewSSRFSafeFetcher(8 * time.Second)
	lib.syncState = newSyncState()
	lib.mediaMetaAttempted = make(map[string]struct{})
	lib.onOpenProbeMiss = make(map[string]time.Time)
	lib.urlArtworkMiss = make(map[string]struct{})
	if fetcher != nil {
		lib.urlProber = newPendingURLProber(fetcher)
	}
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

// SetMediaMetaProber 注入本地图像/视频宽高与时长提取器，由 library.NewRuntime 装配。
func (s *Library) SetMediaMetaProber(prober MediaMetaProber) {
	s.ingest.mediaProber = prober
}

// SetURLArtworkSink 注入远程音频封面落盘端口，由 library.NewRuntime 装配；nil 时跳过。
func (s *Library) SetURLArtworkSink(sink URLArtworkSink) {
	s.ingest.artworkSink = sink
}

// SetThumbnailInvalidator 注入源级缩略图缓存失效回调（assets.ThumbnailStore.InvalidateSource），由 runtime.go 装配。
func (s *Library) SetThumbnailInvalidator(fn func(sourceID string)) {
	s.thumbnailInvalidator = fn
}

// SetRemoteImageInvalidator 注入源级远程原图预览缓存失效回调（assets.RemoteImageCache.InvalidateSource），由 runtime.go 装配。
func (s *Library) SetRemoteImageInvalidator(fn func(sourceID string)) {
	s.remoteImageInvalidator = fn
}

func invokeSourceInvalidator(fn func(sourceID string), sourceIDs ...string) {
	if fn == nil {
		return
	}
	seen := make(map[string]struct{}, len(sourceIDs))
	for _, sid := range sourceIDs {
		if sid == "" {
			continue
		}
		if _, ok := seen[sid]; ok {
			continue
		}
		seen[sid] = struct{}{}
		fn(sid)
	}
}

func (s *Library) invalidateSourceThumbnails(sourceIDs ...string) {
	if s == nil {
		return
	}
	invokeSourceInvalidator(s.thumbnailInvalidator, sourceIDs...)
}

func (s *Library) invalidateSourceRemoteImages(sourceIDs ...string) {
	if s == nil {
		return
	}
	invokeSourceInvalidator(s.remoteImageInvalidator, sourceIDs...)
}

// SetURLHeaderProber 替换待预览无扩展名 URL 的响应头探测器（默认在 NewLibrary 中使用 fetcher；供测试注入）。
func (s *Library) SetURLHeaderProber(prober URLHeaderProber) {
	s.urlProber = newPendingURLProber(prober)
}

// LookupProbedURLKind 查询进程内待预览 URL 探测缓存中已确认的资源类型，供 assets.Handler 复用。
func (s *Library) LookupProbedURLKind(location string) (storage.ResourceKind, bool) {
	if s == nil || s.urlProber == nil {
		return storage.ResourceKindWeb, false
	}
	return s.urlProber.Lookup(location)
}

// claimMediaMetaAttempt 标记某个 Source 在本次进程内已探测过；重复调用返回 false。
func (s *Library) claimMediaMetaAttempt(sourceID string) bool {
	s.mediaMetaMu.Lock()
	defer s.mediaMetaMu.Unlock()
	if _, ok := s.mediaMetaAttempted[sourceID]; ok {
		return false
	}
	s.mediaMetaAttempted[sourceID] = struct{}{}
	return true
}

const onOpenProbeMissTTL = 5 * time.Minute

// onOpenProbeSuppressed 判断打开详情探测是否处于负缓存窗口内。
func (s *Library) onOpenProbeSuppressed(sourceID string, now time.Time) bool {
	s.mediaMetaMu.Lock()
	defer s.mediaMetaMu.Unlock()
	at, ok := s.onOpenProbeMiss[sourceID]
	if !ok {
		return false
	}
	if now.Sub(at) >= onOpenProbeMissTTL {
		delete(s.onOpenProbeMiss, sourceID)
		return false
	}
	return true
}

func (s *Library) markOnOpenProbeMiss(sourceID string, now time.Time) {
	s.mediaMetaMu.Lock()
	defer s.mediaMetaMu.Unlock()
	s.onOpenProbeMiss[sourceID] = now
}

func (s *Library) clearOnOpenProbeMiss(sourceID string) {
	s.mediaMetaMu.Lock()
	defer s.mediaMetaMu.Unlock()
	delete(s.onOpenProbeMiss, sourceID)
}

// clearMediaProbeState 丢弃某个 Source 的进程内探测缓存；位置变更或删除后允许重新尝试。
func (s *Library) clearMediaProbeState(sourceID string) {
	s.mediaMetaMu.Lock()
	defer s.mediaMetaMu.Unlock()
	delete(s.mediaMetaAttempted, sourceID)
	delete(s.onOpenProbeMiss, sourceID)
	delete(s.urlArtworkMiss, sourceID)
}

// claimURLArtworkAttempt 标记一次 URL 封面抓取；失败后进程内不再重复。
func (s *Library) claimURLArtworkAttempt(sourceID string) bool {
	s.mediaMetaMu.Lock()
	defer s.mediaMetaMu.Unlock()
	if _, ok := s.urlArtworkMiss[sourceID]; ok {
		return false
	}
	s.urlArtworkMiss[sourceID] = struct{}{}
	return true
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

// SetLibraryChangedHandler 注入资源/来源/标签写事务提交后的粗粒度变更通知钩子。
// 仅在事务 Commit 且释放 writeMu 后非阻塞调用，禁止在事务内触发。
func (s *Library) SetLibraryChangedHandler(fn func(LibraryChangeEvent)) {
	s.onLibraryChanged = fn
}

func (s *Library) notifyLibraryChanged(ev LibraryChangeEvent) {
	if s.onLibraryChanged != nil {
		ev.Origin = defaultOrigin(ev.Origin)
		s.onLibraryChanged(ev)
	}
}

// SetSafeFetcher 注入受限 SSRF 安全 Fetcher，供 MCP 触发的 URL 探测使用。
func (s *Library) SetSafeFetcher(fetcher *remote.Fetcher) {
	s.safeFetcher = fetcher
}

func (s *Library) probeForOrigin(
	ctx context.Context,
	location string,
	srcType storage.SourceType,
	origin MutationOrigin,
) (probeOutcome, error) {
	if srcType == storage.SourceTypeURL && (origin == MutationOriginMCP || origin == MutationOriginRSS || origin == MutationOriginExtension) {
		fetcher := s.safeFetcher
		if fetcher == nil {
			fetcher = remote.NewSSRFSafeFetcher(8 * time.Second)
		}
		budget := 8 * time.Second
		if origin == MutationOriginRSS || origin == MutationOriginExtension {
			budget = 5 * time.Second
		}
		return s.ingest.probe(ctx, location, srcType, fetcher, budget)
	}
	return s.ingest.probe(ctx, location, srcType, nil, 0)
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

// StopHashBackfill 取消并等待增量哈希回填与单文件哈希队列退出，由 Runtime.Close 在 db.Close 前调用。
func (s *Library) StopHashBackfill() {
	s.hashBackfill.Stop()
	s.ingest.fingerprints.Stop()
}

// BackfillMissingHashes 同步执行一次增量哈希回填（仅处理缺哈希子集），供测试与独立协程调用。
func (s *Library) BackfillMissingHashes(ctx context.Context) {
	s.ingest.fingerprints.BackfillMissingHashes(ctx)
}

// StartMediaMetaBackfill 启动后台并行媒体宽高元数据补全并立即触发一次。
func (s *Library) StartMediaMetaBackfill() {
	s.mediaMetaBackfill.Start()
	s.mediaMetaBackfill.Trigger()
}

// StopMediaMetaBackfill 取消并等待媒体元数据补全协程退出。
func (s *Library) StopMediaMetaBackfill() {
	s.mediaMetaBackfill.Stop()
}
