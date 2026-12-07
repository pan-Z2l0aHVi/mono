package assets

import (
	"bytes"
	"context"
	"errors"
	"io"
	"log"
	"mime"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

const (
	maxRemoteImageBytes          = 20 << 20 // 20 MiB
	maxRemoteInflightBufferBytes = 96 << 20 // 两阶段间共享字节缓冲总上限
	remoteFetchConcurrency       = 4
	remoteFetchTimeout           = 8 * time.Second
	remoteNegCacheTTL            = 5 * time.Minute
	remoteNegCacheMaxEntries     = 2048
)

// RemoteStreamResult 描述远端图片流及基础响应头元信息。
type RemoteStreamResult struct {
	Body          io.ReadCloser
	ContentType   string
	ContentLength int64
	StatusCode    int
}

// RemoteStreamFetcher 抽象远端媒体流抓取能力（由装配层注入 remote.Fetcher）。
type RemoteStreamFetcher interface {
	GetStreamWithMeta(ctx context.Context, targetURL string) (RemoteStreamResult, error)
}

type remoteFetchCall struct {
	done          chan struct{}
	cancel        context.CancelFunc
	waiters       int
	finished      bool
	data          []byte
	acquiredBytes int64
	err           error
}

type remoteNegEntry struct {
	expiry time.Time
}

// errRemoteDeterministic 表示远端资源存在确定性失败（超限、非图像、404/410 等），可写入短 TTL 负缓存。
var (
	errRemoteDeterministic = errors.New("thumbnail: deterministic remote fetch failure")
	errRemoteBufferFull    = errors.New("thumbnail: remote inflight buffer limit reached")
)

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

func (t *ThumbnailStore) currentURLGen(sourceID string) uint64 {
	t.urlGenMu.Lock()
	defer t.urlGenMu.Unlock()
	return t.urlGen[sourceID]
}

func (t *ThumbnailStore) bumpURLGenLocked(sourceID string) uint64 {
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
	defer t.mu.Unlock()
	entry, ok := t.remoteNegCache[locHash]
	if !ok {
		return false
	}
	if time.Now().After(entry.expiry) {
		delete(t.remoteNegCache, locHash)
		return false
	}
	return true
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

func (t *ThumbnailStore) clearRemoteNegCache(locHash string) {
	t.ensureInit()
	t.mu.Lock()
	defer t.mu.Unlock()
	delete(t.remoteNegCache, locHash)
}

// OpenURLThumbnailWithSize 严格按目标档位打开已落盘的 URL 缩略图（供 HEAD 使用），绝不触发远程抓取。
func (t *ThumbnailStore) OpenURLThumbnailWithSize(sourceID string, location string, size int) (*ThumbnailAsset, error) {
	tier := normalizeThumbnailSize(size)
	if asset, err := t.openFile(t.urlArtworkPathWithTier(sourceID, location, tier), etagWithTier(urlArtworkVersion(location), tier)); err == nil {
		return asset, nil
	}
	target := t.urlPathWithTier(sourceID, location, tier)
	etag := etagWithTier(urlThumbnailVersion(location), tier)
	return t.openFile(target, etag)
}

// GetOrBuildURLThumbnail 处理远程 URL Source 的动态压缩图读取：
// 1. 命中目标档位缓存直接返回；
// 2. 降序命中同 locationHash 更高档位缓存时本地下采样落盘；
// 3. 图片类型且装配了 remoteFetcher 时走两阶段抓取 + buildSem 解码缩放落盘；
// 4. 抓取失败或非图片类型时，降序回退已有最高档位缓存（标记 Fallback: true）。
func (t *ThumbnailStore) GetOrBuildURLThumbnail(ctx context.Context, sourceID string, location string, kind storage.ResourceKind, size int) (*ThumbnailAsset, error) {
	tier := normalizeThumbnailSize(size)

	// 1. 目标档位精确命中
	if asset, err := t.OpenURLThumbnailWithSize(sourceID, location, tier); err == nil {
		return asset, nil
	}

	locHash := locationHash(location)

	// 2. 降序查找更高档位（art- 优先，其次 url-），本地下采样避免重复拉网
	if higherPath, isArt, _, ok := t.findHighestURLCache(sourceID, location, tier+1, true); ok {
		gen := t.currentURLGen(sourceID)
		baseVer := urlThumbnailVersion(location)
		if isArt {
			baseVer = urlArtworkVersion(location)
		}
		target := t.urlPathWithTier(sourceID, location, tier)
		if isArt {
			target = t.urlArtworkPathWithTier(sourceID, location, tier)
		}
		etag := etagWithTier(baseVer, tier)
		sfKey := "url-down|" + sourceID + "|" + locHash + "|s" + strconv.Itoa(tier)
		data, err := t.awaitFuncBuild(ctx, sfKey, func() ([]byte, error) {
			return t.downsampleCachedFile(higherPath, tier)
		})
		if err == nil {
			t.recordThumbFileIfGenMatches(sourceID, gen, target, data)
			return t.openOrMemoryAsset(target, etag, data, false), nil
		}
	}

	// 3. 远程直链图片走后端两阶段抓取
	if kind == storage.ResourceKindImage && isHTTPURL(location) {
		if fetcher := t.getRemoteFetcher(); fetcher != nil && !t.isRemoteNegCached(locHash) {
			gen := t.currentURLGen(sourceID)
			raw, releaseRemote, fetchErr := t.awaitRemoteFetch(ctx, locHash, location, fetcher)
			if fetchErr == nil && len(raw) > 0 {
				defer releaseRemote()
				sfKey := "url-build|" + sourceID + "|" + locHash + "|s" + strconv.Itoa(tier)
				target := t.urlPathWithTier(sourceID, location, tier)
				etag := etagWithTier(urlThumbnailVersion(location), tier)
				data, buildErr := t.awaitFuncBuild(ctx, sfKey, func() ([]byte, error) {
					out, err := buildThumbnailFromBytesWithSize(raw, tier)
					if errors.Is(err, ErrUnsupportedThumbnail) {
						t.recordRemoteNegCache(locHash)
					}
					return out, err
				})
				if buildErr == nil {
					t.recordThumbFileIfGenMatches(sourceID, gen, target, data)
					return t.openOrMemoryAsset(target, etag, data, false), nil
				}
			}
		}
	}

	// 4. 降序回退任意已有最高档位缓存（标记 Fallback: true 防止浏览器长期强缓存低档图）
	if fallbackPath, isArt, actualTier, ok := t.findHighestURLCache(sourceID, location, 0, false); ok {
		baseVer := urlThumbnailVersion(location)
		if isArt {
			baseVer = urlArtworkVersion(location)
		}
		etag := etagWithTier(baseVer, actualTier)
		if asset, err := t.openFile(fallbackPath, etag); err == nil {
			asset.Fallback = actualTier != tier
			return asset, nil
		}
	}

	return nil, ErrUnsupportedThumbnail
}

func (t *ThumbnailStore) findHighestURLCache(sourceID, location string, minTier int, strictAbove bool) (path string, isArt bool, tier int, ok bool) {
	for i := len(thumbnailSizeTiers) - 1; i >= 0; i-- {
		cand := thumbnailSizeTiers[i]
		if strictAbove && cand < minTier {
			break
		}
		artPath := t.urlArtworkPathWithTier(sourceID, location, cand)
		if _, err := os.Stat(artPath); err == nil {
			return artPath, true, cand, true
		}
		urlPath := t.urlPathWithTier(sourceID, location, cand)
		if _, err := os.Stat(urlPath); err == nil {
			return urlPath, false, cand, true
		}
	}
	return "", false, 0, false
}

func (t *ThumbnailStore) recordThumbFileIfGenMatches(sourceID string, expectedGen uint64, target string, data []byte) {
	if !t.beginWrite() {
		return
	}
	defer t.wg.Done()
	t.urlGenMu.Lock()
	defer t.urlGenMu.Unlock()
	if t.urlGen[sourceID] != expectedGen {
		return
	}
	if err := writeAtomically(target, data); err != nil {
		log.Printf("interweave: thumbnail write %s failed: %v", target, err)
		return
	}
	t.recordThumbFile(target)
}

func (t *ThumbnailStore) awaitRemoteFetch(ctx context.Context, locHash string, targetURL string, fetcher RemoteStreamFetcher) ([]byte, func(), error) {
	t.ensureInit()

	t.mu.Lock()
	if t.closed {
		t.mu.Unlock()
		return nil, nil, errThumbnailClosed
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
			return nil, nil, call.err
		}
		if len(call.data) == 0 {
			t.releaseRemoteCall(locHash, call)
			return nil, nil, ErrUnsupportedThumbnail
		}
		var once sync.Once
		return call.data, func() {
			once.Do(func() {
				t.releaseRemoteCall(locHash, call)
			})
		}, nil
	case <-ctx.Done():
		t.abandonRemoteCall(locHash, call)
		return nil, nil, ctx.Err()
	case <-t.closeCh:
		t.abandonRemoteCall(locHash, call)
		return nil, nil, errThumbnailClosed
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
		t.finishRemoteCall(locHash, call, nil, 0, fetchCtx.Err())
		return
	case <-t.closeCh:
		t.finishRemoteCall(locHash, call, nil, 0, errThumbnailClosed)
		return
	}

	reqCtx, reqCancel := context.WithTimeout(fetchCtx, remoteFetchTimeout)
	defer reqCancel()

	res, err := fetcher.GetStreamWithMeta(reqCtx, targetURL)
	if err != nil {
		if isDeterministicRemoteError(err) && reqCtx.Err() == nil {
			t.recordRemoteNegCache(locHash)
		}
		t.finishRemoteCall(locHash, call, nil, 0, err)
		return
	}
	defer res.Body.Close()

	if res.ContentLength > maxRemoteImageBytes || !isAllowedRemoteImageContentType(res.ContentType) {
		t.recordRemoteNegCache(locHash)
		t.finishRemoteCall(locHash, call, nil, 0, errRemoteDeterministic)
		return
	}

	raw, acquired, err := t.readRemoteBodyWithBufferCap(res.Body)
	if err != nil {
		if acquired > 0 {
			t.releaseRemoteBuffer(acquired)
		}
		if errors.Is(err, errRemoteDeterministic) {
			t.recordRemoteNegCache(locHash)
		}
		t.finishRemoteCall(locHash, call, nil, 0, err)
		return
	}

	t.finishRemoteCall(locHash, call, raw, acquired, nil)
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

func (t *ThumbnailStore) finishRemoteCall(locHash string, call *remoteFetchCall, data []byte, acquired int64, err error) {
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
