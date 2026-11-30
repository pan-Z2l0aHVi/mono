package library

import (
	"context"
	"errors"
	"fmt"
	"log"
	"path/filepath"
	"sync"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/media"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/syncwatch"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/watch"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

type pendingPreviewAdapter struct {
	registry *media.PendingPreviewRegistry
	urls     media.URLBuilder
}

func (a pendingPreviewAdapter) Register(location string) (string, string, string, error) {
	token, err := a.registry.Register(location)
	if err != nil {
		return "", "", "", err
	}
	return token, a.urls.PendingMediaURL(token), a.urls.PendingThumbnailURL(token), nil
}

func (a pendingPreviewAdapter) Release(token string) bool {
	return a.registry.Release(token)
}

func (a pendingPreviewAdapter) ReleaseMany(tokens []string) {
	a.registry.ReleaseMany(tokens)
}

// filteredAvailabilitySink 在装配层隔离 watch.Watcher 与同步引擎的目录级所有权：
// watch.Watcher 内部保持零同步领域知识，只监听不由活跃同步目录非排除范围接管的路径。
type filteredAvailabilitySink struct {
	core *core.Library
}

func (s filteredAvailabilitySink) ApplyFileAvailability(ctx context.Context, sourceID string, available bool) (*core.AvailabilityChange, error) {
	return s.core.ApplyFileAvailability(ctx, sourceID, available)
}

func (s filteredAvailabilitySink) ListFileSourceLocations(ctx context.Context) ([]string, error) {
	locs, err := s.core.ListFileSourceLocations(ctx)
	if err != nil || len(locs) == 0 {
		return locs, err
	}
	owners, err := s.core.ActiveSyncOwnershipSnapshot(ctx)
	if err != nil || len(owners) == 0 {
		return locs, err
	}
	filtered := make([]string, 0, len(locs))
	for _, loc := range locs {
		if isLocationOwnedBySyncEngine(loc, owners) {
			continue
		}
		filtered = append(filtered, loc)
	}
	return filtered, nil
}

func (s filteredAvailabilitySink) FileSourceIDsByLocations(ctx context.Context, locations []string) ([]core.SourceLocationRef, error) {
	refs, err := s.core.FileSourceIDsByLocations(ctx, locations)
	if err != nil || len(refs) == 0 {
		return refs, err
	}
	owners, err := s.core.ActiveSyncOwnershipSnapshot(ctx)
	if err != nil || len(owners) == 0 {
		return refs, err
	}
	filtered := make([]core.SourceLocationRef, 0, len(refs))
	for _, ref := range refs {
		if isSyncedSourceOwnedBySyncEngine(ref.ID, ref.Location, owners) {
			continue
		}
		filtered = append(filtered, ref)
	}
	return filtered, nil
}

func isLocationOwnedBySyncEngine(location string, owners []core.ActiveSyncFolderOwnership) bool {
	for _, owner := range owners {
		if owner.Status == storage.SyncFolderStatusPausedRootMissing || owner.Status == storage.SyncFolderStatusPausedMassDelete {
			continue
		}
		rel, ok := core.SyncRelativePath(owner.RootPath, location)
		if !ok {
			continue
		}
		excluded := false
		for _, dirExcl := range owner.DirExclusions {
			if core.MatchExclusion(dirExcl, rel, false) {
				excluded = true
				break
			}
		}
		if !excluded {
			return true
		}
	}
	return false
}

func isSyncedSourceOwnedBySyncEngine(sourceID string, location string, owners []core.ActiveSyncFolderOwnership) bool {
	for _, owner := range owners {
		if owner.Status == storage.SyncFolderStatusPausedRootMissing || owner.Status == storage.SyncFolderStatusPausedMassDelete {
			continue
		}
		if !owner.LinkedSourceIDs[sourceID] {
			continue
		}
		if isLocationOwnedBySyncEngine(location, []core.ActiveSyncFolderOwnership{owner}) {
			return true
		}
	}
	return false
}

// media404Router 将媒体 404 兜底按所有权分流：
// 归属活跃同步目录的 manual=false Source 非阻塞路由至 syncwatch 快速复核（熔断态直接忽略），
// 其余 Source 走 watch.AvailabilityGate 立即落库。
type media404Router struct {
	core    *core.Library
	gate    *watch.AvailabilityGate
	syncMgr *syncwatch.Manager
}

func (r media404Router) ReportFileUnavailable(ctx context.Context, sourceID string) (bool, error) {
	if r.syncMgr != nil {
		if owners, err := r.core.ActiveSyncOwnershipSnapshot(ctx); err == nil {
			for _, owner := range owners {
				if !owner.LinkedSourceIDs[sourceID] {
					continue
				}
				if owner.Status == storage.SyncFolderStatusPausedRootMissing || owner.Status == storage.SyncFolderStatusPausedMassDelete {
					// 熔断态禁止媒体 404 穿透保护。
					return false, nil
				}
				r.syncMgr.NotifyFileUnavailable(owner.FolderID)
				return false, nil
			}
		}
	}
	return r.gate.ReportFileUnavailable(ctx, sourceID)
}

// RuntimeOptions 描述构建 library.Runtime 所需的路径与可选依赖。
type RuntimeOptions struct {
	// DataDir 为应用数据目录；未显式指定 DBPath / ThumbnailDir 时自动派生其下的
	// library.db 与 thumbnails 目录。
	DataDir string
	// DBPath 为 SQLite 库文件路径；为空时从 DataDir 派生。
	DBPath string
	// ThumbnailDir 为缩略图缓存目录；为空且 DataDir 非空时从 DataDir 派生。
	ThumbnailDir string
	// Fetcher 为 URL 元数据抓取器；为 nil 时使用默认 remote.NewFetcher()。
	Fetcher *remote.Fetcher
	// EnableLocalMediaServer 在 Windows 端启用独立 127.0.0.1:0 流式媒体 HTTP 服务，
	// 绕开 Wails v3 Windows AssetServer 的全量内存缓冲与 UI 主线程同步拷贝。
	EnableLocalMediaServer bool
	// IsProduction 传递给 LocalServer 决定 CORS Origin 白名单（生产态仅放行 Wails Origin）。
	IsProduction bool
}

// Runtime 统一拥有资源库后端的装配与有序关停：
// 依赖方向单向（library → core / media / watch / syncwatch / storage / remote）。
//
// 关停排空序严格遵循 v4 规范：
// localServer → media/thumbs → watcher & syncManager → hashBackfill → core.ShutdownRecoveryScans() → db.Close()。
type Runtime struct {
	db              *storage.DB
	core            *core.Library
	previews        *media.PendingPreviewRegistry
	gate            *watch.AvailabilityGate
	watcher         *watch.Watcher
	syncManager     *syncwatch.Manager
	syncCoordinator *SyncCoordinator
	thumbs          *media.ThumbnailStore
	media           *media.Handler
	localServer     *media.LocalServer
	urlBuilder      media.URLBuilder

	stateMu   sync.Mutex
	started   bool
	closed    bool
	startWg   sync.WaitGroup
	closeOnce sync.Once
	closeErr  error
}

// NewRuntime 打开本地资源库并完成全部核心组件与媒体/监听/同步管线的装配。
// 文件监听或缩略图目录不可用时按降级处理并记日志，不阻塞应用启动。
func NewRuntime(opts RuntimeOptions) (*Runtime, error) {
	dbPath := opts.DBPath
	if dbPath == "" && opts.DataDir != "" {
		dbPath = filepath.Join(opts.DataDir, "library.db")
	}
	if dbPath == "" {
		return nil, errors.New("library runtime requires DataDir or DBPath")
	}

	thumbDir := opts.ThumbnailDir
	if thumbDir == "" && opts.DataDir != "" {
		thumbDir = filepath.Join(opts.DataDir, "thumbnails")
	}

	fetcher := opts.Fetcher
	if fetcher == nil {
		fetcher = remote.NewFetcher()
	}

	db, err := storage.Open(dbPath)
	if err != nil {
		return nil, fmt.Errorf("failed to open database at %s: %w", dbPath, err)
	}

	coreLib := core.NewLibrary(db, fetcher)
	protectedDirs := []string{filepath.Dir(dbPath)}
	if opts.DataDir != "" {
		protectedDirs = append(protectedDirs, opts.DataDir, filepath.Join(opts.DataDir, "cache", "wallpapers"))
	}
	if thumbDir != "" {
		protectedDirs = append(protectedDirs, thumbDir)
	}
	coreLib.SetInternalProtectedDirs(protectedDirs)
	coreLib.SetSafeFetcher(remote.NewSSRFSafeFetcher(8 * time.Second))
	previews := media.NewPendingPreviewRegistry()

	// gate 恒存在：所有可用性写入统一经 AvailabilityGate。
	sink := filteredAvailabilitySink{core: coreLib}
	gate := watch.NewAvailabilityGate(sink)
	coreLib.SetSyncAvailabilityReporter(gate)

	syncManager := syncwatch.NewManager(coreLib)

	watcher, watchErr := watch.NewWatcher(gate)
	if watchErr != nil {
		log.Printf("interweave: file watch unavailable, availability relies on manual refresh: %v", watchErr)
	} else {
		coreLib.SetIndexSync(watcher)
	}

	var thumbs *media.ThumbnailStore
	if thumbDir != "" {
		store, err := media.NewThumbnailStore(thumbDir)
		if err != nil {
			log.Printf("interweave: thumbnail cache unavailable: %v", err)
		} else {
			thumbs = store
		}
	}

	mediaHandler := media.NewHandler(
		storage.SourceStore{},
		db.SqlDB(),
		previews,
		thumbs,
		media404Router{core: coreLib, gate: gate, syncMgr: syncManager},
	)

	var localServer *media.LocalServer
	var urlBuilder media.URLBuilder
	if opts.EnableLocalMediaServer {
		srv, srvErr := media.NewLocalServer(media.LocalServerOptions{
			Handler:      mediaHandler,
			IsProduction: opts.IsProduction,
		})
		if srvErr != nil {
			log.Printf("interweave: local media server unavailable, falling back to AssetServer: %v", srvErr)
		} else {
			localServer = srv
			urlBuilder = srv.URLBuilder()
		}
	}

	coreLib.SetPendingPreviews(pendingPreviewAdapter{registry: previews, urls: urlBuilder})

	return &Runtime{
		db:              db,
		core:            coreLib,
		previews:        previews,
		gate:            gate,
		watcher:         watcher,
		syncManager:     syncManager,
		syncCoordinator: NewSyncCoordinator(coreLib, syncManager),
		thumbs:          thumbs,
		media:           mediaHandler,
		localServer:     localServer,
		urlBuilder:      urlBuilder,
	}, nil
}

// Core 返回核心资源库领域服务，供 Wails 外观层装配。
func (r *Runtime) Core() *core.Library { return r.core }

// SyncManager 返回同步文件夹实时监听管理器，供 Wails 外观层驱动动态增删启停。
func (r *Runtime) SyncManager() *syncwatch.Manager { return r.syncManager }

// DBMaxOpenConns 返回底层 SQLite 连接池上限，供 MCP 服务按比例限制并发读。
func (r *Runtime) DBMaxOpenConns() int { return r.db.MaxOpenConns() }

// MediaHandler 返回挂接在 AssetServer 上的媒体路由处理器。
func (r *Runtime) MediaHandler() *media.Handler { return r.media }

// MediaURLBuilder 返回当前运行时对应的媒体/缩略图 URL 构造器。
func (r *Runtime) MediaURLBuilder() media.URLBuilder { return r.urlBuilder }

// SetPreviewEvictHandler 晚绑定 pending 预览 LRU 驱逐回调。
func (r *Runtime) SetPreviewEvictHandler(handler func(token string)) {
	r.previews.SetEvictHandler(handler)
}

// SetAvailabilityEmitter 晚绑定文件可用性翻转事件出口，须在 Start 之前调用。
func (r *Runtime) SetAvailabilityEmitter(emit watch.Emitter) {
	r.gate.SetEmitter(emit)
}

// SetLibraryChangedHandler 晚绑定资源/来源/标签写事务提交后的粗粒度变更事件出口。
func (r *Runtime) SetLibraryChangedHandler(fn func(core.LibraryChangeEvent)) {
	r.core.SetLibraryChangedHandler(fn)
}

// SetSyncEventHandlers 晚绑定同步批量变更与目录状态事件出口，须在 Start 之前调用。
func (r *Runtime) SetSyncEventHandlers(onBatch func(core.SyncBatchEvent), onFolder func(core.SyncFolderEvent)) {
	r.core.SetSyncEventHandlers(onBatch, onFolder)
	r.core.SetSyncFolderChangedHandler(func(folderID string) {
		if onFolder == nil {
			return
		}
		view, err := r.core.GetSyncFolder(context.Background(), folderID)
		if err != nil {
			return
		}
		onFolder(core.SyncFolderEvent{Folder: view})
	})
}

// Start 幂等启动后台任务：过期缩略图清理、独立增量哈希回填、同步目录监听与普通文件目录监听。
func (r *Runtime) Start(ctx context.Context) {
	r.stateMu.Lock()
	if r.started || r.closed {
		r.stateMu.Unlock()
		return
	}
	r.started = true
	r.startWg.Add(1)
	r.stateMu.Unlock()
	defer r.startWg.Done()

	if r.thumbs != nil {
		r.thumbs.StartPrune(func(pruneCtx context.Context) ([]storage.SourceModel, error) {
			return storage.SourceStore{}.ListAllSources(pruneCtx, r.db.SqlDB())
		})
	}
	// 独立低优先级增量哈希回填协程（仅补齐 hash='' 的文件，不阻塞同步对账）。
	r.core.StartHashBackfill()
	if r.syncManager != nil {
		r.syncManager.Start(ctx)
	}
	if r.watcher != nil {
		if err := r.watcher.Start(ctx); err != nil {
			log.Printf("interweave: failed to start file watch: %v", err)
		}
	}
}

// Close 幂等且有序地排空并释放资源库全部后台协程与数据库连接：
// localServer → media/thumbs → watcher & syncManager → hashBackfill → core.ShutdownRecoveryScans() → db.Close()。
func (r *Runtime) Close() error {
	r.closeOnce.Do(func() {
		r.stateMu.Lock()
		r.closed = true
		r.stateMu.Unlock()

		// 先等待在途 Start 退出（若 Start 正在初始化），再按序排空。
		if r.watcher != nil {
			r.watcher.Stop()
		}
		if r.syncManager != nil {
			r.syncManager.Stop()
		}
		r.startWg.Wait()

		// 排空本地流式媒体服务连接、媒体 404 队列与缩略图构建/清理，并撤销全部 pending 预览授权。
		if r.localServer != nil {
			r.localServer.Close()
		}
		r.media.Close()
		r.previews.Clear()

		// 再次确保 watcher 与 syncManager 已停止，随后排空独立哈希回填与找回扫描。
		if r.watcher != nil {
			r.watcher.Stop()
		}
		if r.syncManager != nil {
			r.syncManager.Stop()
		}
		r.core.StopHashBackfill()
		r.core.ShutdownRecoveryScans()

		// 最后关闭数据库（内部排空 ScheduleBackground 协程）。
		r.closeErr = r.db.Close()
	})
	return r.closeErr
}
