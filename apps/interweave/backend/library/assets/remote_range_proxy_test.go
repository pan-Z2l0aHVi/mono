// cspell:ignore sess EXTM
package assets

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/assets/nativethumb"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

func makeFakeMP4(totalLen int) []byte {
	if totalLen < 32 {
		totalLen = 32
	}
	buf := make([]byte, totalLen)
	copy(buf[0:12], []byte{0x00, 0x00, 0x00, 0x18, 'f', 't', 'y', 'p', 'i', 's', 'o', 'm'})
	for i := 12; i < totalLen; i++ {
		buf[i] = byte(i % 251)
	}
	return buf
}

func TestRemoteRangeProxyProgressiveRangeAndETagLock(t *testing.T) {
	payload := makeFakeMP4(4096)
	var etag atomic.Value
	etag.Store(`"v1"`)

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "video/mp4")
		w.Header().Set("ETag", etag.Load().(string))
		w.Header().Set("Set-Cookie", "secret=1") // 不应透传
		http.ServeContent(w, r, "clip.mp4", time.Unix(1700000000, 0), bytes.NewReader(payload))
	}))
	t.Cleanup(upstream.Close)

	proxy, err := NewRemoteRangeProxy(RemoteRangeProxyOptions{
		Client:      upstream.Client(),
		MaxBytes:    8192,
		MaxRequests: 8,
		Timeout:     5 * time.Second,
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(proxy.Close)

	sess, err := proxy.Acquire(context.Background(), upstream.URL+"/clip.mp4", ".mp4")
	if err != nil {
		t.Fatal(err)
	}
	defer sess.Release()

	if err := nativethumb.ValidateLoopbackURL(sess.URL); err != nil {
		t.Fatalf("unexpected invalid loopback url %q: %v", sess.URL, err)
	}

	// 1. HEAD 探测
	headResp, err := http.Head(sess.URL)
	if err != nil {
		t.Fatal(err)
	}
	headResp.Body.Close()
	if headResp.StatusCode != http.StatusOK {
		t.Fatalf("HEAD status=%d, want 200", headResp.StatusCode)
	}
	if headResp.Header.Get("Set-Cookie") != "" {
		t.Fatal("Set-Cookie header must not be forwarded")
	}

	// 2. Range 0-1023 (206)
	req, _ := http.NewRequest(http.MethodGet, sess.URL, nil)
	req.Header.Set("Range", "bytes=0-1023")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != http.StatusPartialContent || !bytes.Equal(body, payload[:1024]) {
		t.Fatalf("range 0-1023 status=%d len=%d", resp.StatusCode, len(body))
	}

	// 3. ETag 变更后后续 Range 必须立即拦截（502）
	etag.Store(`"v2-switched"`)
	req2, _ := http.NewRequest(http.MethodGet, sess.URL, nil)
	req2.Header.Set("Range", "bytes=1024-2047")
	resp2, err := http.DefaultClient.Do(req2)
	if err != nil {
		t.Fatal(err)
	}
	resp2.Body.Close()
	if resp2.StatusCode != http.StatusBadGateway {
		t.Fatalf("ETag drift status=%d, want 502", resp2.StatusCode)
	}
	if sess.LocalHits() != 3 || !sess.DeterministicFailure() {
		t.Fatalf("unexpected session metrics: hits=%d det=%v", sess.LocalHits(), sess.DeterministicFailure())
	}
}

func TestRemoteRangeProxy200PolicyOffsetZeroVsNonZeroAndSuffix(t *testing.T) {
	// 模拟 32 KiB 视频，代理预算设为 8 KiB
	payload := makeFakeMP4(32 << 10)
	var acceptRanges atomic.Value
	acceptRanges.Store("bytes")

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "video/mp4")
		w.Header().Set("Accept-Ranges", acceptRanges.Load().(string))
		w.Header().Set("Content-Length", strconv.Itoa(len(payload)))
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(payload)
	}))
	t.Cleanup(upstream.Close)

	proxy, err := NewRemoteRangeProxy(RemoteRangeProxyOptions{
		Client:      upstream.Client(),
		MaxBytes:    8 << 10,
		MaxRequests: 16,
		Timeout:     5 * time.Second,
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(proxy.Close)

	// Case A: 无 Range（偏移 0）且未返回 Accept-Ranges: none，即使 Content-Length > maxBytes 也允许流式读取头部（不早停 502）
	sessA, err := proxy.Acquire(context.Background(), upstream.URL+"/big.mp4", ".mp4")
	if err != nil {
		t.Fatal(err)
	}
	defer sessA.Release()
	respA, err := http.Get(sessA.URL)
	if err != nil {
		t.Fatal(err)
	}
	gotA, _ := io.ReadAll(respA.Body)
	respA.Body.Close()
	if respA.StatusCode != http.StatusOK {
		t.Fatalf("offset-0 GET status=%d, want 200", respA.StatusCode)
	}
	if len(gotA) == 0 || len(gotA) > 8<<10 {
		t.Fatalf("offset-0 GET read %d bytes, want in (0, 8192]", len(gotA))
	}

	// Case B: 非零偏移 Range 收到上游 200 OK -> 立即早停 502
	sessB, _ := proxy.Acquire(context.Background(), upstream.URL+"/big.mp4", ".mp4")
	defer sessB.Release()
	reqB, _ := http.NewRequest(http.MethodGet, sessB.URL, nil)
	reqB.Header.Set("Range", "bytes=1024-2047")
	respB, err := http.DefaultClient.Do(reqB)
	if err != nil {
		t.Fatal(err)
	}
	respB.Body.Close()
	if respB.StatusCode != http.StatusBadGateway {
		t.Fatalf("non-zero Range ignoring 200 status=%d, want 502", respB.StatusCode)
	}

	// Case C: 后缀 Range（bytes=-1024）收到上游 200 OK -> 立即早停 502
	sessC, _ := proxy.Acquire(context.Background(), upstream.URL+"/big.mp4", ".mp4")
	defer sessC.Release()
	reqC, _ := http.NewRequest(http.MethodGet, sessC.URL, nil)
	reqC.Header.Set("Range", "bytes=-1024")
	respC, err := http.DefaultClient.Do(reqC)
	if err != nil {
		t.Fatal(err)
	}
	respC.Body.Close()
	if respC.StatusCode != http.StatusBadGateway {
		t.Fatalf("suffix Range ignoring 200 status=%d, want 502", respC.StatusCode)
	}

	// Case D: Accept-Ranges: none 且 Content-Length > maxBytes -> 立即早停 502
	acceptRanges.Store("none")
	sessD, _ := proxy.Acquire(context.Background(), upstream.URL+"/big.mp4", ".mp4")
	defer sessD.Release()
	respD, err := http.Get(sessD.URL)
	if err != nil {
		t.Fatal(err)
	}
	respD.Body.Close()
	if respD.StatusCode != http.StatusBadGateway {
		t.Fatalf("Accept-Ranges: none oversize status=%d, want 502", respD.StatusCode)
	}
}

func TestRemoteRangeProxyRejectsManifestsAndNonContainerMagic(t *testing.T) {
	tsValid := make([]byte, 512)
	tsValid[0], tsValid[188], tsValid[376] = 0x47, 0x47, 0x47

	cases := []struct {
		name        string
		contentType string
		body        []byte
		wantStatus  int
	}{
		{"hls mime", "application/vnd.apple.mpegurl", []byte("#EXTM3U\n#EXT-X-VERSION:3\n"), http.StatusUnsupportedMediaType},
		{"dash mime", "application/dash+xml", []byte(`<?xml version="1.0"?><MPD></MPD>`), http.StatusUnsupportedMediaType},
		{"octet-stream dash xml", "application/octet-stream", []byte("<?xml version=\"1.0\"?>\n<MPD xmlns=\"urn:mpeg:dash:schema:mpd:2011\"/>"), http.StatusUnsupportedMediaType},
		{"octet-stream bom hls", "application/octet-stream", append([]byte{0xEF, 0xBB, 0xBF}, []byte("#EXTM3U\n")...), http.StatusUnsupportedMediaType},
		{"octet-stream false G text", "application/octet-stream", []byte("GET / HTTP/1.1\r\nHost: evil\r\n\r\n" + strings.Repeat("A", 400)), http.StatusUnsupportedMediaType},
		{"valid mp4", "application/octet-stream", makeFakeMP4(512), http.StatusOK},
		{"valid mpeg-ts", "video/mp2t", tsValid, http.StatusOK},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("Content-Type", tc.contentType)
				w.WriteHeader(http.StatusOK)
				_, _ = w.Write(tc.body)
			}))
			t.Cleanup(up.Close)

			proxy, err := NewRemoteRangeProxy(RemoteRangeProxyOptions{Client: up.Client()})
			if err != nil {
				t.Fatal(err)
			}
			t.Cleanup(proxy.Close)

			sess, err := proxy.Acquire(context.Background(), up.URL+"/stream.mp4", ".mp4")
			if err != nil {
				t.Fatal(err)
			}
			defer sess.Release()

			resp, err := http.Get(sess.URL)
			if err != nil {
				t.Fatal(err)
			}
			resp.Body.Close()
			if resp.StatusCode != tc.wantStatus {
				t.Fatalf("%s: status=%d, want %d", tc.name, resp.StatusCode, tc.wantStatus)
			}
		})
	}
}

func TestRemoteRangeProxyGatesOriginMethodRequestBudgetAndClose(t *testing.T) {
	up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "video/mp4")
		_, _ = w.Write(makeFakeMP4(256))
	}))
	t.Cleanup(up.Close)

	proxy, err := NewRemoteRangeProxy(RemoteRangeProxyOptions{
		Client:      up.Client(),
		MaxRequests: 2,
	})
	if err != nil {
		t.Fatal(err)
	}

	sess, err := proxy.Acquire(context.Background(), up.URL+"/v.mp4", ".mp4")
	if err != nil {
		t.Fatal(err)
	}

	// Origin 必须 403
	reqOrigin, _ := http.NewRequest(http.MethodGet, sess.URL, nil)
	reqOrigin.Header.Set("Origin", "http://evil.example")
	respOrigin, err := http.DefaultClient.Do(reqOrigin)
	if err != nil {
		t.Fatal(err)
	}
	respOrigin.Body.Close()
	if respOrigin.StatusCode != http.StatusForbidden {
		t.Fatalf("Origin status=%d, want 403", respOrigin.StatusCode)
	}

	// POST 必须 405
	respPost, err := http.Post(sess.URL, "application/octet-stream", nil)
	if err != nil {
		t.Fatal(err)
	}
	respPost.Body.Close()
	if respPost.StatusCode != http.StatusMethodNotAllowed {
		t.Fatalf("POST status=%d, want 405", respPost.StatusCode)
	}

	// 2 次合法 HEAD 后第 3 次触发 429
	for i := 0; i < 2; i++ {
		r, err := http.Head(sess.URL)
		if err != nil {
			t.Fatal(err)
		}
		r.Body.Close()
		if r.StatusCode != http.StatusOK {
			t.Fatalf("HEAD %d status=%d, want 200", i, r.StatusCode)
		}
	}
	r3, err := http.Head(sess.URL)
	if err != nil {
		t.Fatal(err)
	}
	r3.Body.Close()
	if r3.StatusCode != http.StatusTooManyRequests {
		t.Fatalf("3rd request status=%d, want 429", r3.StatusCode)
	}
	sess.Release()

	// Close 后拒绝 Acquire
	proxy.Close()
	if _, err := proxy.Acquire(context.Background(), up.URL+"/v.mp4", ".mp4"); !errors.Is(err, errRangeProxyClosed) {
		t.Fatalf("Acquire after Close err=%v, want errRangeProxyClosed", err)
	}
}

func TestRemoteRangeProxyBlocksSSRFWithSafeClient(t *testing.T) {
	// 使用真实的 NewSSRFSafeRangeClient：连向 127.0.0.1 的目标必须被 SSRF 拦截返回 502，且不触达内网目标
	var internalHits atomic.Int32
	internalSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		internalHits.Add(1)
		w.WriteHeader(http.StatusOK)
	}))
	t.Cleanup(internalSrv.Close)

	proxy, err := NewRemoteRangeProxy(RemoteRangeProxyOptions{
		Client: remote.NewSSRFSafeRangeClient(5*time.Second, nil),
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(proxy.Close)

	sess, err := proxy.Acquire(context.Background(), internalSrv.URL+"/secret.mp4", ".mp4")
	if err != nil {
		t.Fatal(err)
	}
	defer sess.Release()

	resp, err := http.Get(sess.URL)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusBadGateway {
		t.Fatalf("SSRF target status=%d, want 502", resp.StatusCode)
	}
	if internalHits.Load() != 0 {
		t.Fatalf("internal server must not be contacted, got %d hits", internalHits.Load())
	}
}

func TestValidateLoopbackProxyURL(t *testing.T) {
	valid := []string{
		"http://127.0.0.1:54321/t/abcdef/video.mp4",
	}
	invalid := []string{
		"https://127.0.0.1:54321/t/abcdef/video.mp4",
		"http://127.0.0.1.evil.com:54321/t/abcdef/video.mp4",
		"http://127.0.0.1@evil.com:54321/t/abcdef/video.mp4",
		"http://localhost:54321/t/abcdef/video.mp4",
		"http://127.0.0.1/t/abcdef/video.mp4",
		"http://127.0.0.1:54321/s/abcdef/video.mp4",
	}
	for _, u := range valid {
		if err := nativethumb.ValidateLoopbackURL(u); err != nil {
			t.Fatalf("expected valid loopback url %q, got %v", u, err)
		}
	}
	for _, u := range invalid {
		if err := nativethumb.ValidateLoopbackURL(u); err == nil {
			t.Fatalf("expected invalid loopback url %q to be rejected", u)
		}
	}
}

func runBytes0To1Probe(t *testing.T, handler http.HandlerFunc) (*http.Response, []byte, *RangeProxySession) {
	t.Helper()
	upstream := httptest.NewServer(handler)
	t.Cleanup(upstream.Close)

	proxy, err := NewRemoteRangeProxy(RemoteRangeProxyOptions{
		Client:      upstream.Client(),
		MaxBytes:    8192,
		MaxRequests: 8,
		Timeout:     5 * time.Second,
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(proxy.Close)

	sess, err := proxy.Acquire(context.Background(), upstream.URL+"/clip.mp4", ".mp4")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(sess.Release)

	req, err := http.NewRequest(http.MethodGet, sess.URL, nil)
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Range", "bytes=0-1")
	client := &http.Client{Timeout: 5 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("read proxy response body: %v", err)
	}
	return resp, body, sess
}

func TestRemoteRangeProxyTinyPrefixProbeBytes0To1(t *testing.T) {
	payload := makeFakeMP4(4096)
	// macOS AVURLAsset / CoreMedia 首个 Range 探测固定发送 bytes=0-1（仅 2 字节）。
	resp, body, sess := runBytes0To1Probe(t, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "video/mp4")
		http.ServeContent(w, r, "clip.mp4", time.Unix(1700000000, 0), bytes.NewReader(payload))
	})

	if resp.StatusCode != http.StatusPartialContent {
		t.Fatalf("bytes=0-1 probe status=%d, want 206 (deterministic=%v)", resp.StatusCode, sess.DeterministicFailure())
	}
	if !bytes.Equal(body, payload[:2]) {
		t.Fatalf("bytes=0-1 probe body=%x, want %x", body, payload[:2])
	}
	if got := resp.Header.Get("Content-Range"); got != "bytes 0-1/4096" {
		t.Fatalf("bytes=0-1 probe Content-Range=%q, want %q", got, "bytes 0-1/4096")
	}
	if got := resp.Header.Get("Content-Length"); got != "2" {
		t.Fatalf("bytes=0-1 probe Content-Length=%q, want %q", got, "2")
	}
	if sess.DeterministicFailure() {
		t.Fatal("valid MP4 bytes=0-1 probe must not mark deterministic failure")
	}
}

func TestRemoteRangeProxyTinyPrefixProbeRejectsFakeHLS(t *testing.T) {
	hlsBody := []byte("#EXTM3U\n#EXT-X-VERSION:3\n#EXTINF:6.0,\n" + "segment-0.ts\n")
	resp, _, sess := runBytes0To1Probe(t, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/octet-stream")
		http.ServeContent(w, r, "fake.mp4", time.Unix(1700000000, 0), bytes.NewReader(hlsBody))
	})

	if resp.StatusCode != http.StatusUnsupportedMediaType {
		t.Fatalf("fake HLS bytes=0-1 status=%d, want 415", resp.StatusCode)
	}
	if !sess.DeterministicFailure() {
		t.Fatal("fake HLS bytes=0-1 must mark deterministic failure")
	}
}

func TestRemoteRangeProxyTinyPrefixProbeRejectsNonZero206(t *testing.T) {
	payload := makeFakeMP4(4096)
	resp, _, sess := runBytes0To1Probe(t, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "video/mp4")
		w.Header().Set("Content-Range", "bytes 100-200/4096")
		w.Header().Set("Content-Length", "101")
		w.WriteHeader(http.StatusPartialContent)
		_, _ = w.Write(payload[100:201])
	})

	if resp.StatusCode != http.StatusBadGateway {
		t.Fatalf("non-zero 206 on bytes=0-1 status=%d, want 502", resp.StatusCode)
	}
	if !sess.DeterministicFailure() {
		t.Fatal("non-zero 206 on bytes=0-1 must mark deterministic failure")
	}
}

func TestRemoteRangeProxyTinyPrefixProbeRejectsMalformedContentRange(t *testing.T) {
	payload := makeFakeMP4(4096)
	resp, _, sess := runBytes0To1Probe(t, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "video/mp4")
		w.Header().Set("Content-Range", "bytes 0-511")
		w.Header().Set("Content-Length", "512")
		w.WriteHeader(http.StatusPartialContent)
		_, _ = w.Write(payload[:512])
	})

	if resp.StatusCode != http.StatusBadGateway {
		t.Fatalf("malformed Content-Range on bytes=0-1 status=%d, want 502", resp.StatusCode)
	}
	if !sess.DeterministicFailure() {
		t.Fatal("malformed Content-Range on bytes=0-1 must mark deterministic failure")
	}
}

func TestRemoteRangeProxyTinyPrefixProbeTruncates200OK(t *testing.T) {
	payload := makeFakeMP4(4096)
	resp, body, sess := runBytes0To1Probe(t, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "video/mp4")
		w.Header().Set("Content-Length", "4096")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(payload)
	})

	if resp.StatusCode != http.StatusPartialContent {
		t.Fatalf("200 OK fallback on bytes=0-1 status=%d, want 206", resp.StatusCode)
	}
	if !bytes.Equal(body, payload[:2]) {
		t.Fatalf("200 OK fallback body=%x, want %x", body, payload[:2])
	}
	if got := resp.Header.Get("Content-Range"); got != "bytes 0-1/4096" {
		t.Fatalf("200 OK fallback Content-Range=%q, want %q", got, "bytes 0-1/4096")
	}
	if got := resp.Header.Get("Content-Length"); got != "2" {
		t.Fatalf("200 OK fallback Content-Length=%q, want %q", got, "2")
	}
	if sess.DeterministicFailure() {
		t.Fatal("valid MP4 200 OK fallback must not mark deterministic failure")
	}
}

func TestRemoteRangeProxy_CustomUserAgent(t *testing.T) {
	var gotUA string
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotUA = r.Header.Get("User-Agent")
		w.Header().Set("Content-Type", "video/mp4")
		w.Header().Set("Content-Range", "bytes 0-1/10")
		w.WriteHeader(http.StatusPartialContent)
		_, _ = w.Write([]byte{0x00, 0x00})
	}))
	defer upstream.Close()

	proxy, err := NewRemoteRangeProxy(RemoteRangeProxyOptions{
		Client:    upstream.Client(),
		UserAgent: "CustomTestUA/1.0",
	})
	if err != nil {
		t.Fatalf("NewRemoteRangeProxy: %v", err)
	}
	defer proxy.Close()

	sess, err := proxy.Acquire(context.Background(), upstream.URL+"/clip.mp4", ".mp4")
	if err != nil {
		t.Fatalf("Acquire: %v", err)
	}
	defer sess.Release()

	req, _ := http.NewRequest(http.MethodGet, sess.URL, nil)
	req.Header.Set("Range", "bytes=0-1")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("GET proxy: %v", err)
	}
	_ = resp.Body.Close()
	if gotUA != "CustomTestUA/1.0" {
		t.Fatalf("upstream User-Agent = %q, want %q", gotUA, "CustomTestUA/1.0")
	}
}

func TestRemoteRangeProxyCachesResolvedRedirectURLAndSendsReferer(t *testing.T) {
	payload := makeFakeMP4(4096)
	var redirectHits atomic.Int32
	var edgeHits atomic.Int32
	var gotReferer atomic.Value
	var gotAccept atomic.Value

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/get_file/") {
			if redirectHits.Add(1) > 1 {
				// 模拟一次性或高延迟签名跳转入口：若后续 Range 重复打入口则拒绝。
				w.WriteHeader(http.StatusForbidden)
				return
			}
			http.Redirect(w, r, "/edge/node1/clip.mp4", http.StatusFound)
			return
		}
		if r.URL.Path == "/edge/node1/clip.mp4" {
			edgeHits.Add(1)
			gotReferer.Store(r.Header.Get("Referer"))
			gotAccept.Store(r.Header.Get("Accept"))
			w.Header().Set("Content-Type", "video/mp4")
			w.Header().Set("ETag", `"edge-node-1"`)
			http.ServeContent(w, r, "clip.mp4", time.Unix(1700000000, 0), bytes.NewReader(payload))
			return
		}
		http.NotFound(w, r)
	}))
	t.Cleanup(upstream.Close)

	proxy, err := NewRemoteRangeProxy(RemoteRangeProxyOptions{
		Client:      upstream.Client(),
		MaxBytes:    16384,
		MaxRequests: 16,
		Timeout:     5 * time.Second,
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(proxy.Close)

	sess, err := proxy.Acquire(context.Background(), upstream.URL+"/get_file/51/abc/clip_1080p.mp4?v-acctoken=tok&rnd=123", ".mp4")
	if err != nil {
		t.Fatal(err)
	}
	defer sess.Release()

	// 第 1 次 Range 探测（bytes=0-1）走 302 并缓存边缘节点 URL。
	req1, _ := http.NewRequest(http.MethodGet, sess.URL, nil)
	req1.Header.Set("Range", "bytes=0-1")
	resp1, err := http.DefaultClient.Do(req1)
	if err != nil {
		t.Fatal(err)
	}
	body1, _ := io.ReadAll(resp1.Body)
	resp1.Body.Close()
	if resp1.StatusCode != http.StatusPartialContent || !bytes.Equal(body1, payload[:2]) {
		t.Fatalf("first range probe failed: status=%d len=%d", resp1.StatusCode, len(body1))
	}

	// 第 2 次 Range 请求应直打缓存的边缘节点，不再重打 /get_file/ 入口。
	req2, _ := http.NewRequest(http.MethodGet, sess.URL, nil)
	req2.Header.Set("Range", "bytes=1024-2047")
	resp2, err := http.DefaultClient.Do(req2)
	if err != nil {
		t.Fatal(err)
	}
	body2, _ := io.ReadAll(resp2.Body)
	resp2.Body.Close()
	if resp2.StatusCode != http.StatusPartialContent || !bytes.Equal(body2, payload[1024:2048]) {
		t.Fatalf("second range failed: status=%d len=%d", resp2.StatusCode, len(body2))
	}

	if redirectHits.Load() != 1 {
		t.Fatalf("expected redirect to be hit once, got %d", redirectHits.Load())
	}
	if edgeHits.Load() != 2 {
		t.Fatalf("expected 2 edge hits, got %d", edgeHits.Load())
	}
	if got, _ := gotReferer.Load().(string); got != upstream.URL+"/" {
		t.Fatalf("Referer=%q, want %q", got, upstream.URL+"/")
	}
	if got, _ := gotAccept.Load().(string); got != "*/*" {
		t.Fatalf("Accept=%q, want */*", got)
	}
}

func TestRemoteRangeProxy403NotPersistentVs404Persistent(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.Contains(r.URL.Path, "forbidden") {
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

	sess403, err := proxy.Acquire(context.Background(), upstream.URL+"/forbidden.mp4", ".mp4")
	if err != nil {
		t.Fatal(err)
	}
	defer sess403.Release()
	resp403, err := http.Get(sess403.URL)
	if err != nil {
		t.Fatal(err)
	}
	resp403.Body.Close()
	if resp403.StatusCode != http.StatusForbidden || !sess403.DeterministicFailure() || sess403.PersistentFailure() {
		t.Fatalf("403 state mismatch: status=%d det=%v persist=%v", resp403.StatusCode, sess403.DeterministicFailure(), sess403.PersistentFailure())
	}

	sess404, err := proxy.Acquire(context.Background(), upstream.URL+"/missing.mp4", ".mp4")
	if err != nil {
		t.Fatal(err)
	}
	defer sess404.Release()
	resp404, err := http.Get(sess404.URL)
	if err != nil {
		t.Fatal(err)
	}
	resp404.Body.Close()
	if resp404.StatusCode != http.StatusNotFound || !sess404.DeterministicFailure() || !sess404.PersistentFailure() {
		t.Fatalf("404 state mismatch: status=%d det=%v persist=%v", resp404.StatusCode, sess404.DeterministicFailure(), sess404.PersistentFailure())
	}
}

func TestRemoteRangeProxyAllowsBinaryOctetStreamAndChunked200PrefixProbe(t *testing.T) {
	payload := makeFakeMP4(4096)
	resp, body, sess := runBytes0To1Probe(t, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "binary/octet-stream")
		// 不写 Content-Length 并 Flush，触发 chunked 200 OK（ContentLength == -1）。
		flusher, _ := w.(http.Flusher)
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(payload[:1024])
		if flusher != nil {
			flusher.Flush()
		}
	})
	if resp.StatusCode != http.StatusPartialContent {
		t.Fatalf("chunked 200 bytes=0-1 status=%d, want 206", resp.StatusCode)
	}
	if !bytes.Equal(body, payload[:2]) {
		t.Fatalf("chunked 200 bytes=0-1 body=%x, want %x", body, payload[:2])
	}
	if got := resp.Header.Get("Content-Range"); got != "bytes 0-1/*" {
		t.Fatalf("chunked 200 bytes=0-1 Content-Range=%q, want bytes 0-1/*", got)
	}
	if sess.DeterministicFailure() {
		t.Fatal("valid binary/octet-stream chunked 200 must not mark deterministic failure")
	}
}

func TestRemoteRangeProxyFallsBackToTargetWhenCachedEdgeExpiresAndDropsDowngradeReferer(t *testing.T) {
	if got := originRefererForTarget("https://origin.example.com/get_file/v.mp4", "http://edge.example.com/v.mp4"); got != "" {
		t.Fatalf("HTTPS->HTTP downgrade must omit Referer, got %q", got)
	}
	if got := originRefererForTarget("https://origin.example.com/get_file/v.mp4", "https://edge.example.com/v.mp4"); got != "https://origin.example.com/" {
		t.Fatalf("HTTPS->HTTPS Referer=%q, want https://origin.example.com/", got)
	}

	payload := makeFakeMP4(4096)
	var redirectCalls atomic.Int32
	var edge1Hits atomic.Int32
	var edge2Hits atomic.Int32

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/entry/clip.mp4":
			if redirectCalls.Add(1) == 1 {
				http.Redirect(w, r, "/edge1/clip.mp4", http.StatusFound)
			} else {
				http.Redirect(w, r, "/edge2/clip.mp4", http.StatusFound)
			}
		case "/edge1/clip.mp4":
			if edge1Hits.Add(1) == 1 {
				w.Header().Set("Content-Type", "video/mp4")
				http.ServeContent(w, r, "clip.mp4", time.Unix(1700000000, 0), bytes.NewReader(payload))
				return
			}
			// 模拟已缓存边缘节点的短时签名失效：第 2 次访问返回 403。
			w.WriteHeader(http.StatusForbidden)
		case "/edge2/clip.mp4":
			edge2Hits.Add(1)
			w.Header().Set("Content-Type", "video/mp4")
			http.ServeContent(w, r, "clip.mp4", time.Unix(1700000000, 0), bytes.NewReader(payload))
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(upstream.Close)

	proxy, err := NewRemoteRangeProxy(RemoteRangeProxyOptions{Client: upstream.Client()})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(proxy.Close)

	sess, err := proxy.Acquire(context.Background(), upstream.URL+"/entry/clip.mp4", ".mp4")
	if err != nil {
		t.Fatal(err)
	}
	defer sess.Release()

	req1, _ := http.NewRequest(http.MethodGet, sess.URL, nil)
	req1.Header.Set("Range", "bytes=0-1")
	resp1, err := http.DefaultClient.Do(req1)
	if err != nil {
		t.Fatal(err)
	}
	_ = resp1.Body.Close()
	if resp1.StatusCode != http.StatusPartialContent {
		t.Fatalf("first range status=%d, want 206", resp1.StatusCode)
	}

	// 第 2 次请求先命中缓存的 edge1 返回 403，代理应自动清空缓存并回退 /entry/clip.mp4 -> edge2 成功返回 206。
	req2, _ := http.NewRequest(http.MethodGet, sess.URL, nil)
	req2.Header.Set("Range", "bytes=1024-2047")
	resp2, err := http.DefaultClient.Do(req2)
	if err != nil {
		t.Fatal(err)
	}
	body2, _ := io.ReadAll(resp2.Body)
	_ = resp2.Body.Close()
	if resp2.StatusCode != http.StatusPartialContent || !bytes.Equal(body2, payload[1024:2048]) {
		t.Fatalf("fallback range failed: status=%d len=%d", resp2.StatusCode, len(body2))
	}
	if redirectCalls.Load() != 2 || edge1Hits.Load() != 2 || edge2Hits.Load() != 1 {
		t.Fatalf("unexpected hit counts: redirect=%d edge1=%d edge2=%d", redirectCalls.Load(), edge1Hits.Load(), edge2Hits.Load())
	}
}
