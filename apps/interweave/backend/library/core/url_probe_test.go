package core

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

type trackingBody struct {
	closed atomic.Bool
}

func (b *trackingBody) Read(_ []byte) (int, error) { return 0, io.EOF }
func (b *trackingBody) Close() error {
	b.closed.Store(true)
	return nil
}

type stubURLHeaderProber struct {
	fn func(ctx context.Context, targetURL string) (remote.StreamResult, error)
}

func (s *stubURLHeaderProber) GetStreamWithMeta(ctx context.Context, targetURL string) (remote.StreamResult, error) {
	return s.fn(ctx, targetURL)
}

type stubPreviewStore struct {
	mu     sync.Mutex
	tokens map[string]string
	seq    int
}

func newStubPreviewStore() *stubPreviewStore {
	return &stubPreviewStore{tokens: make(map[string]string)}
}

func (s *stubPreviewStore) Register(location string) (string, string, string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.seq++
	token := fmt.Sprintf("tok-%d", s.seq)
	s.tokens[token] = location
	return token, "/pending-resource-media/" + token, "/pending-resource-thumbnail/" + token, nil
}

func (s *stubPreviewStore) Release(token string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	_, ok := s.tokens[token]
	delete(s.tokens, token)
	return ok
}

func (s *stubPreviewStore) ReleaseMany(tokens []string) {
	for _, tok := range tokens {
		s.Release(tok)
	}
}

func TestPrepareFilePreviewProbesExtensionlessMediaAndCaches24h(t *testing.T) {
	lib := NewLibrary(nil, nil)
	lib.SetPendingPreviews(newStubPreviewStore())

	var calls atomic.Int32
	bodies := make(map[string]*trackingBody)
	var mu sync.Mutex
	prober := newPendingURLProber(&stubURLHeaderProber{
		fn: func(_ context.Context, targetURL string) (remote.StreamResult, error) {
			calls.Add(1)
			body := &trackingBody{}
			mu.Lock()
			bodies[targetURL] = body
			mu.Unlock()
			switch {
			case strings.Contains(targetURL, "/photo"):
				return remote.StreamResult{Body: body, ContentType: "image/jpeg; charset=binary", StatusCode: http.StatusOK}, nil
			case strings.Contains(targetURL, "/clip"):
				return remote.StreamResult{Body: body, ContentType: "video/mp4", StatusCode: http.StatusOK}, nil
			case strings.Contains(targetURL, "/track"):
				return remote.StreamResult{Body: body, ContentType: "audio/mpeg", StatusCode: http.StatusOK}, nil
			case strings.Contains(targetURL, "/paper"):
				return remote.StreamResult{Body: body, ContentType: "application/pdf", StatusCode: http.StatusOK}, nil
			default:
				return remote.StreamResult{Body: body, ContentType: "text/html; charset=utf-8", StatusCode: http.StatusOK}, nil
			}
		},
	})
	currentTime := time.Date(2026, 12, 9, 12, 0, 0, 0, time.UTC)
	prober.now = func() time.Time { return currentTime }
	lib.urlProber = prober

	cases := []struct {
		url           string
		wantKind      storage.ResourceKind
		wantThumb     bool
		wantMediaSelf bool
	}{
		{"https://images.example.com/photo-123", storage.ResourceKindImage, true, true},
		{"https://cdn.example.com/clip-456", storage.ResourceKindVideo, true, false},
		{"https://cdn.example.com/track-789", storage.ResourceKindAudio, true, false},
		{"https://docs.example.com/paper-001", storage.ResourceKindDocument, true, false},
		{"https://blog.example.com/article-42", storage.ResourceKindWeb, true, false},
	}

	for _, tc := range cases {
		res, err := lib.PrepareFilePreviewContext(context.Background(), tc.url)
		if err != nil {
			t.Fatalf("PrepareFilePreviewContext(%s): %v", tc.url, err)
		}
		if res.Kind != tc.wantKind {
			t.Fatalf("url=%s kind=%q, want %q", tc.url, res.Kind, tc.wantKind)
		}
		if (res.ThumbnailURL != "") != tc.wantThumb {
			t.Fatalf("url=%s thumbnailURL=%q, wantThumb=%v", tc.url, res.ThumbnailURL, tc.wantThumb)
		}
		if tc.wantMediaSelf && res.MediaURL != tc.url {
			t.Fatalf("url=%s mediaURL=%q, want %q", tc.url, res.MediaURL, tc.url)
		}
		if !tc.wantMediaSelf && res.MediaURL != "" {
			t.Fatalf("url=%s mediaURL=%q, want empty", tc.url, res.MediaURL)
		}
		if !bodies[tc.url].closed.Load() {
			t.Fatalf("url=%s response body was not closed immediately after header probe", tc.url)
		}
		probedKind, ok := lib.LookupProbedURLKind(tc.url)
		if !ok || probedKind != tc.wantKind {
			t.Fatalf("LookupProbedURLKind(%s) = (%q, %v), want (%q, true)", tc.url, probedKind, ok, tc.wantKind)
		}
	}
	if calls.Load() != int32(len(cases)) {
		t.Fatalf("upstream calls=%d, want %d", calls.Load(), len(cases))
	}

	// 推进 23 小时：正缓存与确定性网页负缓存都应仍然命中（零网络请求）。
	currentTime = currentTime.Add(23 * time.Hour)
	for _, tc := range cases {
		res, err := lib.PrepareFilePreviewContext(context.Background(), tc.url)
		if err != nil || res.Kind != tc.wantKind {
			t.Fatalf("cached PrepareFilePreviewContext(%s) = (%+v, %v), want kind=%q", tc.url, res, err, tc.wantKind)
		}
	}
	if calls.Load() != int32(len(cases)) {
		t.Fatalf("expected 24h cache hit for both media and web, calls=%d, want %d", calls.Load(), len(cases))
	}

	// 有明确扩展名的 URL 应直接走纯本地快速路径，不触发网络探测。
	res, err := lib.PrepareFilePreviewContext(context.Background(), "https://cdn.example.com/direct.png")
	if err != nil || res.Kind != storage.ResourceKindImage || res.ThumbnailURL == "" {
		t.Fatalf("URL with extension should fast-path: %+v, err=%v", res, err)
	}
	if calls.Load() != int32(len(cases)) {
		t.Fatalf("URL with extension should not probe network, calls=%d", calls.Load())
	}
}

func TestPendingURLProberTransientFailureCaches30sAndCancelDoesNotCache(t *testing.T) {
	var calls atomic.Int32
	failMode := true
	currentTime := time.Date(2026, 12, 9, 12, 0, 0, 0, time.UTC)

	prober := newPendingURLProber(&stubURLHeaderProber{
		fn: func(ctx context.Context, _ string) (remote.StreamResult, error) {
			calls.Add(1)
			if ctx.Err() != nil {
				return remote.StreamResult{}, ctx.Err()
			}
			if failMode {
				return remote.StreamResult{}, errors.New("dial tcp: proxy refused")
			}
			return remote.StreamResult{Body: &trackingBody{}, ContentType: "image/webp", StatusCode: http.StatusOK}, nil
		},
	})
	prober.now = func() time.Time { return currentTime }

	target := "https://cdn.example.com/dynamic-photo"
	// 1. 瞬态失败记 30s 负缓存
	if kind, ok := prober.Probe(context.Background(), target); ok || kind != storage.ResourceKindWeb {
		t.Fatalf("transient failure should fall back to web, got (%q, %v)", kind, ok)
	}
	if calls.Load() != 1 {
		t.Fatalf("calls=%d, want 1", calls.Load())
	}

	// 15s 内命中 30s 瞬态负缓存
	currentTime = currentTime.Add(15 * time.Second)
	failMode = false
	if kind, ok := prober.Probe(context.Background(), target); ok || kind != storage.ResourceKindWeb {
		t.Fatalf("within 30s transient cache should still return web, got (%q, %v)", kind, ok)
	}
	if calls.Load() != 1 {
		t.Fatalf("within 30s transient cache should not hit upstream, calls=%d", calls.Load())
	}

	// 超过 30s 后重新探测并升级为 image
	currentTime = currentTime.Add(16 * time.Second)
	if kind, ok := prober.Probe(context.Background(), target); !ok || kind != storage.ResourceKindImage {
		t.Fatalf("after 30s transient cache expires should probe image, got (%q, %v)", kind, ok)
	}
	if calls.Load() != 2 {
		t.Fatalf("calls=%d, want 2", calls.Load())
	}

	// 2. 调用方主动取消不写负缓存
	canceledURL := "https://cdn.example.com/canceled-item"
	started := make(chan struct{})
	cancelProber := newPendingURLProber(&stubURLHeaderProber{
		fn: func(ctx context.Context, _ string) (remote.StreamResult, error) {
			close(started)
			<-ctx.Done()
			return remote.StreamResult{}, ctx.Err()
		},
	})
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		cancelProber.Probe(ctx, canceledURL)
	}()
	<-started
	cancel()
	<-done
	if _, cached := cancelProber.Lookup(canceledURL); cached {
		t.Fatalf("caller cancellation must not pollute negative cache")
	}
}

func TestPendingURLProberSingleflightAndTwoLevelConcurrencyLimits(t *testing.T) {
	// 1. singleflight：8 个并发调用同一 URL 只触发 1 次上游请求
	const sfConcurrency = 8
	var sfCalls atomic.Int32
	started := make(chan struct{}, 1)
	gate := make(chan struct{})
	var releaseOnce sync.Once
	release := func() { releaseOnce.Do(func() { close(gate) }) }
	sfProber := newPendingURLProber(&stubURLHeaderProber{
		fn: func(_ context.Context, _ string) (remote.StreamResult, error) {
			sfCalls.Add(1)
			select {
			case started <- struct{}{}:
			default:
			}
			<-gate
			return remote.StreamResult{Body: &trackingBody{}, ContentType: "image/png", StatusCode: http.StatusOK}, nil
		},
	})

	var wg sync.WaitGroup
	defer wg.Wait()
	defer release()
	for range sfConcurrency {
		wg.Add(1)
		go func() {
			defer wg.Done()
			kind, ok := sfProber.Probe(context.Background(), "https://same.example.com/asset")
			if !ok || kind != storage.ResourceKindImage {
				t.Errorf("singleflight probe = (%q, %v), want (image, true)", kind, ok)
			}
		}()
	}
	select {
	case <-started:
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for singleflight leader probe to start")
	}
	startWait := time.Now()
	deadline := startWait.Add(2 * time.Second)
	var lastWaiters int
	for time.Now().Before(deadline) {
		sfProber.mu.Lock()
		lastWaiters = 0
		for _, call := range sfProber.inflight {
			if call.waiters > lastWaiters {
				lastWaiters = call.waiters
			}
		}
		sfProber.mu.Unlock()
		if lastWaiters >= sfConcurrency {
			break
		}
		time.Sleep(2 * time.Millisecond)
	}
	if lastWaiters < sfConcurrency {
		t.Fatalf("timed out waiting for %d singleflight waiters (elapsed=%v, lastWaiters=%d)", sfConcurrency, time.Since(startWait), lastWaiters)
	}
	release()
	wg.Wait()
	if sfCalls.Load() != 1 {
		t.Fatalf("singleflight upstream calls=%d, want 1", sfCalls.Load())
	}

	// 2. 两级并发上限：单域名 <= 6，跨多域名全局 <= 12
	var activeGlobal atomic.Int32
	var maxGlobal atomic.Int32
	var hostMu sync.Mutex
	activeByHost := make(map[string]int)
	maxByHost := make(map[string]int)

	limProber := newPendingURLProber(&stubURLHeaderProber{
		fn: func(_ context.Context, targetURL string) (remote.StreamResult, error) {
			g := activeGlobal.Add(1)
			for {
				prev := maxGlobal.Load()
				if g <= prev || maxGlobal.CompareAndSwap(prev, g) {
					break
				}
			}
			host := probeHostKey(targetURL)
			hostMu.Lock()
			activeByHost[host]++
			if activeByHost[host] > maxByHost[host] {
				maxByHost[host] = activeByHost[host]
			}
			hostMu.Unlock()

			time.Sleep(35 * time.Millisecond)

			hostMu.Lock()
			activeByHost[host]--
			hostMu.Unlock()
			activeGlobal.Add(-1)
			return remote.StreamResult{Body: &trackingBody{}, ContentType: "image/jpeg", StatusCode: http.StatusOK}, nil
		},
	})

	// 3 个域名各 10 条（共 30 条）同时发起
	for h := range 3 {
		for i := range 10 {
			wg.Add(1)
			u := fmt.Sprintf("https://host%d.example.com/item-%d", h, i)
			go func(target string) {
				defer wg.Done()
				limProber.Probe(context.Background(), target)
			}(u)
		}
	}
	wg.Wait()

	if maxGlobal.Load() > pendingURLProbeGlobalConcurrency {
		t.Fatalf("global max concurrency=%d exceeded limit %d", maxGlobal.Load(), pendingURLProbeGlobalConcurrency)
	}
	if maxGlobal.Load() < pendingURLProbeHostConcurrency+1 {
		t.Fatalf("global max concurrency=%d did not utilize cross-host parallelism", maxGlobal.Load())
	}
	for host, peak := range maxByHost {
		if peak > pendingURLProbeHostConcurrency {
			t.Fatalf("host %s peak concurrency=%d exceeded limit %d", host, peak, pendingURLProbeHostConcurrency)
		}
	}
}

func TestPendingURLProber429RetryAfterCooldownOnlyAffectsTargetHost(t *testing.T) {
	var throttledHits atomic.Int32
	var secondHitAt time.Time
	var firstHitAt time.Time
	var mu sync.Mutex

	prober := newPendingURLProber(&stubURLHeaderProber{
		fn: func(_ context.Context, targetURL string) (remote.StreamResult, error) {
			if strings.Contains(targetURL, "rate.example.com") {
				hit := throttledHits.Add(1)
				mu.Lock()
				if hit == 1 {
					firstHitAt = time.Now()
					mu.Unlock()
					return remote.StreamResult{}, &remote.HTTPStatusError{
						URL:        targetURL,
						StatusCode: http.StatusTooManyRequests,
						RetryAfter: 120 * time.Millisecond,
					}
				}
				secondHitAt = time.Now()
				mu.Unlock()
				return remote.StreamResult{Body: &trackingBody{}, ContentType: "image/png", StatusCode: http.StatusOK}, nil
			}
			return remote.StreamResult{Body: &trackingBody{}, ContentType: "image/jpeg", StatusCode: http.StatusOK}, nil
		},
	})

	// 第一次打 rate.example.com 触发 429 + 120ms Retry-After
	if kind, ok := prober.Probe(context.Background(), "https://rate.example.com/a"); ok || kind != storage.ResourceKindWeb {
		t.Fatalf("429 should return web, got (%q, %v)", kind, ok)
	}

	// 其他域名不受冷却影响，立刻返回
	otherStart := time.Now()
	if kind, ok := prober.Probe(context.Background(), "https://fast.example.com/b"); !ok || kind != storage.ResourceKindImage {
		t.Fatalf("other host should not be blocked by 429 cooldown, got (%q, %v)", kind, ok)
	}
	if time.Since(otherStart) > 80*time.Millisecond {
		t.Fatalf("other host waited unexpectedly long: %v", time.Since(otherStart))
	}

	// 同域名下一条不同 URL 应等待冷却期后再发出
	if kind, ok := prober.Probe(context.Background(), "https://rate.example.com/b"); !ok || kind != storage.ResourceKindImage {
		t.Fatalf("second request after cooldown should succeed, got (%q, %v)", kind, ok)
	}
	if gap := secondHitAt.Sub(firstHitAt); gap < 100*time.Millisecond {
		t.Fatalf("expected >=100ms 429 cooldown gap, got %v", gap)
	}
}

func TestPrepareFilePreviewFollows302RedirectAndHandles404And500(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/redirect-photo":
			http.Redirect(w, r, "/cdn/photo-blob", http.StatusFound)
		case "/cdn/photo-blob":
			w.Header().Set("Content-Type", "image/jpeg")
			_, _ = w.Write([]byte("fake-jpeg"))
		case "/song/outer":
			http.Redirect(w, r, "/cdn/audio-blob", http.StatusFound)
		case "/cdn/audio-blob":
			w.Header().Set("Content-Type", "audio/mpeg")
			_, _ = w.Write([]byte("fake-mp3"))
		case "/missing":
			w.WriteHeader(http.StatusNotFound)
		case "/broken":
			w.WriteHeader(http.StatusInternalServerError)
		default:
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = w.Write([]byte("<html></html>"))
		}
	}))
	defer srv.Close()

	lib := NewLibrary(nil, remote.NewFetcher())
	lib.SetPendingPreviews(newStubPreviewStore())

	// 无扩展名 302 重定向到图片
	imgRes, err := lib.PrepareFilePreviewContext(context.Background(), srv.URL+"/redirect-photo")
	if err != nil || imgRes.Kind != storage.ResourceKindImage || imgRes.ThumbnailURL == "" || imgRes.MediaURL == "" {
		t.Fatalf("302 image probe = (%+v, %v), want image with thumb & mediaURL", imgRes, err)
	}

	// query 参数含 .mp3 但路径无扩展名的 302 音频链接
	audioRes, err := lib.PrepareFilePreviewContext(context.Background(), srv.URL+"/song/outer?id=3381543730.mp3")
	if err != nil || audioRes.Kind != storage.ResourceKindAudio || audioRes.ThumbnailURL == "" {
		t.Fatalf("302 query-param audio probe = (%+v, %v), want audio with thumb", audioRes, err)
	}

	// 404 / 500 静默回落 web，不向上抛错
	for _, path := range []string{"/missing", "/broken"} {
		res, err := lib.PrepareFilePreviewContext(context.Background(), srv.URL+path)
		if err != nil || res.Kind != storage.ResourceKindWeb || res.ThumbnailURL != "" {
			t.Fatalf("%s fallback = (%+v, %v), want web without thumb", path, res, err)
		}
	}
}

func TestPendingURLProberDeadLinkTimeoutDoesNotBlockFastLinkAndRespectsLRUEviction(t *testing.T) {
	prober := newPendingURLProber(&stubURLHeaderProber{
		fn: func(ctx context.Context, targetURL string) (remote.StreamResult, error) {
			if strings.Contains(targetURL, "/hang") {
				<-ctx.Done()
				return remote.StreamResult{}, ctx.Err()
			}
			return remote.StreamResult{Body: &trackingBody{}, ContentType: "image/jpeg", StatusCode: http.StatusOK}, nil
		},
	})
	prober.timeout = 120 * time.Millisecond
	prober.cacheMaxEntries = 3

	// 死链超时不阻塞并发快链
	var wg sync.WaitGroup
	var fastElapsed time.Duration
	wg.Add(2)
	go func() {
		defer wg.Done()
		kind, ok := prober.Probe(context.Background(), "https://slow.example.com/hang")
		if ok || kind != storage.ResourceKindWeb {
			t.Errorf("dead link should timeout to web, got (%q, %v)", kind, ok)
		}
	}()
	go func() {
		defer wg.Done()
		start := time.Now()
		kind, ok := prober.Probe(context.Background(), "https://fast.example.com/ok")
		fastElapsed = time.Since(start)
		if !ok || kind != storage.ResourceKindImage {
			t.Errorf("fast link should succeed as image, got (%q, %v)", kind, ok)
		}
	}()
	wg.Wait()
	if fastElapsed >= 80*time.Millisecond {
		t.Fatalf("fast link was unexpectedly delayed by dead link: %v", fastElapsed)
	}

	// LRU 容量上限淘汰最久未使用的条目（cacheMaxEntries=3）
	prober.storeCache("https://lru.example.com/1", storage.ResourceKindImage, true, time.Hour)
	prober.storeCache("https://lru.example.com/2", storage.ResourceKindImage, true, time.Hour)
	prober.storeCache("https://lru.example.com/3", storage.ResourceKindImage, true, time.Hour)
	// 访问 1 刷新活跃度，再写入 4 时应淘汰 2
	if _, ok := prober.Lookup("https://lru.example.com/1"); !ok {
		t.Fatalf("expected item 1 in cache")
	}
	prober.storeCache("https://lru.example.com/4", storage.ResourceKindImage, true, time.Hour)
	if _, ok := prober.Lookup("https://lru.example.com/2"); ok {
		t.Fatalf("expected least-recently-used item 2 to be evicted")
	}
	for _, keep := range []string{"https://lru.example.com/1", "https://lru.example.com/3", "https://lru.example.com/4"} {
		if _, ok := prober.Lookup(keep); !ok {
			t.Fatalf("expected %s to remain in LRU cache", keep)
		}
	}
}

func TestPendingURLProberCapsLargeRetryAfterAndSkipsWhenExceedsTimeout(t *testing.T) {
	now := time.Date(2026, 12, 9, 12, 0, 0, 0, time.UTC)
	prober := newPendingURLProber(&stubURLHeaderProber{
		fn: func(_ context.Context, targetURL string) (remote.StreamResult, error) {
			return remote.StreamResult{}, &remote.HTTPStatusError{
				URL:        targetURL,
				StatusCode: http.StatusTooManyRequests,
				RetryAfter: 120 * time.Second,
			}
		},
	})
	prober.now = func() time.Time { return now }
	prober.timeout = 2 * time.Second

	// 120s Retry-After 应被截断到 max429Cooldown (5s)
	prober.Probe(context.Background(), "https://capped.example.com/a")
	rem := prober.hostCooldownRemaining("capped.example.com")
	if rem != pendingURLProbeMax429Cooldown {
		t.Fatalf("cooldown=%v, want capped %v", rem, pendingURLProbeMax429Cooldown)
	}

	// 剩余冷却(5s)大于单次超时(2s)时，同 host 新链接应立刻回落 web 而不死等
	start := time.Now()
	kind, ok := prober.Probe(context.Background(), "https://capped.example.com/b")
	if ok || kind != storage.ResourceKindWeb || time.Since(start) > 100*time.Millisecond {
		t.Fatalf("expected immediate fallback when cooldown exceeds timeout, got (%q, %v) in %v", kind, ok, time.Since(start))
	}
}

func TestPendingURLProberCleansUpHostSemaphoresAfterCompletion(t *testing.T) {
	prober := newPendingURLProber(&stubURLHeaderProber{
		fn: func(_ context.Context, _ string) (remote.StreamResult, error) {
			return remote.StreamResult{StatusCode: http.StatusOK, ContentType: "image/png"}, nil
		},
	})
	for i := 0; i < 5; i++ {
		kind, ok := prober.Probe(context.Background(), fmt.Sprintf("https://host-%d.example.com/item", i))
		if !ok || kind != storage.ResourceKindImage {
			t.Fatalf("Probe host-%d = (%q, %v), want image/true", i, kind, ok)
		}
	}
	prober.mu.Lock()
	remaining := len(prober.hostSems)
	prober.mu.Unlock()
	if remaining != 0 {
		t.Fatalf("expected hostSems to be cleaned up after completion, got %d entries", remaining)
	}
}

type stubSPARedirectProber struct {
	stubURLHeaderProber
	spaFn func(ctx context.Context, targetURL string) (string, bool)
}

func (s *stubSPARedirectProber) ProbeSPARedirectHTML(ctx context.Context, targetURL string) (string, bool) {
	return s.spaFn(ctx, targetURL)
}

func TestPendingURLProberResolvesSPA404Redirect(t *testing.T) {
	prober := newPendingURLProber(&stubSPARedirectProber{
		stubURLHeaderProber: stubURLHeaderProber{
			fn: func(_ context.Context, targetURL string) (remote.StreamResult, error) {
				return remote.StreamResult{}, &remote.HTTPStatusError{
					URL:        targetURL,
					StatusCode: http.StatusNotFound,
				}
			},
		},
		spaFn: func(_ context.Context, _ string) (string, bool) {
			return "text/html; charset=utf-8", true
		},
	})
	target := "https://greypan.com/mono/react-web-ui-demo/components/dropdown"
	kind, ok := prober.Probe(context.Background(), target)
	if !ok || kind != storage.ResourceKindWeb {
		t.Fatalf("Probe(%q) = (%q, %v), want (web, true)", target, kind, ok)
	}
	if cachedKind, hit := prober.Lookup(target); !hit || cachedKind != storage.ResourceKindWeb {
		t.Fatalf("Lookup(%q) = (%q, %v), want (web, true)", target, cachedKind, hit)
	}
}

func TestPrepareFilePreviewAllowsWebThumbnailOnWAFOrAuthHTMLChallenge(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/package/@greypan/codeblock-sandbox":
			w.Header().Set("Content-Type", "text/html; charset=UTF-8")
			w.Header().Set("cf-mitigated", "challenge")
			w.WriteHeader(http.StatusForbidden)
			_, _ = w.Write([]byte("<html><title>Just a moment...</title></html>"))
		case "/private-page":
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.WriteHeader(http.StatusUnauthorized)
			_, _ = w.Write([]byte("<html><title>Sign in</title></html>"))
		case "/api/forbidden":
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusForbidden)
			_, _ = w.Write([]byte(`{"error":"forbidden"}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	lib := NewLibrary(nil, remote.NewFetcher())
	lib.SetPendingPreviews(newStubPreviewStore())

	// 403 Cloudflare challenge (HTML) 与 401 登录门控网页应允许进入待导入 favicon 缩略图链路
	for _, rawPath := range []string{
		"/package/@greypan/codeblock-sandbox?activeTab=versions",
		"/private-page",
	} {
		target := srv.URL + rawPath
		res, err := lib.PrepareFilePreviewContext(context.Background(), target)
		if err != nil {
			t.Fatalf("PrepareFilePreviewContext(%s) error: %v", rawPath, err)
		}
		if res.Kind != storage.ResourceKindWeb || res.Token == "" || res.ThumbnailURL == "" {
			t.Fatalf("PrepareFilePreviewContext(%s) = %+v, want web with pending thumbnail token/url", rawPath, res)
		}
		probedKind, ok := lib.LookupProbedURLKind(res.Location)
		if !ok || probedKind != storage.ResourceKindWeb {
			t.Fatalf("LookupProbedURLKind(%s) = (%q, %v), want (web, true)", rawPath, probedKind, ok)
		}
	}

	// 非 HTML 的 403 API 响应不开放网页缩略图
	apiRes, err := lib.PrepareFilePreviewContext(context.Background(), srv.URL+"/api/forbidden")
	if err != nil {
		t.Fatalf("PrepareFilePreviewContext(/api/forbidden) error: %v", err)
	}
	if apiRes.Kind != storage.ResourceKindWeb || apiRes.ThumbnailURL != "" {
		t.Fatalf("403 JSON API = %+v, want web without thumbnail", apiRes)
	}
}

func TestPrepareFilePreviewArchiveURLSkipsProbeAndProbedZipKeepsKind(t *testing.T) {
	var probeCount atomic.Int32
	prober := &stubURLHeaderProber{
		fn: func(_ context.Context, targetURL string) (remote.StreamResult, error) {
			probeCount.Add(1)
			if strings.Contains(targetURL, "/download-zip") {
				return remote.StreamResult{
					Body:        &trackingBody{},
					ContentType: "application/zip",
				}, nil
			}
			return remote.StreamResult{
				Body:        &trackingBody{},
				ContentType: "text/html; charset=utf-8",
			}, nil
		},
	}
	lib := NewLibrary(nil, nil)
	lib.urlProber = newPendingURLProber(prober)
	lib.SetPendingPreviews(newStubPreviewStore())

	// 已知 .zip 扩展名直接识别为 archive，不发网络探测且不签发缩略图 token
	zipRes, err := lib.PrepareFilePreviewContext(
		context.Background(),
		"https://archive.apache.org/dist/tomcat/tomcat-10/v10.1.34/bin/apache-tomcat-10.1.34.zip",
	)
	if err != nil {
		t.Fatalf("PrepareFilePreviewContext(.zip) error: %v", err)
	}
	if zipRes.Kind != storage.ResourceKindArchive || zipRes.Token != "" || zipRes.ThumbnailURL != "" {
		t.Fatalf("zipRes = %+v, want archive without thumbnail", zipRes)
	}
	if got := probeCount.Load(); got != 0 {
		t.Fatalf("expected 0 HTTP probes for .zip extension URL, got %d", got)
	}

	// 无扩展名链接探测到 application/zip 后保留 archive 类型（即使不开放缩略图）
	probedRes, err := lib.PrepareFilePreviewContext(context.Background(), "https://example.com/download-zip")
	if err != nil {
		t.Fatalf("PrepareFilePreviewContext(/download-zip) error: %v", err)
	}
	if probedRes.Kind != storage.ResourceKindArchive || probedRes.Token != "" || probedRes.ThumbnailURL != "" {
		t.Fatalf("probedRes = %+v, want archive without thumbnail", probedRes)
	}
	if got := probeCount.Load(); got != 1 {
		t.Fatalf("expected 1 HTTP probe for extensionless zip URL, got %d", got)
	}
}
