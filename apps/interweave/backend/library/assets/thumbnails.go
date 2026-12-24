package assets

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"image"
	"image/color"
	_ "image/gif" // 注册 gif 解码器，image.Decode 按 magic 分派
	"image/jpeg"
	_ "image/png" // 注册 png 解码器
	"io"
	"log"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	_ "golang.org/x/image/bmp" // 注册 bmp 解码器
	"golang.org/x/image/draw"
	_ "golang.org/x/image/tiff" // 注册 tiff 解码器
	_ "golang.org/x/image/webp" // 注册 webp 解码器

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/atomicfile"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/formatprobe"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/assets/nativethumb"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

// ThumbnailPathPrefix 是 Source 缩略图的 AssetServer 路由前缀：GET/HEAD 读取，POST 回填。
const ThumbnailPathPrefix = "/resource-thumbnail/"

// PendingThumbnailPathPrefix 是尚未持久化待添加文件缩略图的只读路由前缀：仅 GET/HEAD。
const PendingThumbnailPathPrefix = "/pending-resource-thumbnail/"

// thumbnailMaxEdge 是缩略图的最长边。列表行内的缩略图盒为 40px，3x 屏 120px 已够用，
// 取 320 同时覆盖 drawer 的中图场景；生成一次后常驻磁盘，不必吝啬。
const thumbnailMaxEdge = 320

// thumbnailJPEGQuality 与前端回填路径（canvas 导出 image/jpeg 0.82）保持同一档。
const thumbnailJPEGQuality = 82

// maxThumbnailPixels 同时约束原图解码与内嵌封面解码（64 MP）。
const maxThumbnailPixels = 64_000_000

// maxThumbnailUploadBytes 限制前端回填载荷；320px JPEG q82 常规在 40KB 内，上限留足余量。
const maxThumbnailUploadBytes = 512 << 10

// maxThumbnailEdge 限制单边最大像素数，防止超高宽比图片解码引发内存尖峰。
const maxThumbnailEdge = 16384

// defaultThumbnailSize 为未传 size 参数时的默认最长边档位。
const defaultThumbnailSize = thumbnailMaxEdge

// thumbnailSizeTiers 定义后端动态压缩图的预设最长边分桶档位（升序）。
var thumbnailSizeTiers = [6]int{80, 160, 320, 640, 960, 1280}

// normalizeThumbnailSize 将任意请求尺寸向上对齐到最近档位；非法或 <=0 返回默认 320，超 1280 钳制到 1280。
func normalizeThumbnailSize(size int) int {
	if size <= 0 {
		return defaultThumbnailSize
	}
	for _, tier := range thumbnailSizeTiers {
		if size <= tier {
			return tier
		}
	}
	return thumbnailSizeTiers[len(thumbnailSizeTiers)-1]
}

// parseThumbnailSize 解析 HTTP 请求的 ?size= 参数并对齐到预设档位。
func parseThumbnailSize(r *http.Request) int {
	if r == nil || r.URL == nil {
		return defaultThumbnailSize
	}
	raw := strings.TrimSpace(r.URL.Query().Get("size"))
	if raw == "" {
		return defaultThumbnailSize
	}
	n, err := strconv.Atoi(raw)
	if err != nil || n <= 0 {
		return defaultThumbnailSize
	}
	return normalizeThumbnailSize(n)
}

func tierSuffix(tier int) string {
	if tier == defaultThumbnailSize {
		return ""
	}
	return "-s" + strconv.Itoa(tier)
}

func etagWithTier(baseVersion string, tier int) string {
	return `"` + baseVersion + tierSuffix(tier) + `"`
}

// parseThumbFilename 严格解析磁盘缓存文件名，剥离可选 -s<tier> 后缀（无后缀显式映射为 320）。
func parseThumbFilename(name string) (sourceID, baseVersion string, tier int, ok bool) {
	if !strings.HasSuffix(name, ".jpg") {
		return "", "", 0, false
	}
	stem := strings.TrimSuffix(name, ".jpg")
	dot := strings.IndexByte(stem, '.')
	if dot <= 0 {
		return "", "", 0, false
	}
	sourceID = stem[:dot]
	rest := stem[dot+1:]
	if rest == "" {
		return "", "", 0, false
	}
	for _, t := range thumbnailSizeTiers {
		suf := "-s" + strconv.Itoa(t)
		if strings.HasSuffix(rest, suf) {
			base := strings.TrimSuffix(rest, suf)
			if base == "" {
				return "", "", 0, false
			}
			return sourceID, base, t, true
		}
	}
	return sourceID, rest, defaultThumbnailSize, true
}

const (
	defaultVideoTaskTimeout  = 8 * time.Second
	defaultNegativeCacheTTL  = 60 * time.Second
	defaultCloseDrainTimeout = 1500 * time.Millisecond
	// 默认不限制 pending-thumbnails 数量与字节上限（产品不限制总资源数，会话启动与 Close 自动清理）。
	defaultPendingMaxFiles = 0
	defaultPendingMaxBytes = 0
)

// ErrUnsupportedThumbnail 表示后端（含 Go 解码器与 OS 原生能力）无法生成该文件的缩略图。
// 调用方据此对请求返回 404，前端按资源类型回退到占位图标或纯 <img> 展示。
var ErrUnsupportedThumbnail = errors.New("thumbnail: unsupported media format")

// errThumbnailClosed 表示存储已关闭，不能再发起新的缩略图构建。调用方按服务端内部
// 错误处理（客户端仍活跃时回 5xx），不用 404 掩盖关停期的真实状态。
var errThumbnailClosed = errors.New("thumbnail: store closed")

// buildConcurrency 限制同时在途的 Go 图片缩略图构建数量：12MP 解码单张瞬时堆可达数十 MB，
// 无界并发会把多图同屏放大成内存尖峰；下限 2 保证双核机器也有基本吞吐。
func buildConcurrency() int {
	return max(2, min(runtime.GOMAXPROCS(0), 4))
}

// defaultVideoBuildConcurrency 是原生视频抽帧的高上限并发度，便于在真机环境下压测与调优。
func defaultVideoBuildConcurrency() int {
	return max(16, runtime.GOMAXPROCS(0)*2)
}

// ThumbnailStore 管理按 Source 派生的正式缩略图缓存与待添加文件的临时缩略图缓存。
//
// 正式缓存文件名：
//   - file Source: <sourceID>.<mtime 纳秒 hex>-<字节长 hex>.jpg
//   - url Source:  <sourceID>.url-<sha256(location)[:16]>.jpg
//
// sourceID（UUID）与版本都不含点，首个点即是二者分界，清理时可无歧义还原归属。
// 临时缓存存放在与 dir 同级的 pending-thumbnails/ 目录，按规范化文件指纹命名，
// 在启动与 Close 排空后自动清理；正式读取命中同指纹 pending 缓存时通过硬链/原子拷贝无锁转交。
type ThumbnailStore struct {
	dir        string
	pendingDir string

	// 可选测试/调优覆盖参数，零值使用默认常量。
	videoBuildConcurrency int
	taskTimeout           time.Duration
	negativeCacheTTL      time.Duration
	closeDrainTimeout     time.Duration
	pendingMaxFiles       int
	pendingMaxBytes       int64

	mu          sync.Mutex
	inflight    map[string]*thumbCall
	negCache    map[string]time.Time
	buildSem    chan struct{}
	videoSem    chan struct{}
	artworkSem  chan struct{}
	initOnce    sync.Once
	closed      bool
	closeCh     chan struct{}
	closeCtx    context.Context    // ensureInit 派生：启动期 Prune 与任务随 Close 取消
	closeCancel context.CancelFunc // 由 Close 调用，取消 closeCtx 派生的全部工作
	wg          sync.WaitGroup

	pendingCapMu sync.Mutex
	urlSaveMu    sync.Mutex

	remoteFetcher    RemoteStreamFetcher
	rangeProxy       *RemoteRangeProxy
	onURLUnavailable func(sourceID string, location string, observedAt int64)
	remoteSem        chan struct{}
	remoteVideoSem   chan struct{}
	remoteDocSem     chan struct{}
	remoteInflights  map[string]*remoteFetchCall
	remoteMasters    map[string]*remoteMasterCall
	remoteNegCache   map[string]remoteNegEntry
	remoteBufMu      sync.Mutex
	remoteBufBytes   int64
	urlGenMu         sync.Mutex
	urlGen           map[string]uint64

	// 独立 cache.db 索引与乐观 SWR 调度器（损坏降级或零值构造时可为 nil，自动回退纯磁盘模式）
	cacheIdx      *cacheIndex
	swr           *swrScheduler
	offlineLister OfflineSourceLister

	sourceLockMu     sync.Mutex
	sourceLocks      map[string]*sync.Mutex
	urlWriteSeq      atomic.Uint64
	videoRandomFrame atomic.Bool
	postSeqMu        sync.Mutex
	lastPostSeq      map[string]uint64

	// 离线索引，由 indexMu 保护。indexed 为 false 时 latestBySource 只是零散登记，
	// 不可作为查询依据；ensureOfflineIndex 建立后才是权威。
	indexMu        sync.RWMutex
	latestBySource map[string]*cachedThumbGroup
	indexed        bool
}

// cachedThumb 是离线索引里一个 Source 的单个缓存条目：文件名、基础版本、真实档位与 ModTime。
type cachedThumb struct {
	filename    string
	baseVersion string
	tier        int
	modTime     time.Time
}

// cachedThumbGroup 保存同一 Source 最新 baseVersion 下的全部已落盘档位（最多 5 档）。
type cachedThumbGroup struct {
	baseVersion string
	modTime     time.Time
	tiers       map[int]cachedThumb
}

// thumbCall 是同文件指纹构建的共享状态。done 关闭即构建终结（data/err 已定），
// waiters 由 mu 保护，减到零说明再无人需要结果，立即取消构建并从 inflight 摘除。
type thumbCall struct {
	done    chan struct{}
	cancel  context.CancelFunc
	waiters int
	data    []byte
	err     error
}

// ensureInit 惰性建立并发状态，使零值构造的字面量（含既有单测）保持可用。
func (t *ThumbnailStore) ensureInit() {
	t.initOnce.Do(func() {
		t.inflight = make(map[string]*thumbCall)
		t.negCache = make(map[string]time.Time)
		t.remoteInflights = make(map[string]*remoteFetchCall)
		t.remoteMasters = make(map[string]*remoteMasterCall)
		t.remoteNegCache = make(map[string]remoteNegEntry)
		t.urlGen = make(map[string]uint64)
		t.buildSem = make(chan struct{}, buildConcurrency())
		t.remoteSem = make(chan struct{}, remoteFetchConcurrency)
		t.remoteVideoSem = make(chan struct{}, remoteVideoConcurrency)
		t.remoteDocSem = make(chan struct{}, remoteDocConcurrency)
		videoCap := t.videoBuildConcurrency
		if videoCap <= 0 {
			videoCap = defaultVideoBuildConcurrency()
		}
		t.videoSem = make(chan struct{}, videoCap)
		t.artworkSem = make(chan struct{}, 2)
		t.closeCh = make(chan struct{})
		t.closeCtx, t.closeCancel = context.WithCancel(context.Background())
	})
}

func (t *ThumbnailStore) pendingDirPath() string {
	if t.pendingDir != "" {
		return t.pendingDir
	}
	if t.dir == "" {
		return ""
	}
	return filepath.Join(filepath.Dir(filepath.Clean(t.dir)), "pending-thumbnails")
}

func (t *ThumbnailStore) effectiveTaskTimeout() time.Duration {
	if t.taskTimeout > 0 {
		return t.taskTimeout
	}
	return defaultVideoTaskTimeout
}

func (t *ThumbnailStore) effectiveNegTTL() time.Duration {
	if t.negativeCacheTTL > 0 {
		return t.negativeCacheTTL
	}
	return defaultNegativeCacheTTL
}

func (t *ThumbnailStore) effectiveCloseDrainTimeout() time.Duration {
	if t.closeDrainTimeout > 0 {
		return t.closeDrainTimeout
	}
	return defaultCloseDrainTimeout
}

func (t *ThumbnailStore) effectivePendingMaxFiles() int {
	if t.pendingMaxFiles > 0 {
		return t.pendingMaxFiles
	}
	return defaultPendingMaxFiles
}

func (t *ThumbnailStore) effectivePendingMaxBytes() int64 {
	if t.pendingMaxBytes > 0 {
		return t.pendingMaxBytes
	}
	return defaultPendingMaxBytes
}

// NewThumbnailStore 建立缓存目录并清理同级 pending-thumbnails 遗留文件；
// 目录创建失败只影响缩略图能力，由调用方决定降级方式。
func NewThumbnailStore(dir string) (*ThumbnailStore, error) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, fmt.Errorf("create thumbnail dir: %w", err)
	}
	store := &ThumbnailStore{dir: dir}
	if pendingDir := store.pendingDirPath(); pendingDir != "" {
		cleanDirContents(pendingDir)
	}
	if idx, _, idxErr := openCacheIndex(dir, cacheIndexOptions{}); idxErr == nil {
		store.cacheIdx = idx
		store.swr = newSWRScheduler(store)
	}
	return store, nil
}

// Close 幂等关停：拒绝新构建，取消全部在途构建与启动期 Prune，在有界时长（默认 1.5s）内
// 排空在途任务与原生工作池，排空后再清理 pending-thumbnails 目录。
func (t *ThumbnailStore) Close() {
	t.ensureInit()
	t.mu.Lock()
	if t.closed {
		t.mu.Unlock()
		return
	}
	t.closed = true
	close(t.closeCh)
	for _, call := range t.inflight {
		call.cancel()
	}
	t.inflight = make(map[string]*thumbCall)
	for _, call := range t.remoteInflights {
		call.cancel()
	}
	t.remoteInflights = make(map[string]*remoteFetchCall)
	t.mu.Unlock()

	t.closeCancel()
	if proxy := t.getRemoteRangeProxy(); proxy != nil {
		proxy.Close()
	}

	budget := t.effectiveCloseDrainTimeout()
	deadline := time.Now().Add(budget)

	wgBudget := budget
	if t.cacheIdx != nil && wgBudget > defaultCloseCommitGrace {
		wgBudget = defaultCloseCommitGrace
	}

	done := make(chan struct{})
	go func() {
		t.wg.Wait()
		close(done)
	}()

	timer := time.NewTimer(wgBudget)
	select {
	case <-done:
		timer.Stop()
	case <-timer.C:
	}

	if t.cacheIdx != nil {
		cacheBudget := time.Until(deadline)
		if cacheBudget < 0 {
			cacheBudget = 0
		}
		t.cacheIdx.Close(cacheBudget)
	}

	remaining := time.Until(deadline)
	if remaining < 0 {
		remaining = 0
	}
	closeNativeThumbnailResourcesFn(remaining)

	if pendingDir := t.pendingDirPath(); pendingDir != "" {
		cleanDirContents(pendingDir)
	}
}

// SetVideoThumbnailRandomFrame 切换视频缩略图随机抽帧模式；模式变化时清空本地与远程负缓存。
func (t *ThumbnailStore) SetVideoThumbnailRandomFrame(enabled bool) {
	if t == nil {
		return
	}
	if t.videoRandomFrame.Swap(enabled) != enabled {
		t.ensureInit()
		t.mu.Lock()
		clear(t.negCache)
		clear(t.remoteNegCache)
		cacheIdx := t.cacheIdx
		ctx := t.closeCtx
		t.mu.Unlock()
		if cacheIdx != nil {
			_ = cacheIdx.ClearAllRemoteNeg(ctx)
		}
	}
}

// thumbnailVersion 由资源类型、原文件修改时间与字节数派生缩略图版本。
// 视频与音频使用 v2 盐；图片与文档保持原始键。
func thumbnailVersion(info os.FileInfo, kind storage.ResourceKind) string {
	return thumbnailVersionFor(info, kind, false)
}

func thumbnailVersionFor(info os.FileInfo, kind storage.ResourceKind, randomFrame bool) string {
	base := fmt.Sprintf("%x-%x", info.ModTime().UnixNano(), info.Size())
	if kind == storage.ResourceKindVideo && randomFrame {
		return "v2-rnd-" + base
	}
	if kind != storage.ResourceKindVideo && kind != storage.ResourceKindAudio {
		return base
	}
	return "v2-" + base
}

// urlThumbnailVersion 由远程 URL 完整位置派生 16 位十六进制指纹版本。
func urlThumbnailVersion(location string) string {
	return urlThumbnailVersionFor(location, storage.ResourceKind(""), false)
}

func urlThumbnailVersionFor(location string, kind storage.ResourceKind, randomFrame bool) string {
	if kind == storage.ResourceKindVideo && randomFrame {
		return "url-rnd-" + locationHash(location)
	}
	return "url-" + locationHash(location)
}

// parseURLBaseVersion 解析 url- 或 url-rnd- 远程缩略图基础版本键。
func parseURLBaseVersion(baseVer string) (locHash string, isRandom bool, ok bool) {
	if strings.HasPrefix(baseVer, "url-rnd-") {
		return strings.TrimPrefix(baseVer, "url-rnd-"), true, true
	}
	if strings.HasPrefix(baseVer, "url-") {
		return strings.TrimPrefix(baseVer, "url-"), false, true
	}
	return "", false, false
}

// urlArtworkVersion 是远程音频内嵌封面的独立缓存键。
func urlArtworkVersion(location string) string {
	return "art-" + locationHash(location)
}

func locationHash(location string) string {
	sum := sha256.Sum256([]byte(location))
	return hex.EncodeToString(sum[:8])
}

// fileFingerprintKey 生成跨 pending 与正式请求的统一文件指纹键，避免同文件重复抽帧。
// 视频与音频带类型盐，防止 pending 的旧管线结果被复用。
func fileFingerprintKey(originalPath string, info os.FileInfo, kind storage.ResourceKind) string {
	return fileFingerprintKeyFor(originalPath, info, kind, false)
}

func fileFingerprintKeyFor(originalPath string, info os.FileInfo, kind storage.ResourceKind, randomFrame bool) string {
	norm := filepath.Clean(originalPath)
	if runtime.GOOS == "windows" {
		norm = strings.ToLower(norm)
	}
	raw := fmt.Sprintf("%s\x00%d\x00%d", norm, info.ModTime().UnixNano(), info.Size())
	if kind == storage.ResourceKindVideo && randomFrame {
		raw = "v2-rnd\x00" + string(kind) + "\x00" + raw
	} else if kind == storage.ResourceKindVideo || kind == storage.ResourceKindAudio {
		raw = "v2\x00" + string(kind) + "\x00" + raw
	}
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

func (t *ThumbnailStore) path(sourceID string, info os.FileInfo, kind storage.ResourceKind) string {
	return t.pathWithTierFor(sourceID, info, kind, defaultThumbnailSize, false)
}

func (t *ThumbnailStore) pathWithTier(sourceID string, info os.FileInfo, kind storage.ResourceKind, tier int) string {
	return t.pathWithTierFor(sourceID, info, kind, tier, false)
}

func (t *ThumbnailStore) pathWithTierFor(sourceID string, info os.FileInfo, kind storage.ResourceKind, tier int, randomFrame bool) string {
	return filepath.Join(t.dir, sourceID+"."+thumbnailVersionFor(info, kind, randomFrame)+tierSuffix(normalizeThumbnailSize(tier))+".jpg")
}

func (t *ThumbnailStore) urlPath(sourceID string, location string) string {
	return t.urlPathWithTierFor(sourceID, location, storage.ResourceKind(""), defaultThumbnailSize, false)
}

func (t *ThumbnailStore) urlPathWithTier(sourceID string, location string, tier int) string {
	return t.urlPathWithTierFor(sourceID, location, storage.ResourceKind(""), tier, false)
}

func (t *ThumbnailStore) urlPathWithTierFor(sourceID string, location string, kind storage.ResourceKind, tier int, randomFrame bool) string {
	return filepath.Join(t.dir, sourceID+"."+urlThumbnailVersionFor(location, kind, randomFrame)+tierSuffix(normalizeThumbnailSize(tier))+".jpg")
}

func (t *ThumbnailStore) urlArtworkPath(sourceID string, location string) string {
	return t.urlArtworkPathWithTier(sourceID, location, defaultThumbnailSize)
}

func (t *ThumbnailStore) urlArtworkPathWithTier(sourceID string, location string, tier int) string {
	return filepath.Join(t.dir, sourceID+"."+urlArtworkVersion(location)+tierSuffix(normalizeThumbnailSize(tier))+".jpg")
}

func (t *ThumbnailStore) pendingPath(fingerprint string) string {
	return t.pendingPathWithTier(fingerprint, defaultThumbnailSize)
}

func (t *ThumbnailStore) pendingPathWithTier(fingerprint string, tier int) string {
	return filepath.Join(t.pendingDirPath(), fingerprint+tierSuffix(normalizeThumbnailSize(tier))+".jpg")
}

// ThumbnailAsset 是已打开的缩略图只读文件句柄（或落盘失败时的内存回退字节）及强校验 ETag，由调用方负责 Close。
type ThumbnailAsset struct {
	File     *os.File
	Data     []byte
	Name     string
	ETag     string
	Fallback bool
}

// Close 关闭底层文件句柄（nil 安全）。
func (a *ThumbnailAsset) Close() error {
	if a == nil || a.File == nil {
		return nil
	}
	return a.File.Close()
}

// OpenFileThumbnail 仅打开已落盘的默认 320px 正式缩略图缓存，绝不触发构建或原生抽帧。
func (t *ThumbnailStore) OpenFileThumbnail(sourceID string, info os.FileInfo, kind storage.ResourceKind) (*ThumbnailAsset, error) {
	return t.OpenFileThumbnailWithSize(sourceID, info, kind, defaultThumbnailSize)
}

// OpenFileThumbnailWithSize 仅打开已落盘的指定档位正式缩略图缓存，绝不触发构建或原生抽帧。
func (t *ThumbnailStore) OpenFileThumbnailWithSize(sourceID string, info os.FileInfo, kind storage.ResourceKind, size int) (*ThumbnailAsset, error) {
	tier := normalizeThumbnailSize(size)
	randomFrame := t.videoRandomFrame.Load()
	target := t.pathWithTierFor(sourceID, info, kind, tier, randomFrame)
	etag := etagWithTier(thumbnailVersionFor(info, kind, randomFrame), tier)
	return t.openFile(target, etag)
}

// OpenURLThumbnail 严格按当前 URL 指纹版本打开已回填缓存；未命中直接返回 os.ErrNotExist，
// 不回退到 latestBySource，避免 ReplaceSource 后错显旧 URL 的缩略图。
func (t *ThumbnailStore) OpenURLThumbnail(sourceID string, location string) (*ThumbnailAsset, error) {
	return t.OpenURLThumbnailWithSize(sourceID, location, defaultThumbnailSize)
}

// HasURLArtwork 检查远程音频内嵌封面是否已落盘。
func (t *ThumbnailStore) HasURLArtwork(sourceID string, location string) bool {
	if t.dir == "" || sourceID == "" || location == "" {
		return false
	}
	_, err := os.Stat(t.urlArtworkPath(sourceID, location))
	return err == nil
}

// OpenPendingThumbnail 仅打开已落盘的默认 320px 待添加文件临时缓存，绝不触发构建。
func (t *ThumbnailStore) OpenPendingThumbnail(originalPath string, info os.FileInfo) (*ThumbnailAsset, error) {
	return t.OpenPendingThumbnailWithSize(originalPath, info, defaultThumbnailSize)
}

// OpenPendingThumbnailWithSize 仅打开已落盘的指定档位待添加文件临时缓存，绝不触发构建。
func (t *ThumbnailStore) OpenPendingThumbnailWithSize(originalPath string, info os.FileInfo, size int) (*ThumbnailAsset, error) {
	tier := normalizeThumbnailSize(size)
	kind := core.ResourceKindForFile(originalPath)
	randomFrame := t.videoRandomFrame.Load()
	fingerprint := fileFingerprintKeyFor(originalPath, info, kind, randomFrame)
	target := t.pendingPathWithTier(fingerprint, tier)
	etag := etagWithTier(thumbnailVersionFor(info, kind, randomFrame), tier)
	return t.openFile(target, etag)
}

// GetOrBuildPendingThumbnail 为待添加文件获取或构建默认 320px 缩略图。
func (t *ThumbnailStore) GetOrBuildPendingThumbnail(ctx context.Context, originalPath string, info os.FileInfo) (*ThumbnailAsset, error) {
	return t.GetOrBuildPendingThumbnailWithSize(ctx, originalPath, info, defaultThumbnailSize)
}

// GetOrBuildPendingThumbnailWithSize 为待添加文件获取或构建指定档位缩略图：
// 命中 pending 缓存直接打开，未命中则先尝试降序高档本地下采样，否则按档位 singleflight 构建并落盘。
func (t *ThumbnailStore) GetOrBuildPendingThumbnailWithSize(ctx context.Context, originalPath string, info os.FileInfo, size int) (*ThumbnailAsset, error) {
	tier := normalizeThumbnailSize(size)
	kind := core.ResourceKindForFile(originalPath)
	randomFrame := t.videoRandomFrame.Load()
	negFingerprint := fileFingerprintKey(originalPath, info, kind)
	fingerprint := fileFingerprintKeyFor(originalPath, info, kind, randomFrame)
	pendingTarget := t.pendingPathWithTier(fingerprint, tier)
	etag := etagWithTier(thumbnailVersionFor(info, kind, randomFrame), tier)

	asset, err := t.openFile(pendingTarget, etag)
	if err == nil {
		return asset, nil
	}
	if !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}

	if higherPath, ok := t.findHighestPendingCache(fingerprint, tier+1); ok {
		sfKey := "pending-down|" + fingerprint + "|s" + strconv.Itoa(tier)
		data, downErr := t.awaitFuncBuild(ctx, sfKey, func() ([]byte, error) {
			return t.downsampleCachedFile(higherPath, tier)
		})
		if downErr == nil {
			if pendingDir := t.pendingDirPath(); pendingDir != "" {
				if mkErr := os.MkdirAll(pendingDir, 0o755); mkErr != nil {
					log.Printf("interweave: pending thumbnail dir %s failed: %v", pendingDir, mkErr)
				} else if writeErr := writeAtomically(pendingTarget, data); writeErr != nil {
					log.Printf("interweave: pending thumbnail write %s failed: %v", pendingTarget, writeErr)
				} else {
					t.enforcePendingCap()
				}
			}
			return t.openOrMemoryAsset(pendingTarget, etag, data, false), nil
		}
	}

	if t.isNegativeCached(negFingerprint) {
		return nil, ErrUnsupportedThumbnail
	}

	data, err := t.awaitBuildWithSizeFor(ctx, negFingerprint, fingerprint+tierSuffix(tier), originalPath, tier, randomFrame)
	if err != nil {
		return nil, err
	}

	if pendingDir := t.pendingDirPath(); pendingDir != "" {
		if mkErr := os.MkdirAll(pendingDir, 0o755); mkErr != nil {
			return t.openOrMemoryAsset(pendingTarget, etag, data, false), nil
		}
		if writeErr := writeAtomically(pendingTarget, data); writeErr != nil {
			log.Printf("interweave: pending thumbnail write %s failed: %v", pendingTarget, writeErr)
			return t.openOrMemoryAsset(pendingTarget, etag, data, false), nil
		}
		t.enforcePendingCap()
	}

	return t.openOrMemoryAsset(pendingTarget, etag, data, false), nil
}

// GetOrBuildThumbnail 处理一次默认 320px 正式缩略图获取或构建。
func (t *ThumbnailStore) GetOrBuildThumbnail(ctx context.Context, sourceID string, originalPath string, info os.FileInfo, kind storage.ResourceKind) (*ThumbnailAsset, error) {
	return t.GetOrBuildThumbnailWithSize(ctx, sourceID, originalPath, info, kind, defaultThumbnailSize)
}

// GetOrBuildThumbnailWithSize 处理一次指定档位正式缩略图获取或构建：
//  1. 命中正式缓存直接打开；
//  2. 未命中时若同文件指纹已存在 pending 缓存，批量转交全部已存在档位到正式目录；
//  3. 降序查找同源同版本更高档位缓存，命中则本地下采样；
//  4. 仍未命中则按文件指纹+档位 singleflight 去重并发构建并落盘（落盘失败返回内存字节）。
func (t *ThumbnailStore) GetOrBuildThumbnailWithSize(ctx context.Context, sourceID string, originalPath string, info os.FileInfo, kind storage.ResourceKind, size int) (*ThumbnailAsset, error) {
	tier := normalizeThumbnailSize(size)
	randomFrame := t.videoRandomFrame.Load()
	ver := thumbnailVersionFor(info, kind, randomFrame)
	target := t.pathWithTierFor(sourceID, info, kind, tier, randomFrame)
	etag := etagWithTier(ver, tier)
	asset, err := t.openFile(target, etag)
	if err == nil {
		t.recordThumbFile(target)
		if t.cacheIdx != nil {
			t.cacheIdx.TouchAccess(filepath.Base(target))
		}
		return asset, nil
	}
	if !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}

	negFingerprint := fileFingerprintKey(originalPath, info, kind)
	fingerprint := fileFingerprintKeyFor(originalPath, info, kind, randomFrame)
	if pendingDir := t.pendingDirPath(); pendingDir != "" {
		if t.handoffAllPendingTiersFor(fingerprint, sourceID, info, kind, randomFrame) {
			if handedAsset, openErr := t.openFile(target, etag); openErr == nil {
				t.recordThumbFile(target)
				return handedAsset, nil
			}
		}
	}

	startGen := t.currentURLGen(sourceID)
	if higherPath, ok := t.findHighestFileCacheFor(sourceID, info, kind, tier+1, randomFrame); ok {
		sfKey := "file-down|" + sourceID + "|" + ver + "|s" + strconv.Itoa(tier)
		data, downErr := t.awaitFuncBuild(ctx, sfKey, func() ([]byte, error) {
			return t.downsampleCachedFile(higherPath, tier)
		})
		if downErr == nil {
			stale, writeErr := t.writeFileThumbIfCurrent(sourceID, startGen, target, data, 0)
			if writeErr != nil {
				log.Printf("interweave: thumbnail write %s failed: %v", target, writeErr)
			}
			if stale {
				return &ThumbnailAsset{Data: data, ETag: etag}, nil
			}
			return t.openOrMemoryAsset(target, etag, data, false), nil
		}
	}

	if t.isNegativeCached(negFingerprint) {
		return nil, ErrUnsupportedThumbnail
	}

	data, err := t.awaitBuildWithSizeFor(ctx, negFingerprint, fingerprint+tierSuffix(tier), originalPath, tier, randomFrame)
	if err != nil {
		return nil, err
	}
	stale, writeErr := t.writeFileThumbIfCurrent(sourceID, startGen, target, data, 0)
	if writeErr != nil {
		log.Printf("interweave: thumbnail write %s failed: %v", target, writeErr)
		return t.openOrMemoryAsset(target, etag, data, false), nil
	}
	if stale {
		return &ThumbnailAsset{Data: data, ETag: etag}, nil
	}
	return t.openOrMemoryAsset(target, etag, data, false), nil
}

func (t *ThumbnailStore) findHighestCache(minTier int, pathFor func(int) string) (string, bool) {
	for i := len(thumbnailSizeTiers) - 1; i >= 0; i-- {
		cand := thumbnailSizeTiers[i]
		if cand < minTier {
			break
		}
		p := pathFor(cand)
		if _, err := os.Stat(p); err == nil {
			return p, true
		}
	}
	return "", false
}

func (t *ThumbnailStore) findHighestFileCache(sourceID string, info os.FileInfo, kind storage.ResourceKind, minTier int) (string, bool) {
	return t.findHighestFileCacheFor(sourceID, info, kind, minTier, false)
}

func (t *ThumbnailStore) findHighestFileCacheFor(sourceID string, info os.FileInfo, kind storage.ResourceKind, minTier int, randomFrame bool) (string, bool) {
	return t.findHighestCache(minTier, func(cand int) string {
		return t.pathWithTierFor(sourceID, info, kind, cand, randomFrame)
	})
}

func (t *ThumbnailStore) findHighestPendingCache(fingerprint string, minTier int) (string, bool) {
	return t.findHighestCache(minTier, func(cand int) string {
		return t.pendingPathWithTier(fingerprint, cand)
	})
}

func (t *ThumbnailStore) handoffAllPendingTiers(fingerprint, sourceID string, info os.FileInfo, kind storage.ResourceKind) bool {
	return t.handoffAllPendingTiersFor(fingerprint, sourceID, info, kind, false)
}

func (t *ThumbnailStore) handoffAllPendingTiersFor(fingerprint, sourceID string, info os.FileInfo, kind storage.ResourceKind, randomFrame bool) bool {
	var handed []string
	for _, cand := range thumbnailSizeTiers {
		pendingPath := t.pendingPathWithTier(fingerprint, cand)
		formalTarget := t.pathWithTierFor(sourceID, info, kind, cand, randomFrame)
		if err := handoffPendingToFormal(pendingPath, formalTarget); err == nil {
			handed = append(handed, formalTarget)
			if rmErr := os.Remove(pendingPath); rmErr != nil && !errors.Is(rmErr, os.ErrNotExist) {
				log.Printf("interweave: cleanup pending thumbnail %s failed: %v", pendingPath, rmErr)
			}
		}
	}
	if len(handed) > 0 {
		t.recordThumbEntriesBatch(handed, 0)
		return true
	}
	return false
}

// handoffPendingToFormal 将 pending 缓存无锁转交到正式缓存路径：
// 优先 os.Link 到正式目录临时文件再原子 Rename；跨卷或锁冲突时回退到读字节原子写入。
// 绝不直接 os.Rename(pendingPath, formalTarget)，防止并发读触发共享违例或 ENOENT。
func handoffPendingToFormal(pendingPath, formalTarget string) error {
	if _, err := os.Stat(pendingPath); err != nil {
		return err
	}
	var rnd [6]byte
	_, _ = rand.Read(rnd[:])
	formalTmp := formalTarget + ".handoff-" + hex.EncodeToString(rnd[:])
	if err := os.Link(pendingPath, formalTmp); err == nil {
		if renameErr := os.Rename(formalTmp, formalTarget); renameErr == nil {
			return nil
		}
		_ = os.Remove(formalTmp)
	}
	data, err := os.ReadFile(pendingPath)
	if err != nil {
		return err
	}
	return writeAtomically(formalTarget, data)
}

func (t *ThumbnailStore) isNegativeCached(fingerprint string) bool {
	t.ensureInit()
	t.mu.Lock()
	defer t.mu.Unlock()
	expiry, ok := t.negCache[fingerprint]
	if !ok {
		return false
	}
	if time.Now().After(expiry) {
		delete(t.negCache, fingerprint)
		return false
	}
	return true
}

func (t *ThumbnailStore) recordNegativeCache(fingerprint string) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if !t.closed {
		t.negCache[fingerprint] = time.Now().Add(t.effectiveNegTTL())
	}
}

// awaitBuild 以引用计数 singleflight 等待（或发起）一次默认 320px 文件构建。
func (t *ThumbnailStore) awaitBuild(ctx context.Context, key, originalPath string) ([]byte, error) {
	return t.awaitBuildWithSize(ctx, key, key, originalPath, defaultThumbnailSize)
}

func (t *ThumbnailStore) awaitBuildWithSize(ctx context.Context, fingerprint, key, originalPath string, maxEdge int) ([]byte, error) {
	return t.awaitBuildWithSizeFor(ctx, fingerprint, key, originalPath, maxEdge, false)
}

func (t *ThumbnailStore) awaitBuildWithSizeFor(ctx context.Context, fingerprint, key, originalPath string, maxEdge int, randomFrame bool) ([]byte, error) {
	return t.awaitSingleflight(ctx, key, func(buildCtx context.Context) ([]byte, error) {
		kind := core.ResourceKindForFile(originalPath)
		sem := t.buildSem
		if kind == storage.ResourceKindVideo {
			sem = t.videoSem
		}

		select {
		case sem <- struct{}{}:
			defer func() { <-sem }()
		case <-buildCtx.Done():
			return nil, buildCtx.Err()
		case <-t.closeCh:
			return nil, errThumbnailClosed
		}

		taskCtx, taskCancel := context.WithTimeout(buildCtx, t.effectiveTaskTimeout())
		defer taskCancel()

		thumb, err := t.buildFileThumbnailWithSizeFor(taskCtx, originalPath, kind, maxEdge, randomFrame)
		if err == nil && taskCtx.Err() != nil {
			return nil, taskCtx.Err()
		}
		if errors.Is(err, ErrUnsupportedThumbnail) && taskCtx.Err() == nil {
			// 负缓存按文件指纹而非档位：格式不支持与尺寸无关
			t.recordNegativeCache(fingerprint)
		}
		return thumb, err
	})
}

// awaitFuncBuild 在 buildSem 与 singleflight 约束下执行自定义缩放/解码构建任务。
func (t *ThumbnailStore) awaitFuncBuild(ctx context.Context, key string, fn func() ([]byte, error)) ([]byte, error) {
	return t.awaitSingleflight(ctx, key, func(buildCtx context.Context) ([]byte, error) {
		select {
		case t.buildSem <- struct{}{}:
			defer func() { <-t.buildSem }()
		case <-buildCtx.Done():
			return nil, buildCtx.Err()
		case <-t.closeCh:
			return nil, errThumbnailClosed
		}
		return fn()
	})
}

func (t *ThumbnailStore) awaitSingleflight(ctx context.Context, key string, work func(context.Context) ([]byte, error)) ([]byte, error) {
	t.ensureInit()

	t.mu.Lock()
	if t.closed {
		t.mu.Unlock()
		return nil, errThumbnailClosed
	}
	call, joined := t.inflight[key]
	if joined {
		call.waiters++
	} else {
		buildCtx, cancel := context.WithCancel(t.closeCtx)
		call = &thumbCall{done: make(chan struct{}), cancel: cancel, waiters: 1}
		t.inflight[key] = call
		t.wg.Add(1)
		go func() {
			defer t.wg.Done()
			defer call.cancel()
			data, err := work(buildCtx)
			t.finishCall(key, call, data, err)
		}()
	}
	t.mu.Unlock()

	select {
	case <-call.done:
		return call.data, call.err
	case <-ctx.Done():
		t.abandonCall(key, call)
		return nil, ctx.Err()
	case <-t.closeCh:
		return nil, errThumbnailClosed
	}
}

// abandonCall 处理单个等待者中途离开：仅当它是最后一个等待者时取消构建，并在同一
// 临界区内按指针身份从 inflight 摘除，防止后续活跃请求挂载到已取消的调用上。
func (t *ThumbnailStore) abandonCall(key string, call *thumbCall) {
	t.mu.Lock()
	defer t.mu.Unlock()
	call.waiters--
	if call.waiters > 0 {
		return
	}
	call.cancel()
	if t.inflight[key] == call {
		delete(t.inflight, key)
	}
}

// buildFileThumbnail 按默认 320px 构造本地文件缩略图。
func (t *ThumbnailStore) buildFileThumbnail(ctx context.Context, originalPath string, kind storage.ResourceKind) ([]byte, error) {
	return t.buildFileThumbnailWithSize(ctx, originalPath, kind, defaultThumbnailSize)
}

// buildFileThumbnailWithSize 按 kind 选择降级链并透传目标 maxEdge：图片走 Go 解码，
// 视频/音频/文档先取内嵌封面，再回退平台原生缩略图（视频使用抽帧模式）。
func (t *ThumbnailStore) buildFileThumbnailWithSize(ctx context.Context, originalPath string, kind storage.ResourceKind, maxEdge int) ([]byte, error) {
	return t.buildFileThumbnailWithSizeFor(ctx, originalPath, kind, maxEdge, false)
}

func (t *ThumbnailStore) buildFileThumbnailWithSizeFor(ctx context.Context, originalPath string, kind storage.ResourceKind, maxEdge int, randomFrame bool) ([]byte, error) {
	if !core.ThumbnailAllowed(kind, originalPath) {
		return nil, ErrUnsupportedThumbnail
	}
	maxEdge = normalizeThumbnailSize(maxEdge)
	switch kind {
	case storage.ResourceKindImage:
		var data []byte
		var err error
		if maxEdge == defaultThumbnailSize {
			data, err = buildThumbnailFn(originalPath)
		} else {
			data, err = buildThumbnailWithSize(originalPath, maxEdge)
		}
		if err == nil {
			return data, nil
		}
		if !errors.Is(err, ErrUnsupportedThumbnail) {
			return nil, err
		}
		return nativeThumbnailWithSize(ctx, originalPath, nativeThumbStill, maxEdge)
	case storage.ResourceKindVideo:
		if data, err := t.buildEmbeddedArtworkThumbnailWithSize(ctx, originalPath, maxEdge); err == nil {
			return data, nil
		}
		return nativeThumbnailWithSizeFor(ctx, originalPath, nativeThumbVideoFrame, maxEdge, randomFrame)
	case storage.ResourceKindAudio, storage.ResourceKindDocument:
		if data, err := t.buildEmbeddedArtworkThumbnailWithSize(ctx, originalPath, maxEdge); err == nil {
			return data, nil
		}
		return nativeThumbnailWithSize(ctx, originalPath, nativeThumbStill, maxEdge)
	default:
		return nil, ErrUnsupportedThumbnail
	}
}

func (t *ThumbnailStore) downsampleCachedFile(cachedPath string, targetTier int) ([]byte, error) {
	return buildThumbnailWithSize(cachedPath, normalizeThumbnailSize(targetTier))
}

// buildEmbeddedArtworkThumbnailWithSize 在 artworkSem 内完成内嵌封面读取与按尺寸解码。
func (t *ThumbnailStore) buildEmbeddedArtworkThumbnailWithSize(ctx context.Context, originalPath string, maxEdge int) ([]byte, error) {
	select {
	case t.artworkSem <- struct{}{}:
		defer func() { <-t.artworkSem }()
	case <-ctx.Done():
		return nil, ctx.Err()
	case <-t.closeCh:
		return nil, errThumbnailClosed
	}
	raw, err := extractArtworkFile(originalPath)
	if err != nil {
		return nil, err
	}
	return buildThumbnailFromBytesWithSize(raw, maxEdge)
}

func extractArtworkFile(originalPath string) ([]byte, error) {
	file, err := os.Open(originalPath)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil {
		return nil, err
	}
	artwork, ok := formatprobe.ExtractArtwork(file, info.Size())
	if !ok || len(artwork.Data) == 0 {
		return nil, ErrUnsupportedThumbnail
	}
	return artwork.Data, nil
}

func nativeThumbnail(ctx context.Context, originalPath string, mode nativeThumbMode) ([]byte, error) {
	return nativeThumbnailWithSize(ctx, originalPath, mode, defaultThumbnailSize)
}

func nativeThumbnailWithSize(ctx context.Context, originalPath string, mode nativeThumbMode, maxEdge int) ([]byte, error) {
	return nativeThumbnailWithSizeFor(ctx, originalPath, mode, maxEdge, false)
}

func nativeThumbnailWithSizeFor(ctx context.Context, originalPath string, mode nativeThumbMode, maxEdge int, randomFrame bool) ([]byte, error) {
	size := normalizeThumbnailSize(maxEdge)
	var (
		data []byte
		err  error
	)
	if randomFrame && mode == nativeThumbVideoFrame {
		data, err = extractNativeInputFn(ctx, nativethumb.Input{
			FilePath:    originalPath,
			RandomFrame: true,
		}, nativethumb.ModeVideoFrame, size)
	} else {
		data, err = extractNativeThumbnailFn(ctx, originalPath, mode, size)
	}
	if err != nil {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		return nil, ErrUnsupportedThumbnail
	}
	return data, nil
}

// finishCall 终结一次构建：按指针身份摘除 inflight，定格结果并关闭 done 唤醒全部等待者。
func (t *ThumbnailStore) finishCall(key string, call *thumbCall, data []byte, err error) {
	t.mu.Lock()
	if t.inflight[key] == call {
		delete(t.inflight, key)
	}
	call.data = data
	call.err = err
	t.mu.Unlock()
	close(call.done)
}

// enforcePendingCap 约束 pending-thumbnails 目录的文件数与总字节数，超限时按 ModTime 淘汰最旧条目。
func (t *ThumbnailStore) enforcePendingCap() {
	pendingDir := t.pendingDirPath()
	if pendingDir == "" {
		return
	}
	t.pendingCapMu.Lock()
	defer t.pendingCapMu.Unlock()

	entries, err := os.ReadDir(pendingDir)
	if err != nil {
		return
	}
	type item struct {
		name    string
		size    int64
		modTime time.Time
	}
	items := make([]item, 0, len(entries))
	var totalBytes int64
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".jpg") {
			continue
		}
		info, infoErr := entry.Info()
		if infoErr != nil {
			continue
		}
		items = append(items, item{
			name:    entry.Name(),
			size:    info.Size(),
			modTime: info.ModTime(),
		})
		totalBytes += info.Size()
	}

	maxFiles := t.effectivePendingMaxFiles()
	maxBytes := t.effectivePendingMaxBytes()
	if maxFiles <= 0 && maxBytes <= 0 {
		return
	}
	withinLimits := func(files int, bytes int64) bool {
		return (maxFiles <= 0 || files <= maxFiles) && (maxBytes <= 0 || bytes <= maxBytes)
	}
	if withinLimits(len(items), totalBytes) {
		return
	}

	sort.Slice(items, func(i, j int) bool {
		if !items[i].modTime.Equal(items[j].modTime) {
			return items[i].modTime.Before(items[j].modTime)
		}
		return items[i].name < items[j].name
	})

	remaining := len(items)
	for _, it := range items {
		if withinLimits(remaining, totalBytes) {
			break
		}
		if os.Remove(filepath.Join(pendingDir, it.name)) == nil {
			remaining--
			totalBytes -= it.size
		}
	}
}

func cleanDirContents(dir string) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return
	}
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		_ = os.Remove(filepath.Join(dir, entry.Name()))
	}
}

// OpenCachedThumbnail 在原文件不可用时打开该 Source 最近版本的最高档缓存。
func (t *ThumbnailStore) OpenCachedThumbnail(sourceID string) (*ThumbnailAsset, error) {
	return t.OpenCachedThumbnailWithSize(sourceID, defaultThumbnailSize)
}

// OpenCachedThumbnailWithSize 在原文件不可用时打开该 Source 最新版本的最优已落盘档位：
// 匹配优先级：精确命中 == tier -> 最小的高于目标档位 min(t > tier) -> 最大的低于目标档位 max(t < tier)。
// 若索引命中的文件被外部删除返回 os.ErrNotExist，就地剔除该失效条目并继续链式降级。
// 当实际返回档位 != 请求档位时，标记 Fallback: true（下发 Cache-Control: no-store）并使用真实文件 ETag。
func (t *ThumbnailStore) OpenCachedThumbnailWithSize(sourceID string, size int) (*ThumbnailAsset, error) {
	tier := normalizeThumbnailSize(size)
	candidates := t.orderedOfflineCandidates(sourceID, tier)
	if len(candidates) == 0 {
		return nil, os.ErrNotExist
	}
	lastErr := os.ErrNotExist
	for _, entry := range candidates {
		etag := `"` + entry.filename + `"`
		asset, err := t.openFile(filepath.Join(t.dir, entry.filename), etag)
		if errors.Is(err, os.ErrNotExist) {
			t.forgetCachedThumbCAS(sourceID, entry.filename)
			lastErr = err
			continue
		}
		if err != nil {
			return nil, err
		}
		asset.Fallback = entry.tier != tier
		return asset, nil
	}
	return nil, lastErr
}

func (g *cachedThumbGroup) highestEntry() (cachedThumb, bool) {
	var best cachedThumb
	found := false
	for _, entry := range g.tiers {
		if !found || entry.tier > best.tier || (entry.tier == best.tier && entry.filename > best.filename) {
			best = entry
			found = true
		}
	}
	return best, found
}

func preferCachedGroup(candidate, current *cachedThumbGroup) bool {
	if !candidate.modTime.Equal(current.modTime) {
		return candidate.modTime.After(current.modTime)
	}
	candBest, candOK := candidate.highestEntry()
	curBest, curOK := current.highestEntry()
	if candOK != curOK {
		return candOK
	}
	if candBest.tier != curBest.tier {
		return candBest.tier > curBest.tier
	}
	return candBest.filename > curBest.filename
}

// ensureOfflineIndex 在首次离线查询时按目录真实内容一次性建立全量索引：
// 按 (sourceID, baseVersion) 分组保留该版本全部已落盘档位，为每个 sourceID 选取最新 ModTime 的版本组。
func (t *ThumbnailStore) ensureOfflineIndex() {
	t.indexMu.RLock()
	indexed := t.indexed
	t.indexMu.RUnlock()
	if indexed {
		return
	}
	t.indexMu.Lock()
	defer t.indexMu.Unlock()
	if t.indexed {
		return
	}
	entries, err := readDirFn(t.dir)
	if err != nil {
		return
	}
	type versionKey struct {
		sourceID    string
		baseVersion string
	}
	groups := make(map[versionKey]*cachedThumbGroup)
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		sourceID, baseVer, tier, ok := parseThumbFilename(entry.Name())
		if !ok {
			continue
		}
		info, err := entry.Info()
		if err != nil {
			continue
		}
		gk := versionKey{sourceID: sourceID, baseVersion: baseVer}
		g := groups[gk]
		if g == nil {
			g = &cachedThumbGroup{
				baseVersion: baseVer,
				modTime:     info.ModTime(),
				tiers:       make(map[int]cachedThumb),
			}
			groups[gk] = g
		} else if info.ModTime().After(g.modTime) {
			g.modTime = info.ModTime()
		}
		cand := cachedThumb{
			filename:    entry.Name(),
			baseVersion: baseVer,
			tier:        tier,
			modTime:     info.ModTime(),
		}
		if cur, exists := g.tiers[tier]; !exists || cand.modTime.After(cur.modTime) || (cand.modTime.Equal(cur.modTime) && cand.filename > cur.filename) {
			g.tiers[tier] = cand
		}
	}
	latest := make(map[string]*cachedThumbGroup)
	for gk, g := range groups {
		cur, exists := latest[gk.sourceID]
		if !exists || preferCachedGroup(g, cur) {
			latest[gk.sourceID] = g
		}
	}
	t.latestBySource = latest
	t.indexed = true
}

func (t *ThumbnailStore) orderedOfflineCandidates(sourceID string, targetTier int) []cachedThumb {
	t.ensureOfflineIndex()
	t.indexMu.RLock()
	defer t.indexMu.RUnlock()
	g, ok := t.latestBySource[sourceID]
	if !ok || len(g.tiers) == 0 {
		return nil
	}
	var exact []cachedThumb
	var higher []cachedThumb
	var lower []cachedThumb
	for _, entry := range g.tiers {
		switch {
		case entry.tier == targetTier:
			exact = append(exact, entry)
		case entry.tier > targetTier:
			higher = append(higher, entry)
		default:
			lower = append(lower, entry)
		}
	}
	sort.Slice(higher, func(i, j int) bool { return higher[i].tier < higher[j].tier })
	sort.Slice(lower, func(i, j int) bool { return lower[i].tier > lower[j].tier })
	out := make([]cachedThumb, 0, len(g.tiers))
	out = append(out, exact...)
	out = append(out, higher...)
	out = append(out, lower...)
	return out
}

func (t *ThumbnailStore) latestCached(sourceID string) (cachedThumb, bool) {
	t.ensureOfflineIndex()
	t.indexMu.RLock()
	defer t.indexMu.RUnlock()
	g, ok := t.latestBySource[sourceID]
	if !ok {
		return cachedThumb{}, false
	}
	return g.highestEntry()
}

func (t *ThumbnailStore) recordThumbFile(target string) {
	name := filepath.Base(target)
	dot := strings.IndexByte(name, '.')
	if dot <= 0 {
		return
	}
	info, err := os.Stat(target)
	if err != nil {
		return
	}
	t.recordCachedThumb(name[:dot], name, info.ModTime())
}

func (t *ThumbnailStore) recordCachedThumb(sourceID, filename string, modTime time.Time) {
	_, baseVer, tier, okParse := parseThumbFilename(filename)
	if !okParse {
		return
	}
	cand := cachedThumb{
		filename:    filename,
		baseVersion: baseVer,
		tier:        tier,
		modTime:     modTime,
	}
	t.indexMu.RLock()
	indexed := t.indexed
	t.indexMu.RUnlock()
	if !indexed {
		return
	}
	t.indexMu.Lock()
	defer t.indexMu.Unlock()
	if !t.indexed {
		return
	}
	if t.latestBySource == nil {
		t.latestBySource = make(map[string]*cachedThumbGroup)
	}
	cur := t.latestBySource[sourceID]
	if cur != nil && cur.baseVersion == baseVer {
		if existing, exists := cur.tiers[tier]; exists && existing.filename == filename && !modTime.After(existing.modTime) {
			return
		}
		cur.tiers[tier] = cand
		if modTime.After(cur.modTime) {
			cur.modTime = modTime
		}
		return
	}
	nextGroup := &cachedThumbGroup{
		baseVersion: baseVer,
		modTime:     modTime,
		tiers:       map[int]cachedThumb{tier: cand},
	}
	if cur == nil || preferCachedGroup(nextGroup, cur) {
		t.latestBySource[sourceID] = nextGroup
	}
}

func (t *ThumbnailStore) forgetCachedThumbCAS(sourceID, targetName string) {
	t.indexMu.Lock()
	defer t.indexMu.Unlock()
	g, ok := t.latestBySource[sourceID]
	if !ok {
		return
	}
	for tier, entry := range g.tiers {
		if entry.filename == targetName {
			delete(g.tiers, tier)
			break
		}
	}
	if len(g.tiers) == 0 {
		delete(t.latestBySource, sourceID)
	}
}

// validateThumbnailJPEG 严格校验前端回填载荷：
// 1. 字节大小在 (0, 512KB]；
// 2. 先用 jpeg.DecodeConfig 校验合法宽高 <= 4*thumbnailMaxEdge，拦截超大尺寸炸弹；
// 3. 再用 jpeg.Decode 完整解码，拦截截断或伪造头部的损坏载荷。
func validateThumbnailJPEG(data []byte) bool {
	if len(data) == 0 || len(data) > maxThumbnailUploadBytes {
		return false
	}
	config, err := jpeg.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return false
	}
	if config.Width <= 0 || config.Height <= 0 ||
		config.Width > 4*thumbnailMaxEdge || config.Height > 4*thumbnailMaxEdge {
		return false
	}
	if _, err := jpeg.Decode(bytes.NewReader(data)); err != nil {
		return false
	}
	return true
}

// isClosed 报告存储是否已关停；关停后所有写盘入口都必须拒绝。
func (t *ThumbnailStore) isClosed() bool {
	t.ensureInit()
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.closed
}

// Save 接收前端回填的本地文件缩略图（如 PreviewDrawer 机会性捕获）：
// 严格校验为完整合法 JPEG 后按当前原文件版本落盘，并同步登记进离线索引。
func (t *ThumbnailStore) writeFileThumbIfCurrent(sourceID string, startGen uint64, target string, data []byte, flags uint32) (stale bool, writeErr error) {
	t.withSourceLock(sourceID, func() {
		if t.currentURLGen(sourceID) != startGen {
			stale = true
			return
		}
		writeErr = writeAtomically(target, data)
		if writeErr == nil {
			t.recordThumbIndexed(target, flags)
		}
	})
	return stale, writeErr
}

func (t *ThumbnailStore) Save(sourceID string, info os.FileInfo, kind storage.ResourceKind, data []byte) bool {
	if t.isClosed() || !validateThumbnailJPEG(data) {
		return false
	}
	randomFrame := t.videoRandomFrame.Load()
	startGen := t.currentURLGen(sourceID)
	target := t.pathWithTierFor(sourceID, info, kind, defaultThumbnailSize, randomFrame)
	stale, writeErr := t.writeFileThumbIfCurrent(sourceID, startGen, target, data, ThumbFlagUserPost)
	return !stale && writeErr == nil
}

// SaveURL 接收前端回填的远程 URL 缩略图（默认非随机帧键）。
func (t *ThumbnailStore) SaveURL(sourceID string, location string, data []byte) bool {
	return t.SaveURLForKind(sourceID, location, storage.ResourceKind(""), data)
}

// SaveURLForKind 接收前端回填的远程 URL 缩略图：
// 校验合法 JPEG 后按当前模式键（url- 或视频随机帧 url-rnd-）落盘，在锁内尽力清理同 Source 同模式的旧 URL 版本文件
// （删除失败非致命，由启动期 Prune 兜底），并同步更新离线索引。
func (t *ThumbnailStore) SaveURLForKind(sourceID string, location string, kind storage.ResourceKind, data []byte) bool {
	if t.isClosed() || !validateThumbnailJPEG(data) {
		return false
	}
	randomFrame := t.videoRandomFrame.Load()
	isRandomKey := kind == storage.ResourceKindVideo && randomFrame
	locHash := locationHash(location)
	ok := false
	t.withSourceLock(sourceID, func() {
		seq := t.nextURLWriteSeq()
		t.recordLastPostSeq(sourceID, seq)
		t.bumpURLGenLocked(sourceID)
		t.clearRemoteNegCache(locHash)
		if t.cacheIdx != nil {
			_ = t.cacheIdx.ClearRemoteNeg(t.closeCtx, locHash)
		}

		target := t.urlPathWithTierFor(sourceID, location, kind, defaultThumbnailSize, randomFrame)
		if t.cacheIdx != nil {
			t.cacheIdx.RemovePendingDelete(target)
		}
		if _, err := writeAtomicallyWithMtimeBump(target, data); err != nil {
			return
		}

		keepName := filepath.Base(target)
		rndPrefix := sourceID + ".url-rnd-"
		stdPrefix := sourceID + ".url-"
		if entries, err := os.ReadDir(t.dir); err == nil {
			for _, entry := range entries {
				if entry.IsDir() {
					continue
				}
				name := entry.Name()
				if name == keepName || !strings.HasSuffix(name, ".jpg") {
					continue
				}
				if isRandomKey {
					if !strings.HasPrefix(name, rndPrefix) {
						continue
					}
				} else {
					if !strings.HasPrefix(name, stdPrefix) || strings.HasPrefix(name, rndPrefix) {
						continue
					}
				}
				t.removeThumbFileOrEnqueue(filepath.Join(t.dir, name), sourceID, name)
			}
		}

		if t.cacheIdx != nil {
			_ = t.cacheIdx.UpsertURLSourceState(t.closeCtx, sourceID, locHash, urlOriginPost)
		}
		t.recordThumbIndexed(target, ThumbFlagRemote|ThumbFlagUserPost)
		ok = true
	})
	return ok
}

// beginWrite 在锁内确认未关停并登记一次在途写盘，Close 会等待其完成。
func (t *ThumbnailStore) beginWrite() bool {
	t.ensureInit()
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.closed {
		return false
	}
	t.wg.Add(1)
	return true
}

// SaveURLArtwork 把远程音频内嵌封面转码为标准缩略图并落到独立的 art- 键。
// 已存在时不再重复解码；解码与写盘都在 artworkSem 与关闭信号约束下执行。
func (t *ThumbnailStore) SaveURLArtwork(sourceID string, location string, raw []byte) bool {
	if len(raw) == 0 || sourceID == "" || t.dir == "" {
		return false
	}
	startGen := t.currentURLGen(sourceID)
	target := t.urlArtworkPath(sourceID, location)
	if _, err := os.Stat(target); err == nil {
		return true
	}
	if !t.beginWrite() {
		return false
	}
	defer t.wg.Done()
	select {
	case t.artworkSem <- struct{}{}:
		defer func() { <-t.artworkSem }()
	case <-t.closeCh:
		return false
	}
	data, err := buildThumbnailFromBytes(raw)
	if err != nil {
		return false
	}
	ok := false
	t.withSourceLock(sourceID, func() {
		if t.currentURLGen(sourceID) != startGen {
			return
		}
		if t.cacheIdx != nil {
			t.cacheIdx.RemovePendingDelete(target)
		}
		if _, err := writeAtomicallyWithMtimeBump(target, data); err != nil {
			return
		}
		t.recordThumbIndexed(target, ThumbFlagRemote|ThumbFlagArtwork)
		ok = true
	})
	return ok
}

// InvalidateSource 在 sourceID 更换位置/类型或被置空时，持细粒度锁原子推进代数与写序号、
// 清理全部磁盘缩略图文件（Windows 占用入 pendingDeletes）、离线索引与 cacheIdx 归属，
// 防止旧缩略图离线回退或并发在途构建/SWR 刷新回流串图。
func (t *ThumbnailStore) InvalidateSource(sourceID string) {
	if t == nil || sourceID == "" || t.isClosed() {
		return
	}
	t.ensureInit()
	t.withSourceLock(sourceID, func() {
		t.bumpURLGenLocked(sourceID)
		t.recordLastPostSeq(sourceID, t.nextURLWriteSeq())
		if t.dir != "" {
			prefix := sourceID + "."
			if entries, err := os.ReadDir(t.dir); err == nil {
				for _, entry := range entries {
					if entry.IsDir() {
						continue
					}
					name := entry.Name()
					if !strings.HasPrefix(name, prefix) {
						continue
					}
					t.removeThumbFileOrEnqueue(filepath.Join(t.dir, name), sourceID, name)
				}
			}
		}
		t.indexMu.Lock()
		delete(t.latestBySource, sourceID)
		t.indexMu.Unlock()
		if t.cacheIdx != nil {
			_ = t.cacheIdx.DeleteSourceState(t.closeCtx, sourceID)
		}
	})
}

// thumbnailPruneEntry 描述一个 Source 在清理时的身份与当前版本。
type thumbnailPruneEntry struct {
	SourceID      string
	IsRemoteVideo bool
	// Versions 是当前允许保留的缓存键：file 按 kind + mtime + size，URL 同时接受
	// url- 与 art-。nil 表示原文件暂不可 stat（如离线归档盘），保留该 Source 的全部缓存。
	Versions map[string]struct{}
}

// FileSourceLister 列出库内全部 Source（含 file 与 url）；由装配层绑定到具体存储，使 media 不依赖查询句柄。
type FileSourceLister func(ctx context.Context) ([]storage.SourceModel, error)

// Prune 按库内现行 Source 名单清一次过期缩略图，启动时跑一次即可。
func (t *ThumbnailStore) Prune(ctx context.Context, list FileSourceLister) {
	t.ensureInit()
	t.mu.Lock()
	if t.closed {
		t.mu.Unlock()
		return
	}
	t.wg.Add(1)
	t.mu.Unlock()
	defer t.wg.Done()

	t.prune(ctx, list)
}

// StartPrune 在后台跑一次启动期清理，协程纳入 wg 计量，上下文用 closeCtx。
func (t *ThumbnailStore) StartPrune(list FileSourceLister) {
	t.ensureInit()
	t.mu.Lock()
	if t.closed {
		t.mu.Unlock()
		return
	}
	t.wg.Add(1)
	t.mu.Unlock()
	go func() {
		defer t.wg.Done()
		t.prune(t.closeCtx, list)
	}()
}

func (t *ThumbnailStore) prune(ctx context.Context, list FileSourceLister) {
	if ctx.Err() != nil {
		return
	}
	models, err := list(ctx)
	if err != nil {
		log.Printf("interweave: thumbnail prune skipped: %v", err)
		return
	}
	randomFrame := t.videoRandomFrame.Load()
	entries := make([]thumbnailPruneEntry, 0, len(models))
	for _, source := range models {
		if ctx.Err() != nil {
			return
		}
		entry := thumbnailPruneEntry{SourceID: source.ID}
		if source.Type == storage.SourceTypeURL {
			kind := core.ResourceKindForSource(source)
			entry.IsRemoteVideo = kind == storage.ResourceKindVideo
			entry.Versions = map[string]struct{}{
				urlThumbnailVersionFor(source.Location, kind, randomFrame): {},
				urlArtworkVersion(source.Location):                         {},
			}
		} else if info, err := os.Stat(source.Location); core.ClassifyFileStat(err, info) == core.FileServable {
			kind := core.ResourceKindForFile(source.Location)
			entry.Versions = map[string]struct{}{thumbnailVersionFor(info, kind, randomFrame): {}}
		}
		entries = append(entries, entry)
	}
	if t.cacheIdx != nil {
		t.cacheIdx.PruneAgainstSources(ctx, entries, t.withSourceLock, t.forgetCachedThumbCAS)
		return
	}
	t.pruneStale(ctx, entries)
}

func (t *ThumbnailStore) pruneStale(ctx context.Context, entries []thumbnailPruneEntry) {
	byID := make(map[string]thumbnailPruneEntry, len(entries))
	for _, entry := range entries {
		byID[entry.SourceID] = entry
	}
	files, err := readDirFn(t.dir)
	if err != nil {
		return
	}
	for _, file := range files {
		if ctx.Err() != nil {
			return
		}
		name := file.Name()
		if file.IsDir() {
			continue
		}
		sourceID, baseVer, _, ok := parseThumbFilename(name)
		if !ok {
			continue
		}
		if entry, exists := byID[sourceID]; exists {
			if len(entry.Versions) == 0 {
				continue
			}
			if _, keep := entry.Versions[baseVer]; keep {
				continue
			}
		}
		_ = os.Remove(filepath.Join(t.dir, name))
		t.forgetCachedThumbCAS(sourceID, name)
	}
}

func (t *ThumbnailStore) openFile(path string, etag string) (*ThumbnailAsset, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	return &ThumbnailAsset{
		File: f,
		Name: filepath.Base(path),
		ETag: etag,
	}, nil
}

// writeAtomically 先写同目录临时文件再 rename：并发生成同一版本时最后写入者胜出，
// 读侧永远见到完整的 JPEG。
func writeAtomically(target string, data []byte) error {
	return atomicfile.WriteFile(target, data, 0o600)
}

// buildThumbnailFn 是 buildThumbnail 的注入点：单测用它构造慢速/失败的构建来验证
// 去重、取消与关停排空。生产代码不得在运行期改写。
var buildThumbnailFn = buildThumbnail

// readDirFn 是 os.ReadDir 的注入点：单测用它计数目录扫描次数，验证离线索引
// 消除了重复遍历。生产代码不得在运行期改写。
var readDirFn = os.ReadDir

// buildThumbnail 解码原文件并产出默认 320px 缩略图字节。格式不受支持时返回 ErrUnsupportedThumbnail。
func buildThumbnail(originalPath string) ([]byte, error) {
	return buildThumbnailWithSize(originalPath, defaultThumbnailSize)
}

func buildThumbnailWithSize(originalPath string, maxEdge int) ([]byte, error) {
	file, err := os.Open(originalPath)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	return buildThumbnailFromReaderWithSize(file, maxEdge)
}

// buildThumbnailFromBytes 把内嵌封面原始字节解码为默认 320px 缩略图；调用方负责并发闸门。
func buildThumbnailFromBytes(raw []byte) ([]byte, error) {
	return buildThumbnailFromBytesWithSize(raw, defaultThumbnailSize)
}

func buildThumbnailFromBytesWithSize(raw []byte, maxEdge int) ([]byte, error) {
	if len(raw) == 0 {
		return nil, ErrUnsupportedThumbnail
	}
	return buildThumbnailFromReaderWithSize(bytes.NewReader(raw), maxEdge)
}

// buildThumbnailFromReader 是文件与内嵌封面共用的解码、定向、缩放与编码路径（默认 320px）。
func buildThumbnailFromReader(reader io.ReadSeeker) ([]byte, error) {
	return buildThumbnailFromReaderWithSize(reader, defaultThumbnailSize)
}

func buildThumbnailFromReaderWithSize(reader io.ReadSeeker, maxEdge int) ([]byte, error) {
	maxEdge = normalizeThumbnailSize(maxEdge)
	config, format, err := image.DecodeConfig(reader)
	if err != nil {
		if errors.Is(err, image.ErrFormat) {
			return nil, ErrUnsupportedThumbnail
		}
		return nil, err
	}
	if err := checkImagePixels(config); err != nil {
		return nil, err
	}

	orientation := uint16(1)
	if format == "jpeg" {
		if _, err := reader.Seek(0, io.SeekStart); err == nil {
			orientation = formatprobe.JPEGOrientation(reader)
		}
	}
	if _, err := reader.Seek(0, io.SeekStart); err != nil {
		return nil, err
	}
	decoded, _, err := image.Decode(reader)
	if err != nil {
		if errors.Is(err, image.ErrFormat) {
			return nil, ErrUnsupportedThumbnail
		}
		return nil, err
	}

	scaled := fitThumbnailWithSize(decoded, maxEdge)
	if scaled == nil {
		return nil, ErrUnsupportedThumbnail
	}
	var out bytes.Buffer
	if err := jpeg.Encode(&out, applyOrientation(scaled, orientation), &jpeg.Options{Quality: thumbnailJPEGQuality}); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

// checkImagePixels 在 Decode 之前拒绝超大像素图或单边超限图，避免解码期内存尖峰。
func checkImagePixels(config image.Config) error {
	if config.Width <= 0 || config.Height <= 0 {
		return errors.New("thumbnail: empty image")
	}
	if config.Width > maxThumbnailEdge || config.Height > maxThumbnailEdge {
		return ErrUnsupportedThumbnail
	}
	if int64(config.Width)*int64(config.Height) > maxThumbnailPixels {
		return ErrUnsupportedThumbnail
	}
	return nil
}

// fitThumbnail 等比缩到最长边不超过 thumbnailMaxEdge，只缩小不放大。
func fitThumbnail(src image.Image) *image.RGBA {
	return fitThumbnailWithSize(src, defaultThumbnailSize)
}

func fitThumbnailWithSize(src image.Image, maxEdge int) *image.RGBA {
	maxEdge = normalizeThumbnailSize(maxEdge)
	bounds := src.Bounds()
	width, height := bounds.Dx(), bounds.Dy()
	if width <= 0 || height <= 0 {
		return nil
	}
	scale := math.Min(1, float64(maxEdge)/math.Max(float64(width), float64(height)))
	targetW := max(1, int(math.Round(float64(width)*scale)))
	targetH := max(1, int(math.Round(float64(height)*scale)))
	dst := image.NewRGBA(image.Rect(0, 0, targetW, targetH))
	draw.BiLinear.Scale(dst, dst.Bounds(), src, bounds, draw.Over, nil)
	return dst
}

// applyOrientation 按 EXIF 方向变换缩放后的小图。
func applyOrientation(src *image.RGBA, orientation uint16) image.Image {
	if orientation <= 1 || orientation > 8 {
		return src
	}
	bounds := src.Bounds()
	width, height := bounds.Dx(), bounds.Dy()
	outW, outH := width, height
	if orientation >= 5 {
		outW, outH = height, width
	}
	dst := image.NewRGBA(image.Rect(0, 0, outW, outH))
	at := func(x, y int) color.RGBA { return src.RGBAAt(bounds.Min.X+x, bounds.Min.Y+y) }
	for y := 0; y < outH; y++ {
		for x := 0; x < outW; x++ {
			switch orientation {
			case 2:
				dst.SetRGBA(x, y, at(width-1-x, y))
			case 3:
				dst.SetRGBA(x, y, at(width-1-x, height-1-y))
			case 4:
				dst.SetRGBA(x, y, at(x, height-1-y))
			case 5:
				dst.SetRGBA(x, y, at(y, x))
			case 6:
				dst.SetRGBA(x, y, at(y, height-1-x))
			case 7:
				dst.SetRGBA(x, y, at(width-1-y, height-1-x))
			case 8:
				dst.SetRGBA(x, y, at(width-1-y, x))
			}
		}
	}
	return dst
}
