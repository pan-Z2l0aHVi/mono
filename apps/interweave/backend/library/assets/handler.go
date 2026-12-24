package assets

// cspell:ignore nolint gosec

import (
	"bytes"
	"context"
	"errors"
	"io"
	"log"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/formatprobe"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

// PathPrefix 是本地 Source 媒体文件的唯一 AssetServer 路由前缀。
const PathPrefix = "/resource-media/"

// PendingPathPrefix 是尚未持久化媒体授权的唯一 AssetServer 路由前缀。
const PendingPathPrefix = "/pending-resource-media/"

// unavailableQueueDepth 限制待回写的不可达 Source 数量。队列满时丢弃而不是阻塞响应：
// 下一次媒体请求或目录监听会补上同一个结论。
const unavailableQueueDepth = 256

const (
	remoteImageMaxConcurrency     = 6
	remoteImageUpstreamTimeout    = 5 * time.Minute
	remoteImageStreamChunkSize    = 32 * 1024
	remoteImageSniffBaseBytes     = 512
	remoteImageSniffMaxBytes      = 4096
	svgImageContentSecurityPolicy = "default-src 'none'; style-src 'unsafe-inline'; sandbox"
)

// RemoteImageFetcher 抽象远端原图下载流抓取能力（无 10s 硬超时，由调用方 ctx 控制）。
type RemoteImageFetcher interface {
	GetDownloadStreamWithMeta(ctx context.Context, targetURL string) (RemoteStreamResult, error)
}

type sourceStore interface {
	Get(ctx context.Context, q storage.Queryer, id string) (storage.SourceModel, error)
}

type mediaMetaWriter interface {
	UpsertMediaMeta(ctx context.Context, q storage.Queryer, sourceID string, width int, height int, durationMs int64, now int64) error
}

// AvailabilityReporter 接收「文件确实不可达」的回写请求。nil 表示不启用兜底。
// 返回值表示库内可用性是否真的翻转，调用方据此决定是否推送事件。
type AvailabilityReporter interface {
	ReportFileUnavailable(ctx context.Context, sourceID string) (bool, error)
}

type unavailableReport struct {
	sourceID   string
	location   string
	observedAt int64
	isURL      bool
}

type Handler struct {
	sources                sourceStore
	query                  storage.Queryer
	previews               *PendingPreviewRegistry
	thumbs                 *ThumbnailStore
	remoteImages           *RemoteImageCache
	remoteImageFetcher     RemoteImageFetcher
	remoteImageSem         chan struct{}
	reporter               AvailabilityReporter
	urlUnavailableReporter func(ctx context.Context, sourceID string, location string, observedAt int64) (bool, error)
	pendingURLKindResolver func(location string) (storage.ResourceKind, bool)
	mediaMetaReporter      func(ctx context.Context, sourceID string, location string, width int, height int, durationMs int64) error

	unavailableMu     sync.Mutex
	unavailableClosed bool
	unavailableCh     chan unavailableReport
	closeOnce         sync.Once
	drainCompleted    chan struct{}
}

// statFile 允许单测注入 stat 错误：以 root 或属主身份运行时 chmod 拦不住权限错误，
// 只能靠替换函数构造 EACCES 场景。生产代码不得在运行期改写。
var statFile = os.Stat

func NewHandler(sources sourceStore, query storage.Queryer, previews *PendingPreviewRegistry, thumbs *ThumbnailStore, reporter AvailabilityReporter) *Handler {
	h := &Handler{
		sources:        sources,
		query:          query,
		previews:       previews,
		thumbs:         thumbs,
		remoteImageSem: make(chan struct{}, remoteImageMaxConcurrency),
		reporter:       reporter,
		unavailableCh:  make(chan unavailableReport, unavailableQueueDepth),
		drainCompleted: make(chan struct{}),
	}
	go h.drainUnavailable()
	return h
}

// SetRemoteImageCache 注入远程原图磁盘 LRU 缓存，由 library.NewRuntime 装配。
func (h *Handler) SetRemoteImageCache(cache *RemoteImageCache) {
	h.remoteImages = cache
}

// SetRemoteImageFetcher 注入远程原图流式回源抓取器（复用系统代理与连接池），由 library.NewRuntime 装配。
func (h *Handler) SetRemoteImageFetcher(fetcher RemoteImageFetcher) {
	h.remoteImageFetcher = fetcher
}

// SetPendingURLKindResolver 注入待预览无扩展名 URL 的探测缓存查询函数，使 servePendingThumbnail 复用 PrepareFilePreview 的探测结论。
func (h *Handler) SetPendingURLKindResolver(resolver func(location string) (storage.ResourceKind, bool)) {
	h.pendingURLKindResolver = resolver
}

// SetMediaMetaReporter 注入带写锁与位置漂移校验的媒体元数据回写器（core.ReportSourceMediaMeta）。
func (h *Handler) SetMediaMetaReporter(reporter func(ctx context.Context, sourceID string, location string, width int, height int, durationMs int64) error) {
	h.mediaMetaReporter = reporter
}

// SetURLUnavailableReporter 注入远程 URL 确定性 404/410 的异步不可用回写器（watch.AvailabilityGate.ReportURLUnavailable）。
func (h *Handler) SetURLUnavailableReporter(reporter func(ctx context.Context, sourceID string, location string, observedAt int64) (bool, error)) {
	h.unavailableMu.Lock()
	h.urlUnavailableReporter = reporter
	h.unavailableMu.Unlock()
}

// Close 关闭回写队列并等待在途回写结束，避免应用退出时丢结论；同时关停缩略图存储，
// 排空在途构建与启动期 Prune。main.go 的 defer 是 LIFO：本方法先于 db.Close() 执行，
// 因此排空严格发生在数据库关闭之前。
func (h *Handler) Close() {
	h.closeOnce.Do(func() {
		if h.thumbs != nil {
			h.thumbs.Close()
		}
		h.unavailableMu.Lock()
		h.unavailableClosed = true
		close(h.unavailableCh)
		h.unavailableMu.Unlock()
	})
	<-h.drainCompleted
}

// 单 worker 串行回写：缩略图列表里一个坏文件会同时打出十几个 404，
// 逐请求起 goroutine 只会把同一个结论写很多遍。
func (h *Handler) drainUnavailable() {
	defer close(h.drainCompleted)
	for item := range h.unavailableCh {
		if item.isURL {
			h.unavailableMu.Lock()
			urlReporter := h.urlUnavailableReporter
			h.unavailableMu.Unlock()
			if urlReporter == nil {
				continue
			}
			if _, err := urlReporter(context.Background(), item.sourceID, item.location, item.observedAt); err != nil {
				log.Printf("interweave: report unavailable url source %s failed: %v", item.sourceID, err)
			}
			continue
		}
		if h.reporter == nil {
			continue
		}
		if _, err := h.reporter.ReportFileUnavailable(context.Background(), item.sourceID); err != nil {
			log.Printf("interweave: report unavailable source %s failed: %v", item.sourceID, err)
		}
	}
}

// Middleware 拦截媒体与缩略图前缀，其余请求继续交给 Wails 前端 AssetServer。
func (h *Handler) Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.URL.Path, PathPrefix) &&
			!strings.HasPrefix(r.URL.Path, PendingPathPrefix) &&
			!strings.HasPrefix(r.URL.Path, ThumbnailPathPrefix) &&
			!strings.HasPrefix(r.URL.Path, PendingThumbnailPathPrefix) {
			next.ServeHTTP(w, r)
			return
		}
		h.ServeHTTP(w, r)
	})
}

// ServeHTTP 只按 Source 身份或 pending token 读取本地文件/缩略图，不接受调用方路径。
func (h *Handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	// POST 只属于正式缩略图回填；媒体与 pending 均为纯读路由，其余方法保持 405。
	thumbnailRoute := strings.HasPrefix(r.URL.Path, ThumbnailPathPrefix)
	pendingThumbRoute := strings.HasPrefix(r.URL.Path, PendingThumbnailPathPrefix)
	if thumbnailRoute || pendingThumbRoute {
		// 缩略图错误响应（404/415/500）不能被缓存：回填成功后，下一次 GET 必须
		// 立即看到新缩略图，而不是命中被缓存的旧 404。成功响应由 serveThumbnailAsset 改回 no-cache。
		w.Header().Set("Cache-Control", "no-store")
	}
	methodAllowed := r.Method == http.MethodGet || r.Method == http.MethodHead ||
		(thumbnailRoute && r.Method == http.MethodPost)
	if !methodAllowed {
		w.Header().Set("Allow", "GET, HEAD")
		if thumbnailRoute {
			w.Header().Set("Allow", "GET, HEAD, POST")
		}
		http.Error(w, http.StatusText(http.StatusMethodNotAllowed), http.StatusMethodNotAllowed)
		return
	}
	w.Header().Set("X-Content-Type-Options", "nosniff")

	if strings.HasPrefix(r.URL.Path, PendingPathPrefix) {
		h.servePendingPreview(w, r)
		return
	}
	if pendingThumbRoute {
		h.servePendingThumbnail(w, r)
		return
	}
	if thumbnailRoute {
		h.serveThumbnailRoute(w, r)
		return
	}
	if !strings.HasPrefix(r.URL.Path, PathPrefix) {
		http.NotFound(w, r)
		return
	}

	sourceID := strings.TrimPrefix(r.URL.Path, PathPrefix)
	if sourceID == "" || strings.ContainsAny(sourceID, `/\\`) {
		http.NotFound(w, r)
		return
	}

	source, err := h.sources.Get(r.Context(), h.query, sourceID)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	if source.Type == storage.SourceTypeURL {
		if core.ResourceKindForSource(source) != storage.ResourceKindImage {
			http.NotFound(w, r)
			return
		}
		h.serveRemoteImageForSource(w, r, source)
		return
	}
	if source.Type != storage.SourceTypeFile || !source.Available {
		// 库内已经是不可用（或已删除），无需回写：这条路径连指纹刷新也不会发生。
		http.NotFound(w, r)
		return
	}
	h.serveLocalFileForSource(w, r, sourceID, source.Location)
}

func isThumbnailMediaKind(kind storage.ResourceKind) bool {
	return kind == storage.ResourceKindImage || kind == storage.ResourceKindVideo || kind == storage.ResourceKindAudio
}

// servePendingThumbnail 为尚未入库的待添加文件提供后端缩略图（仅限 ThumbnailAllowed 类型，纯读 GET/HEAD）。
func (h *Handler) servePendingThumbnail(w http.ResponseWriter, r *http.Request) {
	token := strings.TrimPrefix(r.URL.Path, PendingThumbnailPathPrefix)
	if token == "" || strings.ContainsAny(token, `/\\`) || h.previews == nil || h.thumbs == nil {
		http.NotFound(w, r)
		return
	}
	location, exists := h.previews.Get(token)
	if !exists {
		http.NotFound(w, r)
		return
	}
	if isHTTPURL(location) {
		kind, allowed := core.PendingURLThumbnailKind(location)
		if !allowed && h.pendingURLKindResolver != nil {
			if probedKind, ok := h.pendingURLKindResolver(location); ok && core.PendingURLThumbnailAllowedKind(probedKind) {
				kind = probedKind
				allowed = true
			}
		}
		if !allowed {
			http.NotFound(w, r)
			return
		}
		pendingSourceID := "pending-url-" + locationHash(location)
		size := parseThumbnailSize(r)
		if r.Method == http.MethodHead {
			asset, err := h.thumbs.OpenURLThumbnailForKindWithSize(pendingSourceID, location, kind, size)
			if err != nil {
				h.writeCachedThumbnailError(w, r, err)
				return
			}
			h.serveThumbnailAsset(w, r, asset)
			return
		}
		asset, err := h.thumbs.GetOrBuildURLThumbnail(r.Context(), pendingSourceID, location, kind, size)
		if err != nil {
			h.writeThumbnailError(w, r, err)
			return
		}
		h.serveThumbnailAsset(w, r, asset)
		return
	}
	if !core.ThumbnailAllowed(core.ResourceKindForFile(location), location) {
		http.NotFound(w, r)
		return
	}
	info, ok := h.statAvailableOriginal(w, r, "", location)
	if !ok {
		return
	}
	size := parseThumbnailSize(r)
	if r.Method == http.MethodHead {
		asset, err := h.thumbs.OpenPendingThumbnailWithSize(location, info, size)
		if err != nil {
			h.writeCachedThumbnailError(w, r, err)
			return
		}
		h.serveThumbnailAsset(w, r, asset)
		return
	}
	asset, err := h.thumbs.GetOrBuildPendingThumbnailWithSize(r.Context(), location, info, size)
	if err != nil {
		h.writeThumbnailError(w, r, err)
		return
	}
	h.serveThumbnailAsset(w, r, asset)
}

// serveThumbnailRoute 处理缩略图读取、纯缓存 HEAD 与前端回填。
// 同时支持本地 file Source 与远程 url Source（仅限 image / video）。
func (h *Handler) serveThumbnailRoute(w http.ResponseWriter, r *http.Request) {
	sourceID := strings.TrimPrefix(r.URL.Path, ThumbnailPathPrefix)
	if sourceID == "" || strings.ContainsAny(sourceID, `/\\`) || h.thumbs == nil {
		http.NotFound(w, r)
		return
	}
	source, err := h.sources.Get(r.Context(), h.query, sourceID)
	if err != nil {
		http.NotFound(w, r)
		return
	}

	if source.Type == storage.SourceTypeURL {
		h.serveURLThumbnailRoute(w, r, source)
		return
	}
	if source.Type != storage.SourceTypeFile {
		http.NotFound(w, r)
		return
	}
	kind := core.ResourceKindForFile(source.Location)
	if !core.ThumbnailAllowed(kind, source.Location) {
		http.NotFound(w, r)
		return
	}

	size := parseThumbnailSize(r)
	if !source.Available {
		if r.Method == http.MethodPost {
			http.NotFound(w, r)
			return
		}
		asset, err := h.thumbs.OpenCachedThumbnailWithSize(sourceID, size)
		if err != nil {
			h.writeCachedThumbnailError(w, r, err)
			return
		}
		if r.Method == http.MethodHead && asset.Fallback {
			_ = asset.Close()
			http.NotFound(w, r)
			return
		}
		h.serveThumbnailAsset(w, r, asset)
		return
	}

	info, ok := h.statAvailableOriginal(w, r, sourceID, source.Location)
	if !ok {
		return
	}
	if r.Method == http.MethodPost {
		if !core.ThumbnailUploadAllowed(kind) {
			http.NotFound(w, r)
			return
		}
		h.saveFileThumbnail(w, r, sourceID, info, kind)
		return
	}
	if r.Method == http.MethodHead {
		asset, err := h.thumbs.OpenFileThumbnailWithSize(sourceID, info, kind, size)
		if err != nil {
			h.writeCachedThumbnailError(w, r, err)
			return
		}
		h.serveThumbnailAsset(w, r, asset)
		return
	}
	asset, err := h.thumbs.GetOrBuildThumbnailWithSize(r.Context(), sourceID, source.Location, info, kind, size)
	if err != nil {
		h.writeThumbnailError(w, r, err)
		return
	}
	if kind == storage.ResourceKindImage && (source.Width <= 0 || source.Height <= 0) {
		h.persistImageDimensions(r.Context(), sourceID, source.Location)
	}
	h.serveThumbnailAsset(w, r, asset)
}

func (h *Handler) serveURLThumbnailRoute(w http.ResponseWriter, r *http.Request, source storage.SourceModel) {
	kind := core.ResourceKindForSource(source)
	isRemotePDF := core.URLPDFThumbnailAllowed(source)
	if !isThumbnailMediaKind(kind) && !isRemotePDF && kind != storage.ResourceKindWeb {
		http.NotFound(w, r)
		return
	}
	if isRemotePDF {
		kind = storage.ResourceKindDocument
	}
	size := parseThumbnailSize(r)
	if !source.Available {
		if r.Method == http.MethodPost {
			http.NotFound(w, r)
			return
		}
		asset, err := h.thumbs.OpenCachedURLThumbnailForKindWithSize(source.ID, source.Location, kind, size)
		if err != nil {
			h.writeCachedThumbnailError(w, r, err)
			return
		}
		if r.Method == http.MethodHead && asset.Fallback {
			_ = asset.Close()
			http.NotFound(w, r)
			return
		}
		h.serveThumbnailAsset(w, r, asset)
		return
	}
	if r.Method == http.MethodPost {
		if !core.ThumbnailUploadAllowed(kind) {
			http.NotFound(w, r)
			return
		}
		data, ok := readThumbnailUploadBody(w, r)
		if !ok {
			return
		}
		if !h.thumbs.SaveURLForKind(source.ID, source.Location, kind, data) {
			http.Error(w, http.StatusText(http.StatusUnsupportedMediaType), http.StatusUnsupportedMediaType)
			return
		}
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if r.Method == http.MethodHead {
		asset, err := h.thumbs.OpenURLThumbnailForKindWithSize(source.ID, source.Location, kind, size)
		if err != nil {
			h.writeCachedThumbnailError(w, r, err)
			return
		}
		h.serveThumbnailAsset(w, r, asset)
		return
	}
	asset, err := h.thumbs.GetOrBuildURLThumbnail(r.Context(), source.ID, source.Location, kind, size)
	if err != nil {
		h.writeThumbnailError(w, r, err)
		return
	}
	h.serveThumbnailAsset(w, r, asset)
}

func (h *Handler) serveThumbnailAsset(w http.ResponseWriter, r *http.Request, asset *ThumbnailAsset) {
	defer asset.Close()
	w.Header().Set("Content-Type", "image/jpeg")
	if asset.Fallback {
		w.Header().Set("Cache-Control", "no-store")
	} else {
		w.Header().Set("Cache-Control", "no-cache")
	}
	w.Header().Set("ETag", asset.ETag)
	var content io.ReadSeeker
	if asset.File != nil {
		content = asset.File
	} else {
		content = bytes.NewReader(asset.Data)
	}
	http.ServeContent(w, r, asset.Name, time.Time{}, content)
}

func (h *Handler) writeCachedThumbnailError(w http.ResponseWriter, r *http.Request, err error) {
	if errors.Is(err, os.ErrNotExist) {
		http.NotFound(w, r)
		return
	}
	http.Error(w, http.StatusText(http.StatusInternalServerError), http.StatusInternalServerError)
}

func (h *Handler) writeThumbnailError(w http.ResponseWriter, r *http.Request, err error) {
	if r.Context().Err() != nil {
		// 客户端已断连：响应体写不出去，任何状态码都会被丢弃。静默返回，
		// 绝不往断连连接上伪造一个 0 字节的 200 OK 破图。
		return
	}
	if errors.Is(err, ErrUnsupportedThumbnail) {
		http.NotFound(w, r)
		return
	}
	http.Error(w, http.StatusText(http.StatusInternalServerError), http.StatusInternalServerError)
}

func readThumbnailUploadBody(w http.ResponseWriter, r *http.Request) ([]byte, bool) {
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxThumbnailUploadBytes))
	if err != nil {
		http.Error(w, http.StatusText(http.StatusRequestEntityTooLarge), http.StatusRequestEntityTooLarge)
		return nil, false
	}
	return data, true
}

// saveFileThumbnail 接收前端捕获的本地文件缩略图并落盘。成功回 204；载荷无效回 415。
func (h *Handler) saveFileThumbnail(w http.ResponseWriter, r *http.Request, sourceID string, info os.FileInfo, kind storage.ResourceKind) {
	data, ok := readThumbnailUploadBody(w, r)
	if !ok {
		return
	}
	if !h.thumbs.Save(sourceID, info, kind, data) {
		http.Error(w, http.StatusText(http.StatusUnsupportedMediaType), http.StatusUnsupportedMediaType)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// statAvailableOriginal 复用媒体读取的可用性语义：stat 失败时把结论回写并给 404。
func (h *Handler) statAvailableOriginal(w http.ResponseWriter, r *http.Request, sourceID string, location string) (os.FileInfo, bool) {
	info, err := statFile(location)
	if verdict := core.ClassifyFileStat(err, info); verdict != core.FileServable {
		if sourceID != "" && verdict == core.FileDefinitelyUnavailable {
			h.enqueueUnavailable(sourceID)
		}
		http.NotFound(w, r)
		return nil, false
	}
	return info, true
}

func (h *Handler) servePendingPreview(w http.ResponseWriter, r *http.Request) {
	token := strings.TrimPrefix(r.URL.Path, PendingPathPrefix)
	if token == "" || strings.ContainsAny(token, `/\\`) || h.previews == nil {
		http.NotFound(w, r)
		return
	}
	location, exists := h.previews.Get(token)
	if !exists {
		http.NotFound(w, r)
		return
	}
	// URL 与文档只允许缩略图路由，pending 原文预览一律拒绝。
	if isHTTPURL(location) || core.ResourceKindForFile(location) == storage.ResourceKindDocument {
		http.NotFound(w, r)
		return
	}
	// pending 预览还没有 Source 身份，文件不可达时无处回写。
	h.serveLocalFileForSource(w, r, "", location)
}

// serveLocalFileForSource 在「库内记为可用、实际取不到」时把结论回写：
// 这是目录监听之外的第二条信号，覆盖用户真的去打开的场景。sourceID 为空表示
// 没有 Source 身份可回写（pending 预览）。原文件永远 no-store：可用性随时可能翻转，
// 缓存过期语义交给缩略图路径的 ETag 协商，这里不做任何浏览器缓存。
func (h *Handler) serveLocalFileForSource(w http.ResponseWriter, r *http.Request, sourceID string, location string) {
	w.Header().Set("Cache-Control", "no-store")
	info, err := statFile(location)
	if verdict := core.ClassifyFileStat(err, info); verdict != core.FileServable {
		if sourceID != "" && verdict == core.FileDefinitelyUnavailable {
			h.enqueueUnavailable(sourceID)
		}
		http.NotFound(w, r)
		return
	}
	file, err := os.Open(location)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer file.Close()

	if contentType := mime.TypeByExtension(filepath.Ext(location)); contentType != "" {
		w.Header().Set("Content-Type", contentType)
	}
	http.ServeContent(w, r, filepath.Base(location), info.ModTime(), file)
}

func isSVGContentType(contentType string) bool {
	mediaType, _, err := mime.ParseMediaType(contentType)
	if err != nil {
		return strings.EqualFold(strings.TrimSpace(contentType), "image/svg+xml")
	}
	return strings.EqualFold(strings.TrimSpace(mediaType), "image/svg+xml")
}

func readRemoteImageSniffPrefix(body io.Reader) ([]byte, bool, error) {
	base := make([]byte, remoteImageSniffBaseBytes)
	n, err := io.ReadFull(body, base)
	if err != nil && !errors.Is(err, io.EOF) && !errors.Is(err, io.ErrUnexpectedEOF) {
		return nil, false, err
	}
	head := base[:n]
	hitEOF := errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF)
	if hitEOF || !needsExtendedSVGSniff(head) {
		return head, hitEOF, nil
	}
	extra := make([]byte, remoteImageSniffMaxBytes-len(head))
	m, err2 := io.ReadFull(body, extra)
	if err2 != nil && !errors.Is(err2, io.EOF) && !errors.Is(err2, io.ErrUnexpectedEOF) {
		return nil, false, err2
	}
	if m > 0 {
		head = append(head, extra[:m]...)
	}
	hitEOF = errors.Is(err2, io.EOF) || errors.Is(err2, io.ErrUnexpectedEOF)
	return head, hitEOF, nil
}

func (h *Handler) serveRemoteImageAsset(w http.ResponseWriter, r *http.Request, asset *RemoteImageAsset) {
	defer asset.Close()
	w.Header().Set("Content-Type", asset.ContentType)
	if isSVGContentType(asset.ContentType) {
		w.Header().Set("Content-Security-Policy", svgImageContentSecurityPolicy)
	}
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("ETag", asset.ETag)
	http.ServeContent(w, r, asset.Name, time.Time{}, asset.File)
}

// serveRemoteImageForSource 为远程图像 Source 提供流式代理与持久磁盘 LRU 缓存：
// 命中缓存直接以不可变 ETag 响应；未命中或 ?refresh=1 时一边按 32 KiB 刷向 WebView（支持渐进渲染）
// 一边写入临时文件，校验完整后原子落盘。available=false 不阻塞预览，以便已缓存或临时恢复的外链可正常打开。
func (h *Handler) serveRemoteImageForSource(w http.ResponseWriter, r *http.Request, source storage.SourceModel) {
	if !isHTTPURL(source.Location) {
		w.Header().Set("Cache-Control", "no-store")
		http.NotFound(w, r)
		return
	}

	refresh := r.URL.Query().Get("refresh") == "1"
	if !refresh && h.remoteImages != nil {
		if asset, ok := h.remoteImages.Open(source.ID, source.Location); ok {
			h.serveRemoteImageAsset(w, r, asset)
			return
		}
	}

	if r.Method == http.MethodHead {
		// HEAD 对远程原图采用纯缓存探测语义，未命中直接 404，不触发整图回源下载。
		w.Header().Set("Cache-Control", "no-store")
		http.NotFound(w, r)
		return
	}

	if h.remoteImageFetcher == nil {
		w.Header().Set("Cache-Control", "no-store")
		http.Error(w, http.StatusText(http.StatusBadGateway), http.StatusBadGateway)
		return
	}

	if h.remoteImageSem != nil {
		select {
		case h.remoteImageSem <- struct{}{}:
			defer func() { <-h.remoteImageSem }()
		case <-r.Context().Done():
			return
		}
	}

	var gen, seq uint64
	if h.remoteImages != nil {
		gen = h.remoteImages.SourceGen(source.ID)
		seq = h.remoteImages.NextSeq()
	}

	upstreamCtx, cancel := context.WithTimeout(r.Context(), remoteImageUpstreamTimeout)
	defer cancel()

	resp, err := h.remoteImageFetcher.GetDownloadStreamWithMeta(upstreamCtx, source.Location)
	if err != nil {
		if r.Context().Err() != nil {
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		var statusErr interface{ HTTPStatus() int }
		if errors.As(err, &statusErr) {
			code := statusErr.HTTPStatus()
			if code == http.StatusNotFound || code == http.StatusGone {
				h.EnqueueURLUnavailable(source.ID, source.Location, time.Now().UnixMilli())
				http.NotFound(w, r)
				return
			}
		}
		http.Error(w, http.StatusText(http.StatusBadGateway), http.StatusBadGateway)
		return
	}
	defer resp.Body.Close()

	head, hitEOF, readErr := readRemoteImageSniffPrefix(resp.Body)
	if readErr != nil {
		if r.Context().Err() != nil {
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		http.Error(w, http.StatusText(http.StatusBadGateway), http.StatusBadGateway)
		return
	}
	if len(head) == 0 {
		w.Header().Set("Cache-Control", "no-store")
		http.Error(w, http.StatusText(http.StatusBadGateway), http.StatusBadGateway)
		return
	}

	contentType, valid := sniffRemoteImageContentType(resp.ContentType, head)
	if !valid {
		w.Header().Set("Cache-Control", "no-store")
		http.Error(w, http.StatusText(http.StatusUnsupportedMediaType), http.StatusUnsupportedMediaType)
		return
	}

	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Cache-Control", "no-store")
	if isSVGContentType(contentType) {
		w.Header().Set("Content-Security-Policy", svgImageContentSecurityPolicy)
	}
	if resp.ContentLength > 0 {
		w.Header().Set("Content-Length", strconv.FormatInt(resp.ContentLength, 10))
	}
	w.WriteHeader(http.StatusOK)

	flusher, _ := w.(http.Flusher)

	var (
		tmpFile    *os.File
		tmpPath    string
		maxSingle  int64
		tempFailed bool
		committed  bool
	)
	if h.remoteImages != nil {
		maxSingle = h.remoteImages.MaxSingleBytes()
		if resp.ContentLength <= 0 || resp.ContentLength <= maxSingle {
			if f, p, tmpErr := h.remoteImages.CreateTempFile(); tmpErr == nil {
				tmpFile = f
				tmpPath = p
			} else {
				tempFailed = true
				log.Printf("interweave: remote image cache create temp file failed: %v", tmpErr)
			}
		}
	}
	defer func() {
		if tmpFile != nil {
			_ = tmpFile.Close()
		}
		if !committed && tmpPath != "" {
			_ = os.Remove(tmpPath)
		}
	}()

	abortTemp := func() {
		tempFailed = true
		if tmpFile != nil {
			_ = tmpFile.Close()
			tmpFile = nil
		}
		if tmpPath != "" {
			_ = os.Remove(tmpPath)
			tmpPath = ""
		}
	}

	var totalWritten int64
	writeChunk := func(chunk []byte) bool {
		if len(chunk) == 0 {
			return true
		}
		if _, writeErr := w.Write(chunk); writeErr != nil {
			return false
		}
		if flusher != nil {
			flusher.Flush()
		}
		totalWritten += int64(len(chunk))
		if tmpFile != nil && !tempFailed {
			if maxSingle > 0 && totalWritten > maxSingle {
				abortTemp()
			} else if _, tmpWriteErr := tmpFile.Write(chunk); tmpWriteErr != nil {
				log.Printf("interweave: remote image cache temp write failed: %v", tmpWriteErr)
				abortTemp()
			}
		}
		return true
	}

	if !writeChunk(head) {
		return
	}

	streamComplete := hitEOF
	if !hitEOF {
		buf := make([]byte, remoteImageStreamChunkSize)
		for {
			n, chunkErr := resp.Body.Read(buf)
			if n > 0 {
				if !writeChunk(buf[:n]) {
					return
				}
			}
			if chunkErr == io.EOF {
				streamComplete = true
				break
			}
			if chunkErr != nil {
				return
			}
		}
	}

	if !streamComplete || tmpFile == nil || tempFailed || r.Context().Err() != nil || totalWritten <= 0 || (maxSingle > 0 && totalWritten > maxSingle) {
		return
	}
	if resp.ContentLength > 0 {
		if totalWritten != resp.ContentLength {
			return
		}
	} else if !validateRemoteImageComplete(contentType, head, tmpFile, totalWritten) {
		log.Printf("interweave: remote image cache skipped incomplete unknown-length %s (%d bytes) for source %q", contentType, totalWritten, source.ID) //nolint:gosec // %q escapes control characters
		return
	}

	if err := tmpFile.Close(); err != nil {
		tmpFile = nil
		return
	}
	tmpFile = nil

	if err := h.remoteImages.Commit(source.ID, source.Location, tmpPath, contentType, totalWritten, gen, seq); err != nil {
		if !errors.Is(err, errRemoteImageStaleCommit) && !errors.Is(err, errRemoteImageCacheClosed) {
			log.Printf("interweave: remote image cache commit failed for source %q: %v", source.ID, err) //nolint:gosec // %q escapes control characters
		}
		return
	}
	committed = true
}

func (h *Handler) enqueueUnavailable(sourceID string) {
	if h == nil || h.reporter == nil || sourceID == "" {
		return
	}
	h.enqueueUnavailableReport(unavailableReport{sourceID: sourceID}, "source")
}

// EnqueueURLUnavailable 将远程 URL 的确定性 404/410 不可用结论非阻塞投递至异步单 worker 回写队列。
func (h *Handler) EnqueueURLUnavailable(sourceID string, location string, observedAt int64) {
	if h == nil || sourceID == "" || location == "" {
		return
	}
	h.enqueueUnavailableReport(unavailableReport{sourceID: sourceID, location: location, observedAt: observedAt, isURL: true}, "url source")
}

func (h *Handler) enqueueUnavailableReport(item unavailableReport, kindLabel string) {
	h.unavailableMu.Lock()
	defer h.unavailableMu.Unlock()
	if h.unavailableClosed {
		return
	}
	if item.isURL && h.urlUnavailableReporter == nil {
		return
	}
	select {
	case h.unavailableCh <- item:
	default:
		log.Printf("interweave: unavailable report queue full, dropping %s %q", kindLabel, item.sourceID) //nolint:gosec // %q escapes control characters and newlines
	}
}

func (h *Handler) persistMediaMeta(ctx context.Context, sourceID string, width int, height int, durationMs int64) {
	if h.query == nil || (width <= 0 && height <= 0 && durationMs <= 0) {
		return
	}
	writer, ok := h.sources.(mediaMetaWriter)
	if !ok {
		return
	}
	_ = writer.UpsertMediaMeta(ctx, h.query, sourceID, width, height, durationMs, time.Now().UnixMilli())
}

// persistImageDimensions 用统一的 formatprobe 读取本地图片展示宽高，仅补齐后端缺失字段。
func (h *Handler) persistImageDimensions(ctx context.Context, sourceID string, location string) {
	fields := core.ExpectedFileMetaFields(storage.ResourceKindImage, location)
	if fields&(core.MetaWidth|core.MetaHeight) == 0 {
		return
	}
	file, err := os.Open(location)
	if err != nil {
		return
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil {
		return
	}
	desc, ok := formatprobe.Probe(file, info.Size())
	if !ok {
		return
	}
	width, height := 0, 0
	if fields&core.MetaWidth != 0 {
		width = desc.Width
	}
	if fields&core.MetaHeight != 0 {
		height = desc.Height
	}
	if h.mediaMetaReporter != nil {
		_ = h.mediaMetaReporter(ctx, sourceID, location, width, height, 0)
		return
	}
	h.persistMediaMeta(ctx, sourceID, width, height, 0)
}
