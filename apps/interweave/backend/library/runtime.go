package library

import (
	"context"
	"errors"
	"fmt"
	"log"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/assets"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/syncwatch"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/watch"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

type fileMediaMetaProber struct{}

func (fileMediaMetaProber) ProbeFileMediaMeta(ctx context.Context, path string, kind storage.ResourceKind) (core.MediaProbe, bool) {
	return assets.ProbeFileMediaMeta(ctx, path, kind)
}

// urlArtworkSink 把远程音频内嵌封面写入缩略图缓存，使 core 不依赖 assets 具体类型。
type urlArtworkSink struct{ store *assets.ThumbnailStore }

func (s urlArtworkSink) HasURLArtwork(sourceID string, location string) bool {
	return s.store.HasURLArtwork(sourceID, location)
}

func (s urlArtworkSink) SaveURLArtwork(sourceID string, location string, raw []byte) bool {
	return s.store.SaveURLArtwork(sourceID, location, raw)
}

type remoteStreamAdapter struct{ fetcher *remote.Fetcher }

func (a remoteStreamAdapter) GetStreamWithMeta(ctx context.Context, targetURL string) (assets.RemoteStreamResult, error) {
	return a.GetStreamConditional(ctx, targetURL, "", "")
}

func (a remoteStreamAdapter) GetDownloadStreamWithMeta(ctx context.Context, targetURL string) (assets.RemoteStreamResult, error) {
	res, err := a.fetcher.GetDownloadStreamWithMeta(ctx, targetURL)
	if err != nil {
		return assets.RemoteStreamResult{}, err
	}
	return assets.RemoteStreamResult{
		Body:          res.Body,
		ContentType:   res.ContentType,
		ContentLength: res.ContentLength,
		StatusCode:    res.StatusCode,
		ETag:          res.ETag,
		LastModified:  res.LastModified,
		CacheControl:  res.CacheControl,
	}, nil
}

func (a remoteStreamAdapter) GetStreamConditional(ctx context.Context, targetURL string, ifNoneMatch string, ifModifiedSince string) (assets.RemoteStreamResult, error) {
	res, err := a.fetcher.GetStreamConditional(ctx, targetURL, remote.ConditionalHeaders{
		IfNoneMatch:     ifNoneMatch,
		IfModifiedSince: ifModifiedSince,
	})
	if err != nil {
		return assets.RemoteStreamResult{}, err
	}
	return assets.RemoteStreamResult{
		Body:          res.Body,
		ContentType:   res.ContentType,
		ContentLength: res.ContentLength,
		StatusCode:    res.StatusCode,
		ETag:          res.ETag,
		LastModified:  res.LastModified,
		CacheControl:  res.CacheControl,
	}, nil
}

func (a remoteStreamAdapter) FetchAudioArtwork(ctx context.Context, targetURL string) ([]byte, error) {
	meta, _, err := a.fetcher.FetchURL(ctx, targetURL)
	if err != nil {
		return nil, err
	}
	if meta == nil {
		return nil, nil
	}
	return meta.Artwork, nil
}

func (a remoteStreamAdapter) FetchWebFavicon(ctx context.Context, pageURL string) ([]byte, string, error) {
	data, iconURL, err := a.fetcher.FetchWebFavicon(ctx, pageURL)
	if errors.Is(err, remote.ErrFaviconNotFound) {
		return nil, "", assets.ErrUnsupportedThumbnail
	}
	return data, iconURL, err
}

type pendingPreviewAdapter struct {
	registry *assets.PendingPreviewRegistry
	urls     assets.URLBuilder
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

// media404Router 根据 core.ResolveMedia404Route 的纯判定结果将媒体 404 兜底分发给 SyncCoordinator 或 AvailabilityGate。
type media404Router struct {
	core      *core.Library
	gate      *watch.AvailabilityGate
	syncCoord *SyncCoordinator
}

func (r media404Router) ReportFileUnavailable(ctx context.Context, sourceID string) (bool, error) {
	route, err := r.core.ResolveMedia404Route(ctx, sourceID)
	if err != nil {
		return false, err
	}
	switch route.Action {
	case core.Media404NotifySync:
		if r.syncCoord != nil {
			r.syncCoord.NotifyFileUnavailable(route.FolderID)
		}
		return false, nil
	case core.Media404FallbackGate:
		return r.gate.ReportFileUnavailable(ctx, sourceID)
	case core.Media404SuppressCircuitOpen:
		return false, nil
	default:
		return false, nil
	}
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
	// AppVersion 为当前应用版本号；非空且相对 cache.db 记录发生变化时自动清空持久化远程负缓存。
	AppVersion string
	// ExtraProtectedDirs 为额外需要纳入受保护目录列表的路径（例如扩展运行目录），追加合并至内置内部目录后。
	ExtraProtectedDirs []string
}

// Runtime 统一拥有资源库后端的装配与有序关停：
// 依赖方向单向（library → core / media / watch / syncwatch / storage / remote）。
//
// 关停排空序严格遵循 v4 规范：
// localServer → media/thumbs → watcher & syncCoordinator → hashBackfill → core.ShutdownRecoveryScans() → db.Close()。
type Runtime struct {
	db                 *storage.DB
	core               *core.Library
	previews           *assets.PendingPreviewRegistry
	gate               *watch.AvailabilityGate
	watcher            *watch.Watcher
	syncCoordinator    *SyncCoordinator
	rssCoordinator     *RSSCoordinator
	thumbs             *assets.ThumbnailStore
	remoteImages       *assets.RemoteImageCache
	media              *assets.Handler
	localServer        *assets.LocalServer
	urlBuilder         assets.URLBuilder
	appVersionChanged  bool
	previousAppVersion string

	stateMu     sync.Mutex
	started     bool
	closed      bool
	cancelStart context.CancelFunc
	startWg     sync.WaitGroup
	closeOnce   sync.Once
	closeErr    error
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
	remoteImageCacheDir := ""
	protectedDirs := []string{filepath.Dir(dbPath)}
	if opts.DataDir != "" {
		remoteImageCacheDir = filepath.Join(opts.DataDir, "cache", "remote-images")
		protectedDirs = append(protectedDirs, opts.DataDir, filepath.Join(opts.DataDir, "cache", "wallpapers"), remoteImageCacheDir)
	}
	if thumbDir != "" {
		protectedDirs = append(protectedDirs, thumbDir)
	}
	for _, dir := range opts.ExtraProtectedDirs {
		if trimmed := strings.TrimSpace(dir); trimmed != "" {
			protectedDirs = append(protectedDirs, trimmed)
		}
	}
	coreLib.SetInternalProtectedDirs(protectedDirs)
	probeFetcher := remote.NewSSRFSafeFetcherWithProxy(8*time.Second, fetcher.ProxyFunc())
	feedFetcher := remote.NewSSRFSafeFetcherWithProxy(30*time.Second, fetcher.ProxyFunc())
	coreLib.SetSafeFetcher(probeFetcher)
	coreLib.SetMediaMetaProber(fileMediaMetaProber{})
	previews := assets.NewPendingPreviewRegistry()

	// gate 恒存在：所有可用性写入统一经 AvailabilityGate。
	gate := watch.NewAvailabilityGate(coreLib)
	coreLib.SetSyncAvailabilityReporter(gate)

	syncManager := syncwatch.NewManager(coreLib)
	syncCoordinator := NewSyncCoordinator(coreLib, syncManager)
	rssCoordinator := NewRSSCoordinator(coreLib, feedFetcher, probeFetcher)

	watcher, watchErr := watch.NewWatcher(gate)
	if watchErr != nil {
		log.Printf("interweave: file watch unavailable, availability relies on manual refresh: %v", watchErr)
	} else {
		coreLib.SetIndexSync(watcher)
		watcher.SetMoveFollower(coreLib)
	}

	var thumbs *assets.ThumbnailStore
	if thumbDir != "" {
		store, err := assets.NewThumbnailStore(thumbDir)
		if err != nil {
			log.Printf("interweave: thumbnail cache unavailable: %v", err)
		} else {
			thumbs = store
		}
	}
	appVersionChanged := false
	previousAppVersion := ""
	if thumbs != nil {
		if opts.AppVersion != "" {
			appVersionChanged, previousAppVersion = thumbs.SyncAppVersion(opts.AppVersion)
		}
		thumbs.SetRemoteFetcher(remoteStreamAdapter{fetcher: fetcher})
		thumbs.SetOfflineSourceLister(func(ctx context.Context) (map[string]struct{}, error) {
			all, err := storage.SourceStore{}.ListAllSources(ctx, db.SqlDB())
			if err != nil {
				return nil, err
			}
			offline := make(map[string]struct{})
			for _, src := range all {
				if src.Type == storage.SourceTypeFile && !src.Available && src.Location != "" {
					offline[src.ID] = struct{}{}
				}
			}
			return offline, nil
		})
		if rangeProxy, proxyErr := assets.NewRemoteRangeProxy(assets.RemoteRangeProxyOptions{
			Client:    fetcher.RangeProxyClient(20 * time.Second),
			UserAgent: remote.DefaultUserAgent,
		}); proxyErr != nil {
			log.Printf("interweave: remote range proxy unavailable: %v", proxyErr)
		} else {
			thumbs.SetRemoteRangeProxy(rangeProxy)
		}
		coreLib.SetURLArtworkSink(urlArtworkSink{store: thumbs})
		coreLib.SetThumbnailInvalidator(thumbs.InvalidateSource)
	}

	var remoteImages *assets.RemoteImageCache
	if remoteImageCacheDir != "" {
		cache, cacheErr := assets.NewRemoteImageCache(remoteImageCacheDir)
		if cacheErr != nil {
			log.Printf("interweave: remote image cache unavailable: %v", cacheErr)
		} else {
			remoteImages = cache
			coreLib.SetRemoteImageInvalidator(cache.InvalidateSource)
		}
	}

	mediaHandler := assets.NewHandler(
		storage.SourceStore{},
		db.SqlDB(),
		previews,
		thumbs,
		media404Router{core: coreLib, gate: gate, syncCoord: syncCoordinator},
	)
	mediaHandler.SetRemoteImageCache(remoteImages)
	mediaHandler.SetRemoteImageFetcher(remoteStreamAdapter{fetcher: fetcher})
	mediaHandler.SetPendingURLKindResolver(coreLib.LookupProbedURLKind)
	mediaHandler.SetMediaMetaReporter(coreLib.ReportSourceMediaMeta)
	mediaHandler.SetURLUnavailableReporter(gate.ReportURLUnavailable)
	if thumbs != nil {
		thumbs.SetURLUnavailableCallback(mediaHandler.EnqueueURLUnavailable)
	}

	var localServer *assets.LocalServer
	var urlBuilder assets.URLBuilder
	if opts.EnableLocalMediaServer {
		srv, srvErr := assets.NewLocalServer(assets.LocalServerOptions{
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
		db:                 db,
		core:               coreLib,
		previews:           previews,
		gate:               gate,
		watcher:            watcher,
		syncCoordinator:    syncCoordinator,
		rssCoordinator:     rssCoordinator,
		thumbs:             thumbs,
		remoteImages:       remoteImages,
		media:              mediaHandler,
		localServer:        localServer,
		urlBuilder:         urlBuilder,
		appVersionChanged:  appVersionChanged,
		previousAppVersion: previousAppVersion,
	}, nil
}

// Core 返回核心资源库领域服务，供 Wails 外观层装配。
func (r *Runtime) Core() *core.Library { return r.core }

// DBMaxOpenConns 返回底层 SQLite 连接池上限，供 MCP 服务按比例限制并发读。
func (r *Runtime) DBMaxOpenConns() int { return r.db.MaxOpenConns() }

// MediaHandler 返回挂接在 AssetServer 上的媒体路由处理器。
func (r *Runtime) MediaHandler() *assets.Handler { return r.media }

// MediaURLBuilder 返回当前运行时对应的媒体/缩略图 URL 构造器。
func (r *Runtime) MediaURLBuilder() assets.URLBuilder { return r.urlBuilder }

// AppVersionChanged 返回本次启动是否检测到应用版本变化（用于触发一次性升级后缓存回收）。
func (r *Runtime) AppVersionChanged() bool { return r.appVersionChanged }

// PreviousAppVersion 返回本次启动发生版本变化前记录的旧版本号（全新安装或同版本启动为空串）。
func (r *Runtime) PreviousAppVersion() string { return r.previousAppVersion }

// SetVideoThumbnailRandomFrame 切换视频缩略图随机抽帧模式。
func (r *Runtime) SetVideoThumbnailRandomFrame(enabled bool) {
	if r.thumbs != nil {
		r.thumbs.SetVideoThumbnailRandomFrame(enabled)
	}
}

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
}

// RSSCoordinator 返回 RSS 订阅调度协调器，供 Wails 外观层与 MCP 共用。
func (r *Runtime) RSSCoordinator() *RSSCoordinator { return r.rssCoordinator }

// SetRSSEventHandler 晚绑定 RSS 订阅状态变更事件出口，须在 Start 之前调用。
func (r *Runtime) SetRSSEventHandler(onFeed func(core.RSSFeedEvent)) {
	r.core.SetRSSEventHandler(onFeed)
}

// Start 幂等启动后台任务：过期缩略图清理、独立增量哈希回填、同步目录编排与普通文件目录监听。
func (r *Runtime) Start(ctx context.Context) {
	r.stateMu.Lock()
	if r.started || r.closed {
		r.stateMu.Unlock()
		return
	}
	r.started = true
	startCtx, cancelStart := context.WithCancel(ctx)
	r.cancelStart = cancelStart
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
	// 并行后台补全存量缺失的图像/视频宽高元数据，不阻塞前端 UI。
	r.core.StartMediaMetaBackfill()
	if r.syncCoordinator != nil {
		r.syncCoordinator.Start(ctx)
	}
	if r.rssCoordinator != nil {
		r.rssCoordinator.Start(ctx)
	}
	deferMissingProbes := r.watcher != nil && r.gate != nil
	if deferMissingProbes {
		r.watcher.SetDeferMissingProbes(true)
	}
	if r.watcher != nil {
		if err := r.watcher.Start(ctx); err != nil {
			log.Printf("interweave: failed to start file watch: %v", err)
		}
	}
	if r.gate != nil {
		r.startWg.Add(1)
		go func() {
			defer r.startWg.Done()
			if deferMissingProbes {
				defer r.watcher.SetDeferMissingProbes(false)
			}
			r.gate.ReconcileAvailabilityOnce(startCtx)
		}()
	}
}

func runCloseStage(stage string, fn func()) {
	start := time.Now()
	watchdog := time.AfterFunc(2*time.Second, func() {
		log.Printf("interweave: library close stage %q still running after 2s", stage)
	})
	defer watchdog.Stop()
	fn()
	if elapsed := time.Since(start); elapsed >= 500*time.Millisecond {
		log.Printf("interweave: library close stage %q finished in %s", stage, elapsed.Round(time.Millisecond))
	}
}

// Close 幂等且有序地排空并释放资源库全部后台协程与数据库连接：
// localServer → media/thumbs → watcher & syncCoordinator → hashBackfill → core.ShutdownRecoveryScans() → db.Close()。
func (r *Runtime) Close() error {
	r.closeOnce.Do(func() {
		r.stateMu.Lock()
		r.closed = true
		cancelStart := r.cancelStart
		r.cancelStart = nil
		r.stateMu.Unlock()
		if cancelStart != nil {
			cancelStart()
		}

		// 先等待在途 Start 退出（若 Start 正在初始化），再按序排空。
		if r.watcher != nil {
			runCloseStage("watcher.Stop", r.watcher.Stop)
		}
		if r.syncCoordinator != nil {
			runCloseStage("syncCoordinator.Stop", r.syncCoordinator.Stop)
		}
		if r.rssCoordinator != nil {
			runCloseStage("rssCoordinator.Stop", r.rssCoordinator.Stop)
		}
		runCloseStage("startWg.Wait", r.startWg.Wait)

		// 先停媒体元数据回填，避免缩略图缓存关闭后仍写盘。
		runCloseStage("core.StopMediaMetaBackfill", r.core.StopMediaMetaBackfill)

		// 排空本地流式媒体服务连接、媒体 404 队列与缩略图构建/清理，并撤销全部 pending 预览授权。
		if r.localServer != nil {
			runCloseStage("localServer.Close", r.localServer.Close)
		}
		runCloseStage("media.Close", r.media.Close)
		if r.remoteImages != nil {
			runCloseStage("remoteImages.Close", r.remoteImages.Close)
		}
		r.previews.Clear()

		// 再次确保 watcher 与 syncCoordinator 已停止，随后排空独立哈希回填与找回扫描。
		if r.watcher != nil {
			r.watcher.Stop()
		}
		if r.syncCoordinator != nil {
			r.syncCoordinator.Stop()
		}
		if r.rssCoordinator != nil {
			r.rssCoordinator.Stop()
		}
		runCloseStage("core.StopHashBackfill", r.core.StopHashBackfill)
		runCloseStage("core.ShutdownRecoveryScans", r.core.ShutdownRecoveryScans)

		// 最后关闭数据库。
		runCloseStage("db.Close", func() {
			r.closeErr = r.db.Close()
		})
	})
	return r.closeErr
}
