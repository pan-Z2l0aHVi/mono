package assets

import (
	"bytes"
	"context"
	"errors"
	"image/jpeg"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

type fakeRemoteFetcher struct {
	fn func(ctx context.Context, targetURL string) (RemoteStreamResult, error)
}

func (f fakeRemoteFetcher) GetStreamWithMeta(ctx context.Context, targetURL string) (RemoteStreamResult, error) {
	return f.fn(ctx, targetURL)
}

func mustJPEGBytes(t *testing.T, w, h int) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, gradientImage(w, h), &jpeg.Options{Quality: 90}); err != nil {
		t.Fatalf("encode jpeg %dx%d: %v", w, h, err)
	}
	return buf.Bytes()
}

func decodeJPEGDimensions(t *testing.T, data []byte) (int, int) {
	t.Helper()
	cfg, err := jpeg.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		t.Fatalf("decode jpeg config: %v", err)
	}
	return cfg.Width, cfg.Height
}

func TestParseThumbnailSizeTiersAndClamp(t *testing.T) {
	cases := []struct {
		raw  string
		want int
	}{
		{"", 320},
		{"abc", 320},
		{"0", 320},
		{"-100", 320},
		{"40", 80},
		{"80", 80},
		{"81", 160},
		{"160", 160},
		{"161", 320},
		{"320", 320},
		{"480", 640},
		{"640", 640},
		{"720", 960},
		{"960", 960},
		{"1080", 1280},
		{"1280", 1280},
		{"4096", 1280},
	}
	for _, tc := range cases {
		url := ThumbnailPathPrefix + "src-1"
		if tc.raw != "" {
			url += "?size=" + tc.raw
		}
		req := httptest.NewRequest(http.MethodGet, url, nil)
		if got := parseThumbnailSize(req); got != tc.want {
			t.Errorf("size=%q: got %d, want %d", tc.raw, got, tc.want)
		}
	}
}

func TestDynamicThumbnailLocalScalingDownsampleAndHead(t *testing.T) {
	db := openTestDB(t)
	dir := t.TempDir()
	imgPath := filepath.Join(dir, "wide.jpg")
	if err := os.WriteFile(imgPath, mustJPEGBytes(t, 2000, 1000), 0o600); err != nil {
		t.Fatal(err)
	}
	insertFileSource(t, db, "src-wide", imgPath)

	thumbs, err := NewThumbnailStore(filepath.Join(dir, "thumbs"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(thumbs.Close)

	var buildCalls atomic.Int32
	origBuild := buildThumbnailFn
	buildThumbnailFn = func(path string) ([]byte, error) {
		buildCalls.Add(1)
		return origBuild(path)
	}
	t.Cleanup(func() { buildThumbnailFn = origBuild })

	h := NewHandler(storage.SourceStore{}, db.SqlDB(), NewPendingPreviewRegistry(), thumbs, nil)
	t.Cleanup(h.Close)

	// 1. 请求 1280 档位：应生成 1280x640，且 HEAD ?size=640 严格返回 404（不触发构建）
	rec1280 := httptest.NewRecorder()
	h.ServeHTTP(rec1280, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+"src-wide?size=1280", nil))
	if rec1280.Code != http.StatusOK {
		t.Fatalf("GET 1280 status=%d, want 200", rec1280.Code)
	}
	if cc := rec1280.Header().Get("Cache-Control"); cc != "no-cache" {
		t.Fatalf("GET 1280 Cache-Control=%q, want no-cache", cc)
	}
	w, ht := decodeJPEGDimensions(t, rec1280.Body.Bytes())
	if w != 1280 || ht != 640 {
		t.Fatalf("GET 1280 dims=%dx%d, want 1280x640", w, ht)
	}

	head640 := httptest.NewRecorder()
	h.ServeHTTP(head640, httptest.NewRequest(http.MethodHead, ThumbnailPathPrefix+"src-wide?size=640", nil))
	if head640.Code != http.StatusNotFound {
		t.Fatalf("HEAD 640 before build status=%d, want 404", head640.Code)
	}

	// 2. 请求默认 320 与 160 档位：应从 1280 本地降序下采样，不再调用 buildThumbnailFn(320)
	rec320 := httptest.NewRecorder()
	h.ServeHTTP(rec320, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+"src-wide", nil))
	if rec320.Code != http.StatusOK {
		t.Fatalf("GET 320 status=%d, want 200", rec320.Code)
	}
	w320, h320 := decodeJPEGDimensions(t, rec320.Body.Bytes())
	if w320 != 320 || h320 != 160 {
		t.Fatalf("GET 320 dims=%dx%d, want 320x160", w320, h320)
	}
	if buildCalls.Load() != 0 {
		t.Fatalf("expected 320 to downsample from 1280 without calling buildThumbnailFn, got %d calls", buildCalls.Load())
	}

	rec160 := httptest.NewRecorder()
	h.ServeHTTP(rec160, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+"src-wide?size=160", nil))
	if rec160.Code != http.StatusOK {
		t.Fatalf("GET 160 status=%d, want 200", rec160.Code)
	}
	w160, h160 := decodeJPEGDimensions(t, rec160.Body.Bytes())
	if w160 != 160 || h160 != 80 {
		t.Fatalf("GET 160 dims=%dx%d, want 160x80", w160, h160)
	}
}

func TestPendingHandoffTransfersAllTiersAndOfflineFallbackUsesNoStore(t *testing.T) {
	db := openTestDB(t)
	dir := t.TempDir()
	imgPath := filepath.Join(dir, "sample.jpg")
	if err := os.WriteFile(imgPath, mustJPEGBytes(t, 1200, 1200), 0o600); err != nil {
		t.Fatal(err)
	}
	thumbs, err := NewThumbnailStore(filepath.Join(dir, "thumbs"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(thumbs.Close)

	previews := NewPendingPreviewRegistry()
	tok, err := previews.Register(imgPath)
	if err != nil {
		t.Fatal(err)
	}
	h := NewHandler(storage.SourceStore{}, db.SqlDB(), previews, thumbs, nil)
	t.Cleanup(h.Close)

	// pending 阶段请求 160 与 640
	for _, s := range []string{"160", "640"} {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, PendingThumbnailPathPrefix+tok+"?size="+s, nil))
		if rec.Code != http.StatusOK {
			t.Fatalf("pending ?size=%s status=%d", s, rec.Code)
		}
	}

	// 入库后转正，请求 640 触发全档位批量转交，pending 目录应已清理这两个文件
	insertFileSource(t, db, "src-handoff", imgPath)
	recFormal := httptest.NewRecorder()
	h.ServeHTTP(recFormal, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+"src-handoff?size=640", nil))
	if recFormal.Code != http.StatusOK {
		t.Fatalf("formal 640 status=%d", recFormal.Code)
	}
	pendingEntries, _ := os.ReadDir(thumbs.pendingDirPath())
	for _, e := range pendingEntries {
		if strings.HasSuffix(e.Name(), ".jpg") {
			t.Fatalf("expected pending files cleaned up after handoff, found %s", e.Name())
		}
	}

	// 标记离线后：HEAD 1280（不存在）应严格返回 404，GET 1280 应回退到最高已缓存档位 640 且下发 Cache-Control: no-store
	if _, err := db.SqlDB().Exec(`UPDATE sources SET available = 0 WHERE id = ?`, "src-handoff"); err != nil {
		t.Fatal(err)
	}
	headOffline := httptest.NewRecorder()
	h.ServeHTTP(headOffline, httptest.NewRequest(http.MethodHead, ThumbnailPathPrefix+"src-handoff?size=1280", nil))
	if headOffline.Code != http.StatusNotFound {
		t.Fatalf("offline HEAD missing tier status=%d, want 404", headOffline.Code)
	}
	recOffline := httptest.NewRecorder()
	h.ServeHTTP(recOffline, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+"src-handoff?size=1280", nil))
	if recOffline.Code != http.StatusOK {
		t.Fatalf("offline fallback status=%d", recOffline.Code)
	}
	if cc := recOffline.Header().Get("Cache-Control"); cc != "no-store" {
		t.Fatalf("offline mismatched tier fallback must return Cache-Control: no-store, got %q", cc)
	}
	w, ht := decodeJPEGDimensions(t, recOffline.Body.Bytes())
	if w != 640 || ht != 640 {
		t.Fatalf("offline fallback dims=%dx%d, want 640x640", w, ht)
	}
}

func TestRemoteImageFetchDedupsPerLocationHashAndRespectsNegCache(t *testing.T) {
	db := openTestDB(t)
	dir := t.TempDir()
	thumbs, err := NewThumbnailStore(filepath.Join(dir, "thumbs"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(thumbs.Close)

	var fetchCalls atomic.Int32
	gate := make(chan struct{})
	remoteJPEG := mustJPEGBytes(t, 1600, 800)
	thumbs.SetRemoteFetcher(fakeRemoteFetcher{
		fn: func(ctx context.Context, targetURL string) (RemoteStreamResult, error) {
			if strings.Contains(targetURL, "not-image") {
				return RemoteStreamResult{
					Body:          io.NopCloser(strings.NewReader("<html>hi</html>")),
					ContentType:   "text/html",
					ContentLength: 15,
					StatusCode:    200,
				}, nil
			}
			fetchCalls.Add(1)
			<-gate
			return RemoteStreamResult{
				Body:          io.NopCloser(bytes.NewReader(remoteJPEG)),
				ContentType:   "image/jpeg",
				ContentLength: int64(len(remoteJPEG)),
				StatusCode:    200,
			}, nil
		},
	})

	for _, id := range []string{"url-a", "url-b"} {
		if _, err := db.SqlDB().Exec(`INSERT INTO resources (id, title, note, created_at, updated_at) VALUES (?, 'pic', '', 1, 1)`, "res-"+id); err != nil {
			t.Fatal(err)
		}
		if _, err := db.SqlDB().Exec(
			`INSERT INTO sources (id, resource_id, type, location, available, is_preferred, order_index, created_at, updated_at) VALUES (?, ?, 'url', 'https://cdn.example.com/pic.jpg', 1, 1, 0, 1, 1)`,
			id, "res-"+id,
		); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := db.SqlDB().Exec(`INSERT INTO resources (id, title, note, created_at, updated_at) VALUES ('res-html', 'html', '', 1, 1)`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.SqlDB().Exec(
		`INSERT INTO sources (id, resource_id, type, location, available, is_preferred, order_index, created_at, updated_at) VALUES ('url-html', 'res-html', 'url', 'https://cdn.example.com/not-image.jpg', 1, 1, 0, 1, 1)`,
	); err != nil {
		t.Fatal(err)
	}

	h := NewHandler(storage.SourceStore{}, db.SqlDB(), NewPendingPreviewRegistry(), thumbs, nil)
	t.Cleanup(h.Close)

	// 1. 两个不同 sourceID 引用同一 URL 并发请求不同档位：网络只应拉取 1 次，各自落盘
	var wg sync.WaitGroup
	recA := httptest.NewRecorder()
	recB := httptest.NewRecorder()
	wg.Add(2)
	go func() {
		defer wg.Done()
		h.ServeHTTP(recA, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+"url-a?size=640", nil))
	}()
	go func() {
		defer wg.Done()
		h.ServeHTTP(recB, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+"url-b?size=1280", nil))
	}()
	waitForRemoteInflightWaiters(t, thumbs, locationHash("https://cdn.example.com/pic.jpg"), 2)
	close(gate)
	wg.Wait()

	if recA.Code != http.StatusOK || recB.Code != http.StatusOK {
		t.Fatalf("concurrent remote fetch failed: A=%d B=%d", recA.Code, recB.Code)
	}
	if fetchCalls.Load() != 1 {
		t.Fatalf("expected 1 remote fetch across shared locationHash, got %d", fetchCalls.Load())
	}
	if w, ht := decodeJPEGDimensions(t, recA.Body.Bytes()); w != 640 || ht != 320 {
		t.Fatalf("url-a dims=%dx%d, want 640x320", w, ht)
	}
	if w, ht := decodeJPEGDimensions(t, recB.Body.Bytes()); w != 1280 || ht != 640 {
		t.Fatalf("url-b dims=%dx%d, want 1280x640", w, ht)
	}

	// 2. url-b 降档请求 320：直接走本地 1280 下采样，不拉网
	recB320 := httptest.NewRecorder()
	h.ServeHTTP(recB320, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+"url-b?size=320", nil))
	if recB320.Code != http.StatusOK || fetchCalls.Load() != 1 {
		t.Fatalf("url-b downsample failed: code=%d fetchCalls=%d", recB320.Code, fetchCalls.Load())
	}

	// 3. text/html 确定性失败写负缓存返回 404
	recHTML := httptest.NewRecorder()
	h.ServeHTTP(recHTML, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+"url-html?size=640", nil))
	if recHTML.Code != http.StatusNotFound {
		t.Fatalf("text/html remote status=%d, want 404", recHTML.Code)
	}
	if !thumbs.isRemoteNegCached(locationHash("https://cdn.example.com/not-image.jpg")) {
		t.Fatal("expected deterministic text/html failure to be negative cached")
	}
}

func TestRemoteBufferCapSharedSingleflightWaiters(t *testing.T) {
	db := openTestDB(t)
	dir := t.TempDir()
	thumbs, err := NewThumbnailStore(filepath.Join(dir, "thumbs"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(thumbs.Close)

	// 构造接近 20 MiB 上限的合法 JPEG（19.5 MiB）：5 个并发共享同一 locationHash 时实际只缓冲 1 份，不应触发 96 MiB 上限
	baseJPEG := mustJPEGBytes(t, 800, 600)
	// JPEG 允许在 EOI 之后存在填充字节（或作为注释段），这里追加 COM 段使其合法且接近 20 MiB
	padLen := (19 << 20) + (512 << 10)
	var bigBuf bytes.Buffer
	bigBuf.Write(baseJPEG[:len(baseJPEG)-2]) // 去掉 EOI (FF D9)
	rem := padLen
	for rem > 0 {
		chunk := rem
		if chunk > 60000 {
			chunk = 60000
		}
		bigBuf.WriteByte(0xFF)
		bigBuf.WriteByte(0xFE) // COM marker
		segLen := chunk + 2
		bigBuf.WriteByte(byte(segLen >> 8))
		bigBuf.WriteByte(byte(segLen))
		bigBuf.Write(make([]byte, chunk))
		rem -= chunk
	}
	bigBuf.Write([]byte{0xFF, 0xD9})
	bigJPEG := bigBuf.Bytes()
	if len(bigJPEG) > maxRemoteImageBytes {
		t.Fatalf("test JPEG too large: %d > %d", len(bigJPEG), maxRemoteImageBytes)
	}

	var fetchCalls atomic.Int32
	gate := make(chan struct{})
	thumbs.SetRemoteFetcher(fakeRemoteFetcher{
		fn: func(ctx context.Context, targetURL string) (RemoteStreamResult, error) {
			fetchCalls.Add(1)
			<-gate
			return RemoteStreamResult{
				Body:          io.NopCloser(bytes.NewReader(bigJPEG)),
				ContentType:   "image/jpeg",
				ContentLength: int64(len(bigJPEG)),
				StatusCode:    200,
			}, nil
		},
	})

	tiers := []string{"80", "160", "320", "640", "960", "1280"}
	n := len(tiers)
	for i := 0; i < n; i++ {
		id := "url-big-" + string(rune('a'+i))
		if _, err := db.SqlDB().Exec(`INSERT INTO resources (id, title, note, created_at, updated_at) VALUES (?, 'big', '', 1, 1)`, "res-"+id); err != nil {
			t.Fatal(err)
		}
		if _, err := db.SqlDB().Exec(
			`INSERT INTO sources (id, resource_id, type, location, available, is_preferred, order_index, created_at, updated_at) VALUES (?, ?, 'url', 'https://cdn.example.com/big.jpg', 1, 1, 0, 1, 1)`,
			id, "res-"+id,
		); err != nil {
			t.Fatal(err)
		}
	}

	h := NewHandler(storage.SourceStore{}, db.SqlDB(), NewPendingPreviewRegistry(), thumbs, nil)
	t.Cleanup(h.Close)

	var wg sync.WaitGroup
	recs := make([]*httptest.ResponseRecorder, n)
	for i := 0; i < n; i++ {
		recs[i] = httptest.NewRecorder()
		idx := i
		wg.Add(1)
		go func() {
			defer wg.Done()
			id := "url-big-" + string(rune('a'+idx))
			h.ServeHTTP(recs[idx], httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+id+"?size="+tiers[idx], nil))
		}()
	}
	waitForRemoteInflightWaiters(t, thumbs, locationHash("https://cdn.example.com/big.jpg"), n)
	close(gate)
	wg.Wait()

	if got := fetchCalls.Load(); got != 1 {
		t.Fatalf("expected 1 remote fetch across %d shared waiters, got %d", n, got)
	}
	for i := 0; i < n; i++ {
		if recs[i].Code != http.StatusOK {
			t.Fatalf("request %d (tier %s) status=%d, want 200", i, tiers[i], recs[i].Code)
		}
	}
}

func waitForRemoteInflightWaiters(t *testing.T, thumbs *ThumbnailStore, locHash string, want int) {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		thumbs.mu.Lock()
		call := thumbs.remoteInflights[locHash]
		waiters := 0
		if call != nil {
			waiters = call.waiters
		}
		thumbs.mu.Unlock()
		if waiters >= want {
			return
		}
		time.Sleep(2 * time.Millisecond)
	}
	t.Fatalf("timed out waiting for %d remote inflight waiters on %s", want, locHash)
}

func makePaddedTestJPEG(t *testing.T, targetPadBytes int) []byte {
	t.Helper()
	baseJPEG := mustJPEGBytes(t, 400, 300)
	var buf bytes.Buffer
	buf.Write(baseJPEG[:len(baseJPEG)-2])
	rem := targetPadBytes
	for rem > 0 {
		chunk := rem
		if chunk > 60000 {
			chunk = 60000
		}
		buf.WriteByte(0xFF)
		buf.WriteByte(0xFE)
		segLen := chunk + 2
		buf.WriteByte(byte(segLen >> 8))
		buf.WriteByte(byte(segLen))
		buf.Write(make([]byte, chunk))
		rem -= chunk
	}
	buf.Write([]byte{0xFF, 0xD9})
	return buf.Bytes()
}

func TestRemoteBufferCapEnforcesLimitAcrossDistinctURLs(t *testing.T) {
	dir := t.TempDir()
	thumbs, err := NewThumbnailStore(filepath.Join(dir, "thumbs"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(thumbs.Close)

	bigJPEG := makePaddedTestJPEG(t, (19<<20)+(512<<10))
	fetcher := fakeRemoteFetcher{
		fn: func(ctx context.Context, targetURL string) (RemoteStreamResult, error) {
			return RemoteStreamResult{
				Body:          io.NopCloser(bytes.NewReader(bigJPEG)),
				ContentType:   "image/jpeg",
				ContentLength: int64(len(bigJPEG)),
				StatusCode:    200,
			}, nil
		},
	}

	// 4 个不同 URL 各自占用 ~19.5 MiB（共 ~78 MiB < 96 MiB），均应成功并持仓
	releases := make([]func(), 0, 4)
	for i := 0; i < 4; i++ {
		u := "https://cdn.example.com/distinct-" + string(rune('a'+i)) + ".jpg"
		raw, _, rel, fetchErr := thumbs.awaitRemoteFetch(context.Background(), locationHash(u), u, fetcher)
		if fetchErr != nil || len(raw) != len(bigJPEG) {
			t.Fatalf("distinct fetch %d failed: len=%d err=%v", i, len(raw), fetchErr)
		}
		releases = append(releases, rel)
	}

	// 第 5 个不同 URL 推高至 ~97.5 MiB > 96 MiB，必须触发 errRemoteBufferFull 且不写入负缓存
	u5 := "https://cdn.example.com/distinct-e.jpg"
	_, _, rel5, err5 := thumbs.awaitRemoteFetch(context.Background(), locationHash(u5), u5, fetcher)
	if rel5 != nil {
		rel5()
	}
	if !errors.Is(err5, errRemoteBufferFull) {
		t.Fatalf("5th distinct fetch err=%v, want errRemoteBufferFull", err5)
	}
	if thumbs.isRemoteNegCached(locationHash(u5)) {
		t.Fatal("errRemoteBufferFull must not poison remote negative cache")
	}

	// 释放前 4 个缓冲后，全局缓冲归零，第 5 个 URL 重试应恢复成功
	for _, rel := range releases {
		rel()
	}
	thumbs.remoteBufMu.Lock()
	remaining := thumbs.remoteBufBytes
	thumbs.remoteBufMu.Unlock()
	if remaining != 0 {
		t.Fatalf("expected remoteBufBytes == 0 after releases, got %d", remaining)
	}

	raw5, _, rel5Retry, err5Retry := thumbs.awaitRemoteFetch(context.Background(), locationHash(u5), u5, fetcher)
	if err5Retry != nil || len(raw5) != len(bigJPEG) {
		t.Fatalf("retry after buffer release failed: len=%d err=%v", len(raw5), err5Retry)
	}
	rel5Retry()
}

func TestOfflineMultiTierSelectionAndExternalDeleteSelfHeal(t *testing.T) {
	db := openTestDB(t)
	dir := t.TempDir()
	imgPath := filepath.Join(dir, "offline.jpg")
	if err := os.WriteFile(imgPath, mustJPEGBytes(t, 1200, 1200), 0o600); err != nil {
		t.Fatal(err)
	}
	thumbs, err := NewThumbnailStore(filepath.Join(dir, "thumbs"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(thumbs.Close)
	insertFileSource(t, db, "src-off", imgPath)

	h := NewHandler(storage.SourceStore{}, db.SqlDB(), NewPendingPreviewRegistry(), thumbs, nil)
	t.Cleanup(h.Close)

	// 在线阶段仅落盘 160 与 640 两档
	for _, s := range []string{"160", "640"} {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+"src-off?size="+s, nil))
		if rec.Code != http.StatusOK {
			t.Fatalf("online ?size=%s status=%d", s, rec.Code)
		}
	}

	if _, err := db.SqlDB().Exec(`UPDATE sources SET available = 0 WHERE id = ?`, "src-off"); err != nil {
		t.Fatal(err)
	}

	// 1. 离线精确命中 160：返回 160x160 且 Cache-Control: no-cache（不放大到 640 也不打 no-store）
	rec160 := httptest.NewRecorder()
	h.ServeHTTP(rec160, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+"src-off?size=160", nil))
	if rec160.Code != http.StatusOK {
		t.Fatalf("offline 160 status=%d", rec160.Code)
	}
	if cc := rec160.Header().Get("Cache-Control"); cc != "no-cache" {
		t.Fatalf("offline exact tier Cache-Control=%q, want no-cache", cc)
	}
	if w, ht := decodeJPEGDimensions(t, rec160.Body.Bytes()); w != 160 || ht != 160 {
		t.Fatalf("offline 160 dims=%dx%d, want 160x160", w, ht)
	}

	// 2. 离线请求 320（未落盘）：优先匹配最小高档 min(t > 320) = 640，且标 no-store
	rec320 := httptest.NewRecorder()
	h.ServeHTTP(rec320, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+"src-off?size=320", nil))
	if rec320.Code != http.StatusOK || rec320.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("offline 320 status=%d cc=%q", rec320.Code, rec320.Header().Get("Cache-Control"))
	}
	if w, ht := decodeJPEGDimensions(t, rec320.Body.Bytes()); w != 640 || ht != 640 {
		t.Fatalf("offline 320 dims=%dx%d, want 640x640", w, ht)
	}

	// 3. 外部删除 160 缓存文件后再次离线请求 160：索引应自动剔除失效 160 并降级返回 640
	entries, err := os.ReadDir(filepath.Join(dir, "thumbs"))
	if err != nil {
		t.Fatal(err)
	}
	removed160 := false
	for _, e := range entries {
		if strings.Contains(e.Name(), "-s160.jpg") {
			if err := os.Remove(filepath.Join(dir, "thumbs", e.Name())); err != nil {
				t.Fatal(err)
			}
			removed160 = true
		}
	}
	if !removed160 {
		t.Fatal("expected -s160.jpg file to exist before external delete test")
	}
	rec160AfterDelete := httptest.NewRecorder()
	h.ServeHTTP(rec160AfterDelete, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+"src-off?size=160", nil))
	if rec160AfterDelete.Code != http.StatusOK || rec160AfterDelete.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("offline 160 after external delete status=%d cc=%q", rec160AfterDelete.Code, rec160AfterDelete.Header().Get("Cache-Control"))
	}
	if w, ht := decodeJPEGDimensions(t, rec160AfterDelete.Body.Bytes()); w != 640 || ht != 640 {
		t.Fatalf("offline 160 after external delete dims=%dx%d, want 640x640", w, ht)
	}
}
