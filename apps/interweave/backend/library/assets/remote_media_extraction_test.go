package assets

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/assets/nativethumb"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

func stubNativeInputExtractor(t *testing.T, fn nativeInputThumbnailExtractor) {
	t.Helper()
	orig := extractNativeInputFn
	extractNativeInputFn = fn
	t.Cleanup(func() { extractNativeInputFn = orig })
}

func TestRemoteVideoExtracts1280MasterAndDownsamplesLocally(t *testing.T) {
	db := openTestDB(t)
	dir := t.TempDir()
	thumbs, err := NewThumbnailStore(filepath.Join(dir, "thumbs"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(thumbs.Close)

	mp4Data := makeFakeMP4(4096)
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "video/mp4")
		http.ServeContent(w, r, "clip.mp4", time.Unix(1700000000, 0), bytes.NewReader(mp4Data))
	}))
	t.Cleanup(upstream.Close)

	proxy, err := NewRemoteRangeProxy(RemoteRangeProxyOptions{Client: upstream.Client()})
	if err != nil {
		t.Fatal(err)
	}
	thumbs.SetRemoteRangeProxy(proxy)

	var extractCalls atomic.Int32
	masterJPEG := mustJPEGBytes(t, 1280, 720)
	stubNativeInputExtractor(t, func(ctx context.Context, in nativethumb.Input, mode nativethumb.Mode, maxEdge int) ([]byte, error) {
		if mode != nativethumb.ModeVideoFrame || maxEdge != remoteMasterTier {
			t.Errorf("unexpected mode=%v maxEdge=%d", mode, maxEdge)
		}
		if err := nativethumb.ValidateLoopbackURL(in.LoopbackURL); err != nil {
			t.Errorf("invalid loopback url passed to extractor: %v", err)
		}
		// 模拟原生播放器经 Loopback Range 代理读取首包
		resp, err := http.Get(in.LoopbackURL)
		if err != nil {
			return nil, err
		}
		_, _ = io.ReadAll(resp.Body)
		resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			t.Errorf("loopback GET status=%d, want 200", resp.StatusCode)
		}
		extractCalls.Add(1)
		return masterJPEG, nil
	})

	videoURL := upstream.URL + "/clip.mp4"
	if _, err := db.SqlDB().Exec(`INSERT INTO resources (id, title, note, created_at, updated_at) VALUES ('res-v1', 'v1', '', 1, 1)`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.SqlDB().Exec(
		`INSERT INTO sources (id, resource_id, type, location, available, is_preferred, order_index, created_at, updated_at) VALUES ('src-v1', 'res-v1', 'url', ?, 1, 1, 0, 1, 1)`,
		videoURL,
	); err != nil {
		t.Fatal(err)
	}

	h := NewHandler(storage.SourceStore{}, db.SqlDB(), NewPendingPreviewRegistry(), thumbs, nil)
	t.Cleanup(h.Close)

	// 1. 首次请求 320：后端抽 1280 主帧落盘并本地下采样返回 320
	rec320 := httptest.NewRecorder()
	h.ServeHTTP(rec320, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+"src-v1?size=320", nil))
	if rec320.Code != http.StatusOK {
		t.Fatalf("remote video 320 status=%d, want 200", rec320.Code)
	}
	if w, ht := decodeJPEGDimensions(t, rec320.Body.Bytes()); w != 320 || ht != 180 {
		t.Fatalf("remote video 320 dims=%dx%d, want 320x180", w, ht)
	}

	// 2. 再次请求 640：直接命中已落盘 1280 主帧本地下采样，不触发第二次远程抽帧
	rec640 := httptest.NewRecorder()
	h.ServeHTTP(rec640, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+"src-v1?size=640", nil))
	if rec640.Code != http.StatusOK {
		t.Fatalf("remote video 640 status=%d, want 200", rec640.Code)
	}
	if w, ht := decodeJPEGDimensions(t, rec640.Body.Bytes()); w != 640 || ht != 360 {
		t.Fatalf("remote video 640 dims=%dx%d, want 640x360", w, ht)
	}
	if got := extractCalls.Load(); got != 1 {
		t.Fatalf("expected exactly 1 remote video extraction, got %d", got)
	}
}

func TestRemoteVideoZeroLoopbackHitsDoesNotPoisonNegCache(t *testing.T) {
	dir := t.TempDir()
	thumbs, err := NewThumbnailStore(filepath.Join(dir, "thumbs"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(thumbs.Close)

	proxy, err := NewRemoteRangeProxy(RemoteRangeProxyOptions{Client: http.DefaultClient})
	if err != nil {
		t.Fatal(err)
	}
	thumbs.SetRemoteRangeProxy(proxy)

	// 模拟 PAC 劫持：原生解码器报错且从未请求过本机 Loopback 端点（localHits == 0）
	stubNativeInputExtractor(t, func(ctx context.Context, in nativethumb.Input, mode nativethumb.Mode, maxEdge int) ([]byte, error) {
		return nil, ErrUnsupportedThumbnail
	})

	u := "https://cdn.example.com/pac-hijacked.mp4"
	if _, err := thumbs.GetOrBuildURLThumbnail(context.Background(), "src-pac", u, storage.ResourceKindVideo, 320); err == nil {
		t.Fatal("expected extraction failure")
	}
	if thumbs.isRemoteNegCached(locationHash(u)) {
		t.Fatal("zero loopback hits must not write 5-minute remoteNegCache")
	}
}

func TestRemoteVideoURLGenBumpRereadsPostedCache(t *testing.T) {
	dir := t.TempDir()
	thumbs, err := NewThumbnailStore(filepath.Join(dir, "thumbs"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(thumbs.Close)

	proxy, err := NewRemoteRangeProxy(RemoteRangeProxyOptions{Client: http.DefaultClient})
	if err != nil {
		t.Fatal(err)
	}
	thumbs.SetRemoteRangeProxy(proxy)

	videoURL := "https://cdn.example.com/race.mp4"
	postedJPEG := mustJPEGBytes(t, 320, 180)
	stubNativeInputExtractor(t, func(ctx context.Context, in nativethumb.Input, mode nativethumb.Mode, maxEdge int) ([]byte, error) {
		// 模拟抽帧在途期间 PreviewDrawer POST 回填成功（递增 urlGen）
		if !thumbs.SaveURL("src-race", videoURL, postedJPEG) {
			t.Error("SaveURL failed")
		}
		return mustJPEGBytes(t, 1280, 720), nil
	})

	asset, err := thumbs.GetOrBuildURLThumbnail(context.Background(), "src-race", videoURL, storage.ResourceKindVideo, 320)
	if err != nil {
		t.Fatalf("expected reread of posted cache after urlGen bump, got err=%v", err)
	}
	defer asset.Close()
	data, _ := io.ReadAll(asset.File)
	if w, ht := decodeJPEGDimensions(t, data); w != 320 || ht != 180 {
		t.Fatalf("reread dims=%dx%d, want 320x180", w, ht)
	}
}

func TestRemotePDFValidationAndMasterExtraction(t *testing.T) {
	db := openTestDB(t)
	dir := t.TempDir()
	thumbs, err := NewThumbnailStore(filepath.Join(dir, "thumbs"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(thumbs.Close)

	thumbs.SetRemoteFetcher(fakeRemoteFetcher{
		fn: func(ctx context.Context, targetURL string) (RemoteStreamResult, error) {
			switch {
			case strings.Contains(targetURL, "good.pdf"):
				body := []byte("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n")
				return RemoteStreamResult{
					Body:          io.NopCloser(bytes.NewReader(body)),
					ContentType:   "application/pdf",
					ContentLength: int64(len(body)),
					StatusCode:    200,
				}, nil
			case strings.Contains(targetURL, "login-wall.pdf"):
				// 伪造 application/pdf 但正文为 HTML 登录页 -> AND 校验必须拒绝
				body := []byte("<html><body>Sign in</body></html>")
				return RemoteStreamResult{
					Body:          io.NopCloser(bytes.NewReader(body)),
					ContentType:   "application/pdf",
					ContentLength: int64(len(body)),
					StatusCode:    200,
				}, nil
			default:
				// text/html 但正文以 %PDF- 开头 -> AND 校验同样拒绝
				body := []byte("%PDF-1.4 fake html")
				return RemoteStreamResult{
					Body:          io.NopCloser(bytes.NewReader(body)),
					ContentType:   "text/html",
					ContentLength: int64(len(body)),
					StatusCode:    200,
				}, nil
			}
		},
	})

	var pdfCalls atomic.Int32
	stubNativeInputExtractor(t, func(ctx context.Context, in nativethumb.Input, mode nativethumb.Mode, maxEdge int) ([]byte, error) {
		if mode != nativethumb.ModePDFPage || maxEdge != remoteMasterTier || !bytes.HasPrefix(in.Data, []byte("%PDF-")) {
			t.Errorf("unexpected PDF extractor input: mode=%v maxEdge=%d", mode, maxEdge)
		}
		pdfCalls.Add(1)
		return mustJPEGBytes(t, 900, 1280), nil
	})

	for _, tc := range []struct {
		id  string
		url string
	}{
		{"pdf-good", "https://cdn.example.com/good.pdf"},
		{"pdf-wall", "https://cdn.example.com/login-wall.pdf"},
		{"pdf-html", "https://cdn.example.com/html-mime.pdf"},
	} {
		if _, err := db.SqlDB().Exec(`INSERT INTO resources (id, title, note, created_at, updated_at) VALUES (?, 'doc', '', 1, 1)`, "res-"+tc.id); err != nil {
			t.Fatal(err)
		}
		if _, err := db.SqlDB().Exec(
			`INSERT INTO sources (id, resource_id, type, location, available, is_preferred, order_index, created_at, updated_at) VALUES (?, ?, 'url', ?, 1, 1, 0, 1, 1)`,
			tc.id, "res-"+tc.id, tc.url,
		); err != nil {
			t.Fatal(err)
		}
	}

	h := NewHandler(storage.SourceStore{}, db.SqlDB(), NewPendingPreviewRegistry(), thumbs, nil)
	t.Cleanup(h.Close)

	// 1. 合法远程 PDF -> 200 并产出 1280 主帧 + 320 下采样
	recGood := httptest.NewRecorder()
	h.ServeHTTP(recGood, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+"pdf-good?size=320", nil))
	if recGood.Code != http.StatusOK {
		t.Fatalf("good remote PDF status=%d, want 200", recGood.Code)
	}
	if pdfCalls.Load() != 1 {
		t.Fatalf("expected 1 PDF extraction call, got %d", pdfCalls.Load())
	}

	// 2. 文档 URL 仍然禁止前端 POST 上传缩略图
	recPost := httptest.NewRecorder()
	h.ServeHTTP(recPost, httptest.NewRequest(http.MethodPost, ThumbnailPathPrefix+"pdf-good", bytes.NewReader(mustJPEGBytes(t, 100, 100))))
	if recPost.Code != http.StatusNotFound {
		t.Fatalf("POST on remote PDF status=%d, want 404", recPost.Code)
	}

	// 3. 登录墙 HTML（伪造 application/pdf）与 text/html 均被 AND 校验拦截并写入负缓存
	for _, id := range []string{"pdf-wall", "pdf-html"} {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+id+"?size=320", nil))
		if rec.Code != http.StatusNotFound {
			t.Fatalf("%s status=%d, want 404", id, rec.Code)
		}
	}
	if !thumbs.isRemoteNegCached(locationHash("https://cdn.example.com/login-wall.pdf")) {
		t.Fatal("login-wall PDF should be negative cached")
	}
	if !thumbs.isRemoteNegCached(locationHash("https://cdn.example.com/html-mime.pdf")) {
		t.Fatal("text/html PDF should be negative cached")
	}
}

func TestRemoteNonStandardImageFallsBackToNativeMemoryDecode(t *testing.T) {
	dir := t.TempDir()
	thumbs, err := NewThumbnailStore(filepath.Join(dir, "thumbs"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(thumbs.Close)

	fakeHEIC := []byte{0x00, 0x00, 0x00, 0x18, 'f', 't', 'y', 'p', 'h', 'e', 'i', 'c', 0, 0, 0, 0}
	thumbs.SetRemoteFetcher(fakeRemoteFetcher{
		fn: func(ctx context.Context, targetURL string) (RemoteStreamResult, error) {
			return RemoteStreamResult{
				Body:          io.NopCloser(bytes.NewReader(fakeHEIC)),
				ContentType:   "image/heic",
				ContentLength: int64(len(fakeHEIC)),
				StatusCode:    200,
			}, nil
		},
	})

	var nativeStillCalls atomic.Int32
	stubNativeInputExtractor(t, func(ctx context.Context, in nativethumb.Input, mode nativethumb.Mode, maxEdge int) ([]byte, error) {
		if mode != nativethumb.ModeStill || !bytes.Equal(in.Data, fakeHEIC) {
			t.Errorf("unexpected native still input: mode=%v len=%d", mode, len(in.Data))
		}
		nativeStillCalls.Add(1)
		return mustJPEGBytes(t, 320, 240), nil
	})

	asset, err := thumbs.GetOrBuildURLThumbnail(context.Background(), "src-heic", "https://cdn.example.com/photo.heic", storage.ResourceKindImage, 320)
	if err != nil {
		t.Fatalf("expected native memory decode fallback to succeed, got %v", err)
	}
	defer asset.Close()
	if nativeStillCalls.Load() != 1 {
		t.Fatalf("expected 1 native still call, got %d", nativeStillCalls.Load())
	}
}

func TestRemoteVideoPlatformUnsupportedNegCaches(t *testing.T) {
	dir := t.TempDir()
	thumbs, err := NewThumbnailStore(filepath.Join(dir, "thumbs"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(thumbs.Close)

	proxy, err := NewRemoteRangeProxy(RemoteRangeProxyOptions{
		Client: &http.Client{Timeout: 5 * time.Second},
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(proxy.Close)
	thumbs.SetRemoteRangeProxy(proxy)

	var extractCalls atomic.Int32
	stubNativeInputExtractor(t, func(ctx context.Context, in nativethumb.Input, mode nativethumb.Mode, maxEdge int) ([]byte, error) {
		extractCalls.Add(1)
		// 模拟未实现远程视频抽帧的平台：零本地回环命中且返回 errPlatformNativeUnsupported。
		return nil, errPlatformNativeUnsupported
	})

	ctx := context.Background()
	loc := "https://cdn.example.com/platform-unsup.mp4"
	if _, err := thumbs.GetOrBuildURLThumbnail(ctx, "src-plat", loc, storage.ResourceKindVideo, 320); !errors.Is(err, ErrUnsupportedThumbnail) {
		t.Fatalf("first call: err=%v, want ErrUnsupportedThumbnail", err)
	}
	if _, err := thumbs.GetOrBuildURLThumbnail(ctx, "src-plat", loc, storage.ResourceKindVideo, 320); !errors.Is(err, ErrUnsupportedThumbnail) {
		t.Fatalf("second call: err=%v, want ErrUnsupportedThumbnail", err)
	}
	if got := extractCalls.Load(); got != 1 {
		t.Fatalf("expected second call to hit neg cache (1 extraction call), got %d", got)
	}
}

func TestRemoteVideo403DoesNotPersistToCacheDB(t *testing.T) {
	dir := t.TempDir()
	thumbs, err := NewThumbnailStore(filepath.Join(dir, "thumbs"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(thumbs.Close)

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.Contains(r.URL.Path, "403") {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		w.WriteHeader(http.StatusNotFound)
	}))
	t.Cleanup(upstream.Close)

	proxy, err := NewRemoteRangeProxy(RemoteRangeProxyOptions{Client: upstream.Client()})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(proxy.Close)
	thumbs.SetRemoteRangeProxy(proxy)

	stubNativeInputExtractor(t, func(ctx context.Context, in nativethumb.Input, mode nativethumb.Mode, maxEdge int) ([]byte, error) {
		resp, reqErr := http.Get(in.LoopbackURL)
		if reqErr == nil {
			resp.Body.Close()
		}
		return nil, nativethumb.ErrUnsupported
	})

	ctx := context.Background()
	url403 := upstream.URL + "/token-403.mp4"
	if _, err := thumbs.GetOrBuildURLThumbnail(ctx, "src-403", url403, storage.ResourceKindVideo, 320); !errors.Is(err, ErrUnsupportedThumbnail) {
		t.Fatalf("403 call: err=%v, want ErrUnsupportedThumbnail", err)
	}
	if state, exists := thumbs.cacheIdx.GetURLRemoteState(locationHash(url403)); exists && state.NegUntil > 0 {
		t.Fatalf("403 must not persist neg_until in cache.db, got %+v", state)
	}

	url404 := upstream.URL + "/missing-404.mp4"
	if _, err := thumbs.GetOrBuildURLThumbnail(ctx, "src-404", url404, storage.ResourceKindVideo, 320); !errors.Is(err, ErrUnsupportedThumbnail) {
		t.Fatalf("404 call: err=%v, want ErrUnsupportedThumbnail", err)
	}
	if state, exists := thumbs.cacheIdx.GetURLRemoteState(locationHash(url404)); !exists || state.NegUntil <= 0 {
		t.Fatalf("404 must persist neg_until in cache.db, got exists=%v state=%+v", exists, state)
	}
}

func TestRemoteVideoBurstQueueDoesNotBurnExecutionTimeout(t *testing.T) {
	dir := t.TempDir()
	thumbs, err := NewThumbnailStore(filepath.Join(dir, "thumbs"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(thumbs.Close)

	payload := makeFakeMP4(2048)
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "video/mp4")
		http.ServeContent(w, r, "clip.mp4", time.Unix(1700000000, 0), bytes.NewReader(payload))
	}))
	t.Cleanup(upstream.Close)

	proxy, err := NewRemoteRangeProxy(RemoteRangeProxyOptions{Client: upstream.Client()})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(proxy.Close)
	thumbs.SetRemoteRangeProxy(proxy)

	stubNativeInputExtractor(t, func(ctx context.Context, in nativethumb.Input, mode nativethumb.Mode, maxEdge int) ([]byte, error) {
		deadline, ok := ctx.Deadline()
		if !ok {
			return nil, errors.New("missing execution deadline")
		}
		// 拿到信号量槽位后才启动超时预算，因此每个任务进入执行时剩余预算应接近 remoteVideoTimeout。
		if remaining := time.Until(deadline); remaining < remoteVideoTimeout-2*time.Second {
			return nil, fmt.Errorf("execution timeout already burned in queue: remaining=%v", remaining)
		}
		time.Sleep(80 * time.Millisecond)
		return mustJPEGBytes(t, 320, 180), nil
	})

	const total = 9
	var wg sync.WaitGroup
	errs := make(chan error, total)
	for i := 0; i < total; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			loc := fmt.Sprintf("%s/burst-%d.mp4", upstream.URL, idx)
			asset, buildErr := thumbs.GetOrBuildURLThumbnail(context.Background(), fmt.Sprintf("src-burst-%d", idx), loc, storage.ResourceKindVideo, 320)
			if buildErr != nil {
				errs <- fmt.Errorf("video %d: %w", idx, buildErr)
				return
			}
			_ = asset.Close()
		}(i)
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		t.Fatal(err)
	}
}

func TestRemoteVideoBudgetExhaustionAndTimeoutDoNotPersistToCacheDB(t *testing.T) {
	dir := t.TempDir()
	thumbs, err := NewThumbnailStore(filepath.Join(dir, "thumbs"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(thumbs.Close)

	payload := makeFakeMP4(2048)
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "video/mp4")
		http.ServeContent(w, r, "clip.mp4", time.Unix(1700000000, 0), bytes.NewReader(payload))
	}))
	t.Cleanup(upstream.Close)

	proxy, err := NewRemoteRangeProxy(RemoteRangeProxyOptions{
		Client:      upstream.Client(),
		MaxRequests: 1,
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(proxy.Close)
	thumbs.SetRemoteRangeProxy(proxy)

	// Case 1: 预算耗尽（第 2 次请求触发 429）仅进内存负缓存，绝不落 cache.db。
	stubNativeInputExtractor(t, func(ctx context.Context, in nativethumb.Input, mode nativethumb.Mode, maxEdge int) ([]byte, error) {
		for i := 0; i < 2; i++ {
			resp, reqErr := http.Head(in.LoopbackURL)
			if reqErr == nil {
				resp.Body.Close()
			}
		}
		return nil, nativethumb.ErrUnsupported
	})
	urlBudget := upstream.URL + "/budget.mp4"
	if _, err := thumbs.GetOrBuildURLThumbnail(context.Background(), "src-budget", urlBudget, storage.ResourceKindVideo, 320); !errors.Is(err, ErrUnsupportedThumbnail) {
		t.Fatalf("budget call: err=%v, want ErrUnsupportedThumbnail", err)
	}
	if state, exists := thumbs.cacheIdx.GetURLRemoteState(locationHash(urlBudget)); exists && state.NegUntil > 0 {
		t.Fatalf("budget exhaustion must not persist neg_until in cache.db, got %+v", state)
	}

	// Case 2: 原生抽帧内部超时（context.DeadlineExceeded 且 execCtx 未取消）仅进内存短负缓存，不落 cache.db。
	var timeoutExtractCalls atomic.Int32
	stubNativeInputExtractor(t, func(ctx context.Context, in nativethumb.Input, mode nativethumb.Mode, maxEdge int) ([]byte, error) {
		timeoutExtractCalls.Add(1)
		resp, reqErr := http.Head(in.LoopbackURL)
		if reqErr == nil {
			resp.Body.Close()
		}
		return nil, context.DeadlineExceeded
	})
	urlTimeout := upstream.URL + "/timeout.mp4"
	if _, err := thumbs.GetOrBuildURLThumbnail(context.Background(), "src-timeout", urlTimeout, storage.ResourceKindVideo, 320); !errors.Is(err, ErrUnsupportedThumbnail) {
		t.Fatalf("timeout call: err=%v, want ErrUnsupportedThumbnail", err)
	}
	if state, exists := thumbs.cacheIdx.GetURLRemoteState(locationHash(urlTimeout)); exists && state.NegUntil > 0 {
		t.Fatalf("native timeout must not persist neg_until in cache.db, got %+v", state)
	}
	// 第二次同源请求应直接命中 5 分钟内存负缓存，不再重复触发抽帧。
	if _, err := thumbs.GetOrBuildURLThumbnail(context.Background(), "src-timeout", urlTimeout, storage.ResourceKindVideo, 320); !errors.Is(err, ErrUnsupportedThumbnail) {
		t.Fatalf("second timeout call: err=%v, want ErrUnsupportedThumbnail", err)
	}
	if got := timeoutExtractCalls.Load(); got != 1 {
		t.Fatalf("expected native timeout to enter in-memory negative cache (1 extract call), got %d", got)
	}
}
