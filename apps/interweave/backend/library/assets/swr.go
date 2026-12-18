package assets

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	defaultSWRSoftTTL = 7 * 24 * time.Hour  // 远程静态图片默认乐观回源软周期（7 天）
	minSWRInterval    = 7 * 24 * time.Hour  // 最小回源间隔（7 天）
	maxSWRInterval    = 30 * 24 * time.Hour // 最大回源间隔（30 天）

	swrUnchangedBackoffFirst = 7 * 24 * time.Hour
	swrUnchangedBackoffMax   = 30 * 24 * time.Hour

	swrErrorBackoffFirst    = 6 * time.Hour
	swrErrorBackoffMax      = 24 * time.Hour
	swrConflictRetryBackoff = 10 * time.Minute

	defaultPersistentNegTTL = 1 * time.Hour // 确定性错误跨重启负缓存 TTL（1 小时）

	swrWorkerConcurrency = 2
	swrQueueCapacity     = 32
)

// ConditionalRemoteStreamFetcher 是 RemoteStreamFetcher 的可选扩展接口，
// 支持透传 If-None-Match / If-Modified-Since 并返回 ETag / Last-Modified / Cache-Control / 304。
type ConditionalRemoteStreamFetcher interface {
	GetStreamConditional(ctx context.Context, targetURL string, ifNoneMatch string, ifModifiedSince string) (RemoteStreamResult, error)
}

type swrJob struct {
	location string
	locHash  string
	tier     int
}

type swrScheduler struct {
	store *ThumbnailStore

	mu       sync.Mutex
	inflight map[string]struct{}
	queue    chan swrJob
	started  bool
}

func newSWRScheduler(store *ThumbnailStore) *swrScheduler {
	return &swrScheduler{
		store:    store,
		inflight: make(map[string]struct{}),
		queue:    make(chan swrJob, swrQueueCapacity),
	}
}

func (s *swrScheduler) ensureStarted() {
	s.mu.Lock()
	if s.started {
		s.mu.Unlock()
		return
	}
	s.started = true
	s.mu.Unlock()

	for range swrWorkerConcurrency {
		s.store.wg.Add(1)
		go func() {
			defer s.store.wg.Done()
			for {
				select {
				case <-s.store.closeCtx.Done():
					return
				case job := <-s.queue:
					s.runJob(job)
				}
			}
		}()
	}
}

// TryEnqueue 按 location_hash 去重向有界工作池投递后台回源任务；队满或已去重直接静默丢弃。
func (s *swrScheduler) TryEnqueue(location, locHash string, tier int) bool {
	if s == nil || s.store.isClosed() || s.store.cacheIdx == nil {
		return false
	}
	s.ensureStarted()

	s.mu.Lock()
	if _, busy := s.inflight[locHash]; busy {
		s.mu.Unlock()
		return false
	}
	select {
	case s.queue <- swrJob{location: location, locHash: locHash, tier: tier}:
		s.inflight[locHash] = struct{}{}
		s.mu.Unlock()
		return true
	default:
		s.mu.Unlock()
		return false
	}
}

func (s *swrScheduler) isInflight(locHash string) bool {
	if s == nil {
		return false
	}
	s.mu.Lock()
	_, busy := s.inflight[locHash]
	s.mu.Unlock()
	return busy
}

func (s *swrScheduler) runJob(job swrJob) {
	defer func() {
		s.mu.Lock()
		delete(s.inflight, job.locHash)
		s.mu.Unlock()
	}()

	t := s.store
	idx := t.cacheIdx
	if idx == nil || t.isClosed() {
		return
	}
	fetcher := t.getRemoteFetcher()
	if fetcher == nil {
		return
	}

	now := idx.nowFn()
	nowMs := now.UnixMilli()
	state, ok := idx.GetURLRemoteState(job.locHash)
	if !ok {
		state = urlRemoteStateRow{LocationHash: job.locHash}
	}
	if state.SWRDisabled || (state.NextCheckAt > 0 && nowMs < state.NextCheckAt) {
		return
	}

	swrStartSeq := t.nextURLWriteSeq()
	reqCtx, cancel := context.WithTimeout(t.closeCtx, remoteFetchTimeout)
	defer cancel()

	var res RemoteStreamResult
	var err error
	if condFetcher, hasCond := fetcher.(ConditionalRemoteStreamFetcher); hasCond {
		res, err = condFetcher.GetStreamConditional(reqCtx, job.location, state.UpstreamETag, state.LastModified)
	} else {
		res, err = fetcher.GetStreamWithMeta(reqCtx, job.location)
	}
	if err != nil {
		if t.closeCtx.Err() != nil {
			return
		}
		// SWR 失败保护：保留本地旧图，绝不写 neg_until，仅退避 next_check_at（6h -> 24h）
		s.recordSWRErrorBackoff(state, now)
		return
	}

	// 1. 304 Not Modified：按 RFC 9110 §15.4.5 同步更新非空验证器与 Cache-Control
	if res.StatusCode == http.StatusNotModified {
		if res.ETag != "" {
			state.UpstreamETag = res.ETag
		}
		if res.LastModified != "" {
			state.LastModified = res.LastModified
		}
		state.CheckedAt = nowMs
		state.BackoffSec = 0
		nextDur, disable := computeNextSWRInterval(res.CacheControl, state.UpstreamETag, state.LastModified, defaultSWRSoftTTL)
		state.SWRDisabled = disable
		state.NextCheckAt = now.Add(nextDur).UnixMilli()
		_ = idx.UpsertURLRemoteState(t.closeCtx, state)
		return
	}

	if res.Body == nil {
		s.recordSWRErrorBackoff(state, now)
		return
	}
	defer res.Body.Close()

	if !isAllowedRemoteImageContentType(res.ContentType) || res.ContentLength > maxRemoteImageBytes {
		s.recordSWRErrorBackoff(state, now)
		return
	}

	raw, acquired, readErr := t.readRemoteBodyWithLimitAndBufferCap(res.Body, maxRemoteImageBytes)
	if acquired > 0 {
		t.releaseRemoteBuffer(acquired)
	}
	if readErr != nil || len(raw) == 0 {
		if t.closeCtx.Err() != nil {
			return
		}
		s.recordSWRErrorBackoff(state, now)
		return
	}

	// 2. 200 OK 内容指纹短路：字节未变化则不覆写磁盘、不删旧档位，仅指数退避（7d -> 30d）
	newHash := sha256Hex(raw)
	if state.ContentHash != "" && newHash == state.ContentHash {
		if res.ETag != "" {
			state.UpstreamETag = res.ETag
		}
		if res.LastModified != "" {
			state.LastModified = res.LastModified
		}
		state.CheckedAt = nowMs
		nextBackoff := nextUnchangedBackoff(state.BackoffSec)
		state.BackoffSec = int64(nextBackoff / time.Second)
		state.NextCheckAt = now.Add(nextBackoff).UnixMilli()
		_ = idx.UpsertURLRemoteState(t.closeCtx, state)
		return
	}

	// 3. 内容确实变化：先在内存解码新图，再逐源更新所有 origin=='auto' 的目标 source_id
	tier := normalizeThumbnailSize(job.tier)
	newJPEG, buildErr := decodeRemoteImageWithFallback(reqCtx, raw, job.location, tier)
	if buildErr != nil || len(newJPEG) == 0 {
		s.recordSWRErrorBackoff(state, now)
		return
	}

	sourceIDs, listErr := idx.ListAutoSourceIDsByLocHash(t.closeCtx, job.locHash)
	if listErr != nil {
		return
	}

	anyConflict := false
	for _, sid := range sourceIDs {
		if t.closeCtx.Err() != nil {
			return
		}
		t.withSourceLock(sid, func() {
			// 锁内二次校验：期间若被 POST SaveURL 接管则合法跳过，不计冲突
			if origin, ok := idx.GetURLSourceOrigin(sid, job.locHash); ok && origin != urlOriginAuto {
				return
			}
			if t.lastPostSeqFor(sid) > swrStartSeq {
				return
			}

			target := t.urlPathWithTier(sid, job.location, tier)
			idx.RemovePendingDelete(target)

			info, writeErr := writeAtomicallyWithMtimeBump(target, newJPEG)
			if writeErr != nil {
				// Windows 句柄占用冲突：放弃本次落盘，保留旧图，不删其他档位
				anyConflict = true
				log.Printf("interweave: swr replace %s skipped due to conflict/error: %v", target, writeErr)
				return
			}

			// 新档位落盘成功后再清理同 (source_id, url-<hash16>) 键族其余旧档位
			t.removeOtherTiersInURLFamilyLocked(sid, job.locHash, filepath.Base(target))

			_ = idx.UpsertThumbEntry(t.closeCtx, thumbEntryRow{
				Filename:       filepath.Base(target),
				SourceID:       sid,
				BaseVersion:    "url-" + job.locHash,
				Tier:           tier,
				SizeBytes:      info.Size(),
				Flags:          ThumbFlagRemote,
				CreatedAt:      info.ModTime().UnixMilli(),
				LastAccessedAt: nowMs,
			})
			t.recordThumbFile(target)
			t.maybeTriggerLRU()
		})
	}

	// 严格状态推进门禁：任一目标源落盘冲突时，禁止推进验证器与 content_hash，短退避 10m 重试
	if anyConflict {
		state.NextCheckAt = now.Add(swrConflictRetryBackoff).UnixMilli()
		_ = idx.UpsertURLRemoteState(t.closeCtx, state)
		return
	}

	state.UpstreamETag = res.ETag
	state.LastModified = res.LastModified
	state.ContentHash = newHash
	state.CheckedAt = nowMs
	state.BackoffSec = 0
	nextDur, disable := computeNextSWRInterval(res.CacheControl, state.UpstreamETag, state.LastModified, defaultSWRSoftTTL)
	state.SWRDisabled = disable
	state.NextCheckAt = now.Add(nextDur).UnixMilli()
	_ = idx.UpsertURLRemoteState(t.closeCtx, state)
}

func (s *swrScheduler) recordSWRErrorBackoff(state urlRemoteStateRow, now time.Time) {
	idx := s.store.cacheIdx
	if idx == nil {
		return
	}
	nextBackoff := swrErrorBackoffFirst
	if state.BackoffSec >= int64(swrErrorBackoffFirst/time.Second) {
		nextBackoff = swrErrorBackoffMax
	}
	state.BackoffSec = int64(nextBackoff / time.Second)
	state.NextCheckAt = now.Add(nextBackoff).UnixMilli()
	_ = idx.UpsertURLRemoteState(s.store.closeCtx, state)
}

func sha256Hex(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

func nextUnchangedBackoff(prevBackoffSec int64) time.Duration {
	if prevBackoffSec >= int64(swrUnchangedBackoffFirst/time.Second) {
		return swrUnchangedBackoffMax
	}
	return swrUnchangedBackoffFirst
}

// computeNextSWRInterval 根据 Cache-Control 与验证器计算下次允许 SWR 的间隔：
// - immutable 且 max-age >= 30d -> swr_disabled = true；
// - 无 ETag 且无 Last-Modified -> 保持 swr_disabled = false，使用 7d 初始退避；
// - 其余 -> clamp(max-age, softTTL, 30d)（缺失 max-age 默认 softTTL，即 7d）。
func computeNextSWRInterval(cacheControl, etag, lastModified string, softTTL time.Duration) (time.Duration, bool) {
	if softTTL <= 0 {
		softTTL = defaultSWRSoftTTL
	}
	maxAge, hasMaxAge, immutable := parseCacheControl(cacheControl)
	if immutable && hasMaxAge && maxAge >= maxSWRInterval {
		return maxSWRInterval, true
	}
	if etag == "" && lastModified == "" {
		if hasMaxAge && maxAge > softTTL {
			if maxAge > maxSWRInterval {
				return maxSWRInterval, false
			}
			return maxAge, false
		}
		return softTTL, false
	}
	if !hasMaxAge {
		return softTTL, false
	}
	if maxAge < softTTL {
		return softTTL, false
	}
	if maxAge > maxSWRInterval {
		return maxSWRInterval, false
	}
	return maxAge, false
}

func parseCacheControl(raw string) (maxAge time.Duration, hasMaxAge bool, immutable bool) {
	for _, part := range strings.Split(raw, ",") {
		dir := strings.TrimSpace(strings.ToLower(part))
		if dir == "" {
			continue
		}
		if dir == "immutable" {
			immutable = true
			continue
		}
		if strings.HasPrefix(dir, "max-age=") {
			val := strings.Trim(strings.TrimPrefix(dir, "max-age="), `"`)
			if sec, err := strconv.ParseInt(val, 10, 64); err == nil && sec >= 0 {
				maxAge = time.Duration(sec) * time.Second
				hasMaxAge = true
			}
		}
	}
	return maxAge, hasMaxAge, immutable
}

// isPersistentRemoteFailure 判断首次抓取失败是否属于可跨重启持久化的确定性错误：
// 仅 404/410、非图像、不支持格式、超限等确定性错误持久化；
// 401/403/429/5xx、网络断开/DNS/超时仅入纯内存短负缓存，不落库。
func isPersistentRemoteFailure(err error) (bool, string) {
	if err == nil {
		return false, ""
	}
	if errors.Is(err, ErrUnsupportedThumbnail) {
		return true, "unsupported-format"
	}
	var statusErr interface{ HTTPStatus() int }
	if errors.As(err, &statusErr) {
		code := statusErr.HTTPStatus()
		if code == http.StatusNotFound || code == http.StatusGone {
			return true, "http-" + strconv.Itoa(code)
		}
		return false, ""
	}
	if errors.Is(err, errRemoteDeterministic) {
		return true, "deterministic"
	}
	return false, ""
}

// writeAtomicallyWithMtimeBump 原子写入目标路径，并在 os.Rename 之前确保临时文件的 mtime
// 严格大于旧目标文件（若相同则推进 1ms），以保证磁盘驱动 ETag 在并发 GET/HEAD 下严格单调变化。
func writeAtomicallyWithMtimeBump(target string, data []byte) (os.FileInfo, error) {
	var oldMtimeNano int64
	if oldInfo, err := os.Stat(target); err == nil {
		oldMtimeNano = oldInfo.ModTime().UnixNano()
	}

	dir := filepath.Dir(target)
	tmpFile, err := os.CreateTemp(dir, ".thumb-tmp-*")
	if err != nil {
		return nil, err
	}
	tmpPath := tmpFile.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpPath)
		}
	}()

	if _, err := tmpFile.Write(data); err != nil {
		_ = tmpFile.Close()
		return nil, err
	}
	if err := tmpFile.Close(); err != nil {
		return nil, err
	}

	tmpInfo, err := os.Stat(tmpPath)
	if err != nil {
		return nil, err
	}
	if oldMtimeNano > 0 && tmpInfo.ModTime().UnixNano() <= oldMtimeNano {
		bumped := time.Unix(0, oldMtimeNano).Add(time.Millisecond)
		_ = os.Chtimes(tmpPath, bumped, bumped)
	}

	if err := os.Rename(tmpPath, target); err != nil {
		return nil, err
	}
	cleanup = false

	info, err := os.Stat(target)
	if err != nil {
		return tmpInfo, nil
	}
	return info, nil
}
