package assets

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestCacheIndexCorruptRebuildAndBackfill(t *testing.T) {
	dir := t.TempDir()
	// 预先放两张磁盘缩略图（本地 + 远程 URL）和一个损坏的 cache.db
	localName := "src-local.100-200.jpg"
	urlName := "src-url.url-0123456789abcdef.jpg"
	artName := "src-art.art-fedcba9876543210.jpg"
	jpg := mustJPEGBytes(t, 320, 200)
	for _, n := range []string{localName, urlName, artName} {
		if err := os.WriteFile(filepath.Join(dir, n), jpg, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(dir, cacheDBFilename), []byte("not-a-valid-sqlite-database"), 0o600); err != nil {
		t.Fatal(err)
	}

	idx, rebuilt, err := openCacheIndex(dir, cacheIndexOptions{})
	if err != nil {
		t.Fatalf("openCacheIndex rebuild failed: %v", err)
	}
	defer idx.Close(time.Second)

	if !rebuilt {
		t.Fatal("expected rebuilt=true for corrupt cache.db")
	}

	// 等待异步回填的最终承诺效果：磁盘字节统计与 url_remote_state 均落库。
	wantBytes := int64(3 * len(jpg))
	startedAt := time.Now()
	deadline := startedAt.Add(3 * time.Second)
	var state urlRemoteStateRow
	var hasRemoteState bool
	for time.Now().Before(deadline) {
		state, hasRemoteState = idx.GetURLRemoteState("0123456789abcdef")
		if idx.TotalBytes() == wantBytes && hasRemoteState {
			break
		}
		time.Sleep(15 * time.Millisecond)
	}
	if got := idx.TotalBytes(); got != wantBytes || !hasRemoteState {
		t.Fatalf(
			"backfill did not finish within %v: TotalBytes=%d (want %d), hasRemoteState=%v",
			time.Since(startedAt), got, wantBytes, hasRemoteState,
		)
	}
	// 远程 URL 应带抖动 next_check_at（大于当前时间，防重建回源风暴）
	if state.NextCheckAt <= 0 {
		t.Fatalf("expected jittered NextCheckAt > 0, got %d", state.NextCheckAt)
	}
}

func TestCacheIndexTotalBytesDeltaOnOverwrite(t *testing.T) {
	dir := t.TempDir()
	idx, _, err := openCacheIndex(dir, cacheIndexOptions{})
	if err != nil {
		t.Fatal(err)
	}
	defer idx.Close(time.Second)

	ctx := context.Background()
	if err := idx.UpsertThumbEntry(ctx, thumbEntryRow{
		Filename:    "s1.url-aaaa1111bbbb2222.jpg",
		SourceID:    "s1",
		BaseVersion: "url-aaaa1111bbbb2222",
		Tier:        320,
		SizeBytes:   1000,
	}); err != nil {
		t.Fatal(err)
	}
	if got := idx.TotalBytes(); got != 1000 {
		t.Fatalf("after first upsert TotalBytes=%d, want 1000", got)
	}

	// 同 filename 覆写为 1600 字节，totalBytes 应仅增加差值 600（总计 1600，而非 2600）
	if err := idx.UpsertThumbEntry(ctx, thumbEntryRow{
		Filename:    "s1.url-aaaa1111bbbb2222.jpg",
		SourceID:    "s1",
		BaseVersion: "url-aaaa1111bbbb2222",
		Tier:        320,
		SizeBytes:   1600,
	}); err != nil {
		t.Fatal(err)
	}
	if got := idx.TotalBytes(); got != 1600 {
		t.Fatalf("after overwrite TotalBytes=%d, want 1600", got)
	}

	// 删除后归零，重复删除不得变负
	if err := idx.DeleteThumbEntry(ctx, "s1.url-aaaa1111bbbb2222.jpg"); err != nil {
		t.Fatal(err)
	}
	if err := idx.DeleteThumbEntry(ctx, "s1.url-aaaa1111bbbb2222.jpg"); err != nil {
		t.Fatal(err)
	}
	if got := idx.TotalBytes(); got != 0 {
		t.Fatalf("after double delete TotalBytes=%d, want 0", got)
	}
}

func TestCacheIndexLRUEvictionProtectsOfflinePostAndVideoMaster(t *testing.T) {
	dir := t.TempDir()
	idx, _, err := openCacheIndex(dir, cacheIndexOptions{
		highWaterBytes: 5000,
		lowWaterBytes:  3500,
		lruCoolDown:    time.Millisecond,
	})
	if err != nil {
		t.Fatal(err)
	}
	defer idx.Close(time.Second)

	writeFile := func(name string, size int) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(dir, name), make([]byte, size), 0o600); err != nil {
			t.Fatal(err)
		}
	}

	// 1. 离线本地源（仅有 640 档，无 <=320 档）-> 必须豁免保护最后 1 份
	fOffline := "src-offline.1-1-s640.jpg"
	writeFile(fOffline, 1200)
	// 2. 前端 POST 封面 -> 必须豁免
	fPost := "src-post.url-1111222233334444.jpg"
	writeFile(fPost, 1200)
	// 3. 远程视频唯一 1280 master -> 必须豁免
	fVideoMaster := "src-vid.url-5555666677778888-s1280.jpg"
	writeFile(fVideoMaster, 1200)
	// 4. 在线普通图片高档位（1280）与基础档（320）-> 高档位应最先被淘汰
	fOnlineHigh := "src-online.2-2-s1280.jpg"
	writeFile(fOnlineHigh, 1500)
	fOnlineBase := "src-online.2-2.jpg"
	writeFile(fOnlineBase, 800)

	ctx := context.Background()
	rows := []thumbEntryRow{
		{Filename: fOffline, SourceID: "src-offline", BaseVersion: "1-1", Tier: 640, SizeBytes: 1200, Flags: 0, LastAccessedAt: 100},
		{Filename: fPost, SourceID: "src-post", BaseVersion: "url-1111222233334444", Tier: 320, SizeBytes: 1200, Flags: ThumbFlagRemote | ThumbFlagUserPost, LastAccessedAt: 101},
		{Filename: fVideoMaster, SourceID: "src-vid", BaseVersion: "url-5555666677778888", Tier: 1280, SizeBytes: 1200, Flags: ThumbFlagRemote | ThumbFlagVideoMaster, LastAccessedAt: 102},
		{Filename: fOnlineHigh, SourceID: "src-online", BaseVersion: "2-2", Tier: 1280, SizeBytes: 1500, Flags: 0, LastAccessedAt: 200},
		{Filename: fOnlineBase, SourceID: "src-online", BaseVersion: "2-2", Tier: 320, SizeBytes: 800, Flags: 0, LastAccessedAt: 201},
	}
	if err := idx.UpsertThumbEntriesBatch(ctx, rows); err != nil {
		t.Fatal(err)
	}
	if idx.TotalBytes() != 5900 {
		t.Fatalf("initial TotalBytes=%d, want 5900", idx.TotalBytes())
	}

	offlineSet := map[string]struct{}{"src-offline": {}}
	freed, err := idx.RunLRUEviction(ctx, offlineSet, func(_ string, fn func()) { fn() }, nil)
	if err != nil {
		t.Fatalf("RunLRUEviction: %v", err)
	}
	if freed < 1500 {
		t.Fatalf("expected freed >= 1500, got %d", freed)
	}

	// 在线高档位必须被淘汰
	if _, err := os.Stat(filepath.Join(dir, fOnlineHigh)); !os.IsNotExist(err) {
		t.Fatalf("expected online high tier %s to be evicted", fOnlineHigh)
	}
	// 三类豁免文件必须全部存活
	for _, keep := range []string{fOffline, fPost, fVideoMaster} {
		if _, err := os.Stat(filepath.Join(dir, keep)); err != nil {
			t.Fatalf("expected protected file %s to survive LRU, stat err=%v", keep, err)
		}
	}
}

func TestCacheIndexPendingDeletesAntiABA(t *testing.T) {
	dir := t.TempDir()
	idx, _, err := openCacheIndex(dir, cacheIndexOptions{})
	if err != nil {
		t.Fatal(err)
	}
	defer idx.Close(time.Second)

	target := filepath.Join(dir, "s1.url-aaaa1111bbbb2222.jpg")
	if err := os.WriteFile(target, []byte("old-image"), 0o600); err != nil {
		t.Fatal(err)
	}
	oldInfo, err := os.Stat(target)
	if err != nil {
		t.Fatal(err)
	}

	// 入队待删（记录旧 ModTime 与旧 Size）
	idx.AddPendingDelete(pendingDeleteItem{
		Path:                target,
		SourceID:            "s1",
		ExpectedModTimeNano: oldInfo.ModTime().UnixNano(),
		ExpectedSize:        oldInfo.Size(),
	})

	// 模拟新写入覆盖同路径（ABA 场景）
	if _, err := writeAtomicallyWithMtimeBump(target, []byte("new-larger-image-bytes")); err != nil {
		t.Fatal(err)
	}

	// 执行延迟删除重试：因 ModTime/Size 不匹配，必须放弃删除、保护新图
	idx.DrainPendingDeletes(context.Background(), func(_ string, fn func()) { fn() }, nil)
	gotBytes, err := os.ReadFile(target)
	if err != nil {
		t.Fatalf("new file was mistakenly deleted by pendingDeletes: %v", err)
	}
	if string(gotBytes) != "new-larger-image-bytes" {
		t.Fatalf("unexpected file content: %q", string(gotBytes))
	}
}

func BenchmarkCacheIndexBatchUpdate200At50kRows(b *testing.B) {
	dir := b.TempDir()
	idx, _, err := openCacheIndex(dir, cacheIndexOptions{
		accessFlushEvery: time.Hour,
	})
	if err != nil {
		b.Fatal(err)
	}
	defer idx.Close(2 * time.Second)

	// 预填 50,000 行缩略图索引，验证 idx_thumb_lru 单列索引下的 200 条批量 UPDATE 耗时
	ctx := context.Background()
	const totalRows = 50000
	const chunkSize = 2000
	for start := 0; start < totalRows; start += chunkSize {
		batch := make([]thumbEntryRow, 0, chunkSize)
		for i := start; i < start+chunkSize; i++ {
			batch = append(batch, thumbEntryRow{
				Filename:       fmt.Sprintf("src-%05d.100-200.jpg", i),
				SourceID:       fmt.Sprintf("src-%05d", i),
				BaseVersion:    "100-200",
				Tier:           320,
				SizeBytes:      20480,
				CreatedAt:      int64(i + 1),
				LastAccessedAt: int64(i + 1),
			})
		}
		if err := idx.UpsertThumbEntriesBatch(ctx, batch); err != nil {
			b.Fatalf("seed batch %d: %v", start, err)
		}
	}

	b.ResetTimer()
	for iter := 0; iter < b.N; iter++ {
		base := (iter * 200) % (totalRows - 200)
		for j := 0; j < 200; j++ {
			idx.TouchAccess(fmt.Sprintf("src-%05d.100-200.jpg", base+j))
		}
		idx.flushPendingAccess()
	}
}

func TestFullDiskAuditPreservesPostAndVideoMasterFlags(t *testing.T) {
	dir := t.TempDir()
	idx, _, err := openCacheIndex(dir, cacheIndexOptions{})
	if err != nil {
		t.Fatal(err)
	}
	defer idx.Close(time.Second)

	fPost := "src-post.url-1111222233334444.jpg"
	fMaster := "src-vid.url-5555666677778888-s1280.jpg"
	jpg := mustJPEGBytes(t, 320, 200)
	for _, n := range []string{fPost, fMaster} {
		if err := os.WriteFile(filepath.Join(dir, n), jpg, 0o600); err != nil {
			t.Fatal(err)
		}
	}

	ctx := context.Background()
	if err := idx.UpsertThumbEntriesBatch(ctx, []thumbEntryRow{
		{Filename: fPost, SourceID: "src-post", BaseVersion: "url-1111222233334444", Tier: 320, SizeBytes: int64(len(jpg)), Flags: ThumbFlagRemote | ThumbFlagUserPost},
		{Filename: fMaster, SourceID: "src-vid", BaseVersion: "url-5555666677778888", Tier: 1280, SizeBytes: int64(len(jpg)), Flags: ThumbFlagRemote | ThumbFlagVideoMaster},
	}); err != nil {
		t.Fatal(err)
	}

	byID := map[string]thumbnailPruneEntry{
		"src-post": {SourceID: "src-post", Versions: map[string]struct{}{"url-1111222233334444": {}}},
		"src-vid":  {SourceID: "src-vid", Versions: map[string]struct{}{"url-5555666677778888": {}}},
	}
	idx.runFullDiskAudit(ctx, byID, func(_ string, fn func()) { fn() }, nil)

	var postFlags, masterFlags int64
	if err := idx.readDB.QueryRow(`SELECT flags FROM thumb_entries WHERE filename = ?`, fPost).Scan(&postFlags); err != nil {
		t.Fatal(err)
	}
	if err := idx.readDB.QueryRow(`SELECT flags FROM thumb_entries WHERE filename = ?`, fMaster).Scan(&masterFlags); err != nil {
		t.Fatal(err)
	}
	if uint32(postFlags)&ThumbFlagUserPost == 0 {
		t.Fatalf("full disk audit wiped ThumbFlagUserPost: flags=%d", postFlags)
	}
	if uint32(masterFlags)&ThumbFlagVideoMaster == 0 {
		t.Fatalf("full disk audit wiped ThumbFlagVideoMaster: flags=%d", masterFlags)
	}
}

func TestPruneURLMetaTablesDropsOldURLWhenSourceLocationChanges(t *testing.T) {
	dir := t.TempDir()
	idx, _, err := openCacheIndex(dir, cacheIndexOptions{})
	if err != nil {
		t.Fatal(err)
	}
	defer idx.Close(time.Second)

	ctx := context.Background()
	oldHash := "1111222233334444"
	newHash := "0000111122223333"
	if err := idx.UpsertURLSourceState(ctx, "src-1", oldHash, urlOriginPost); err != nil {
		t.Fatal(err)
	}
	if err := idx.UpsertURLSourceState(ctx, "src-1", newHash, urlOriginAuto); err != nil {
		t.Fatal(err)
	}

	byID := map[string]thumbnailPruneEntry{
		"src-1": {
			SourceID: "src-1",
			Versions: map[string]struct{}{"url-" + newHash: {}},
		},
	}
	idx.pruneURLMetaTables(ctx, byID, map[string]struct{}{newHash: {}})

	if _, ok := idx.GetURLSourceOrigin("src-1", oldHash); ok {
		t.Fatal("expected old url_source_state row to be pruned when source URL changed")
	}
	if origin, ok := idx.GetURLSourceOrigin("src-1", newHash); !ok || origin != urlOriginAuto {
		t.Fatalf("expected new url_source_state row preserved, got ok=%v origin=%q", ok, origin)
	}
}

func TestFullDiskAuditInfersVideoMasterAndUserPostFromMissingRow(t *testing.T) {
	dir := t.TempDir()
	idx, _, err := openCacheIndex(dir, cacheIndexOptions{})
	if err != nil {
		t.Fatal(err)
	}
	defer idx.Close(time.Second)

	locHash := "7777888899990000"
	filename := "src-vid-post.url-" + locHash + "-s1280.jpg"
	jpg := mustJPEGBytes(t, 1280, 720)
	if err := os.WriteFile(filepath.Join(dir, filename), jpg, 0o600); err != nil {
		t.Fatal(err)
	}

	ctx := context.Background()
	// thumb_entries 缺失该行，仅 url_source_state 记有 origin='post'，且 byID 标记为远程视频
	if err := idx.UpsertURLSourceState(ctx, "src-vid-post", locHash, urlOriginPost); err != nil {
		t.Fatal(err)
	}
	byID := map[string]thumbnailPruneEntry{
		"src-vid-post": {
			SourceID:      "src-vid-post",
			IsRemoteVideo: true,
			Versions:      map[string]struct{}{"url-" + locHash: {}},
		},
	}
	idx.runFullDiskAudit(ctx, byID, func(_ string, fn func()) { fn() }, nil)

	var flags int64
	if err := idx.readDB.QueryRow(`SELECT flags FROM thumb_entries WHERE filename = ?`, filename).Scan(&flags); err != nil {
		t.Fatal(err)
	}
	if uint32(flags)&ThumbFlagVideoMaster == 0 || uint32(flags)&ThumbFlagUserPost == 0 {
		t.Fatalf("expected audit to infer both ThumbFlagVideoMaster and ThumbFlagUserPost, got flags=%d", flags)
	}
}

func TestRebuildBackfillProtectsRemoteMasterFromLRU(t *testing.T) {
	dir := t.TempDir()
	// 写入损坏的 cache.db 触发重建 + startAsyncBackfillFromDisk
	if err := os.WriteFile(filepath.Join(dir, cacheDBFilename), []byte("corrupted-sqlite-header"), 0o600); err != nil {
		t.Fatal(err)
	}

	masterFilename := "src-vid.url-5555666677778888-s1280.jpg"
	evictionCandidate := "src-img.url-1111222233334444-s640.jpg"
	masterBytes := mustJPEGBytes(t, 1280, 720)
	candidateBytes := mustJPEGBytes(t, 640, 480)
	if err := os.WriteFile(filepath.Join(dir, masterFilename), masterBytes, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, evictionCandidate), candidateBytes, 0o600); err != nil {
		t.Fatal(err)
	}

	idx, rebuilt, err := openCacheIndex(dir, cacheIndexOptions{
		highWaterBytes: int64(len(masterBytes)) + 1,
		lowWaterBytes:  int64(len(masterBytes)),
	})
	if err != nil {
		t.Fatal(err)
	}
	defer idx.Close(time.Second)
	if !rebuilt {
		t.Fatal("expected corrupted cache.db to trigger rebuild")
	}
	wantTotal := int64(len(masterBytes) + len(candidateBytes))
	start := time.Now()
	deadline := start.Add(3 * time.Second)
	for time.Now().Before(deadline) {
		if idx.TotalBytes() == wantTotal {
			break
		}
		time.Sleep(15 * time.Millisecond)
	}
	if got := idx.TotalBytes(); got != wantTotal {
		t.Fatalf("timed out after %v waiting for rebuild backfill: TotalBytes=%d, want %d", time.Since(start), got, wantTotal)
	}

	var masterFlags int64
	if err := idx.readDB.QueryRow(`SELECT flags FROM thumb_entries WHERE filename = ?`, masterFilename).Scan(&masterFlags); err != nil {
		t.Fatal(err)
	}
	if uint32(masterFlags)&ThumbFlagVideoMaster == 0 {
		t.Fatalf("expected rebuild backfill to set ThumbFlagVideoMaster, got flags=%d", masterFlags)
	}

	if _, err := idx.RunLRUEviction(context.Background(), nil, func(_ string, fn func()) { fn() }, nil); err != nil {
		t.Fatalf("RunLRUEviction: %v", err)
	}
	if _, statErr := os.Stat(filepath.Join(dir, masterFilename)); statErr != nil {
		t.Fatalf("expected unique remote master preserved after rebuild LRU: %v", statErr)
	}
	if _, statErr := os.Stat(filepath.Join(dir, evictionCandidate)); !os.IsNotExist(statErr) {
		t.Fatalf("expected non-master high-tier entry evicted, statErr=%v", statErr)
	}
}

func TestClearRemoteNegIfVersionChanged(t *testing.T) {
	dir := t.TempDir()
	now := time.Date(2026, 6, 1, 12, 0, 0, 0, time.UTC)
	idx, _, err := openCacheIndex(dir, cacheIndexOptions{
		nowFn: func() time.Time { return now },
	})
	if err != nil {
		t.Fatal(err)
	}
	defer idx.Close(time.Second)

	ctx := context.Background()
	negHash := "abcdef0123456789"
	swrErrHash := "1111222233334444"
	swrUnchangedHash := "5555666677778888"
	swrDisabledHash := "9999aaaabbbbcccc"

	if err := idx.UpsertURLRemoteState(ctx, urlRemoteStateRow{
		LocationHash: negHash,
		UpstreamETag: `"v1"`,
		LastModified: "Mon, 01 Jun 2026 00:00:00 GMT",
		ContentHash:  "sha256-aaa",
		NegUntil:     now.Add(time.Hour).UnixMilli(),
		FailReason:   "status_404",
	}); err != nil {
		t.Fatal(err)
	}
	// SWR 错误退避（24h）：应在版本升级时重置 backoff_sec 与 next_check_at，保留验证器。
	if err := idx.UpsertURLRemoteState(ctx, urlRemoteStateRow{
		LocationHash: swrErrHash,
		UpstreamETag: `"v2"`,
		ContentHash:  "sha256-bbb",
		NextCheckAt:  now.Add(swrErrorBackoffMax).UnixMilli(),
		BackoffSec:   int64(swrErrorBackoffMax / time.Second),
	}); err != nil {
		t.Fatal(err)
	}
	// SWR 正常未变更退避（7d）：升级时应保留。
	unchangedNext := now.Add(swrUnchangedBackoffFirst).UnixMilli()
	if err := idx.UpsertURLRemoteState(ctx, urlRemoteStateRow{
		LocationHash: swrUnchangedHash,
		NextCheckAt:  unchangedNext,
		BackoffSec:   int64(swrUnchangedBackoffFirst / time.Second),
	}); err != nil {
		t.Fatal(err)
	}
	// immutable 禁用 SWR 行：升级时应保留。
	disabledNext := now.Add(maxSWRInterval).UnixMilli()
	if err := idx.UpsertURLRemoteState(ctx, urlRemoteStateRow{
		LocationHash: swrDisabledHash,
		NextCheckAt:  disabledNext,
		BackoffSec:   int64(swrErrorBackoffFirst / time.Second),
		SWRDisabled:  true,
	}); err != nil {
		t.Fatal(err)
	}

	// 首次升级自未记录 app_version 的旧库：清空负缓存 + 重置 SWR 错误退避。
	res, err := idx.ClearRemoteNegIfVersionChanged(ctx, "0.1.5")
	if err != nil {
		t.Fatalf("ClearRemoteNegIfVersionChanged(0.1.5): %v", err)
	}
	if !res.VersionChanged || res.ClearedNeg != 1 || res.ResetSWRErrors != 1 {
		t.Fatalf("unexpected result: %+v", res)
	}
	state, ok := idx.GetURLRemoteState(negHash)
	if !ok || state.NegUntil != 0 || state.FailReason != "" || state.UpstreamETag != `"v1"` || state.ContentHash != "sha256-aaa" {
		t.Fatalf("unexpected negHash state after upgrade: ok=%v state=%+v", ok, state)
	}
	errState, ok := idx.GetURLRemoteState(swrErrHash)
	if !ok || errState.BackoffSec != 0 || errState.NextCheckAt != 0 || errState.UpstreamETag != `"v2"` || errState.ContentHash != "sha256-bbb" {
		t.Fatalf("expected SWR error backoff reset with validators preserved, got ok=%v state=%+v", ok, errState)
	}
	unchangedState, _ := idx.GetURLRemoteState(swrUnchangedHash)
	if unchangedState.NextCheckAt != unchangedNext || unchangedState.BackoffSec != int64(swrUnchangedBackoffFirst/time.Second) {
		t.Fatalf("expected 7d unchanged backoff preserved, got %+v", unchangedState)
	}
	disabledState, _ := idx.GetURLRemoteState(swrDisabledHash)
	if !disabledState.SWRDisabled || disabledState.NextCheckAt != disabledNext {
		t.Fatalf("expected swr_disabled row preserved, got %+v", disabledState)
	}

	// 同版本重启：不清空新写入的负缓存与 SWR 错误退避。
	negUntil := now.Add(time.Hour).UnixMilli()
	if err := idx.RecordRemoteNeg(ctx, negHash, time.UnixMilli(negUntil), "unsupported"); err != nil {
		t.Fatal(err)
	}
	errNext := now.Add(swrErrorBackoffFirst).UnixMilli()
	if err := idx.UpsertURLRemoteState(ctx, urlRemoteStateRow{
		LocationHash: swrErrHash,
		NextCheckAt:  errNext,
		BackoffSec:   int64(swrErrorBackoffFirst / time.Second),
	}); err != nil {
		t.Fatal(err)
	}
	res, err = idx.ClearRemoteNegIfVersionChanged(ctx, "0.1.5")
	if err != nil {
		t.Fatalf("ClearRemoteNegIfVersionChanged(same 0.1.5): %v", err)
	}
	if res.VersionChanged || res.ClearedNeg != 0 || res.ResetSWRErrors != 0 {
		t.Fatalf("expected no-op on same version, got %+v", res)
	}
	state, _ = idx.GetURLRemoteState(negHash)
	if state.NegUntil != negUntil {
		t.Fatalf("expected same-version neg cache intact, got %+v", state)
	}
	errState, _ = idx.GetURLRemoteState(swrErrHash)
	if errState.NextCheckAt != errNext || errState.BackoffSec != int64(swrErrorBackoffFirst/time.Second) {
		t.Fatalf("expected same-version SWR error backoff intact, got %+v", errState)
	}

	// 版本升级：自动清空负缓存并重置 6h SWR 错误退避。
	res, err = idx.ClearRemoteNegIfVersionChanged(ctx, "0.1.6")
	if err != nil {
		t.Fatalf("ClearRemoteNegIfVersionChanged(0.1.6): %v", err)
	}
	if !res.VersionChanged || res.ClearedNeg != 1 || res.ResetSWRErrors != 1 {
		t.Fatalf("unexpected upgrade result: %+v", res)
	}
	state, _ = idx.GetURLRemoteState(negHash)
	if state.NegUntil != 0 || state.FailReason != "" {
		t.Fatalf("expected upgrade to clear neg cache, got %+v", state)
	}
	errState, _ = idx.GetURLRemoteState(swrErrHash)
	if errState.BackoffSec != 0 || errState.NextCheckAt != 0 {
		t.Fatalf("expected upgrade to reset SWR error backoff, got %+v", errState)
	}
}

func TestSQLiteDSNWindowsDrivePath(t *testing.T) {
	winDSN := sqliteDSN(`C:\Users\grey\AppData\Local\interweave\thumbnails\cache.db`, false, 5000)
	if !strings.HasPrefix(winDSN, "file:///C:/Users/grey/AppData/Local/interweave/thumbnails/cache.db?") {
		t.Fatalf("unexpected Windows DSN: %q", winDSN)
	}
	if strings.Contains(winDSN, `\`) {
		t.Fatalf("Windows DSN must not contain backslashes: %q", winDSN)
	}
	if strings.HasPrefix(winDSN, "file:C:") || strings.HasPrefix(winDSN, "file://C:") {
		t.Fatalf("Windows DSN must not treat drive letter as URI authority: %q", winDSN)
	}

	unixDSN := sqliteDSN("/tmp/interweave/cache.db", true, 5000)
	if !strings.HasPrefix(unixDSN, "file:///tmp/interweave/cache.db?") {
		t.Fatalf("unexpected Unix DSN: %q", unixDSN)
	}
}
