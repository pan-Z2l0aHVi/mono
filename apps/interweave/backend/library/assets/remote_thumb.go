// cspell:ignore sess
package assets

import (
	"bytes"
	"context"
	"errors"
	"io"
	"log"
	"mime"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/assets/nativethumb"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

const (
	maxRemoteImageBytes          = 20 << 20 // 20 MiB
	maxRemotePDFBytes            = 16 << 20 // 16 MiB
	maxRemoteInflightBufferBytes = 96 << 20 // 远程图片与 PDF 共享在途字节缓冲总上限
	remoteFetchConcurrency       = 4
	remoteVideoConcurrency       = 3
	remoteDocConcurrency         = 2
	remoteFetchTimeout           = 8 * time.Second
	remoteVideoTimeout           = 20 * time.Second
	noRemoteMasterQueueTimeout   = time.Duration(0)
	remoteDocTimeout             = 10 * time.Second
	remoteMasterTier             = 1280
	remoteNegCacheTTL            = 5 * time.Minute
	remoteNegCacheMaxEntries     = 2048
)

// RemoteStreamResult 描述远端图片流及基础响应头元信息。
type RemoteStreamResult struct {
	Body          io.ReadCloser
	ContentType   string
	ContentLength int64
	StatusCode    int
	ETag          string
	LastModified  string
	CacheControl  string
}

// RemoteStreamFetcher 抽象远端媒体流抓取能力（由装配层注入 remote.Fetcher）。
type RemoteStreamFetcher interface {
	GetStreamWithMeta(ctx context.Context, targetURL string) (RemoteStreamResult, error)
}

// RemoteAudioArtworkFetcher 是可选接口：按需提取远程音频的内嵌封面字节。
type RemoteAudioArtworkFetcher interface {
	FetchAudioArtwork(ctx context.Context, targetURL string) ([]byte, error)
}

// RemoteWebFaviconFetcher 是可选接口：按需发现并抓取网页的光栅 favicon 字节。
type RemoteWebFaviconFetcher interface {
	FetchWebFavicon(ctx context.Context, pageURL string) ([]byte, string, error)
}

type remoteFetchMeta struct {
	etag         string
	lastModified string
	cacheControl string
}

type remoteFetchCall struct {
	done          chan struct{}
	cancel        context.CancelFunc
	waiters       int
	finished      bool
	data          []byte
	meta          remoteFetchMeta
	acquiredBytes int64
	err           error
}

type remoteNegEntry struct {
	expiry time.Time
}

// errRemoteDeterministic 表示远端资源存在确定性失败（超限、非图像、404/410 等），可写入短 TTL 负缓存。
var (
	errRemoteDeterministic     = errors.New("thumbnail: deterministic remote fetch failure")
	errRemoteBufferFull        = errors.New("thumbnail: remote inflight buffer limit reached")
	errRemoteMasterAllCanceled = errors.New("thumbnail: all remote master waiters canceled")
)

type remoteMasterCall struct {
	done        chan struct{}
	cancel      context.CancelFunc
	waiters     int
	allCanceled bool
	masterData  []byte
	err         error
}

// SetRemoteRangeProxy 注入受控 Loopback Range 代理（应在装配阶段调用，由 ThumbnailStore.Close 统一关闭）。
func (t *ThumbnailStore) SetRemoteRangeProxy(proxy *RemoteRangeProxy) {
	t.ensureInit()
	t.mu.Lock()
	defer t.mu.Unlock()
	t.rangeProxy = proxy
}

func (t *ThumbnailStore) getRemoteRangeProxy() *RemoteRangeProxy {
	t.ensureInit()
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.rangeProxy
}

// SetRemoteFetcher 注入远程图片流抓取器（非运行期动态切换，应在装配阶段调用）。
func (t *ThumbnailStore) SetRemoteFetcher(fetcher RemoteStreamFetcher) {
	t.ensureInit()
	t.mu.Lock()
	defer t.mu.Unlock()
	t.remoteFetcher = fetcher
}

func (t *ThumbnailStore) getRemoteFetcher() RemoteStreamFetcher {
	t.ensureInit()
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.remoteFetcher
}

// SetURLUnavailableCallback 注入远程缩略图遇到确定性 404/410 时的异步失效上报回调（应在装配阶段调用）。
func (t *ThumbnailStore) SetURLUnavailableCallback(fn func(sourceID string, location string, observedAt int64)) {
	t.ensureInit()
	t.mu.Lock()
	defer t.mu.Unlock()
	t.onURLUnavailable = fn
}

func (t *ThumbnailStore) reportURLUnavailableIfGenMatches(sourceID string, expectedGen uint64, location string) {
	if sourceID == "" || strings.HasPrefix(sourceID, "pending-url-") || location == "" {
		return
	}
	if t.currentURLGen(sourceID) != expectedGen {
		return
	}
	t.mu.Lock()
	cb := t.onURLUnavailable
	t.mu.Unlock()
	if cb == nil {
		return
	}
	cb(sourceID, location, time.Now().UnixMilli())
}

func isHTTPNotFoundOrGone(err error) bool {
	if err == nil {
		return false
	}
	var statusErr interface{ HTTPStatus() int }
	if errors.As(err, &statusErr) {
		code := statusErr.HTTPStatus()
		return code == http.StatusNotFound || code == http.StatusGone
	}
	return false
}

func (t *ThumbnailStore) currentURLGen(sourceID string) uint64 {
	t.ensureInit()
	t.urlGenMu.Lock()
	defer t.urlGenMu.Unlock()
	return t.urlGen[sourceID]
}

func (t *ThumbnailStore) bumpURLGenLocked(sourceID string) uint64 {
	t.ensureInit()
	t.urlGenMu.Lock()
	defer t.urlGenMu.Unlock()
	if t.urlGen == nil {
		t.urlGen = make(map[string]uint64)
	}
	t.urlGen[sourceID]++
	return t.urlGen[sourceID]
}

func (t *ThumbnailStore) isRemoteNegCached(locHash string) bool {
	t.ensureInit()
	t.mu.Lock()
	entry, ok := t.remoteNegCache[locHash]
	if ok {
		if time.Now().After(entry.expiry) {
			delete(t.remoteNegCache, locHash)
		} else {
			t.mu.Unlock()
			return true
		}
	}
	t.mu.Unlock()

	if t.cacheIdx != nil {
		if state, exists := t.cacheIdx.GetURLRemoteState(locHash); exists && state.NegUntil > 0 {
			if t.cacheIdx.nowFn().UnixMilli() < state.NegUntil {
				return true
			}
		}
	}
	return false
}

func (t *ThumbnailStore) recordRemoteNegCache(locHash string) {
	t.ensureInit()
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.closed {
		return
	}
	if t.remoteNegCache == nil {
		t.remoteNegCache = make(map[string]remoteNegEntry)
	}
	now := time.Now()
	if len(t.remoteNegCache) >= remoteNegCacheMaxEntries {
		for k, v := range t.remoteNegCache {
			if now.After(v.expiry) {
				delete(t.remoteNegCache, k)
			}
		}
		for k := range t.remoteNegCache {
			if len(t.remoteNegCache) < remoteNegCacheMaxEntries {
				break
			}
			delete(t.remoteNegCache, k)
		}
	}
	t.remoteNegCache[locHash] = remoteNegEntry{expiry: now.Add(remoteNegCacheTTL)}
}

// recordRemoteNegForError 按错误类型分级写入负缓存：
// 确定性错误（404/410/非图/不支持格式/超限）同时写入内存与跨重启 cache.db（默认 1h）；
// 401/403/429/5xx 等瞬时或鉴权错误仅写入纯内存短负缓存（5min），不落库。
func (t *ThumbnailStore) recordRemoteNegForError(locHash string, err error) {
	t.recordRemoteNegCache(locHash)
	if t.cacheIdx != nil {
		if persist, reason := isPersistentRemoteFailure(err); persist {
			until := t.cacheIdx.nowFn().Add(defaultPersistentNegTTL)
			_ = t.cacheIdx.RecordRemoteNeg(t.closeCtx, locHash, until, reason)
		}
	}
}

func (t *ThumbnailStore) clearRemoteNegCache(locHash string) {
	t.ensureInit()
	t.mu.Lock()
	defer t.mu.Unlock()
	delete(t.remoteNegCache, locHash)
}

// OpenURLThumbnailWithSize 严格按目标档位打开已落盘的 URL 缩略图（默认非随机帧键），绝不触发远程抓取。
func (t *ThumbnailStore) OpenURLThumbnailWithSize(sourceID string, location string, size int) (*ThumbnailAsset, error) {
	return t.openURLThumbnailFor(sourceID, location, storage.ResourceKind(""), size, false)
}

// OpenURLThumbnailForKindWithSize 严格按资源类型与当前随机帧模式打开已落盘的 URL 缩略图（供 HEAD 使用），绝不触发远程抓取。
func (t *ThumbnailStore) OpenURLThumbnailForKindWithSize(sourceID string, location string, kind storage.ResourceKind, size int) (*ThumbnailAsset, error) {
	return t.openURLThumbnailFor(sourceID, location, kind, size, t.videoRandomFrame.Load())
}

// OpenCachedURLThumbnailForKindWithSize 仅从本地磁盘读取已落盘的 URL 缩略图（精确档位优先，否则降序回退最高档位并标记 Fallback），
// 绝不触发远程抓取；供 !source.Available 离线只读分支复用，与本地文件 OpenCachedThumbnailWithSize 语义对称。
func (t *ThumbnailStore) OpenCachedURLThumbnailForKindWithSize(sourceID string, location string, kind storage.ResourceKind, size int) (*ThumbnailAsset, error) {
	tier := normalizeThumbnailSize(size)
	randomFrame := t.videoRandomFrame.Load()
	if asset, err := t.openURLThumbnailFor(sourceID, location, kind, tier, randomFrame); err == nil {
		if t.cacheIdx != nil {
			t.cacheIdx.TouchAccess(asset.Name)
		}
		return asset, nil
	}
	if fallbackPath, isArt, actualTier, ok := t.findHighestURLCacheFor(sourceID, location, kind, 0, false, randomFrame); ok {
		baseVer := urlThumbnailVersionFor(location, kind, randomFrame)
		if isArt {
			baseVer = urlArtworkVersion(location)
		}
		if asset, err := t.openURLFile(fallbackPath, baseVer, actualTier); err == nil {
			if t.cacheIdx != nil {
				t.cacheIdx.TouchAccess(asset.Name)
			}
			asset.Fallback = actualTier != tier
			return asset, nil
		}
	}
	return nil, os.ErrNotExist
}

func (t *ThumbnailStore) openURLThumbnailFor(sourceID string, location string, kind storage.ResourceKind, size int, randomFrame bool) (*ThumbnailAsset, error) {
	tier := normalizeThumbnailSize(size)
	if asset, err := t.openURLFile(t.urlArtworkPathWithTier(sourceID, location, tier), urlArtworkVersion(location), tier); err == nil {
		return asset, nil
	}
	target := t.urlPathWithTierFor(sourceID, location, kind, tier, randomFrame)
	return t.openURLFile(target, urlThumbnailVersionFor(location, kind, randomFrame), tier)
}

// GetOrBuildURLThumbnail 处理远程 URL Source 的动态压缩图读取：
// 1. 命中目标档位缓存直接返回；
// 2. 降序命中同 locationHash 更高档位缓存时本地下采样落盘；
// 3. 图片类型且装配了 remoteFetcher 时走两阶段抓取 + buildSem 解码缩放落盘；
// 4. 抓取失败或非图片类型时，降序回退已有最高档位缓存（标记 Fallback: true）。
func (t *ThumbnailStore) GetOrBuildURLThumbnail(ctx context.Context, sourceID string, location string, kind storage.ResourceKind, size int) (*ThumbnailAsset, error) {
	tier := normalizeThumbnailSize(size)
	randomFrame := t.videoRandomFrame.Load()

	// 1. 目标档位精确命中
	if asset, err := t.openURLThumbnailFor(sourceID, location, kind, tier, randomFrame); err == nil {
		if t.cacheIdx != nil {
			t.cacheIdx.TouchAccess(asset.Name)
		}
		if kind == storage.ResourceKindImage && !isURLArtworkFilename(asset.Name) {
			t.maybeScheduleImageSWR(sourceID, location, tier)
		}
		return asset, nil
	}

	locHash := locationHash(location)

	// 2. 降序查找更高档位（art- 优先，其次当前模式 url- / url-rnd-），本地下采样避免重复拉网
	if higherPath, isArt, _, ok := t.findHighestURLCacheFor(sourceID, location, kind, tier+1, true, randomFrame); ok {
		gen := t.currentURLGen(sourceID)
		baseVer := urlThumbnailVersionFor(location, kind, randomFrame)
		flags := ThumbFlagRemote
		if isArt {
			baseVer = urlArtworkVersion(location)
			flags |= ThumbFlagArtwork
		} else if t.cacheIdx != nil {
			if origin, hasOrigin := t.cacheIdx.GetURLSourceOrigin(sourceID, locHash); hasOrigin && origin == urlOriginPost {
				flags |= ThumbFlagUserPost
			}
		}
		target := t.urlPathWithTierFor(sourceID, location, kind, tier, randomFrame)
		if isArt {
			target = t.urlArtworkPathWithTier(sourceID, location, tier)
		}
		sfKey := "url-down|" + sourceID + "|" + baseVer + "|s" + strconv.Itoa(tier)
		data, err := t.awaitFuncBuild(ctx, sfKey, func() ([]byte, error) {
			return t.downsampleCachedFile(higherPath, tier)
		})
		if err == nil {
			t.recordThumbFileIfGenMatchesWithFlags(sourceID, gen, target, data, flags)
			if asset, openErr := t.openURLFile(target, baseVer, tier); openErr == nil {
				if kind == storage.ResourceKindImage && !isArt {
					t.maybeScheduleImageSWR(sourceID, location, tier)
				}
				return asset, nil
			}
			return t.openOrMemoryAsset(target, etagWithTier(baseVer, tier), data, false), nil
		}
	}

	// 3. 按资源类型执行受控远程按需构建
	if isHTTPURL(location) && !t.isRemoteNegCached(locHash) {
		switch kind {
		case storage.ResourceKindImage:
			if fetcher := t.getRemoteFetcher(); fetcher != nil {
				gen := t.currentURLGen(sourceID)
				startSeq := t.nextURLWriteSeq()
				raw, fetchMeta, releaseRemote, fetchErr := t.awaitRemoteFetch(ctx, locHash, location, fetcher)
				if isHTTPNotFoundOrGone(fetchErr) {
					t.reportURLUnavailableIfGenMatches(sourceID, gen, location)
				}
				if fetchErr == nil && len(raw) > 0 {
					defer releaseRemote()
					sfKey := "url-build|" + sourceID + "|" + locHash + "|s" + strconv.Itoa(tier)
					target := t.urlPathWithTier(sourceID, location, tier)
					baseVer := urlThumbnailVersion(location)
					data, buildErr := t.awaitFuncBuild(ctx, sfKey, func() ([]byte, error) {
						out, err := decodeRemoteImageWithFallback(ctx, raw, location, tier)
						if errors.Is(err, ErrUnsupportedThumbnail) {
							t.recordRemoteNegCacheIfGenMatchesWithErr(sourceID, gen, locHash, ErrUnsupportedThumbnail)
						}
						return out, err
					})
					if buildErr == nil {
						if t.recordThumbFileIfGenMatchesWithFlags(sourceID, gen, target, data, ThumbFlagRemote) {
							t.initRemoteStateAfterFirstFetch(sourceID, locHash, startSeq, fetchMeta, raw)
						}
						if asset, openErr := t.openURLFile(target, baseVer, tier); openErr == nil {
							return asset, nil
						}
						return t.openOrMemoryAsset(target, etagWithTier(baseVer, tier), data, false), nil
					}
				}
			}
		case storage.ResourceKindVideo:
			if asset, ok, err := t.getOrBuildRemoteVideoThumbnail(ctx, sourceID, location, locHash, tier, randomFrame); err != nil {
				return nil, err
			} else if ok {
				return asset, nil
			}
		case storage.ResourceKindDocument:
			if asset, ok, err := t.getOrBuildRemotePDFThumbnail(ctx, sourceID, location, locHash, tier); err != nil {
				return nil, err
			} else if ok {
				return asset, nil
			}
		case storage.ResourceKindAudio:
			if asset, ok, err := t.getOrBuildRemoteAudioArtworkThumbnail(ctx, sourceID, location, locHash, tier); err != nil {
				return nil, err
			} else if ok {
				return asset, nil
			}
		case storage.ResourceKindWeb:
			if asset, ok, err := t.getOrBuildRemoteWebFaviconThumbnail(ctx, sourceID, location, locHash, tier); err != nil {
				return nil, err
			} else if ok {
				return asset, nil
			}
		}
	}

	// 4. 降序回退任意已有最高档位缓存（标记 Fallback: true 防止浏览器长期强缓存低档图）
	if fallbackPath, isArt, actualTier, ok := t.findHighestURLCacheFor(sourceID, location, kind, 0, false, randomFrame); ok {
		baseVer := urlThumbnailVersionFor(location, kind, randomFrame)
		if isArt {
			baseVer = urlArtworkVersion(location)
		}
		if asset, err := t.openURLFile(fallbackPath, baseVer, actualTier); err == nil {
			if t.cacheIdx != nil {
				t.cacheIdx.TouchAccess(asset.Name)
			}
			asset.Fallback = actualTier != tier
			return asset, nil
		}
	}

	return nil, ErrUnsupportedThumbnail
}

func (t *ThumbnailStore) findHighestURLCache(sourceID, location string, minTier int, strictAbove bool) (path string, isArt bool, tier int, ok bool) {
	return t.findHighestURLCacheFor(sourceID, location, storage.ResourceKind(""), minTier, strictAbove, false)
}

func (t *ThumbnailStore) findHighestURLCacheFor(sourceID, location string, kind storage.ResourceKind, minTier int, strictAbove bool, randomFrame bool) (path string, isArt bool, tier int, ok bool) {
	for i := len(thumbnailSizeTiers) - 1; i >= 0; i-- {
		cand := thumbnailSizeTiers[i]
		if strictAbove && cand < minTier {
			break
		}
		artPath := t.urlArtworkPathWithTier(sourceID, location, cand)
		if _, err := os.Stat(artPath); err == nil {
			return artPath, true, cand, true
		}
		urlPath := t.urlPathWithTierFor(sourceID, location, kind, cand, randomFrame)
		if _, err := os.Stat(urlPath); err == nil {
			return urlPath, false, cand, true
		}
	}
	return "", false, 0, false
}

func (t *ThumbnailStore) recordThumbFileIfGenMatches(sourceID string, expectedGen uint64, target string, data []byte) {
	t.recordThumbFileIfGenMatchesWithFlags(sourceID, expectedGen, target, data, ThumbFlagRemote)
}

func (t *ThumbnailStore) recordThumbFileIfGenMatchesWithFlags(sourceID string, expectedGen uint64, target string, data []byte, flags uint32) bool {
	if !t.beginWrite() {
		return false
	}
	defer t.wg.Done()
	written := false
	t.withSourceLock(sourceID, func() {
		t.urlGenMu.Lock()
		match := t.urlGen[sourceID] == expectedGen
		t.urlGenMu.Unlock()
		if !match {
			return
		}
		if t.cacheIdx != nil {
			t.cacheIdx.RemovePendingDelete(target)
		}
		if _, err := writeAtomicallyWithMtimeBump(target, data); err != nil {
			log.Printf("interweave: thumbnail write %s failed: %v", target, err)
			return
		}
		t.recordThumbIndexed(target, flags)
		written = true
	})
	return written
}

func (t *ThumbnailStore) awaitRemoteFetch(ctx context.Context, locHash string, targetURL string, fetcher RemoteStreamFetcher) ([]byte, remoteFetchMeta, func(), error) {
	t.ensureInit()

	t.mu.Lock()
	if t.closed {
		t.mu.Unlock()
		return nil, remoteFetchMeta{}, nil, errThumbnailClosed
	}
	if t.remoteInflights == nil {
		t.remoteInflights = make(map[string]*remoteFetchCall)
	}
	call, joined := t.remoteInflights[locHash]
	if joined {
		call.waiters++
	} else {
		fetchCtx, cancel := context.WithCancel(t.closeCtx)
		call = &remoteFetchCall{done: make(chan struct{}), cancel: cancel, waiters: 1}
		t.remoteInflights[locHash] = call
		t.wg.Add(1)
		go t.runRemoteFetch(fetchCtx, call, locHash, targetURL, fetcher)
	}
	t.mu.Unlock()

	select {
	case <-call.done:
		if call.err != nil {
			t.releaseRemoteCall(locHash, call)
			return nil, remoteFetchMeta{}, nil, call.err
		}
		if len(call.data) == 0 {
			t.releaseRemoteCall(locHash, call)
			return nil, remoteFetchMeta{}, nil, ErrUnsupportedThumbnail
		}
		var once sync.Once
		return call.data, call.meta, func() {
			once.Do(func() {
				t.releaseRemoteCall(locHash, call)
			})
		}, nil
	case <-ctx.Done():
		t.abandonRemoteCall(locHash, call)
		return nil, remoteFetchMeta{}, nil, ctx.Err()
	case <-t.closeCh:
		t.abandonRemoteCall(locHash, call)
		return nil, remoteFetchMeta{}, nil, errThumbnailClosed
	}
}

func (t *ThumbnailStore) dropRemoteWaiter(locHash string, call *remoteFetchCall, cancelIfEmpty bool) {
	var toRelease int64
	t.mu.Lock()
	call.waiters--
	if call.waiters <= 0 {
		if cancelIfEmpty {
			call.cancel()
		}
		if t.remoteInflights[locHash] == call {
			delete(t.remoteInflights, locHash)
		}
		if call.finished {
			toRelease = call.acquiredBytes
			call.acquiredBytes = 0
			call.data = nil
		}
	}
	t.mu.Unlock()
	if toRelease > 0 {
		t.releaseRemoteBuffer(toRelease)
	}
}

func (t *ThumbnailStore) releaseRemoteCall(locHash string, call *remoteFetchCall) {
	t.dropRemoteWaiter(locHash, call, false)
}

func (t *ThumbnailStore) abandonRemoteCall(locHash string, call *remoteFetchCall) {
	t.dropRemoteWaiter(locHash, call, true)
}

func (t *ThumbnailStore) runRemoteFetch(fetchCtx context.Context, call *remoteFetchCall, locHash string, targetURL string, fetcher RemoteStreamFetcher) {
	defer t.wg.Done()
	defer call.cancel()

	select {
	case t.remoteSem <- struct{}{}:
		defer func() { <-t.remoteSem }()
	case <-fetchCtx.Done():
		t.finishRemoteCall(locHash, call, nil, remoteFetchMeta{}, 0, fetchCtx.Err())
		return
	case <-t.closeCh:
		t.finishRemoteCall(locHash, call, nil, remoteFetchMeta{}, 0, errThumbnailClosed)
		return
	}

	reqCtx, reqCancel := context.WithTimeout(fetchCtx, remoteFetchTimeout)
	defer reqCancel()

	res, err := fetcher.GetStreamWithMeta(reqCtx, targetURL)
	if err != nil {
		if reqCtx.Err() == nil {
			t.recordRemoteNegForError(locHash, err)
		}
		t.finishRemoteCall(locHash, call, nil, remoteFetchMeta{}, 0, err)
		return
	}
	defer res.Body.Close()

	if res.ContentLength > maxRemoteImageBytes || !isAllowedRemoteImageContentType(res.ContentType) {
		t.recordRemoteNegForError(locHash, errRemoteDeterministic)
		t.finishRemoteCall(locHash, call, nil, remoteFetchMeta{}, 0, errRemoteDeterministic)
		return
	}

	raw, acquired, err := t.readRemoteBodyWithBufferCap(res.Body)
	if err != nil {
		if acquired > 0 {
			t.releaseRemoteBuffer(acquired)
		}
		if errors.Is(err, errRemoteDeterministic) {
			t.recordRemoteNegForError(locHash, errRemoteDeterministic)
		}
		t.finishRemoteCall(locHash, call, nil, remoteFetchMeta{}, 0, err)
		return
	}

	meta := remoteFetchMeta{
		etag:         res.ETag,
		lastModified: res.LastModified,
		cacheControl: res.CacheControl,
	}
	t.finishRemoteCall(locHash, call, raw, meta, acquired, nil)
}

func (t *ThumbnailStore) readRemoteBodyWithBufferCap(body io.Reader) ([]byte, int64, error) {
	const chunkSize = 256 << 10 // 256 KiB
	var buf bytes.Buffer
	var acquired int64
	tmp := make([]byte, chunkSize)

	for {
		n, readErr := body.Read(tmp)
		if n > 0 {
			nextTotal := int64(buf.Len() + n)
			if nextTotal > maxRemoteImageBytes {
				return nil, acquired, errRemoteDeterministic
			}
			if !t.acquireRemoteBuffer(int64(n)) {
				return nil, acquired, errRemoteBufferFull
			}
			acquired += int64(n)
			buf.Write(tmp[:n])
		}
		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			return nil, acquired, readErr
		}
	}
	if buf.Len() == 0 {
		return nil, acquired, errRemoteDeterministic
	}
	return buf.Bytes(), acquired, nil
}

func (t *ThumbnailStore) finishRemoteCall(locHash string, call *remoteFetchCall, data []byte, meta remoteFetchMeta, acquired int64, err error) {
	var toRelease int64
	t.mu.Lock()
	if t.remoteInflights[locHash] == call {
		delete(t.remoteInflights, locHash)
	}
	call.finished = true
	if call.waiters <= 0 {
		toRelease = acquired
		call.data = nil
		call.acquiredBytes = 0
	} else {
		call.data = data
		call.meta = meta
		call.acquiredBytes = acquired
	}
	call.err = err
	t.mu.Unlock()
	if toRelease > 0 {
		t.releaseRemoteBuffer(toRelease)
	}
	close(call.done)
}

func (t *ThumbnailStore) acquireRemoteBuffer(n int64) bool {
	if n <= 0 {
		return true
	}
	t.remoteBufMu.Lock()
	defer t.remoteBufMu.Unlock()
	if t.remoteBufBytes+n > maxRemoteInflightBufferBytes {
		return false
	}
	t.remoteBufBytes += n
	return true
}

func (t *ThumbnailStore) releaseRemoteBuffer(n int64) {
	if n <= 0 {
		return
	}
	t.remoteBufMu.Lock()
	defer t.remoteBufMu.Unlock()
	t.remoteBufBytes -= n
	if t.remoteBufBytes < 0 {
		t.remoteBufBytes = 0
	}
}

func isHTTPURL(raw string) bool {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return false
	}
	return strings.EqualFold(u.Scheme, "http") || strings.EqualFold(u.Scheme, "https")
}

func isAllowedRemoteImageContentType(contentType string) bool {
	trimmed := strings.TrimSpace(contentType)
	if trimmed == "" {
		return true
	}
	mediaType, _, err := mime.ParseMediaType(trimmed)
	if err != nil {
		mediaType = strings.ToLower(strings.TrimSpace(strings.Split(trimmed, ";")[0]))
	} else {
		mediaType = strings.ToLower(mediaType)
	}
	if mediaType == "" || mediaType == "application/octet-stream" {
		return true
	}
	return strings.HasPrefix(mediaType, "image/")
}

func isDeterministicRemoteError(err error) bool {
	if errors.Is(err, errRemoteDeterministic) {
		return true
	}
	var statusErr interface{ HTTPStatus() int }
	if errors.As(err, &statusErr) {
		switch statusErr.HTTPStatus() {
		case 400, 401, 403, 404, 410, 415, 451:
			return true
		}
	}
	return false
}

// openOrMemoryAsset 优先打开已落盘文件，若磁盘写入失败（如 Windows 文件锁冲突）则直接返回内存字节，避免 500。
func (t *ThumbnailStore) openOrMemoryAsset(target string, etag string, data []byte, fallback bool) *ThumbnailAsset {
	if asset, err := t.openFile(target, etag); err == nil {
		asset.Fallback = fallback
		return asset
	}
	return &ThumbnailAsset{
		Data:     data,
		Name:     filepath.Base(target),
		ETag:     etag,
		Fallback: fallback,
	}
}

func (t *ThumbnailStore) recordRemoteNegCacheIfGenMatches(sourceID string, expectedGen uint64, locHash string) {
	t.recordRemoteNegCacheIfGenMatchesWithErr(sourceID, expectedGen, locHash, errRemoteDeterministic)
}

func (t *ThumbnailStore) recordRemoteNegCacheIfGenMatchesWithErr(sourceID string, expectedGen uint64, locHash string, err error) {
	if t.currentURLGen(sourceID) != expectedGen {
		return
	}
	t.recordRemoteNegForError(locHash, err)
}

func (t *ThumbnailStore) recordRemoteMemNegCacheIfGenMatches(sourceID string, expectedGen uint64, locHash string) {
	if t.currentURLGen(sourceID) != expectedGen {
		return
	}
	t.recordRemoteNegCache(locHash)
}

// rereadURLCacheAfterGenBump 在 singleflight 期间检测到 urlGen 递增（如 PreviewDrawer POST 回填成功）时，
// 丢弃本次构建结果并回退读盘（Step 1 精确命中 -> Step 2 高档位下采样）。
func (t *ThumbnailStore) rereadURLCacheAfterGenBump(ctx context.Context, sourceID, location, locHash string, kind storage.ResourceKind, tier int, randomFrame bool) (*ThumbnailAsset, bool) {
	if asset, err := t.openURLThumbnailFor(sourceID, location, kind, tier, randomFrame); err == nil {
		return asset, true
	}
	if higherPath, isArt, _, ok := t.findHighestURLCacheFor(sourceID, location, kind, tier+1, true, randomFrame); ok {
		gen := t.currentURLGen(sourceID)
		baseVer := urlThumbnailVersionFor(location, kind, randomFrame)
		flags := ThumbFlagRemote
		if isArt {
			baseVer = urlArtworkVersion(location)
			flags |= ThumbFlagArtwork
		} else if t.cacheIdx != nil {
			if origin, hasOrigin := t.cacheIdx.GetURLSourceOrigin(sourceID, locHash); hasOrigin && origin == urlOriginPost {
				flags |= ThumbFlagUserPost
			}
		}
		target := t.urlPathWithTierFor(sourceID, location, kind, tier, randomFrame)
		if isArt {
			target = t.urlArtworkPathWithTier(sourceID, location, tier)
		}
		sfKey := "url-down|" + sourceID + "|" + baseVer + "|s" + strconv.Itoa(tier)
		data, err := t.awaitFuncBuild(ctx, sfKey, func() ([]byte, error) {
			return t.downsampleCachedFile(higherPath, tier)
		})
		if err == nil {
			t.recordThumbFileIfGenMatchesWithFlags(sourceID, gen, target, data, flags)
			return t.openURLAssetOrMemory(target, baseVer, tier, data), true
		}
	}
	return nil, false
}

// awaitRemoteMaster 实现带零 TOCTOU 引用计数取消的 per-flight singleflight（固定产出 1280px 主帧）：
// 末位等待者离开时在互斥锁内先从 remoteMasters 摘除再 cancel 上游；
// 若后到等待者命中内部全取消哨兵且自身 ctx 未取消，自动重试一次新 flight。
func (t *ThumbnailStore) awaitRemoteMaster(
	ctx context.Context,
	key string,
	timeout time.Duration,
	run func(flightCtx context.Context) ([]byte, error),
) ([]byte, error) {
	for attempt := 0; attempt < 2; attempt++ {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		t.ensureInit()
		t.mu.Lock()
		if t.closed {
			t.mu.Unlock()
			return nil, errThumbnailClosed
		}
		call, exists := t.remoteMasters[key]
		if !exists {
			var (
				flightCtx context.Context
				cancel    context.CancelFunc
			)
			if timeout > 0 {
				flightCtx, cancel = context.WithTimeout(t.closeCtx, timeout)
			} else {
				flightCtx, cancel = context.WithCancel(t.closeCtx)
			}
			call = &remoteMasterCall{
				done:    make(chan struct{}),
				cancel:  cancel,
				waiters: 1,
			}
			t.remoteMasters[key] = call
			t.wg.Add(1)
			go func(c *remoteMasterCall, fCtx context.Context) {
				defer t.wg.Done()
				defer c.cancel()
				data, err := run(fCtx)
				t.mu.Lock()
				if !c.allCanceled {
					c.masterData = data
					c.err = err
				}
				if t.remoteMasters[key] == c {
					delete(t.remoteMasters, key)
				}
				t.mu.Unlock()
				close(c.done)
			}(call, flightCtx)
		} else {
			call.waiters++
		}
		t.mu.Unlock()

		select {
		case <-call.done:
			t.mu.Lock()
			data, err := call.masterData, call.err
			allCanceled := call.allCanceled
			t.mu.Unlock()
			if allCanceled && ctx.Err() == nil && attempt == 0 {
				continue
			}
			return data, err
		case <-ctx.Done():
			var toCancel context.CancelFunc
			t.mu.Lock()
			call.waiters--
			if call.waiters <= 0 && t.remoteMasters[key] == call {
				// 锁内先摘除（等价 sf.Forget）再取消，杜绝新等待者挂到已取消的旧 flight。
				delete(t.remoteMasters, key)
				call.allCanceled = true
				call.err = errRemoteMasterAllCanceled
				toCancel = call.cancel
			}
			t.mu.Unlock()
			if toCancel != nil {
				toCancel()
			}
			return nil, ctx.Err()
		case <-t.closeCh:
			return nil, errThumbnailClosed
		}
	}
	return nil, context.Canceled
}

func (t *ThumbnailStore) materializeMasterAndServeTier(
	ctx context.Context,
	sourceID, location, locHash string,
	kind storage.ResourceKind,
	expectedGen uint64,
	masterData []byte,
	tier int,
	randomFrame bool,
) (*ThumbnailAsset, bool, error) {
	// 若期间 POST 回填递增了 urlGen，统一丢弃本次构建结果并重读最新磁盘缓存。
	if t.currentURLGen(sourceID) != expectedGen {
		if asset, ok := t.rereadURLCacheAfterGenBump(ctx, sourceID, location, locHash, kind, tier, randomFrame); ok {
			return asset, true, nil
		}
		return nil, false, nil
	}

	baseVer := urlThumbnailVersionFor(location, kind, randomFrame)
	masterTarget := t.urlPathWithTierFor(sourceID, location, kind, remoteMasterTier, randomFrame)
	masterETag := etagWithTier(baseVer, remoteMasterTier)
	t.recordThumbFileIfGenMatchesWithFlags(sourceID, expectedGen, masterTarget, masterData, ThumbFlagRemote|ThumbFlagVideoMaster)

	if tier == remoteMasterTier {
		if asset, openErr := t.openURLFile(masterTarget, baseVer, remoteMasterTier); openErr == nil {
			return asset, true, nil
		}
		return t.openOrMemoryAsset(masterTarget, masterETag, masterData, false), true, nil
	}

	// 请求更小档位：立即内存下采样并落盘，避免后续再次拉网。
	downData, err := buildThumbnailFromBytesWithSize(masterData, tier)
	if err != nil {
		// 下采样异常时回退直接返回主帧，避免浪费已抽出的有效帧。
		if asset, openErr := t.openURLFile(masterTarget, baseVer, remoteMasterTier); openErr == nil {
			return asset, true, nil
		}
		return t.openOrMemoryAsset(masterTarget, masterETag, masterData, false), true, nil
	}
	tierTarget := t.urlPathWithTierFor(sourceID, location, kind, tier, randomFrame)
	tierETag := etagWithTier(baseVer, tier)
	t.recordThumbFileIfGenMatches(sourceID, expectedGen, tierTarget, downData)
	if asset, openErr := t.openURLFile(tierTarget, baseVer, tier); openErr == nil {
		return asset, true, nil
	}
	return t.openOrMemoryAsset(tierTarget, tierETag, downData, false), true, nil
}

func (t *ThumbnailStore) getOrBuildRemoteVideoThumbnail(
	ctx context.Context,
	sourceID, location, locHash string,
	tier int,
	randomFrame bool,
) (*ThumbnailAsset, bool, error) {
	proxy := t.getRemoteRangeProxy()
	if proxy == nil {
		return nil, false, nil
	}
	gen := t.currentURLGen(sourceID)
	mode := "first"
	if randomFrame {
		mode = "rnd"
	}
	sfKey := "url-video|" + mode + "|" + sourceID + "|" + locHash

	// 超时预算必须从拿到并发槽位后起算，避免多视频并发加载时在 remoteVideoSem 排队阶段就把超时耗光。
	masterData, err := t.awaitRemoteMaster(ctx, sfKey, noRemoteMasterQueueTimeout, func(flightCtx context.Context) ([]byte, error) {
		select {
		case t.remoteVideoSem <- struct{}{}:
			defer func() { <-t.remoteVideoSem }()
		case <-flightCtx.Done():
			return nil, flightCtx.Err()
		case <-t.closeCh:
			return nil, errThumbnailClosed
		}

		execCtx, execCancel := context.WithTimeout(flightCtx, remoteVideoTimeout)
		defer execCancel()

		extHint := extHintFromURL(location)
		sess, acqErr := proxy.Acquire(execCtx, location, extHint)
		if acqErr != nil {
			return nil, acqErr
		}
		defer sess.Release()

		data, extErr := extractNativeInputFn(execCtx, nativethumb.Input{
			LoopbackURL: sess.URL,
			ExtHint:     extHint,
			RandomFrame: randomFrame,
		}, nativethumb.ModeVideoFrame, remoteMasterTier)
		if extErr != nil {
			if execCtx.Err() != nil {
				log.Printf("interweave: remote video thumb timed out/canceled for %s (hits=%d upstreamStatus=%d upstreamErr=%q): %v",
					sourceID, sess.LocalHits(), sess.LastUpstreamStatus(), sess.LastUpstreamErr(), execCtx.Err())
				return nil, execCtx.Err()
			}
			// 平台本身尚未实现远程视频抽帧时仅写内存短负缓存，不落跨重启 cache.db。
			if errors.Is(extErr, errPlatformNativeUnsupported) || errors.Is(extErr, nativethumb.ErrPlatformUnsupported) {
				t.recordRemoteMemNegCacheIfGenMatches(sourceID, gen, locHash)
				return nil, ErrUnsupportedThumbnail
			}
			// 若本机回环命中为 0（如系统 PAC 劫持未到达回环），绝不写 5 分钟负缓存。
			if sess.LocalHits() == 0 {
				log.Printf("interweave: remote video thumb failed with zero loopback hits (possible system PAC/proxy hijack) for %s: %v", sourceID, extErr)
				return nil, extErr
			}
			log.Printf("interweave: remote video thumb failed for %s (hits=%d upstreamStatus=%d upstreamErr=%q deterministic=%v persistent=%v): %v",
				sourceID, sess.LocalHits(), sess.LastUpstreamStatus(), sess.LastUpstreamErr(), sess.DeterministicFailure(), sess.PersistentFailure(), extErr)
			if sess.LocalHits() > 0 && sess.UpstreamNotFoundOrGone() {
				t.reportURLUnavailableIfGenMatches(sourceID, gen, location)
			}
			if sess.PersistentFailure() {
				// 仅 404/410/非视频 MIME 或魔数写入跨重启 1h 持久化负缓存。
				t.recordRemoteNegCacheIfGenMatches(sourceID, gen, locHash)
			} else if errors.Is(extErr, ErrUnsupportedThumbnail) || errors.Is(extErr, context.DeadlineExceeded) || sess.DeterministicFailure() {
				// 403（可能为签名过期/防盗链）、预算耗尽或解码瞬时失败（含内部 preroll 超时）仅进 5 分钟内存负缓存，不落 cache.db。
				t.recordRemoteMemNegCacheIfGenMatches(sourceID, gen, locHash)
			}
			return nil, extErr
		}
		if len(data) == 0 {
			t.recordRemoteNegCacheIfGenMatches(sourceID, gen, locHash)
			return nil, ErrUnsupportedThumbnail
		}
		return data, nil
	})
	if err != nil {
		if ctx.Err() != nil {
			return nil, false, ctx.Err()
		}
		if t.currentURLGen(sourceID) != gen {
			if asset, ok := t.rereadURLCacheAfterGenBump(ctx, sourceID, location, locHash, storage.ResourceKindVideo, tier, randomFrame); ok {
				return asset, true, nil
			}
		}
		return nil, false, nil
	}
	return t.materializeMasterAndServeTier(ctx, sourceID, location, locHash, storage.ResourceKindVideo, gen, masterData, tier, randomFrame)
}

func (t *ThumbnailStore) getOrBuildRemotePDFThumbnail(
	ctx context.Context,
	sourceID, location, locHash string,
	tier int,
) (*ThumbnailAsset, bool, error) {
	fetcher := t.getRemoteFetcher()
	if fetcher == nil {
		return nil, false, nil
	}
	gen := t.currentURLGen(sourceID)
	sfKey := "url-pdf|" + sourceID + "|" + locHash

	masterData, err := t.awaitRemoteMaster(ctx, sfKey, remoteDocTimeout, func(flightCtx context.Context) ([]byte, error) {
		select {
		case t.remoteDocSem <- struct{}{}:
			defer func() { <-t.remoteDocSem }()
		case <-flightCtx.Done():
			return nil, flightCtx.Err()
		case <-t.closeCh:
			return nil, errThumbnailClosed
		}

		res, fetchErr := fetcher.GetStreamWithMeta(flightCtx, location)
		if fetchErr != nil {
			if isHTTPNotFoundOrGone(fetchErr) {
				t.reportURLUnavailableIfGenMatches(sourceID, gen, location)
			}
			if isDeterministicRemoteError(fetchErr) {
				t.recordRemoteNegCacheIfGenMatches(sourceID, gen, locHash)
			}
			return nil, fetchErr
		}
		defer res.Body.Close()

		if !isAllowedRemotePDFContentType(res.ContentType) || res.ContentLength > maxRemotePDFBytes {
			t.recordRemoteNegCacheIfGenMatches(sourceID, gen, locHash)
			return nil, ErrUnsupportedThumbnail
		}

		raw, acquired, readErr := t.readRemoteBodyWithLimitAndBufferCap(res.Body, maxRemotePDFBytes)
		if acquired > 0 {
			defer t.releaseRemoteBuffer(acquired)
		}
		if readErr != nil {
			if errors.Is(readErr, errRemoteDeterministic) {
				t.recordRemoteNegCacheIfGenMatches(sourceID, gen, locHash)
			}
			return nil, readErr
		}
		// 强校验双条件 AND：必须同时满足允许的 MIME 且首 5 字节为 %PDF- 魔数。
		if !bytes.HasPrefix(raw, []byte("%PDF-")) {
			t.recordRemoteNegCacheIfGenMatches(sourceID, gen, locHash)
			return nil, ErrUnsupportedThumbnail
		}

		data, extErr := extractNativeInputFn(flightCtx, nativethumb.Input{
			Data:    raw,
			ExtHint: ".pdf",
		}, nativethumb.ModePDFPage, remoteMasterTier)
		if extErr != nil {
			if flightCtx.Err() != nil {
				return nil, flightCtx.Err()
			}
			if errors.Is(extErr, ErrUnsupportedThumbnail) {
				t.recordRemoteNegCacheIfGenMatches(sourceID, gen, locHash)
			}
			return nil, extErr
		}
		if len(data) == 0 {
			t.recordRemoteNegCacheIfGenMatches(sourceID, gen, locHash)
			return nil, ErrUnsupportedThumbnail
		}
		return data, nil
	})
	if err != nil {
		if ctx.Err() != nil {
			return nil, false, ctx.Err()
		}
		if t.currentURLGen(sourceID) != gen {
			if asset, ok := t.rereadURLCacheAfterGenBump(ctx, sourceID, location, locHash, storage.ResourceKindDocument, tier, false); ok {
				return asset, true, nil
			}
		}
		return nil, false, nil
	}
	return t.materializeMasterAndServeTier(ctx, sourceID, location, locHash, storage.ResourceKindDocument, gen, masterData, tier, false)
}

func (t *ThumbnailStore) readRemoteBodyWithLimitAndBufferCap(body io.Reader, maxBytes int64) ([]byte, int64, error) {
	var buf bytes.Buffer
	var acquired int64
	limited := io.LimitReader(body, maxBytes+1)
	tmp := make([]byte, 32<<10)
	for {
		n, err := limited.Read(tmp)
		if n > 0 {
			nextTotal := int64(buf.Len() + n)
			if nextTotal > maxBytes {
				return nil, acquired, errRemoteDeterministic
			}
			if !t.acquireRemoteBuffer(int64(n)) {
				return nil, acquired, errRemoteBufferFull
			}
			acquired += int64(n)
			buf.Write(tmp[:n])
		}
		if err == io.EOF {
			return buf.Bytes(), acquired, nil
		}
		if err != nil {
			return nil, acquired, err
		}
	}
}

func isAllowedRemotePDFContentType(contentType string) bool {
	ct := strings.TrimSpace(contentType)
	if ct == "" {
		return true
	}
	mediaType, _, err := mime.ParseMediaType(ct)
	if err != nil {
		return false
	}
	switch strings.ToLower(strings.TrimSpace(mediaType)) {
	case "application/pdf", "application/octet-stream":
		return true
	default:
		return false
	}
}

func extHintFromURL(raw string) string {
	u, err := url.Parse(raw)
	if err != nil {
		return ""
	}
	return strings.ToLower(path.Ext(strings.TrimRight(u.Path, "/")))
}

func decodeRemoteImageWithFallback(ctx context.Context, raw []byte, location string, tier int) ([]byte, error) {
	out, err := buildThumbnailFromBytesWithSize(raw, tier)
	if errors.Is(err, ErrUnsupportedThumbnail) {
		// 非标准远程图片（HEIC/AVIF/RAW）回退平台原生内存解码
		out, err = extractNativeInputFn(ctx, nativethumb.Input{
			Data:    raw,
			ExtHint: extHintFromURL(location),
		}, nativethumb.ModeStill, tier)
	}
	return out, err
}

func (t *ThumbnailStore) getOrBuildRemoteAudioArtworkThumbnail(
	ctx context.Context,
	sourceID, location, locHash string,
	tier int,
) (*ThumbnailAsset, bool, error) {
	artFetcher, ok := t.getRemoteFetcher().(RemoteAudioArtworkFetcher)
	if !ok || artFetcher == nil {
		return nil, false, nil
	}
	gen := t.currentURLGen(sourceID)
	sfKey := "url-audio-art|" + sourceID + "|" + locHash

	artworkData, err := t.awaitRemoteMaster(ctx, sfKey, remoteFetchTimeout, func(flightCtx context.Context) ([]byte, error) {
		select {
		case t.remoteSem <- struct{}{}:
			defer func() { <-t.remoteSem }()
		case <-flightCtx.Done():
			return nil, flightCtx.Err()
		case <-t.closeCh:
			return nil, errThumbnailClosed
		}

		raw, fetchErr := artFetcher.FetchAudioArtwork(flightCtx, location)
		if fetchErr != nil {
			if flightCtx.Err() != nil {
				return nil, flightCtx.Err()
			}
			return nil, fetchErr
		}
		if len(raw) == 0 {
			t.recordRemoteNegCacheIfGenMatchesWithErr(sourceID, gen, locHash, ErrUnsupportedThumbnail)
			return nil, ErrUnsupportedThumbnail
		}
		decoded, decErr := decodeRemoteImageWithFallback(flightCtx, raw, location, remoteMasterTier)
		if decErr != nil {
			if errors.Is(decErr, ErrUnsupportedThumbnail) {
				t.recordRemoteNegCacheIfGenMatchesWithErr(sourceID, gen, locHash, ErrUnsupportedThumbnail)
			}
			return nil, decErr
		}
		return decoded, nil
	})
	if err != nil {
		if ctx.Err() != nil {
			return nil, false, ctx.Err()
		}
		if t.currentURLGen(sourceID) != gen {
			if asset, rereadOK := t.rereadURLCacheAfterGenBump(ctx, sourceID, location, locHash, storage.ResourceKindAudio, tier, false); rereadOK {
				return asset, true, nil
			}
		}
		return nil, false, nil
	}

	baseVer := urlArtworkVersion(location)
	masterTarget := t.urlArtworkPathWithTier(sourceID, location, remoteMasterTier)
	t.recordThumbFileIfGenMatchesWithFlags(sourceID, gen, masterTarget, artworkData, ThumbFlagRemote|ThumbFlagArtwork)
	if tier == remoteMasterTier {
		if asset, openErr := t.openURLFile(masterTarget, baseVer, tier); openErr == nil {
			return asset, true, nil
		}
		return t.openOrMemoryAsset(masterTarget, etagWithTier(baseVer, tier), artworkData, false), true, nil
	}

	tierTarget := t.urlArtworkPathWithTier(sourceID, location, tier)
	downData, downErr := t.awaitFuncBuild(ctx, "url-art-down|"+sourceID+"|"+locHash+"|s"+strconv.Itoa(tier), func() ([]byte, error) {
		return buildThumbnailFromBytesWithSize(artworkData, tier)
	})
	if downErr != nil {
		return nil, false, nil
	}
	t.recordThumbFileIfGenMatchesWithFlags(sourceID, gen, tierTarget, downData, ThumbFlagRemote|ThumbFlagArtwork)
	if asset, openErr := t.openURLFile(tierTarget, baseVer, tier); openErr == nil {
		return asset, true, nil
	}
	return t.openOrMemoryAsset(tierTarget, etagWithTier(baseVer, tier), downData, false), true, nil
}

func (t *ThumbnailStore) getOrBuildRemoteWebFaviconThumbnail(
	ctx context.Context,
	sourceID, location, locHash string,
	tier int,
) (*ThumbnailAsset, bool, error) {
	faviconFetcher, ok := t.getRemoteFetcher().(RemoteWebFaviconFetcher)
	if !ok || faviconFetcher == nil {
		return nil, false, nil
	}
	gen := t.currentURLGen(sourceID)
	sfKey := "url-web-favicon|" + sourceID + "|" + locHash

	masterData, err := t.awaitRemoteMaster(ctx, sfKey, remoteFetchTimeout, func(flightCtx context.Context) ([]byte, error) {
		select {
		case t.remoteSem <- struct{}{}:
			defer func() { <-t.remoteSem }()
		case <-flightCtx.Done():
			return nil, flightCtx.Err()
		case <-t.closeCh:
			return nil, errThumbnailClosed
		}

		raw, _, fetchErr := faviconFetcher.FetchWebFavicon(flightCtx, location)
		if fetchErr != nil {
			if flightCtx.Err() != nil {
				return nil, flightCtx.Err()
			}
			if errors.Is(fetchErr, ErrUnsupportedThumbnail) || isDeterministicRemoteError(fetchErr) {
				t.recordRemoteNegCacheIfGenMatchesWithErr(sourceID, gen, locHash, ErrUnsupportedThumbnail)
			}
			return nil, fetchErr
		}
		if len(raw) == 0 {
			t.recordRemoteNegCacheIfGenMatchesWithErr(sourceID, gen, locHash, ErrUnsupportedThumbnail)
			return nil, ErrUnsupportedThumbnail
		}
		decoded, decErr := buildFaviconThumbnailFromBytes(raw, remoteMasterTier)
		if decErr != nil {
			if errors.Is(decErr, ErrUnsupportedThumbnail) {
				t.recordRemoteNegCacheIfGenMatchesWithErr(sourceID, gen, locHash, ErrUnsupportedThumbnail)
			}
			return nil, decErr
		}
		return decoded, nil
	})
	if err != nil {
		if ctx.Err() != nil {
			return nil, false, ctx.Err()
		}
		if t.currentURLGen(sourceID) != gen {
			if asset, rereadOK := t.rereadURLCacheAfterGenBump(ctx, sourceID, location, locHash, storage.ResourceKindWeb, tier, false); rereadOK {
				return asset, true, nil
			}
		}
		return nil, false, nil
	}

	baseVer := urlThumbnailVersion(location)
	masterTarget := t.urlPathWithTier(sourceID, location, remoteMasterTier)
	t.recordThumbFileIfGenMatchesWithFlags(sourceID, gen, masterTarget, masterData, ThumbFlagRemote)
	if tier == remoteMasterTier {
		if asset, openErr := t.openURLFile(masterTarget, baseVer, tier); openErr == nil {
			return asset, true, nil
		}
		return t.openOrMemoryAsset(masterTarget, etagWithTier(baseVer, tier), masterData, false), true, nil
	}

	tierTarget := t.urlPathWithTier(sourceID, location, tier)
	downData, downErr := t.awaitFuncBuild(ctx, "url-web-down|"+sourceID+"|"+locHash+"|s"+strconv.Itoa(tier), func() ([]byte, error) {
		return buildThumbnailFromBytesWithSize(masterData, tier)
	})
	if downErr != nil {
		return nil, false, nil
	}
	t.recordThumbFileIfGenMatchesWithFlags(sourceID, gen, tierTarget, downData, ThumbFlagRemote)
	if asset, openErr := t.openURLFile(tierTarget, baseVer, tier); openErr == nil {
		return asset, true, nil
	}
	return t.openOrMemoryAsset(tierTarget, etagWithTier(baseVer, tier), downData, false), true, nil
}
