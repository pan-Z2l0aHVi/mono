package assets

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"sync/atomic"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

type stubRemoteImageFetcher struct {
	fn func(ctx context.Context, targetURL string) (RemoteStreamResult, error)
}

func (s stubRemoteImageFetcher) GetDownloadStreamWithMeta(ctx context.Context, targetURL string) (RemoteStreamResult, error) {
	return s.fn(ctx, targetURL)
}

type remoteImageHTTPStatusErr struct {
	code int
}

func (e remoteImageHTTPStatusErr) Error() string   { return http.StatusText(e.code) }
func (e remoteImageHTTPStatusErr) HTTPStatus() int { return e.code }

type countingFlushRecorder struct {
	*httptest.ResponseRecorder
	flushes int
}

func (r *countingFlushRecorder) Flush() {
	r.flushes++
	r.ResponseRecorder.Flush()
}

func newRemoteImageHandlerForTest(t *testing.T, sources map[string]storage.SourceModel, fetcher RemoteImageFetcher) (*Handler, *RemoteImageCache) {
	t.Helper()
	cache, err := NewRemoteImageCache(t.TempDir())
	if err != nil {
		t.Fatalf("NewRemoteImageCache: %v", err)
	}
	t.Cleanup(func() { cache.Close() })

	h := NewHandler(stubSourceStore{sources: sources}, nil, nil, nil, nil)
	h.SetRemoteImageCache(cache)
	h.SetRemoteImageFetcher(fetcher)
	t.Cleanup(func() { h.Close() })
	return h, cache
}

func TestHandlerStreamsCachesAndReusesRemoteImage(t *testing.T) {
	payload := sampleJPEG(80 * 1024) // > 32 KiB，触发多次 Flush
	var fetches atomic.Int32

	h, _ := newRemoteImageHandlerForTest(t, map[string]storage.SourceModel{
		"src-1": {
			ID:        "src-1",
			Type:      storage.SourceTypeURL,
			Location:  testImageURL("photo.jpg"),
			Available: false, // available=false 不应阻塞远程原图预览
		},
	}, stubRemoteImageFetcher{
		fn: func(_ context.Context, _ string) (RemoteStreamResult, error) {
			fetches.Add(1)
			return RemoteStreamResult{
				Body:          io.NopCloser(bytes.NewReader(payload)),
				ContentType:   "image/jpeg",
				ContentLength: int64(len(payload)),
				StatusCode:    http.StatusOK,
			}, nil
		},
	})

	// HEAD 未命中直接 404，不回源
	headRec := httptest.NewRecorder()
	h.ServeHTTP(headRec, httptest.NewRequest(http.MethodHead, "/resource-media/src-1", nil))
	if headRec.Code != http.StatusNotFound || fetches.Load() != 0 {
		t.Fatalf("HEAD miss got code=%d fetches=%d, want 404/0", headRec.Code, fetches.Load())
	}

	// 首次 GET：流式透传并多次 Flush + 落盘
	rec1 := &countingFlushRecorder{ResponseRecorder: httptest.NewRecorder()}
	h.ServeHTTP(rec1, httptest.NewRequest(http.MethodGet, "/resource-media/src-1", nil))
	if rec1.Code != http.StatusOK {
		t.Fatalf("first GET got %d", rec1.Code)
	}
	if rec1.flushes < 2 {
		t.Fatalf("expected incremental flushes >= 2, got %d", rec1.flushes)
	}
	if !bytes.Equal(rec1.Body.Bytes(), payload) {
		t.Fatalf("first GET payload mismatch")
	}
	if fetches.Load() != 1 {
		t.Fatalf("expected 1 upstream fetch, got %d", fetches.Load())
	}

	// 二次 GET：命中磁盘缓存，不再回源，带 no-cache 与 ETag
	rec2 := httptest.NewRecorder()
	h.ServeHTTP(rec2, httptest.NewRequest(http.MethodGet, "/resource-media/src-1", nil))
	if rec2.Code != http.StatusOK {
		t.Fatalf("second GET got %d", rec2.Code)
	}
	if fetches.Load() != 1 {
		t.Fatalf("expected cache hit without upstream fetch, got %d", fetches.Load())
	}
	if cc := rec2.Header().Get("Cache-Control"); cc != "no-cache" {
		t.Fatalf("expected Cache-Control=no-cache on cache hit, got %q", cc)
	}
	etag := rec2.Header().Get("ETag")
	if etag == "" {
		t.Fatalf("expected non-empty ETag on cache hit")
	}

	// 条件请求 304
	req304 := httptest.NewRequest(http.MethodGet, "/resource-media/src-1", nil)
	req304.Header.Set("If-None-Match", etag)
	rec304 := httptest.NewRecorder()
	h.ServeHTTP(rec304, req304)
	if rec304.Code != http.StatusNotModified {
		t.Fatalf("expected 304 Not Modified, got %d", rec304.Code)
	}
}

func TestHandlerRefreshBypassesCacheAndKeepsOldOnFailure(t *testing.T) {
	v1 := sampleJPEG(128)
	v2 := sampleJPEG(256)
	var call atomic.Int32

	h, _ := newRemoteImageHandlerForTest(t, map[string]storage.SourceModel{
		"src-r": {
			ID:        "src-r",
			Type:      storage.SourceTypeURL,
			Location:  testImageURL("r.jpg"),
			Available: true,
		},
	}, stubRemoteImageFetcher{
		fn: func(_ context.Context, _ string) (RemoteStreamResult, error) {
			n := call.Add(1)
			switch n {
			case 1:
				return RemoteStreamResult{Body: io.NopCloser(bytes.NewReader(v1)), ContentType: "image/jpeg", ContentLength: int64(len(v1)), StatusCode: 200}, nil
			case 2:
				return RemoteStreamResult{}, errors.New("upstream temporary error")
			default:
				return RemoteStreamResult{Body: io.NopCloser(bytes.NewReader(v2)), ContentType: "image/jpeg", ContentLength: int64(len(v2)), StatusCode: 200}, nil
			}
		},
	})

	// 1. 首次填充 v1
	rec1 := httptest.NewRecorder()
	h.ServeHTTP(rec1, httptest.NewRequest(http.MethodGet, "/resource-media/src-r", nil))
	if rec1.Code != http.StatusOK || !bytes.Equal(rec1.Body.Bytes(), v1) {
		t.Fatalf("initial fetch failed: %d", rec1.Code)
	}

	// 2. refresh=1 上游失败返回 502，但保留旧缓存 v1
	recFail := httptest.NewRecorder()
	h.ServeHTTP(recFail, httptest.NewRequest(http.MethodGet, "/resource-media/src-r?refresh=1", nil))
	if recFail.Code != http.StatusBadGateway {
		t.Fatalf("expected 502 on failed refresh, got %d", recFail.Code)
	}

	recOld := httptest.NewRecorder()
	h.ServeHTTP(recOld, httptest.NewRequest(http.MethodGet, "/resource-media/src-r", nil))
	if recOld.Code != http.StatusOK || !bytes.Equal(recOld.Body.Bytes(), v1) {
		t.Fatalf("expected old cached v1 preserved after failed refresh")
	}

	// 3. refresh=1 上游成功覆盖为 v2
	recV2 := httptest.NewRecorder()
	h.ServeHTTP(recV2, httptest.NewRequest(http.MethodGet, "/resource-media/src-r?refresh=1", nil))
	if recV2.Code != http.StatusOK || !bytes.Equal(recV2.Body.Bytes(), v2) {
		t.Fatalf("expected v2 on refresh=1")
	}

	recHitV2 := httptest.NewRecorder()
	h.ServeHTTP(recHitV2, httptest.NewRequest(http.MethodGet, "/resource-media/src-r", nil))
	if recHitV2.Code != http.StatusOK || !bytes.Equal(recHitV2.Body.Bytes(), v2) {
		t.Fatalf("expected cached v2 after refresh")
	}
}

func TestHandlerRemoteImageRejectsHTMLAndSetsSvgCsp(t *testing.T) {
	fakeURL := testImageURL("fake.jpg")
	svgURL := testImageURL("icon.svg")
	goneURL := testImageURL("gone.png")
	svgBody := []byte("<?xml version=\"1.0\"?><svg viewBox=\"0 0 1 1\"><circle r=\"1\"/></svg>")

	h, _ := newRemoteImageHandlerForTest(t, map[string]storage.SourceModel{
		"src-html": {ID: "src-html", Type: storage.SourceTypeURL, Location: fakeURL, Available: true},
		"src-svg":  {ID: "src-svg", Type: storage.SourceTypeURL, Location: svgURL, Available: true},
		"src-404":  {ID: "src-404", Type: storage.SourceTypeURL, Location: goneURL, Available: true},
	}, stubRemoteImageFetcher{
		fn: func(_ context.Context, u string) (RemoteStreamResult, error) {
			switch u {
			case fakeURL:
				body := []byte("<!DOCTYPE html><html><body>Login required</body></html>")
				return RemoteStreamResult{Body: io.NopCloser(bytes.NewReader(body)), ContentType: "image/jpeg", ContentLength: int64(len(body)), StatusCode: 200}, nil
			case svgURL:
				return RemoteStreamResult{Body: io.NopCloser(bytes.NewReader(svgBody)), ContentType: "image/svg+xml", ContentLength: int64(len(svgBody)), StatusCode: 200}, nil
			default:
				return RemoteStreamResult{}, remoteImageHTTPStatusErr{code: http.StatusNotFound}
			}
		},
	})

	reported404 := make(chan string, 1)
	h.SetURLUnavailableReporter(func(_ context.Context, sourceID string, _ string, _ int64) (bool, error) {
		reported404 <- sourceID
		return true, nil
	})

	// HTML 伪装成 image/jpeg → 415
	recHTML := httptest.NewRecorder()
	h.ServeHTTP(recHTML, httptest.NewRequest(http.MethodGet, "/resource-media/src-html", nil))
	if recHTML.Code != http.StatusUnsupportedMediaType {
		t.Fatalf("expected 415 for HTML disguised as image, got %d", recHTML.Code)
	}

	// SVG → 200 + sandbox CSP（冷启动与缓存命中均须携带）
	for i := 0; i < 2; i++ {
		recSVG := httptest.NewRecorder()
		h.ServeHTTP(recSVG, httptest.NewRequest(http.MethodGet, "/resource-media/src-svg", nil))
		if recSVG.Code != http.StatusOK {
			t.Fatalf("svg req %d got %d", i, recSVG.Code)
		}
		if csp := recSVG.Header().Get("Content-Security-Policy"); csp != svgImageContentSecurityPolicy {
			t.Fatalf("svg req %d missing CSP, got %q", i, csp)
		}
	}

	// 404 → 返回 404 并异步回写不可用
	rec404 := httptest.NewRecorder()
	h.ServeHTTP(rec404, httptest.NewRequest(http.MethodGet, "/resource-media/src-404", nil))
	if rec404.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d", rec404.Code)
	}
	select {
	case sid := <-reported404:
		if sid != "src-404" {
			t.Fatalf("reported sourceID=%q, want src-404", sid)
		}
	case <-time.After(2 * time.Second):
		t.Fatalf("expected EnqueueURLUnavailable callback for 404")
	}
}

func TestHandlerUnknownLengthTruncatedImageNotCached(t *testing.T) {
	truncJPEG := sampleJPEG(128)
	truncJPEG = truncJPEG[:len(truncJPEG)-2] // 去掉 EOI
	truncURL := testImageURL("t.jpg")

	h, cache := newRemoteImageHandlerForTest(t, map[string]storage.SourceModel{
		"src-trunc": {ID: "src-trunc", Type: storage.SourceTypeURL, Location: truncURL, Available: true},
	}, stubRemoteImageFetcher{
		fn: func(_ context.Context, _ string) (RemoteStreamResult, error) {
			return RemoteStreamResult{
				Body:          io.NopCloser(bytes.NewReader(truncJPEG)),
				ContentType:   "image/jpeg",
				ContentLength: -1, // 未知长度
				StatusCode:    http.StatusOK,
			}, nil
		},
	})

	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/resource-media/src-trunc", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 streaming, got %d", rec.Code)
	}
	if _, ok := cache.Open("src-trunc", truncURL); ok {
		t.Fatalf("truncated unknown-length JPEG must not be committed to cache")
	}
	// 临时目录内不应有残留 .tmp-* 文件
	entries, _ := os.ReadDir(cache.dir)
	if len(entries) != 0 {
		t.Fatalf("expected 0 files left in cache dir, got %d", len(entries))
	}
}
