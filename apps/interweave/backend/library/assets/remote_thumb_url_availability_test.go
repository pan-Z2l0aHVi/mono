package assets

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/jpeg"
	"io"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/assets/nativethumb"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

type stubHTTPStatusErr struct {
	code int
}

func (e stubHTTPStatusErr) Error() string   { return http.StatusText(e.code) }
func (e stubHTTPStatusErr) HTTPStatus() int { return e.code }

type stubRemoteStatusFetcher struct {
	err   error
	calls int
	mu    sync.Mutex
}

func (f *stubRemoteStatusFetcher) GetStreamWithMeta(context.Context, string) (RemoteStreamResult, error) {
	f.mu.Lock()
	f.calls++
	f.mu.Unlock()
	return RemoteStreamResult{}, f.err
}

func (f *stubRemoteStatusFetcher) callCount() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.calls
}

func TestRemoteImageThumbnailReportsURLUnavailableOnlyOn404Or410(t *testing.T) {
	cases := []struct {
		name       string
		statusCode int
		wantReport bool
	}{
		{name: "404 reports unavailable", statusCode: http.StatusNotFound, wantReport: true},
		{name: "410 reports unavailable", statusCode: http.StatusGone, wantReport: true},
		{name: "403 does not report unavailable", statusCode: http.StatusForbidden, wantReport: false},
		{name: "503 does not report unavailable", statusCode: http.StatusServiceUnavailable, wantReport: false},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			store, err := NewThumbnailStore(t.TempDir())
			if err != nil {
				t.Fatalf("NewThumbnailStore: %v", err)
			}
			defer store.Close()

			store.SetRemoteFetcher(&stubRemoteStatusFetcher{err: stubHTTPStatusErr{code: tc.statusCode}})
			var mu sync.Mutex
			var reported []string
			store.SetURLUnavailableCallback(func(sourceID, location string, observedAt int64) {
				mu.Lock()
				reported = append(reported, sourceID+"|"+location)
				mu.Unlock()
			})

			_, _ = store.GetOrBuildURLThumbnail(context.Background(), "src-img-1", "https://example.com/img.png", storage.ResourceKindImage, 320)

			mu.Lock()
			got := len(reported)
			mu.Unlock()
			if tc.wantReport && got != 1 {
				t.Fatalf("expected 1 unavailable report for %d, got %d", tc.statusCode, got)
			}
			if !tc.wantReport && got != 0 {
				t.Fatalf("expected 0 unavailable reports for %d, got %d", tc.statusCode, got)
			}
		})
	}
}

func TestRemoteVideoThumbnailReportsURLUnavailableOnlyOnUpstream404Or410(t *testing.T) {
	origExtract := extractNativeInputFn
	t.Cleanup(func() { extractNativeInputFn = origExtract })

	cases := []struct {
		name        string
		statusCode  int
		contentType string
		body        string
		hitProxy    bool
		sourceID    string
		wantReport  bool
	}{
		{name: "404 video reports unavailable", statusCode: http.StatusNotFound, contentType: "text/plain", hitProxy: true, sourceID: "vid-404", wantReport: true},
		{name: "410 video reports unavailable", statusCode: http.StatusGone, contentType: "text/plain", hitProxy: true, sourceID: "vid-410", wantReport: true},
		{name: "403 video does not report unavailable", statusCode: http.StatusForbidden, contentType: "text/html", hitProxy: true, sourceID: "vid-403", wantReport: false},
		{name: "200 html challenge does not report unavailable", statusCode: http.StatusOK, contentType: "text/html", body: "<html>challenge</html>", hitProxy: true, sourceID: "vid-html", wantReport: false},
		{name: "zero loopback hits does not report unavailable", statusCode: http.StatusNotFound, contentType: "text/plain", hitProxy: false, sourceID: "vid-no-hit", wantReport: false},
		{name: "pending url source does not report unavailable", statusCode: http.StatusNotFound, contentType: "text/plain", hitProxy: true, sourceID: "pending-url-abc", wantReport: false},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if tc.contentType != "" {
					w.Header().Set("Content-Type", tc.contentType)
				}
				w.WriteHeader(tc.statusCode)
				_, _ = io.WriteString(w, tc.body)
			}))
			defer srv.Close()

			proxy, err := NewRemoteRangeProxy(RemoteRangeProxyOptions{Client: srv.Client()})
			if err != nil {
				t.Fatalf("NewRemoteRangeProxy: %v", err)
			}
			store, err := NewThumbnailStore(t.TempDir())
			if err != nil {
				proxy.Close()
				t.Fatalf("NewThumbnailStore: %v", err)
			}
			store.SetRemoteRangeProxy(proxy)
			defer store.Close()

			extractNativeInputFn = func(ctx context.Context, input nativethumb.Input, _ nativethumb.Mode, _ int) ([]byte, error) {
				if tc.hitProxy {
					req, _ := http.NewRequestWithContext(ctx, http.MethodGet, input.LoopbackURL, nil)
					resp, reqErr := http.DefaultClient.Do(req)
					if reqErr == nil && resp != nil {
						_, _ = io.Copy(io.Discard, resp.Body)
						_ = resp.Body.Close()
					}
				}
				return nil, ErrUnsupportedThumbnail
			}

			var mu sync.Mutex
			var reported []string
			store.SetURLUnavailableCallback(func(sourceID, location string, observedAt int64) {
				mu.Lock()
				reported = append(reported, sourceID)
				mu.Unlock()
			})

			_, _ = store.GetOrBuildURLThumbnail(context.Background(), tc.sourceID, srv.URL+"/clip.mp4", storage.ResourceKindVideo, 320)

			mu.Lock()
			got := len(reported)
			mu.Unlock()
			if tc.wantReport && got != 1 {
				t.Fatalf("expected 1 unavailable report, got %d", got)
			}
			if !tc.wantReport && got != 0 {
				t.Fatalf("expected 0 unavailable reports, got %d", got)
			}
		})
	}
}

func makeTinyJPEGBytes(t *testing.T) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 16, 16))
	for y := 0; y < 16; y++ {
		for x := 0; x < 16; x++ {
			img.Set(x, y, color.RGBA{R: 120, G: 180, B: 240, A: 255})
		}
	}
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: 80}); err != nil {
		t.Fatalf("encode jpeg: %v", err)
	}
	return buf.Bytes()
}

type urlAvailTestSourceStore map[string]storage.SourceModel

func (s urlAvailTestSourceStore) Get(_ context.Context, _ storage.Queryer, id string) (storage.SourceModel, error) {
	if src, ok := s[id]; ok {
		return src, nil
	}
	return storage.SourceModel{}, storage.ErrSourceNotFound
}

func TestServeURLThumbnailRouteUnavailableUsesCachedOnly(t *testing.T) {
	store, err := NewThumbnailStore(t.TempDir())
	if err != nil {
		t.Fatalf("NewThumbnailStore: %v", err)
	}
	fetcher := &stubRemoteStatusFetcher{err: stubHTTPStatusErr{code: http.StatusNotFound}}
	store.SetRemoteFetcher(fetcher)

	loc := "https://example.com/clip.mp4"
	srcID := "dead-video-src"
	// 预先落盘一张 640px 历史缓存缩略图（模拟曾经可用时已缓存）
	if !store.SaveURLForKind(srcID, loc, storage.ResourceKindVideo, makeTinyJPEGBytes(t)) {
		t.Fatal("failed to seed cached url thumbnail")
	}

	sources := urlAvailTestSourceStore{
		srcID: {
			ID:        srcID,
			Type:      storage.SourceTypeURL,
			Location:  loc,
			Available: false,
		},
		"dead-uncached": {
			ID:        "dead-uncached",
			Type:      storage.SourceTypeURL,
			Location:  "https://example.com/missing.jpg",
			Available: false,
		},
	}

	h := NewHandler(sources, nil, nil, store, nil)
	defer h.Close()

	// 1. 失效 URL 请求非精确档位 GET：命中降级缓存返回 200 且不拉网
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+srcID+"?size=640", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 fallback cached thumb on GET, got %d", rec.Code)
	}
	if rec.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("expected Cache-Control: no-store on fallback thumb, got %q", rec.Header().Get("Cache-Control"))
	}

	// 2. 失效 URL 请求非精确档位 HEAD：遇 Fallback 返回 404（与本地文件对称）
	headRec := httptest.NewRecorder()
	h.ServeHTTP(headRec, httptest.NewRequest(http.MethodHead, ThumbnailPathPrefix+srcID+"?size=640", nil))
	if headRec.Code != http.StatusNotFound {
		t.Fatalf("expected 404 on HEAD fallback, got %d", headRec.Code)
	}

	// 3. 失效 URL 禁止 POST 回填
	postRec := httptest.NewRecorder()
	h.ServeHTTP(postRec, httptest.NewRequest(http.MethodPost, ThumbnailPathPrefix+srcID, bytes.NewReader(makeTinyJPEGBytes(t))))
	if postRec.Code != http.StatusNotFound {
		t.Fatalf("expected 404 on POST for unavailable url, got %d", postRec.Code)
	}

	// 4. 失效且无缓存的 URL 直接返 404，绝不触发远程抓取
	missRec := httptest.NewRecorder()
	h.ServeHTTP(missRec, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+"dead-uncached?size=320", nil))
	if missRec.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for uncached unavailable url, got %d", missRec.Code)
	}
	if fetcher.callCount() != 0 {
		t.Fatalf("expected 0 remote fetches for unavailable url, got %d", fetcher.callCount())
	}

	// 5. 验证 Handler.EnqueueURLUnavailable 异步回调能被 Close() 完整排空
	var reportedMu sync.Mutex
	var reportedID string
	h.SetURLUnavailableReporter(func(_ context.Context, sourceID, _ string, _ int64) (bool, error) {
		reportedMu.Lock()
		reportedID = sourceID
		reportedMu.Unlock()
		return true, nil
	})
	h.EnqueueURLUnavailable("async-url-1", "https://example.com/gone.mp4", time.Now().UnixMilli())
	h.Close()
	reportedMu.Lock()
	gotID := reportedID
	reportedMu.Unlock()
	if gotID != "async-url-1" {
		t.Fatalf("expected EnqueueURLUnavailable drained on Close, got %q", gotID)
	}
}

func TestRemoteVideoThumbnailGuardEdges(t *testing.T) {
	// 1. 曾收到 200/206 后再遇 404：gotSuccess 守卫确保 UpstreamNotFoundOrGone 返回 false
	mixedHits := 0
	mixedSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mixedHits++
		if mixedHits == 1 {
			w.Header().Set("Content-Type", "video/mp4")
			w.WriteHeader(http.StatusPartialContent)
			_, _ = w.Write([]byte{0x00, 0x00, 0x00, 0x18, 'f', 't', 'y', 'p', 'i', 's', 'o', 'm'})
			return
		}
		w.WriteHeader(http.StatusNotFound)
	}))
	defer mixedSrv.Close()

	mixedProxy, err := NewRemoteRangeProxy(RemoteRangeProxyOptions{Client: mixedSrv.Client()})
	if err != nil {
		t.Fatalf("NewRemoteRangeProxy mixed: %v", err)
	}
	defer mixedProxy.Close()

	mixedSess, err := mixedProxy.Acquire(context.Background(), mixedSrv.URL+"/mixed.mp4", ".mp4")
	if err != nil {
		t.Fatalf("Acquire mixed: %v", err)
	}
	defer mixedSess.Release()

	resp1, err := http.Get(mixedSess.URL)
	if err != nil {
		t.Fatalf("first proxy GET: %v", err)
	}
	_, _ = io.Copy(io.Discard, resp1.Body)
	_ = resp1.Body.Close()

	resp2, err := http.Get(mixedSess.URL)
	if err != nil {
		t.Fatalf("second proxy GET: %v", err)
	}
	_, _ = io.Copy(io.Discard, resp2.Body)
	_ = resp2.Body.Close()
	if mixedSess.UpstreamNotFoundOrGone() {
		t.Fatalf("expected UpstreamNotFoundOrGone=false after prior 206 success")
	}

	// 2. 200 非视频魔数字节不误报失效
	nonVideoSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/octet-stream")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("NOT_A_VIDEO_HEADER_PAYLOAD_1234567890"))
	}))
	defer nonVideoSrv.Close()

	nonVideoProxy, err := NewRemoteRangeProxy(RemoteRangeProxyOptions{Client: nonVideoSrv.Client()})
	if err != nil {
		t.Fatalf("NewRemoteRangeProxy non-video: %v", err)
	}
	defer nonVideoProxy.Close()

	nonVideoSess, err := nonVideoProxy.Acquire(context.Background(), nonVideoSrv.URL+"/bad.mp4", ".mp4")
	if err != nil {
		t.Fatalf("Acquire non-video: %v", err)
	}
	defer nonVideoSess.Release()

	resp3, err := http.Get(nonVideoSess.URL)
	if err != nil {
		t.Fatalf("non-video proxy GET: %v", err)
	}
	_, _ = io.Copy(io.Discard, resp3.Body)
	_ = resp3.Body.Close()
	if nonVideoSess.UpstreamNotFoundOrGone() {
		t.Fatalf("expected UpstreamNotFoundOrGone=false for 200 non-video magic payload")
	}

	// 3. urlGen 漂移（模拟 ReplaceSource 后旧 404 返回）不误报失效
	store, err := NewThumbnailStore(t.TempDir())
	if err != nil {
		t.Fatalf("NewThumbnailStore: %v", err)
	}
	defer store.Close()

	reported := 0
	store.SetURLUnavailableCallback(func(sourceID, location string, observedAt int64) {
		reported++
	})
	oldGen := store.currentURLGen("src-gen-drift")
	store.InvalidateSource("src-gen-drift")
	store.reportURLUnavailableIfGenMatches("src-gen-drift", oldGen, mixedSrv.URL+"/404.mp4")
	if reported != 0 {
		t.Fatalf("expected stale urlGen report to be dropped, got %d", reported)
	}
}
