package remote

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestStripSensitiveRedirectHeaders_CrossOriginVsSameOrigin(t *testing.T) {
	prevReq := &http.Request{
		Method: http.MethodGet,
		URL:    &url.URL{Scheme: "https", Host: "origin.example.test", Path: "/start"},
		Header: make(http.Header),
	}

	crossReq := &http.Request{
		Method: http.MethodGet,
		URL:    &url.URL{Scheme: "https", Host: "other.example.test", Path: "/next"},
		Header: make(http.Header),
	}
	crossReq.Header.Set("Authorization", "Bearer secret")
	crossReq.Header.Set("Proxy-Authorization", "Basic abc")
	crossReq.Header.Set("Cookie", "sid=123")
	crossReq.Header.Set("X-Custom", "keep")

	check := newSSRFCheckRedirect(maxSSRFRedirects)
	if err := check(crossReq, []*http.Request{prevReq}); err != nil {
		t.Fatalf("unexpected error on valid cross-origin redirect: %v", err)
	}
	if crossReq.Header.Get("Authorization") != "" ||
		crossReq.Header.Get("Proxy-Authorization") != "" ||
		crossReq.Header.Get("Cookie") != "" {
		t.Fatalf("expected sensitive headers stripped on cross-origin redirect, got %v", crossReq.Header)
	}
	if crossReq.Header.Get("X-Custom") != "keep" {
		t.Fatalf("expected non-sensitive header preserved, got %q", crossReq.Header.Get("X-Custom"))
	}

	sameReq := &http.Request{
		Method: http.MethodGet,
		URL:    &url.URL{Scheme: "https", Host: "origin.example.test", Path: "/next"},
		Header: make(http.Header),
	}
	sameReq.Header.Set("Authorization", "Bearer secret")
	if err := check(sameReq, []*http.Request{prevReq}); err != nil {
		t.Fatalf("unexpected error on same-origin redirect: %v", err)
	}
	if sameReq.Header.Get("Authorization") != "Bearer secret" {
		t.Fatalf("expected Authorization preserved on same-origin redirect, got %q", sameReq.Header.Get("Authorization"))
	}
}

func TestGetStreamConditional_Rejects300Allows304(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/300":
			w.WriteHeader(http.StatusMultipleChoices)
		case "/304":
			w.Header().Set("ETag", `"etag-304"`)
			w.WriteHeader(http.StatusNotModified)
		default:
			w.WriteHeader(http.StatusOK)
		}
	}))
	defer srv.Close()

	f := NewFetcher(WithTransport(srv.Client().Transport))

	_, err := f.GetStreamConditional(context.Background(), srv.URL+"/300", ConditionalHeaders{})
	var statusErr *HTTPStatusError
	if !errors.As(err, &statusErr) || statusErr.StatusCode != http.StatusMultipleChoices {
		t.Fatalf("expected HTTPStatusError(300), got %v", err)
	}

	res, err := f.GetStreamConditional(context.Background(), srv.URL+"/304", ConditionalHeaders{IfNoneMatch: `"etag-304"`})
	if err != nil {
		t.Fatalf("expected 304 to succeed, got %v", err)
	}
	if res.StatusCode != http.StatusNotModified || res.Body != nil || res.ETag != `"etag-304"` {
		t.Fatalf("unexpected 304 StreamResult: %+v", res)
	}
}

func TestBoundedDNSCache_TTLNoNegativeCacheAndMaxEntries(t *testing.T) {
	now := time.Date(2026, 12, 25, 12, 0, 0, 0, time.UTC)
	cache := newBoundedDNSCache(15*time.Second, 2)
	cache.now = func() time.Time { return now }

	var calls atomic.Int32
	goodLookup := func(_ context.Context, _ string) ([]net.IPAddr, error) {
		calls.Add(1)
		return []net.IPAddr{{IP: net.ParseIP("93.184.216.34")}}, nil
	}

	_, err := cache.lookup(context.Background(), "example.test", goodLookup)
	if err != nil {
		t.Fatalf("lookup 1: %v", err)
	}
	_, err = cache.lookup(context.Background(), "EXAMPLE.TEST", goodLookup)
	if err != nil {
		t.Fatalf("lookup 2: %v", err)
	}
	if calls.Load() != 1 {
		t.Fatalf("expected 1 underlying lookup, got %d", calls.Load())
	}

	now = now.Add(16 * time.Second)
	_, err = cache.lookup(context.Background(), "example.test", goodLookup)
	if err != nil {
		t.Fatalf("lookup after TTL: %v", err)
	}
	if calls.Load() != 2 {
		t.Fatalf("expected 2 underlying lookups after TTL expiry, got %d", calls.Load())
	}

	var negCalls atomic.Int32
	failLookup := func(_ context.Context, _ string) ([]net.IPAddr, error) {
		negCalls.Add(1)
		return nil, errors.New("temporary dns failure")
	}
	_, _ = cache.lookup(context.Background(), "fail.example.test", failLookup)
	_, _ = cache.lookup(context.Background(), "fail.example.test", failLookup)
	if negCalls.Load() != 2 {
		t.Fatalf("expected negative lookup not cached (2 calls), got %d", negCalls.Load())
	}

	_, _ = cache.lookup(context.Background(), "h1.example.test", goodLookup)
	_, _ = cache.lookup(context.Background(), "h2.example.test", goodLookup)
	_, _ = cache.lookup(context.Background(), "h3.example.test", goodLookup)
	cache.mu.RLock()
	entryCount := len(cache.entries)
	cache.mu.RUnlock()
	if entryCount > 2 {
		t.Fatalf("expected cache size <= 2, got %d", entryCount)
	}

	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, _ = cache.lookup(context.Background(), "concurrent.example.test", goodLookup)
		}()
	}
	wg.Wait()
}

func TestDynamicEnvProxy_ReflectsRuntimeEnvChanges(t *testing.T) {
	req := &http.Request{
		Method: http.MethodGet,
		URL:    &url.URL{Scheme: "http", Host: "example.test", Path: "/resource"},
	}

	t.Setenv("HTTP_PROXY", "http://127.0.0.1:8888")
	t.Setenv("http_proxy", "")
	t.Setenv("NO_PROXY", "")
	t.Setenv("no_proxy", "")
	u1, err := DynamicEnvProxy(req)
	if err != nil || u1 == nil || u1.Host != "127.0.0.1:8888" {
		t.Fatalf("expected 127.0.0.1:8888 proxy, got u=%v err=%v", u1, err)
	}

	t.Setenv("HTTP_PROXY", "http://127.0.0.1:9999")
	u2, err := DynamicEnvProxy(req)
	if err != nil || u2 == nil || u2.Host != "127.0.0.1:9999" {
		t.Fatalf("expected updated 127.0.0.1:9999 proxy, got u=%v err=%v", u2, err)
	}
}

func TestFetchWebFavicon_ParallelPreservesPriorityAndCancelsLower(t *testing.T) {
	pngBytes := []byte{
		0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n',
		0x00, 0x00, 0x00, 0x0d, 'I', 'H', 'D', 'R',
		0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
		0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
		0x00, 0x00, 0x00, 0x0a, 'I', 'D', 'A', 'T',
		0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01,
		0x0d, 0x0a, 0x2d, 0xb4,
		0x00, 0x00, 0x00, 0x00, 'I', 'E', 'N', 'D', 0xae, 0x42, 0x60, 0x82,
	}
	lowerCancelled := make(chan struct{}, 1)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/":
			w.Header().Set("Content-Type", "text/html")
			_, _ = w.Write([]byte(`<html><head>
				<link rel="apple-touch-icon" sizes="180x180" href="/apple.png">
				<link rel="icon" sizes="32x32" href="/low.png">
			</head></html>`))
		case "/apple.png":
			time.Sleep(15 * time.Millisecond)
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write(pngBytes)
		case "/low.png":
			select {
			case <-r.Context().Done():
				select {
				case lowerCancelled <- struct{}{}:
				default:
				}
			case <-time.After(500 * time.Millisecond):
				w.Header().Set("Content-Type", "image/png")
				_, _ = w.Write(pngBytes)
			}
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	f := NewFetcher(WithTransport(srv.Client().Transport))
	data, iconURL, err := f.FetchWebFavicon(context.Background(), srv.URL+"/")
	if err != nil || len(data) == 0 {
		t.Fatalf("FetchWebFavicon failed: err=%v len=%d", err, len(data))
	}
	parsed, _ := url.Parse(iconURL)
	if parsed == nil || parsed.Path != "/apple.png" {
		t.Fatalf("expected /apple.png to win by priority, got %q", iconURL)
	}
	select {
	case <-lowerCancelled:
	case <-time.After(300 * time.Millisecond):
		t.Fatal("expected slower lower-priority candidate request to be cancelled")
	}
}

func TestParseHTMLMetadata_StopsAtHeadCloseOrBody(t *testing.T) {
	htmlDoc := `<html><head><title>Head Title</title><meta name="description" content="Head Desc"></head>` +
		`<body><meta property="og:site_name" content="BodyShouldBeIgnored">` +
		strings.Repeat("<p>padding</p>", 1000) + `</body></html>`

	meta := &URLMetadata{}
	parseHTMLMetadata(strings.NewReader(htmlDoc), "https://example.test/", meta)
	if meta.Title != "Head Title" || meta.Description != "Head Desc" {
		t.Fatalf("expected head metadata parsed, got %+v", meta)
	}
	if meta.SiteName != "" {
		t.Fatalf("expected body meta ignored after </head>, got SiteName=%q", meta.SiteName)
	}
}
