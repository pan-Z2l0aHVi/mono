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
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"sync"
	"time"

	_ "golang.org/x/image/bmp" // 注册 bmp 解码器
	"golang.org/x/image/draw"
	_ "golang.org/x/image/tiff" // 注册 tiff 解码器
	_ "golang.org/x/image/webp" // 注册 webp 解码器

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/atomicfile"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/formatprobe"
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

	// 离线索引，由 indexMu 保护。indexed 为 false 时 latestBySource 只是零散登记，
	// 不可作为查询依据；ensureOfflineIndex 建立后才是权威。
	indexMu        sync.RWMutex
	latestBySource map[string]cachedThumb
	indexed        bool
}

// cachedThumb 是离线索引里一个 Source 当前最新的缓存条目：文件名与该缓存文件
// 自己的真实 ModTime（不是变长 hex 版本串的字典序——那不等于写入先后）。
type cachedThumb struct {
	filename string
	modTime  time.Time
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
		t.buildSem = make(chan struct{}, buildConcurrency())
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
	t.mu.Unlock()

	t.closeCancel()

	budget := t.effectiveCloseDrainTimeout()
	deadline := time.Now().Add(budget)

	done := make(chan struct{})
	go func() {
		t.wg.Wait()
		close(done)
	}()

	timer := time.NewTimer(budget)
	select {
	case <-done:
		timer.Stop()
	case <-timer.C:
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

// thumbnailVersion 由资源类型、原文件修改时间与字节数派生缩略图版本。
// 图片保持原始键；视频/音频/文档使用 v2 盐，使新管线覆盖存量抽帧与旧缓存。
func thumbnailVersion(info os.FileInfo, kind storage.ResourceKind) string {
	base := fmt.Sprintf("%x-%x", info.ModTime().UnixNano(), info.Size())
	if kind == storage.ResourceKindImage {
		return base
	}
	return "v2-" + base
}

// urlThumbnailVersion 由远程 URL 完整位置派生 16 位十六进制指纹版本。
func urlThumbnailVersion(location string) string {
	return "url-" + locationHash(location)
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
// 非图片类型带类型盐，防止 pending 的旧管线结果被复用。
func fileFingerprintKey(originalPath string, info os.FileInfo, kind storage.ResourceKind) string {
	norm := filepath.Clean(originalPath)
	if runtime.GOOS == "windows" {
		norm = strings.ToLower(norm)
	}
	raw := fmt.Sprintf("%s\x00%d\x00%d", norm, info.ModTime().UnixNano(), info.Size())
	if kind != storage.ResourceKindImage {
		raw = "v2\x00" + string(kind) + "\x00" + raw
	}
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

func (t *ThumbnailStore) path(sourceID string, info os.FileInfo, kind storage.ResourceKind) string {
	return filepath.Join(t.dir, sourceID+"."+thumbnailVersion(info, kind)+".jpg")
}

func (t *ThumbnailStore) urlPath(sourceID string, location string) string {
	return filepath.Join(t.dir, sourceID+"."+urlThumbnailVersion(location)+".jpg")
}

func (t *ThumbnailStore) urlArtworkPath(sourceID string, location string) string {
	return filepath.Join(t.dir, sourceID+"."+urlArtworkVersion(location)+".jpg")
}

func (t *ThumbnailStore) pendingPath(fingerprint string) string {
	return filepath.Join(t.pendingDirPath(), fingerprint+".jpg")
}

// ThumbnailAsset 是已打开的缩略图只读文件句柄及强校验 ETag，由调用方负责 Close。
type ThumbnailAsset struct {
	File *os.File
	Name string
	ETag string
}

// Close 关闭底层文件句柄（nil 安全）。
func (a *ThumbnailAsset) Close() error {
	if a == nil || a.File == nil {
		return nil
	}
	return a.File.Close()
}

// OpenFileThumbnail 仅打开已落盘的正式缩略图缓存，绝不触发构建或原生抽帧。
func (t *ThumbnailStore) OpenFileThumbnail(sourceID string, info os.FileInfo, kind storage.ResourceKind) (*ThumbnailAsset, error) {
	target := t.path(sourceID, info, kind)
	etag := `"` + thumbnailVersion(info, kind) + `"`
	return t.openFile(target, etag)
}

// OpenURLThumbnail 严格按当前 URL 指纹版本打开已回填缓存；未命中直接返回 os.ErrNotExist，
// 不回退到 latestBySource，避免 ReplaceSource 后错显旧 URL 的缩略图。
func (t *ThumbnailStore) OpenURLThumbnail(sourceID string, location string) (*ThumbnailAsset, error) {
	if asset, err := t.openFile(t.urlArtworkPath(sourceID, location), `"`+urlArtworkVersion(location)+`"`); err == nil {
		return asset, nil
	}
	target := t.urlPath(sourceID, location)
	etag := `"` + urlThumbnailVersion(location) + `"`
	return t.openFile(target, etag)
}

// HasURLArtwork 检查远程音频内嵌封面是否已落盘。
func (t *ThumbnailStore) HasURLArtwork(sourceID string, location string) bool {
	if t.dir == "" || sourceID == "" || location == "" {
		return false
	}
	_, err := os.Stat(t.urlArtworkPath(sourceID, location))
	return err == nil
}

// OpenPendingThumbnail 仅打开已落盘的待添加文件临时缓存，绝不触发构建。
func (t *ThumbnailStore) OpenPendingThumbnail(originalPath string, info os.FileInfo) (*ThumbnailAsset, error) {
	kind := core.ResourceKindForFile(originalPath)
	fingerprint := fileFingerprintKey(originalPath, info, kind)
	target := t.pendingPath(fingerprint)
	etag := `"` + thumbnailVersion(info, kind) + `"`
	return t.openFile(target, etag)
}

// GetOrBuildPendingThumbnail 为待添加文件获取或构建缩略图：命中 pending 缓存直接打开，未命中则走
// 统一文件指纹 singleflight 构建并落盘到 pending-thumbnails/（受文件数与字节上限约束）。
func (t *ThumbnailStore) GetOrBuildPendingThumbnail(ctx context.Context, originalPath string, info os.FileInfo) (*ThumbnailAsset, error) {
	kind := core.ResourceKindForFile(originalPath)
	fingerprint := fileFingerprintKey(originalPath, info, kind)
	pendingTarget := t.pendingPath(fingerprint)
	etag := `"` + thumbnailVersion(info, kind) + `"`

	asset, err := t.openFile(pendingTarget, etag)
	if err == nil {
		return asset, nil
	}
	if !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}

	if t.isNegativeCached(fingerprint) {
		return nil, ErrUnsupportedThumbnail
	}

	data, err := t.awaitBuild(ctx, fingerprint, originalPath)
	if err != nil {
		return nil, err
	}

	if pendingDir := t.pendingDirPath(); pendingDir != "" {
		if mkErr := os.MkdirAll(pendingDir, 0o755); mkErr != nil {
			return nil, mkErr
		}
		if writeErr := writeAtomically(pendingTarget, data); writeErr != nil {
			return nil, writeErr
		}
		t.enforcePendingCap()
	}

	return t.openFile(pendingTarget, etag)
}

// GetOrBuildThumbnail 处理一次正式缩略图获取或构建：
//  1. 命中正式缓存直接打开；
//  2. 未命中时若同文件指纹已存在 pending 缓存，通过硬链/原子拷贝无锁转交到正式目录；
//  3. 仍未命中则按文件指纹 singleflight 去重并发构建并落盘。
func (t *ThumbnailStore) GetOrBuildThumbnail(ctx context.Context, sourceID string, originalPath string, info os.FileInfo, kind storage.ResourceKind) (*ThumbnailAsset, error) {
	target := t.path(sourceID, info, kind)
	etag := `"` + thumbnailVersion(info, kind) + `"`
	asset, err := t.openFile(target, etag)
	if err == nil {
		t.recordThumbFile(target)
		return asset, nil
	}
	if !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}

	fingerprint := fileFingerprintKey(originalPath, info, kind)
	if pendingDir := t.pendingDirPath(); pendingDir != "" {
		pendingTarget := t.pendingPath(fingerprint)
		if handoffErr := handoffPendingToFormal(pendingTarget, target); handoffErr == nil {
			if handedAsset, openErr := t.openFile(target, etag); openErr == nil {
				t.recordThumbFile(target)
				return handedAsset, nil
			}
		}
	}

	if t.isNegativeCached(fingerprint) {
		return nil, ErrUnsupportedThumbnail
	}

	data, err := t.awaitBuild(ctx, fingerprint, originalPath)
	if err != nil {
		return nil, err
	}
	if err := writeAtomically(target, data); err != nil {
		return nil, err
	}
	t.recordThumbFile(target)
	return t.openFile(target, etag)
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

// awaitBuild 以引用计数 singleflight 等待（或发起）一次同文件指纹构建。
func (t *ThumbnailStore) awaitBuild(ctx context.Context, key, originalPath string) ([]byte, error) {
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
		// 超时预算在 runBuild 拿到并发槽位后再计时，避免大量缩略图排队等待槽位时提前超时。
		buildCtx, cancel := context.WithCancel(t.closeCtx)
		call = &thumbCall{done: make(chan struct{}), cancel: cancel, waiters: 1}
		t.inflight[key] = call
		// wg.Add 必须在锁内且确认未关闭后执行，杜绝与 Close 的 wg.Wait 并发 Add。
		t.wg.Add(1)
		go t.runBuild(buildCtx, call, key, originalPath)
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

// runBuild 是去重后的唯一构建协程：按视频/图片分派到独立并发信号量，执行解码或原生抽帧，
// 仅对稳定不可提取的 ErrUnsupportedThumbnail 写入短负缓存。
func (t *ThumbnailStore) runBuild(buildCtx context.Context, call *thumbCall, key, originalPath string) {
	defer t.wg.Done()
	defer call.cancel()

	kind := core.ResourceKindForFile(originalPath)
	sem := t.buildSem
	if kind == storage.ResourceKindVideo {
		sem = t.videoSem
	}

	select {
	case sem <- struct{}{}:
		defer func() { <-sem }()
	case <-buildCtx.Done():
		t.finishCall(key, call, nil, buildCtx.Err())
		return
	case <-t.closeCh:
		t.finishCall(key, call, nil, errThumbnailClosed)
		return
	}

	taskCtx, taskCancel := context.WithTimeout(buildCtx, t.effectiveTaskTimeout())
	defer taskCancel()

	thumb, err := t.buildFileThumbnail(taskCtx, originalPath, kind)
	if err == nil && taskCtx.Err() != nil {
		t.finishCall(key, call, nil, taskCtx.Err())
		return
	}
	if errors.Is(err, ErrUnsupportedThumbnail) && taskCtx.Err() == nil {
		t.recordNegativeCache(key)
	}
	t.finishCall(key, call, thumb, err)
}

// buildFileThumbnail 按 kind 选择降级链：图片走 Go 解码，视频/音频/文档先取内嵌封面，
// 再回退平台原生缩略图（视频使用抽帧模式）。不在 ThumbnailAllowed 白名单内的类型直接拒绝。
func (t *ThumbnailStore) buildFileThumbnail(ctx context.Context, originalPath string, kind storage.ResourceKind) ([]byte, error) {
	if !core.ThumbnailAllowed(kind, originalPath) {
		return nil, ErrUnsupportedThumbnail
	}
	switch kind {
	case storage.ResourceKindImage:
		data, err := buildThumbnailFn(originalPath)
		if err == nil {
			return data, nil
		}
		if !errors.Is(err, ErrUnsupportedThumbnail) {
			return nil, err
		}
		return nativeThumbnail(ctx, originalPath, nativeThumbStill)
	case storage.ResourceKindVideo:
		if data, err := t.buildEmbeddedArtworkThumbnail(ctx, originalPath); err == nil {
			return data, nil
		}
		return nativeThumbnail(ctx, originalPath, nativeThumbVideoFrame)
	case storage.ResourceKindAudio, storage.ResourceKindDocument:
		if data, err := t.buildEmbeddedArtworkThumbnail(ctx, originalPath); err == nil {
			return data, nil
		}
		return nativeThumbnail(ctx, originalPath, nativeThumbStill)
	default:
		return nil, ErrUnsupportedThumbnail
	}
}

// buildEmbeddedArtworkThumbnail 在 artworkSem 内完成内嵌封面读取与解码，避免并发解码造成内存尖峰。
func (t *ThumbnailStore) buildEmbeddedArtworkThumbnail(ctx context.Context, originalPath string) ([]byte, error) {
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
	return buildThumbnailFromBytes(raw)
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
	data, err := extractNativeThumbnailFn(ctx, originalPath, mode, thumbnailMaxEdge)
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

// OpenCachedThumbnail 在原文件不可用时打开该 Source 最近写入的缓存，不访问原文件。
// 查询走离线索引：首次调用按目录真实内容一次性建索引，此后命中 O(1)、未命中直接
// os.ErrNotExist——非图片 Source 的负查询不再每次重扫目录。索引指向的文件被外部
// 清理时按 CAS 自愈移除条目，不覆盖并发登记的更新文件。
func (t *ThumbnailStore) OpenCachedThumbnail(sourceID string) (*ThumbnailAsset, error) {
	entry, ok := t.latestCached(sourceID)
	if !ok {
		return nil, os.ErrNotExist
	}
	asset, err := t.openFile(filepath.Join(t.dir, entry.filename), `"`+entry.filename+`"`)
	if errors.Is(err, os.ErrNotExist) {
		t.forgetCachedThumbCAS(sourceID, entry.filename)
	}
	return asset, err
}

// ensureOfflineIndex 在首次离线查询时按目录真实内容一次性建立全量索引。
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
	latest := make(map[string]cachedThumb)
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".jpg") {
			continue
		}
		stem := strings.TrimSuffix(entry.Name(), ".jpg")
		dot := strings.IndexByte(stem, '.')
		if dot <= 0 {
			continue
		}
		info, err := entry.Info()
		if err != nil {
			continue
		}
		sourceID := stem[:dot]
		current, ok := latest[sourceID]
		if !ok || info.ModTime().After(current.modTime) ||
			(info.ModTime().Equal(current.modTime) && entry.Name() > current.filename) {
			latest[sourceID] = cachedThumb{filename: entry.Name(), modTime: info.ModTime()}
		}
	}
	t.latestBySource = latest
	t.indexed = true
}

func (t *ThumbnailStore) latestCached(sourceID string) (cachedThumb, bool) {
	t.ensureOfflineIndex()
	t.indexMu.RLock()
	defer t.indexMu.RUnlock()
	entry, ok := t.latestBySource[sourceID]
	return entry, ok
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
	t.indexMu.RLock()
	indexed := t.indexed
	current, ok := t.latestBySource[sourceID]
	t.indexMu.RUnlock()
	if !indexed {
		return
	}
	if ok && current.filename == filename {
		return
	}
	t.indexMu.Lock()
	defer t.indexMu.Unlock()
	current, ok = t.latestBySource[sourceID]
	if ok && current.filename == filename {
		return
	}
	if !ok || modTime.After(current.modTime) {
		t.latestBySource[sourceID] = cachedThumb{filename: filename, modTime: modTime}
	}
}

func (t *ThumbnailStore) forgetCachedThumbCAS(sourceID, targetName string) {
	t.indexMu.Lock()
	defer t.indexMu.Unlock()
	if entry, ok := t.latestBySource[sourceID]; ok && entry.filename == targetName {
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
func (t *ThumbnailStore) Save(sourceID string, info os.FileInfo, kind storage.ResourceKind, data []byte) bool {
	if t.isClosed() || !validateThumbnailJPEG(data) {
		return false
	}
	target := t.path(sourceID, info, kind)
	if writeAtomically(target, data) != nil {
		return false
	}
	t.recordThumbFile(target)
	return true
}

// SaveURL 接收前端回填的远程 URL 缩略图：
// 校验合法 JPEG 后按 <sourceID>.url-<hash16>.jpg 落盘，在锁内尽力清理同 Source 的旧 URL 版本文件
// （删除失败非致命，由启动期 Prune 兜底），并同步更新离线索引。
func (t *ThumbnailStore) SaveURL(sourceID string, location string, data []byte) bool {
	if t.isClosed() || !validateThumbnailJPEG(data) {
		return false
	}
	t.urlSaveMu.Lock()
	defer t.urlSaveMu.Unlock()

	target := t.urlPath(sourceID, location)
	if writeAtomically(target, data) != nil {
		return false
	}

	keepName := filepath.Base(target)
	prefix := sourceID + ".url-"
	if entries, err := os.ReadDir(t.dir); err == nil {
		for _, entry := range entries {
			if entry.IsDir() {
				continue
			}
			name := entry.Name()
			if name == keepName || !strings.HasPrefix(name, prefix) || !strings.HasSuffix(name, ".jpg") {
				continue
			}
			if os.Remove(filepath.Join(t.dir, name)) == nil {
				t.forgetCachedThumbCAS(sourceID, name)
			}
		}
	}

	t.recordThumbFile(target)
	return true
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
	if writeAtomically(target, data) != nil {
		return false
	}
	t.recordThumbFile(target)
	return true
}

// thumbnailPruneEntry 描述一个 Source 在清理时的身份与当前版本。
type thumbnailPruneEntry struct {
	SourceID string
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
	entries := make([]thumbnailPruneEntry, 0, len(models))
	for _, source := range models {
		if ctx.Err() != nil {
			return
		}
		entry := thumbnailPruneEntry{SourceID: source.ID}
		if source.Type == storage.SourceTypeURL {
			entry.Versions = map[string]struct{}{
				urlThumbnailVersion(source.Location): {},
				urlArtworkVersion(source.Location):   {},
			}
		} else if info, err := os.Stat(source.Location); core.ClassifyFileStat(err, info) == core.FileServable {
			kind := core.ResourceKindForFile(source.Location)
			entry.Versions = map[string]struct{}{thumbnailVersion(info, kind): {}}
		}
		entries = append(entries, entry)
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
		if file.IsDir() || !strings.HasSuffix(name, ".jpg") {
			continue
		}
		stem := strings.TrimSuffix(name, ".jpg")
		dot := strings.IndexByte(stem, '.')
		if dot <= 0 {
			continue
		}
		if entry, ok := byID[stem[:dot]]; ok {
			if len(entry.Versions) == 0 {
				continue
			}
			if _, keep := entry.Versions[stem[dot+1:]]; keep {
				continue
			}
		}
		_ = os.Remove(filepath.Join(t.dir, name))
		t.forgetCachedThumbCAS(stem[:dot], name)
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

// buildThumbnail 解码原文件并产出缩略图字节。格式不受支持时返回 ErrUnsupportedThumbnail。
func buildThumbnail(originalPath string) ([]byte, error) {
	file, err := os.Open(originalPath)
	if err != nil {
		return nil, err
	}
	defer file.Close()

	config, format, err := image.DecodeConfig(file)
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
		if _, err := file.Seek(0, io.SeekStart); err == nil {
			orientation = formatprobe.JPEGOrientation(file)
		}
	}
	if _, err := file.Seek(0, io.SeekStart); err != nil {
		return nil, err
	}
	decoded, _, err := image.Decode(file)
	if err != nil {
		if errors.Is(err, image.ErrFormat) {
			return nil, ErrUnsupportedThumbnail
		}
		return nil, err
	}

	scaled := fitThumbnail(decoded)
	if scaled == nil {
		return nil, errors.New("thumbnail: empty image")
	}
	var out bytes.Buffer
	if err := jpeg.Encode(&out, applyOrientation(scaled, orientation), &jpeg.Options{Quality: thumbnailJPEGQuality}); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

// buildThumbnailFromBytes 把内嵌封面原始字节解码为标准缩略图；调用方负责并发闸门。
func buildThumbnailFromBytes(raw []byte) ([]byte, error) {
	if len(raw) == 0 {
		return nil, ErrUnsupportedThumbnail
	}
	reader := bytes.NewReader(raw)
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

	scaled := fitThumbnail(decoded)
	if scaled == nil {
		return nil, ErrUnsupportedThumbnail
	}
	var out bytes.Buffer
	if err := jpeg.Encode(&out, applyOrientation(scaled, orientation), &jpeg.Options{Quality: thumbnailJPEGQuality}); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

// checkImagePixels 在 Decode 之前拒绝超大像素图，避免解码期内存尖峰。
func checkImagePixels(config image.Config) error {
	if config.Width <= 0 || config.Height <= 0 {
		return errors.New("thumbnail: empty image")
	}
	if int64(config.Width)*int64(config.Height) > maxThumbnailPixels {
		return ErrUnsupportedThumbnail
	}
	return nil
}

// fitThumbnail 等比缩到最长边不超过 thumbnailMaxEdge，只缩小不放大。
func fitThumbnail(src image.Image) *image.RGBA {
	bounds := src.Bounds()
	width, height := bounds.Dx(), bounds.Dy()
	if width <= 0 || height <= 0 {
		return nil
	}
	scale := math.Min(1, float64(thumbnailMaxEdge)/math.Max(float64(width), float64(height)))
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
