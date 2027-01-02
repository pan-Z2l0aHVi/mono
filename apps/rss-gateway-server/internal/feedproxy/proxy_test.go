package feedproxy

import (
	"bytes"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/source"
)

func newTestProxy(t *testing.T, rsshubURL, accessKey, token string, maxBody int64, maxConc int, draining *atomic.Bool, logBuf *bytes.Buffer) *Proxy {
	t.Helper()
	norm, err := source.NewNormalizer(source.Options{
		PublicBaseURL:         "https://rss.greypan.com",
		RSSHubBaseURL:         rsshubURL,
		FeedProxyBaseURL:      "http://gateway:8087",
		MinifluxBaseURL:       "http://miniflux:8080",
		MinifluxPublicBaseURL: "https://read.greypan.com",
		BlockedPrefixes:       []string{"/transform", "/rsshub/transform"},
	})
	if err != nil {
		t.Fatalf("NewNormalizer: %v", err)
	}
	var logger *slog.Logger
	if logBuf != nil {
		logger = slog.New(slog.NewJSONHandler(logBuf, nil))
	}
	p, err := New(Options{
		Normalizer:     norm,
		RSSHubBaseURL:  rsshubURL,
		PublicBaseURL:  "https://rss.greypan.com",
		AccessKey:      accessKey,
		BasicToken:     token,
		Timeout:        2 * time.Second,
		MaxBodyBytes:   maxBody,
		MaxConcurrency: maxConc,
		Draining:       draining,
		Logger:         logger,
	})
	if err != nil {
		t.Fatalf("New proxy: %v", err)
	}
	return p
}

func TestProxyAuthMethodAndKeyInjection(t *testing.T) {
	const accessKey = "super-rsshub-key-xyz"
	const basicToken = "feed-proxy-token-at-least-32-bytes-long"

	var gotQuery url.Values
	var gotAuth string
	var gotCookie string
	var gotAE string
	var gotAccept string
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotQuery = r.URL.Query()
		gotAuth = r.Header.Get("Authorization")
		gotCookie = r.Header.Get("Cookie")
		gotAE = r.Header.Get("Accept-Encoding")
		gotAccept = r.Header.Get("Accept")
		w.Header().Set("Content-Type", "application/xml")
		w.Header().Set("Set-Cookie", "evil=1")
		w.Header().Set("ETag", `"u1"`)
		w.Header().Set("Server", "upstream-secret")
		_, _ = w.Write([]byte("<rss></rss>"))
	}))
	defer upstream.Close()

	var logBuf bytes.Buffer
	p := newTestProxy(t, upstream.URL, accessKey, basicToken, 1024, 2, nil, &logBuf)

	// Missing auth -> 401.
	w := httptest.NewRecorder()
	p.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/bilibili/popular/all", nil))
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", w.Code)
	}

	// Wrong auth -> 401.
	w2 := httptest.NewRecorder()
	req2 := httptest.NewRequest(http.MethodGet, "/bilibili/popular/all", nil)
	req2.SetBasicAuth(BasicAuthUsername, "wrong-token")
	p.ServeHTTP(w2, req2)
	if w2.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for wrong basic auth, got %d", w2.Code)
	}

	// HEAD -> 405.
	w3 := httptest.NewRecorder()
	req3 := httptest.NewRequest(http.MethodHead, "/bilibili/popular/all", nil)
	req3.SetBasicAuth(BasicAuthUsername, basicToken)
	p.ServeHTTP(w3, req3)
	if w3.Code != http.StatusMethodNotAllowed {
		t.Fatalf("expected 405 for HEAD, got %d", w3.Code)
	}

	// Valid GET strips inbound key/token, injects current access key, drops Auth/Cookie, allowlists response headers.
	w4 := httptest.NewRecorder()
	req4 := httptest.NewRequest(http.MethodGet, "/bilibili/popular/all?limit=20&key=old&token=tok", nil)
	req4.SetBasicAuth(BasicAuthUsername, basicToken)
	req4.Header.Set("Cookie", "sid=secret")
	req4.Header.Set("Accept", "application/rss+xml")
	p.ServeHTTP(w4, req4)

	if w4.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", w4.Code)
	}
	if gotQuery.Get("key") != accessKey || gotQuery.Get("token") != "" || gotQuery.Get("limit") != "20" {
		t.Fatalf("unexpected upstream query: %v", gotQuery)
	}
	if gotAuth != "" || gotCookie != "" {
		t.Fatalf("must not forward Authorization or Cookie (auth=%q cookie=%q)", gotAuth, gotCookie)
	}
	if gotAE != "identity" || gotAccept != "application/rss+xml" {
		t.Fatalf("unexpected forwarded headers: accept-encoding=%q accept=%q", gotAE, gotAccept)
	}
	if w4.Header().Get("Set-Cookie") != "" || w4.Header().Get("Server") != "" {
		t.Fatalf("disallowed response headers leaked: %v", w4.Header())
	}
	if w4.Header().Get("ETag") != `"u1"` {
		t.Fatalf("expected ETag forwarded, got %q", w4.Header().Get("ETag"))
	}

	// Verify logs never contain query, Authorization, key, or URL.
	logText := logBuf.String()
	for _, forbidden := range []string{accessKey, basicToken, "limit=20", "old", "Authorization"} {
		if strings.Contains(logText, forbidden) {
			t.Fatalf("feedproxy log leaked %q: %s", forbidden, logText)
		}
	}
}

func TestProxyRedirectsAndSecurityBounds(t *testing.T) {
	const accessKey = "my/secret+key=1"
	const basicToken = "feed-proxy-token-at-least-32-bytes-long"

	var hopCount atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/redirect-ok":
			hopCount.Add(1)
			http.Redirect(w, r, "/final?key=stale&x=1", http.StatusFound)
		case "/final":
			if r.URL.Query().Get("key") != accessKey {
				http.Error(w, "bad key", http.StatusForbidden)
				return
			}
			_, _ = w.Write([]byte("<rss>ok</rss>"))
		case "/redirect-external":
			http.Redirect(w, r, "https://evil.example/feed", http.StatusFound)
		case "/redirect-loop":
			http.Redirect(w, r, "/redirect-loop", http.StatusFound)
		case "/echo-raw":
			_, _ = w.Write([]byte("<rss>" + accessKey + "</rss>"))
		case "/echo-encoded":
			_, _ = w.Write([]byte("<rss>" + url.QueryEscape(accessKey) + "</rss>"))
		case "/echo-201":
			w.WriteHeader(http.StatusCreated)
			_, _ = w.Write([]byte("<rss>" + accessKey + "</rss>"))
		case "/compressed":
			w.Header().Set("Content-Encoding", "gzip")
			_, _ = w.Write([]byte{0x1f, 0x8b, 0x08})
		case "/compressed-multi":
			w.Header().Add("Content-Encoding", "identity")
			w.Header().Add("Content-Encoding", "gzip")
			_, _ = w.Write([]byte{0x1f, 0x8b, 0x08})
		case "/too-big":
			_, _ = w.Write(bytes.Repeat([]byte("a"), 2048))
		case "/err-body":
			w.Header().Set("Retry-After", "10")
			w.WriteHeader(http.StatusInternalServerError)
			_, _ = w.Write([]byte("error containing " + accessKey))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer upstream.Close()

	var logBuf bytes.Buffer
	p := newTestProxy(t, upstream.URL, accessKey, basicToken, 512, 2, nil, &logBuf)

	do := func(path string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, path, nil)
		req.SetBasicAuth(BasicAuthUsername, basicToken)
		p.ServeHTTP(w, req)
		return w
	}

	if w := do("/redirect-ok"); w.Code != http.StatusOK || !strings.Contains(w.Body.String(), "<rss>ok</rss>") {
		t.Fatalf("same-origin redirect failed: code=%d body=%q", w.Code, w.Body.String())
	}
	if hopCount.Load() != 1 {
		t.Fatalf("expected exactly 1 redirect hop, got %d", hopCount.Load())
	}
	if w := do("/redirect-external"); w.Code != http.StatusBadGateway || w.Header().Get("Location") != "" {
		t.Fatalf("external redirect must return 502 without Location: code=%d loc=%q", w.Code, w.Header().Get("Location"))
	}
	if w := do("/redirect-loop"); w.Code != http.StatusBadGateway {
		t.Fatalf("redirect loop must return 502, got %d", w.Code)
	}
	if w := do("/echo-raw"); w.Code != http.StatusBadGateway || w.Body.Len() != 0 {
		t.Fatalf("raw secret echo must return empty 502, got %d %q", w.Code, w.Body.String())
	}
	if w := do("/echo-encoded"); w.Code != http.StatusBadGateway || w.Body.Len() != 0 {
		t.Fatalf("url-encoded secret echo must return empty 502, got %d %q", w.Code, w.Body.String())
	}
	if w := do("/echo-201"); w.Code != http.StatusBadGateway || w.Body.Len() != 0 {
		t.Fatalf("non-200 2xx secret echo must return empty 502, got %d %q", w.Code, w.Body.String())
	}
	if w := do("/compressed"); w.Code != http.StatusBadGateway || w.Body.Len() != 0 {
		t.Fatalf("compressed upstream response must return empty 502, got %d %q", w.Code, w.Body.String())
	}
	if w := do("/compressed-multi"); w.Code != http.StatusBadGateway || w.Body.Len() != 0 {
		t.Fatalf("multi-header compressed upstream response must return empty 502, got %d %q", w.Code, w.Body.String())
	}
	if !strings.Contains(logBuf.String(), "upstream_secret_echo_blocked") {
		t.Fatalf("expected upstream_secret_echo_blocked log event")
	}
	// Early-rejection path must not log raw invalid path (which may carry a secret).
	unauthW := httptest.NewRecorder()
	p.ServeHTTP(unauthW, httptest.NewRequest(http.MethodGet, "/secret-path-marker", nil))
	if unauthW.Code != http.StatusUnauthorized || strings.Contains(logBuf.String(), "secret-path-marker") {
		t.Fatalf("unauthenticated request must return 401 and must not log raw path")
	}
	if w := do("/too-big"); w.Code != http.StatusBadGateway {
		t.Fatalf("oversized body must return 502, got %d", w.Code)
	}
	if w := do("/err-body"); w.Code != http.StatusInternalServerError || w.Body.Len() != 0 || w.Header().Get("Retry-After") != "10" {
		t.Fatalf("non-2xx must return empty body with allowlisted headers: code=%d body=%q retry=%q", w.Code, w.Body.String(), w.Header().Get("Retry-After"))
	}
	if w := do("/transform/html"); w.Code != http.StatusBadRequest {
		t.Fatalf("blocked path must return 400, got %d", w.Code)
	}
	if w := do("/rsshub/transform/json/https://example.com"); w.Code != http.StatusBadRequest {
		t.Fatalf("rsshub transform path must return 400, got %d", w.Code)
	}
}

func TestProxyDrainingAndConcurrencyLimit(t *testing.T) {
	const basicToken = "feed-proxy-token-at-least-32-bytes-long"
	started := make(chan struct{})
	release := make(chan struct{})
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		close(started)
		<-release
		_, _ = w.Write([]byte("<rss>ok</rss>"))
	}))
	defer upstream.Close()

	var draining atomic.Bool
	p := newTestProxy(t, upstream.URL, "k", basicToken, 1024, 1, &draining, nil)

	w1 := httptest.NewRecorder()
	reqDone := make(chan struct{})
	go func() {
		defer close(reqDone)
		req := httptest.NewRequest(http.MethodGet, "/route/a", nil)
		req.SetBasicAuth(BasicAuthUsername, basicToken)
		p.ServeHTTP(w1, req)
	}()

	select {
	case <-started:
	case <-reqDone:
		t.Fatalf("first request finished before reaching upstream: code=%d", w1.Code)
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for upstream handler to start")
	}

	w2 := httptest.NewRecorder()
	req2 := httptest.NewRequest(http.MethodGet, "/route/b", nil)
	req2.SetBasicAuth(BasicAuthUsername, basicToken)
	p.ServeHTTP(w2, req2)
	if w2.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503 when saturated, got %d", w2.Code)
	}

	close(release)
	<-reqDone

	draining.Store(true)
	w3 := httptest.NewRecorder()
	req3 := httptest.NewRequest(http.MethodGet, "/route/c", nil)
	req3.SetBasicAuth(BasicAuthUsername, basicToken)
	p.ServeHTTP(w3, req3)
	if w3.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503 when draining, got %d", w3.Code)
	}
}

type panicRoundTripper struct {
	panicVal any
}

func (p panicRoundTripper) RoundTrip(*http.Request) (*http.Response, error) {
	panic(p.panicVal)
}

type panicOnWriteRecorder struct {
	*httptest.ResponseRecorder
	panicVal any
}

func (p *panicOnWriteRecorder) Write([]byte) (int, error) {
	panic(p.panicVal)
}

func TestProxyPanicRecoveryBeforeAndAfterHeader(t *testing.T) {
	const accessKey = "super-secret-rsshub-key"
	const basicToken = "feed-proxy-token-at-least-32-bytes-long"
	const panicMarker = "panic-secret-value-should-never-be-logged"

	norm, err := source.NewNormalizer(source.Options{
		PublicBaseURL:         "https://rss.greypan.com",
		RSSHubBaseURL:         "http://rsshub:1200",
		FeedProxyBaseURL:      "http://gateway:8087",
		MinifluxBaseURL:       "http://miniflux:8080",
		MinifluxPublicBaseURL: "https://read.greypan.com",
	})
	if err != nil {
		t.Fatalf("NewNormalizer: %v", err)
	}

	// 1. Panic before writing headers -> 500 + no-store + sanitized logs.
	var logBuf bytes.Buffer
	pBefore, err := New(Options{
		Normalizer:    norm,
		RSSHubBaseURL: "http://rsshub:1200",
		AccessKey:     accessKey,
		BasicToken:    basicToken,
		Logger:        slog.New(slog.NewJSONHandler(&logBuf, nil)),
		Transport:     panicRoundTripper{panicVal: panicMarker + " " + accessKey},
	})
	if err != nil {
		t.Fatalf("New proxy: %v", err)
	}

	w1 := httptest.NewRecorder()
	req1 := httptest.NewRequest(http.MethodGet, "/bilibili/popular/all?limit=20&key=client-key", nil)
	req1.SetBasicAuth(BasicAuthUsername, basicToken)
	pBefore.ServeHTTP(w1, req1)

	if w1.Code != http.StatusInternalServerError {
		t.Fatalf("expected 500 on panic before header, got %d", w1.Code)
	}
	if w1.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("expected Cache-Control: no-store, got %q", w1.Header().Get("Cache-Control"))
	}
	if w1.Body.Len() != 0 {
		t.Fatalf("expected empty body on panic recovery, got %q", w1.Body.String())
	}

	lines := strings.Split(strings.TrimSpace(logBuf.String()), "\n")
	if len(lines) != 2 {
		t.Fatalf("expected 2 structured log lines, got %d: %s", len(lines), logBuf.String())
	}
	var panicLog, reqLog map[string]any
	if err := json.Unmarshal([]byte(lines[0]), &panicLog); err != nil {
		t.Fatalf("unmarshal panic log: %v", err)
	}
	if err := json.Unmarshal([]byte(lines[1]), &reqLog); err != nil {
		t.Fatalf("unmarshal request log: %v", err)
	}
	if panicLog["msg"] != "feedproxy_panic_recovered" || panicLog["panic_type"] != "string" || panicLog["path"] != "/bilibili/popular/all" {
		t.Fatalf("unexpected panic log: %v", panicLog)
	}
	if stack, _ := panicLog["stack"].(string); stack == "" {
		t.Fatalf("expected non-empty stack in panic log: %v", panicLog)
	}
	if reqLog["msg"] != "feedproxy_request" || reqLog["status"] != float64(http.StatusInternalServerError) || reqLog["panicked"] != true {
		t.Fatalf("unexpected request log after panic: %v", reqLog)
	}
	for _, forbidden := range []string{panicMarker, accessKey, basicToken, "limit=20", "client-key"} {
		if strings.Contains(logBuf.String(), forbidden) {
			t.Fatalf("panic recovery log leaked %q: %s", forbidden, logBuf.String())
		}
	}

	// 2. Panic after WriteHeader(200) -> preserves wire status 200 and logs panicked:true.
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/xml")
		_, _ = w.Write([]byte("<rss>ok</rss>"))
	}))
	defer upstream.Close()

	var logBuf2 bytes.Buffer
	pAfter := newTestProxy(t, upstream.URL, accessKey, basicToken, 1024, 2, nil, &logBuf2)
	rec := &panicOnWriteRecorder{
		ResponseRecorder: httptest.NewRecorder(),
		panicVal:         panicMarker + " " + basicToken,
	}
	req2 := httptest.NewRequest(http.MethodGet, "/bilibili/popular/all", nil)
	req2.SetBasicAuth(BasicAuthUsername, basicToken)
	pAfter.ServeHTTP(rec, req2)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected wire status 200 preserved after panic in Write, got %d", rec.Code)
	}
	lines2 := strings.Split(strings.TrimSpace(logBuf2.String()), "\n")
	if len(lines2) != 2 {
		t.Fatalf("expected 2 structured log lines, got %d: %s", len(lines2), logBuf2.String())
	}
	var reqLog2 map[string]any
	if err := json.Unmarshal([]byte(lines2[1]), &reqLog2); err != nil {
		t.Fatalf("unmarshal second request log: %v", err)
	}
	if reqLog2["status"] != float64(http.StatusOK) || reqLog2["panicked"] != true {
		t.Fatalf("expected status=200 and panicked=true, got %v", reqLog2)
	}
	for _, forbidden := range []string{panicMarker, accessKey, basicToken} {
		if strings.Contains(logBuf2.String(), forbidden) {
			t.Fatalf("post-header panic log leaked %q: %s", forbidden, logBuf2.String())
		}
	}
}

func TestProxyStripsRSSHubSelfLinkKeyAndBlocksUnexpectedLeaks(t *testing.T) {
	const accessKey = "my/secret+key=1"
	const basicToken = "feed-proxy-token-at-least-32-bytes-long"
	encodedKey := url.QueryEscape(accessKey)

	var upstreamURL string
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/rss-only-key":
			_, _ = w.Write([]byte(`<rss><channel><atom:link href="` + upstreamURL + `/test/1?key=` + encodedKey + `" rel="self" type="application/rss+xml"/><title>Test 1</title></channel></rss>`))
		case "/rss-public-origin-key":
			_, _ = w.Write([]byte(`<rss><channel><atom:link href="https://rss.greypan.com/test/1?key=` + encodedKey + `&amp;limit=5" rel="self"/></channel></rss>`))
		case "/rss-non-keyed-before-keyed":
			_, _ = w.Write([]byte(`<rss><channel><link>` + upstreamURL + `/</link><atom:link href="` + upstreamURL + `/test/1?key=` + encodedKey + `" rel="self"/></channel></rss>`))
		case "/rss-key-first":
			_, _ = w.Write([]byte(`<rss><channel><atom:link href="` + upstreamURL + `/test/1?key=` + encodedKey + `&amp;limit=5&amp;mode=full" rel="self"/></channel></rss>`))
		case "/rss-key-middle":
			_, _ = w.Write([]byte(`<rss><channel><atom:link href="` + upstreamURL + `/test/1?a=1&amp;key=` + encodedKey + `&amp;b=2" rel="self"/></channel></rss>`))
		case "/rss-key-last":
			_, _ = w.Write([]byte(`<rss><channel><atom:link href="` + upstreamURL + `/test/1?limit=5&key=` + encodedKey + `" rel="self"/></channel></rss>`))
		case "/json-feed":
			escapedBase := strings.ReplaceAll(upstreamURL, "/", `\/`)
			_, _ = w.Write([]byte(`{"version":"https://jsonfeed.org/version/1.1","feed_url":"` + escapedBase + `\/test\/1?limit=5\u0026key=` + encodedKey + `","items":[]}`))
		case "/external-url-key":
			_, _ = w.Write([]byte(`<rss><channel><link>https://evil.example/feed?key=` + encodedKey + `</link></channel></rss>`))
		case "/embedded-prefix-bypass":
			_, _ = w.Write([]byte(`<rss><channel><link>https://evil.example/` + upstreamURL + `/test/1?key=` + encodedKey + `</link></channel></rss>`))
		case "/non-key-param":
			_, _ = w.Write([]byte(`<rss><channel><atom:link href="` + upstreamURL + `/test/1?foo=` + encodedKey + `" rel="self"/></channel></rss>`))
		case "/self-link-plus-body-leak":
			_, _ = w.Write([]byte(`<rss><channel><atom:link href="` + upstreamURL + `/test/1?key=` + encodedKey + `" rel="self"/><description>leak ` + accessKey + `</description></channel></rss>`))
		case "/leak-before-non-keyed-and-keyed":
			_, _ = w.Write([]byte(`<rss><channel><description>leak ` + accessKey + `</description><link>` + upstreamURL + `/</link><atom:link href="` + upstreamURL + `/test/1?key=` + encodedKey + `" rel="self"/></channel></rss>`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer upstream.Close()
	upstreamURL = upstream.URL

	p := newTestProxy(t, upstream.URL, accessKey, basicToken, 4096, 2, nil, nil)

	do := func(path string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, path, nil)
		req.SetBasicAuth(BasicAuthUsername, basicToken)
		p.ServeHTTP(w, req)
		return w
	}

	okCases := []struct {
		path string
		want string
	}{
		{
			path: "/rss-only-key",
			want: `<rss><channel><atom:link href="` + upstreamURL + `/test/1" rel="self" type="application/rss+xml"/><title>Test 1</title></channel></rss>`,
		},
		{
			path: "/rss-public-origin-key",
			want: `<rss><channel><atom:link href="https://rss.greypan.com/test/1?limit=5" rel="self"/></channel></rss>`,
		},
		{
			path: "/rss-non-keyed-before-keyed",
			want: `<rss><channel><link>` + upstreamURL + `/</link><atom:link href="` + upstreamURL + `/test/1" rel="self"/></channel></rss>`,
		},
		{
			path: "/rss-key-first",
			want: `<rss><channel><atom:link href="` + upstreamURL + `/test/1?limit=5&amp;mode=full" rel="self"/></channel></rss>`,
		},
		{
			path: "/rss-key-middle",
			want: `<rss><channel><atom:link href="` + upstreamURL + `/test/1?a=1&amp;b=2" rel="self"/></channel></rss>`,
		},
		{
			path: "/rss-key-last",
			want: `<rss><channel><atom:link href="` + upstreamURL + `/test/1?limit=5" rel="self"/></channel></rss>`,
		},
		{
			path: "/json-feed",
			want: `{"version":"https://jsonfeed.org/version/1.1","feed_url":"` + strings.ReplaceAll(upstreamURL, "/", `\/`) + `\/test\/1?limit=5","items":[]}`,
		},
	}

	for _, tc := range okCases {
		w := do(tc.path)
		if w.Code != http.StatusOK {
			t.Fatalf("%s: expected 200, got %d", tc.path, w.Code)
		}
		got := w.Body.String()
		if got != tc.want {
			t.Fatalf("%s:\n got: %s\nwant: %s", tc.path, got, tc.want)
		}
		if strings.Contains(got, accessKey) || strings.Contains(got, encodedKey) {
			t.Fatalf("%s: cleaned body still leaked key: %s", tc.path, got)
		}
	}

	for _, blockedPath := range []string{"/external-url-key", "/embedded-prefix-bypass", "/non-key-param", "/self-link-plus-body-leak", "/leak-before-non-keyed-and-keyed"} {
		w := do(blockedPath)
		if w.Code != http.StatusBadGateway || w.Body.Len() != 0 {
			t.Fatalf("%s: expected empty 502, got %d %q", blockedPath, w.Code, w.Body.String())
		}
	}
}
