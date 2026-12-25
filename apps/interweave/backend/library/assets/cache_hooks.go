package assets

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// OfflineSourceLister 返回当前库内所有离线本地源的 source_id 集合（只读回调，不反向依赖 core/，不改 sources.available）。
type OfflineSourceLister func(ctx context.Context) (map[string]struct{}, error)

// SyncAppVersion 在应用版本变更时清空持久化的远程负缓存并重置 SWR 错误退避（同版本重启无操作）。
// 返回本次启动是否检测到应用版本变化以及变更前已记录的旧版本（全新安装时旧版本为空串）。
func (t *ThumbnailStore) SyncAppVersion(appVersion string) (bool, string) {
	t.ensureInit()
	if t.cacheIdx == nil || strings.TrimSpace(appVersion) == "" {
		return false, ""
	}
	res, err := t.cacheIdx.ClearRemoteNegIfVersionChanged(t.closeCtx, appVersion)
	if err != nil {
		log.Printf("interweave: sync thumbnail cache app version failed: %v", err)
		return false, ""
	}
	if res.VersionChanged {
		t.mu.Lock()
		t.remoteNegCache = make(map[string]remoteNegEntry)
		t.mu.Unlock()
	}
	return res.VersionChanged, res.PreviousVersion
}

// SetOfflineSourceLister 注入只读离线本地源查询回调，供 LRU 淘汰豁免使用。
func (t *ThumbnailStore) SetOfflineSourceLister(fn OfflineSourceLister) {
	t.ensureInit()
	t.mu.Lock()
	defer t.mu.Unlock()
	t.offlineLister = fn
}

func (t *ThumbnailStore) getOfflineSourceIDs(ctx context.Context) (map[string]struct{}, error) {
	t.mu.Lock()
	lister := t.offlineLister
	t.mu.Unlock()
	if lister == nil {
		return nil, nil
	}
	return lister(ctx)
}

func (t *ThumbnailStore) nextURLWriteSeq() uint64 {
	return t.urlWriteSeq.Add(1)
}

func (t *ThumbnailStore) recordLastPostSeq(sourceID string, seq uint64) {
	t.postSeqMu.Lock()
	if t.lastPostSeq == nil {
		t.lastPostSeq = make(map[string]uint64)
	}
	if seq > t.lastPostSeq[sourceID] {
		t.lastPostSeq[sourceID] = seq
	}
	t.postSeqMu.Unlock()
}

func (t *ThumbnailStore) lastPostSeqFor(sourceID string) uint64 {
	t.postSeqMu.Lock()
	defer t.postSeqMu.Unlock()
	return t.lastPostSeq[sourceID]
}

const sourceLockStripeCount = 64

// fnv32aString 计算字符串的无分配 FNV-1a 32 位哈希，用于将 sourceID 映射到固定条带锁。
func fnv32aString(s string) uint32 {
	const (
		offset32 uint32 = 2166136261
		prime32  uint32 = 16777619
	)
	h := offset32
	for i := 0; i < len(s); i++ {
		h ^= uint32(s[i])
		h *= prime32
	}
	return h
}

// withSourceLock 对单个 sourceID 加固定 64 路条带互斥锁，协调 SWR、POST SaveURL、LRU 与 pendingDeletes。
// 使用固定条带数组替代无界 map，消除长期运行时的内存增长与全局 sourceLockMu 争用。
func (t *ThumbnailStore) withSourceLock(sourceID string, fn func()) {
	if sourceID == "" {
		fn()
		return
	}
	mu := &t.sourceLockStripes[fnv32aString(sourceID)&(sourceLockStripeCount-1)]
	mu.Lock()
	defer mu.Unlock()
	fn()
}

// urlETagForFile 构造磁盘驱动的 URL 缩略图 ETag（包含 ModTime 与 Size，GET/HEAD 零 DB 访问且严格一致）。
func urlETagForFile(baseVersion string, tier int, info os.FileInfo) string {
	if info == nil {
		return etagWithTier(baseVersion, tier)
	}
	return fmt.Sprintf(`"%s-%x-%x%s"`, baseVersion, info.ModTime().UnixNano(), info.Size(), tierSuffix(tier))
}

func (t *ThumbnailStore) openURLFile(path string, baseVersion string, tier int) (*ThumbnailAsset, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	info, statErr := f.Stat()
	if statErr != nil {
		_ = f.Close()
		return nil, statErr
	}
	return &ThumbnailAsset{
		File: f,
		Name: filepath.Base(path),
		ETag: urlETagForFile(baseVersion, tier, info),
	}, nil
}

// recordThumbIndexed 将已落盘的正式缩略图同步写入 cache.db 索引与内存离线索引，并在超配额时异步触发 LRU。
func (t *ThumbnailStore) recordThumbIndexed(target string, flags uint32) {
	t.recordThumbFile(target)
	if t.cacheIdx == nil {
		return
	}
	name := filepath.Base(target)
	sourceID, baseVer, tier, ok := parseThumbFilename(name)
	if !ok {
		return
	}
	info, err := os.Stat(target)
	if err != nil {
		return
	}
	nowMs := t.cacheIdx.nowFn().UnixMilli()
	_ = t.cacheIdx.UpsertThumbEntry(t.closeCtx, thumbEntryRow{
		Filename:       name,
		SourceID:       sourceID,
		BaseVersion:    baseVer,
		Tier:           tier,
		SizeBytes:      info.Size(),
		Flags:          flags,
		CreatedAt:      info.ModTime().UnixMilli(),
		LastAccessedAt: nowMs,
	})
	t.maybeTriggerLRU()
}

// recordThumbEntriesBatch 批量入库（供 pending-thumbnails 硬链转正使用）。
func (t *ThumbnailStore) recordThumbEntriesBatch(targets []string, flags uint32) {
	if len(targets) == 0 {
		return
	}
	for _, target := range targets {
		t.recordThumbFile(target)
	}
	if t.cacheIdx == nil {
		return
	}
	nowMs := t.cacheIdx.nowFn().UnixMilli()
	rows := make([]thumbEntryRow, 0, len(targets))
	for _, target := range targets {
		name := filepath.Base(target)
		sourceID, baseVer, tier, ok := parseThumbFilename(name)
		if !ok {
			continue
		}
		info, err := os.Stat(target)
		if err != nil {
			continue
		}
		rows = append(rows, thumbEntryRow{
			Filename:       name,
			SourceID:       sourceID,
			BaseVersion:    baseVer,
			Tier:           tier,
			SizeBytes:      info.Size(),
			Flags:          flags,
			CreatedAt:      info.ModTime().UnixMilli(),
			LastAccessedAt: nowMs,
		})
	}
	if len(rows) > 0 {
		_ = t.cacheIdx.UpsertThumbEntriesBatch(t.closeCtx, rows)
		t.maybeTriggerLRU()
	}
}

func (t *ThumbnailStore) maybeTriggerLRU() {
	if t.cacheIdx == nil || !t.cacheIdx.ShouldTriggerLRU() || t.isClosed() {
		return
	}
	t.ensureInit()
	t.wg.Add(1)
	go func() {
		defer t.wg.Done()
		if t.closeCtx.Err() != nil {
			return
		}
		// 顺手排空 Windows 遗留的 pendingDeletes
		t.cacheIdx.DrainPendingDeletes(t.closeCtx, t.withSourceLock, t.forgetCachedThumbCAS)
		offlineIDs, err := t.getOfflineSourceIDs(t.closeCtx)
		if err != nil {
			log.Printf("interweave: offline source lister failed, skipping LRU eviction: %v", err)
			return
		}
		_, _ = t.cacheIdx.RunLRUEviction(t.closeCtx, offlineIDs, t.withSourceLock, t.forgetCachedThumbCAS)
	}()
}

// removeOtherTiersInURLFamilyLocked 在已持有 sourceID 锁的前提下，删除同 (source_id, url-<hash16>) 键族下除 keepName 外的其余旧档位；
// 绝不跨键族误删 .art- 音频封面。严格遵循先删盘成功再删库，Windows 共享冲突入 pendingDeletes。
func (t *ThumbnailStore) removeThumbFileOrEnqueue(fullPath, sourceID, name string) {
	info, statErr := os.Stat(fullPath)
	if errors.Is(statErr, os.ErrNotExist) {
		if t.cacheIdx != nil {
			_ = t.cacheIdx.DeleteThumbEntry(t.closeCtx, name)
		}
		return
	}
	if rmErr := os.Remove(fullPath); rmErr == nil || errors.Is(rmErr, os.ErrNotExist) {
		if t.cacheIdx != nil {
			_ = t.cacheIdx.DeleteThumbEntry(t.closeCtx, name)
		}
		t.forgetCachedThumbCAS(sourceID, name)
	} else if t.cacheIdx != nil && statErr == nil {
		t.cacheIdx.AddPendingDelete(pendingDeleteItem{
			Path:                fullPath,
			SourceID:            sourceID,
			ExpectedModTimeNano: info.ModTime().UnixNano(),
			ExpectedSize:        info.Size(),
		})
	}
}

func (t *ThumbnailStore) removeOtherTiersInURLFamilyLocked(sourceID, locHash, keepName string) {
	baseVer := "url-" + locHash
	for _, cand := range thumbnailSizeTiers {
		name := fmt.Sprintf("%s.%s%s.jpg", sourceID, baseVer, tierSuffix(cand))
		if name == keepName {
			continue
		}
		t.removeThumbFileOrEnqueue(filepath.Join(t.dir, name), sourceID, name)
	}
}

// InvalidateURLNegCache 清除指定远程 URL 的内存与持久化负缓存（供单源手动刷新或重试调用）。
func (t *ThumbnailStore) InvalidateURLNegCache(location string) {
	locHash := locationHash(location)
	t.clearRemoteNegCache(locHash)
	if t.cacheIdx != nil {
		_ = t.cacheIdx.ClearRemoteNeg(t.closeCtx, locHash)
	}
}

// initRemoteStateAfterFirstFetch 在首次成功抓取远程静态图片后初始化 url_source_state 与 url_remote_state（持 source 锁防止覆盖并发 POST）。
func (t *ThumbnailStore) initRemoteStateAfterFirstFetch(sourceID, locHash string, startSeq uint64, resMeta remoteFetchMeta, raw []byte) {
	idx := t.cacheIdx
	if idx == nil {
		return
	}
	guardedOut := false
	t.withSourceLock(sourceID, func() {
		if t.lastPostSeqFor(sourceID) > startSeq {
			guardedOut = true
			return
		}
		if origin, ok := idx.GetURLSourceOrigin(sourceID, locHash); ok && origin == urlOriginPost {
			guardedOut = true
			return
		}
		_ = idx.UpsertURLSourceState(t.closeCtx, sourceID, locHash, urlOriginAuto)
	})
	if guardedOut {
		return
	}

	now := idx.nowFn()
	nowMs := now.UnixMilli()
	nextDur, disable := computeNextSWRInterval(resMeta.cacheControl, resMeta.etag, resMeta.lastModified, defaultSWRSoftTTL)
	var backoffSec int64
	if !disable && resMeta.etag == "" && resMeta.lastModified == "" {
		backoffSec = int64(nextDur / time.Second)
	}
	_ = idx.UpsertURLRemoteState(t.closeCtx, urlRemoteStateRow{
		LocationHash: locHash,
		UpstreamETag: resMeta.etag,
		LastModified: resMeta.lastModified,
		ContentHash:  sha256Hex(raw),
		CheckedAt:    nowMs,
		NextCheckAt:  now.Add(nextDur).UnixMilli(),
		BackoffSec:   backoffSec,
		SWRDisabled:  disable,
	})
}

// maybeScheduleImageSWR 在远程静态图片磁盘命中时，零阻塞检查热缓存并按需向有界 SWR 工作池投递后台回源任务。
func (t *ThumbnailStore) maybeScheduleImageSWR(sourceID, location string, tier int) {
	idx := t.cacheIdx
	if idx == nil || t.swr == nil || t.isClosed() || !isHTTPURL(location) {
		return
	}
	locHash := locationHash(location)
	if origin, ok := idx.GetURLSourceOrigin(sourceID, locHash); ok && origin != urlOriginAuto {
		return
	}
	state, ok := idx.GetURLRemoteState(locHash)
	if !ok {
		return
	}
	if state.SWRDisabled {
		return
	}
	nowMs := idx.nowFn().UnixMilli()
	if state.NextCheckAt > 0 && nowMs < state.NextCheckAt {
		return
	}
	t.swr.TryEnqueue(location, locHash, tier)
}

func isURLArtworkFilename(name string) bool {
	_, baseVer, _, ok := parseThumbFilename(name)
	return ok && strings.HasPrefix(baseVer, "art-")
}

func (t *ThumbnailStore) openURLAssetOrMemory(target, baseVer string, tier int, data []byte) *ThumbnailAsset {
	if asset, err := t.openURLFile(target, baseVer, tier); err == nil {
		return asset
	}
	return t.openOrMemoryAsset(target, etagWithTier(baseVer, tier), data, false)
}
