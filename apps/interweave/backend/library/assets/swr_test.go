package assets

import (
	"bytes"
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

type condFakeFetcher struct {
	mu           sync.Mutex
	calls        int
	lastINM      string
	lastIMS      string
	mode         string // "v1", "304", "200-same", "v2", "403", "404"
	v1Bytes      []byte
	v2Bytes      []byte
	etag         string
	cacheControl string
}

func (f *condFakeFetcher) GetStreamWithMeta(ctx context.Context, targetURL string) (RemoteStreamResult, error) {
	return f.GetStreamConditional(ctx, targetURL, "", "")
}

func (f *condFakeFetcher) GetStreamConditional(_ context.Context, targetURL, ifNoneMatch, ifModifiedSince string) (RemoteStreamResult, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.calls++
	f.lastINM = ifNoneMatch
	f.lastIMS = ifModifiedSince
	switch f.mode {
	case "304":
		return RemoteStreamResult{
			StatusCode:   http.StatusNotModified,
			ETag:         `"v1-rotated"`,
			CacheControl: "public, max-age=604800",
		}, nil
	case "200-same":
		return RemoteStreamResult{
			Body:          io.NopCloser(bytes.NewReader(f.v1Bytes)),
			ContentType:   "image/jpeg",
			ContentLength: int64(len(f.v1Bytes)),
			StatusCode:    http.StatusOK,
			ETag:          f.etag,
			CacheControl:  f.cacheControl,
		}, nil
	case "v2":
		return RemoteStreamResult{
			Body:          io.NopCloser(bytes.NewReader(f.v2Bytes)),
			ContentType:   "image/jpeg",
			ContentLength: int64(len(f.v2Bytes)),
			StatusCode:    http.StatusOK,
			ETag:          `"v2"`,
			CacheControl:  "public, max-age=604800",
		}, nil
	case "403":
		return RemoteStreamResult{}, fakeStatusErr(http.StatusForbidden)
	case "404":
		return RemoteStreamResult{}, fakeStatusErr(http.StatusNotFound)
	default:
		return RemoteStreamResult{
			Body:          io.NopCloser(bytes.NewReader(f.v1Bytes)),
			ContentType:   "image/jpeg",
			ContentLength: int64(len(f.v1Bytes)),
			StatusCode:    http.StatusOK,
			ETag:          f.etag,
			CacheControl:  f.cacheControl,
		}, nil
	}
}

type fakeStatusErr int

func (e fakeStatusErr) Error() string   { return http.StatusText(int(e)) }
func (e fakeStatusErr) HTTPStatus() int { return int(e) }

func TestSWROptimisticUpdate304AndContentChangeAcrossSharedSources(t *testing.T) {
	db := openTestDB(t)
	dir := t.TempDir()
	thumbs, err := NewThumbnailStore(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer thumbs.Close()

	// 注入可控时钟
	var nowUnix atomic.Int64
	baseNow := time.Date(2026, 12, 8, 12, 0, 0, 0, time.UTC)
	nowUnix.Store(baseNow.Unix())
	thumbs.cacheIdx.nowFn = func() time.Time { return time.Unix(nowUnix.Load(), 0).UTC() }

	v1 := mustJPEGBytes(t, 800, 600)
	v2 := mustJPEGBytes(t, 600, 800) // 不同宽高，方便断言内容已切换
	fetcher := &condFakeFetcher{
		mode:         "v1",
		v1Bytes:      v1,
		v2Bytes:      v2,
		etag:         `"v1"`,
		cacheControl: "public, max-age=604800",
	}
	thumbs.SetRemoteFetcher(fetcher)

	imgURL := "https://cdn.example.com/shared-photo.jpg"
	insertURLSource(t, db, "src-a", imgURL)
	insertURLSource(t, db, "src-b", imgURL)

	h := NewHandler(storage.SourceStore{}, db.SqlDB(), NewPendingPreviewRegistry(), thumbs, nil)
	defer h.Close()

	// 1. 两个共享同 URL 的 source 首次请求 -> 均生成 v1（4:3，320x240）
	for _, sid := range []string{"src-a", "src-b"} {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+sid, nil))
		if rec.Code != http.StatusOK {
			t.Fatalf("initial GET %s status=%d", sid, rec.Code)
		}
		w, ht := decodeJPEGDimensions(t, rec.Body.Bytes())
		if w != 320 || ht != 240 {
			t.Fatalf("initial %s dims=%dx%d, want 320x240", sid, w, ht)
		}
	}

	// 记录 src-a 初始 ETag，并验证 HEAD 与 GET ETag 完全一致
	headA1 := httptest.NewRecorder()
	h.ServeHTTP(headA1, httptest.NewRequest(http.MethodHead, ThumbnailPathPrefix+"src-a", nil))
	getA1 := httptest.NewRecorder()
	h.ServeHTTP(getA1, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+"src-a", nil))
	if headA1.Header().Get("ETag") != getA1.Header().Get("ETag") {
		t.Fatalf("HEAD ETag %q != GET ETag %q", headA1.Header().Get("ETag"), getA1.Header().Get("ETag"))
	}
	etagA1 := getA1.Header().Get("ETag")

	// 2. 推进 8 天触发乐观 SWR，上游返回 304 -> 零重下且更新轮换后的 ETag
	nowUnix.Store(baseNow.Add(8 * 24 * time.Hour).Unix())
	fetcher.mu.Lock()
	fetcher.mode = "304"
	callsBefore304 := fetcher.calls
	fetcher.mu.Unlock()

	recHit := httptest.NewRecorder()
	h.ServeHTTP(recHit, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+"src-a", nil))
	if recHit.Code != http.StatusOK {
		t.Fatalf("GET after 8d status=%d", recHit.Code)
	}

	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		st, ok := thumbs.cacheIdx.GetURLRemoteState(locationHash(imgURL))
		if ok && st.UpstreamETag == `"v1-rotated"` {
			break
		}
		time.Sleep(15 * time.Millisecond)
	}
	st304, _ := thumbs.cacheIdx.GetURLRemoteState(locationHash(imgURL))
	if st304.UpstreamETag != `"v1-rotated"` {
		t.Fatalf("expected 304 to rotate upstream_etag to v1-rotated, got %+v", st304)
	}
	fetcher.mu.Lock()
	if fetcher.calls <= callsBefore304 || fetcher.lastINM != `"v1"` {
		t.Fatalf("expected conditional request with If-None-Match=\"v1\", calls=%d INM=%q", fetcher.calls, fetcher.lastINM)
	}
	fetcher.mu.Unlock()

	// 3. src-b 被前端 POST 覆盖（origin='post'），应豁免后续 SWR
	postJPEG := mustJPEGBytes(t, 200, 200)
	if !thumbs.SaveURL("src-b", imgURL, postJPEG) {
		t.Fatal("SaveURL src-b failed")
	}

	// 4. 再推进 8 天，上游返回 200 但内容未变 -> 短路退避（不覆写磁盘、ETag 不变）
	nowUnix.Store(baseNow.Add(16 * 24 * time.Hour).Unix())
	fetcher.mu.Lock()
	fetcher.mode = "200-same"
	fetcher.mu.Unlock()
	h.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+"src-a", nil))

	deadline = time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		st, _ := thumbs.cacheIdx.GetURLRemoteState(locationHash(imgURL))
		if st.BackoffSec >= int64(swrUnchangedBackoffFirst/time.Second) {
			break
		}
		time.Sleep(15 * time.Millisecond)
	}
	getAAfterSame := httptest.NewRecorder()
	h.ServeHTTP(getAAfterSame, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+"src-a", nil))
	if getAAfterSame.Header().Get("ETag") != etagA1 {
		t.Fatalf("200-same must not rewrite disk or change ETag: got %q want %q", getAAfterSame.Header().Get("ETag"), etagA1)
	}

	// 5. 推进 10 天（超 7d 退避），上游换新图 v2（3:4，240x320）-> src-a 更新且 ETag 变化，src-b 保持 POST 封面
	nowUnix.Store(baseNow.Add(26 * 24 * time.Hour).Unix())
	fetcher.mu.Lock()
	fetcher.mode = "v2"
	fetcher.mu.Unlock()
	h.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+"src-a", nil))

	deadline = time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		st, _ := thumbs.cacheIdx.GetURLRemoteState(locationHash(imgURL))
		if st.UpstreamETag == `"v2"` {
			break
		}
		time.Sleep(15 * time.Millisecond)
	}

	getA2 := httptest.NewRecorder()
	h.ServeHTTP(getA2, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+"src-a", nil))
	wA2, hA2 := decodeJPEGDimensions(t, getA2.Body.Bytes())
	if wA2 != 240 || hA2 != 320 {
		t.Fatalf("expected src-a updated to v2 (240x320), got %dx%d", wA2, hA2)
	}
	if getA2.Header().Get("ETag") == etagA1 {
		t.Fatalf("expected src-a ETag to change after v2 overwrite, still %q", etagA1)
	}

	// src-b 必须保持 POST 200x200 封面，不被 SWR 覆盖
	getB := httptest.NewRecorder()
	h.ServeHTTP(getB, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+"src-b", nil))
	wB, hB := decodeJPEGDimensions(t, getB.Body.Bytes())
	if wB != 200 || hB != 200 {
		t.Fatalf("expected src-b POST cover preserved (200x200), got %dx%d", wB, hB)
	}

	// 6. SWR 遇 403 时保留旧图且绝不写 neg_until
	nowUnix.Store(baseNow.Add(40 * 24 * time.Hour).Unix())
	fetcher.mu.Lock()
	fetcher.mode = "403"
	fetcher.mu.Unlock()
	h.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+"src-a", nil))

	expectedMinNext := baseNow.Add(40*24*time.Hour + swrErrorBackoffFirst).UnixMilli()
	deadline = time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		st, _ := thumbs.cacheIdx.GetURLRemoteState(locationHash(imgURL))
		if st.NextCheckAt >= expectedMinNext {
			break
		}
		time.Sleep(15 * time.Millisecond)
	}
	st403, _ := thumbs.cacheIdx.GetURLRemoteState(locationHash(imgURL))
	if st403.NextCheckAt < expectedMinNext {
		t.Fatalf("expected 403 SWR error backoff persisted, got NextCheckAt=%d", st403.NextCheckAt)
	}
	if st403.NegUntil != 0 {
		t.Fatalf("SWR 403 must not write neg_until, got %d", st403.NegUntil)
	}
	getAAfter403 := httptest.NewRecorder()
	h.ServeHTTP(getAAfter403, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+"src-a", nil))
	if getAAfter403.Code != http.StatusOK {
		t.Fatalf("expected existing thumbnail preserved after SWR 403, got %d", getAAfter403.Code)
	}
}

func TestPersistentDeterministicNegCacheVsTransientMemoryNegCache(t *testing.T) {
	dir := t.TempDir()
	url404 := "https://cdn.example.com/missing-404.jpg"
	url403 := "https://cdn.example.com/expired-403.jpg"

	// 1. 首次运行：404 写入持久化 neg_until，403 仅写内存负缓存
	s1, err := NewThumbnailStore(dir)
	if err != nil {
		t.Fatal(err)
	}
	s1.recordRemoteNegForError(locationHash(url404), fakeStatusErr(http.StatusNotFound))
	s1.recordRemoteNegForError(locationHash(url403), fakeStatusErr(http.StatusForbidden))
	if !s1.isRemoteNegCached(locationHash(url404)) || !s1.isRemoteNegCached(locationHash(url403)) {
		t.Fatal("both 404 and 403 should be neg-cached in current session")
	}
	s1.Close()

	// 2. 模拟应用重启：404 依然命中持久化负缓存，403 不跨重启阻断
	s2, err := NewThumbnailStore(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer s2.Close()

	if !s2.isRemoteNegCached(locationHash(url404)) {
		t.Fatal("expected 404 deterministic error to persist across restart")
	}
	if s2.isRemoteNegCached(locationHash(url403)) {
		t.Fatal("expected 403 transient/auth error NOT to persist across restart")
	}

	// 3. 手动刷新清除口子
	s2.InvalidateURLNegCache(url404)
	if s2.isRemoteNegCached(locationHash(url404)) {
		t.Fatal("expected InvalidateURLNegCache to clear persistent neg cache")
	}
}

func insertURLSource(t *testing.T, db *storage.DB, id, location string) {
	t.Helper()
	insertSource(t, db, storage.SourceModel{
		ID:         id,
		ResourceID: "res-" + id,
		Type:       storage.SourceTypeURL,
		Location:   location,
		Available:  true,
	})
}
