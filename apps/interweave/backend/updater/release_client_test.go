package updater

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func newTestSigningKeyPair(t *testing.T) (ed25519.PublicKey, ed25519.PrivateKey) {
	t.Helper()
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("generate test ed25519 key: %v", err)
	}
	return pub, priv
}

func signTestChecksums(priv ed25519.PrivateKey, checksumsBody string) string {
	sig := ed25519.Sign(priv, []byte(checksumsBody))
	return base64.StdEncoding.EncodeToString(sig) + "\n"
}

func TestParseChecksumForFile(t *testing.T) {
	digestA := strings.Repeat("a", 64)
	digestB := strings.Repeat("b", 64)
	content := fmt.Sprintf("%s  ./interweave-0.4.0-macos-arm64.dmg\r\n%s *interweave-0.4.0-windows-x64.exe\r\n", digestA, digestB)

	got, err := ParseChecksumForFile(content, "interweave-0.4.0-macos-arm64.dmg")
	if err != nil || got != digestA {
		t.Fatalf("got (%q, %v), want (%q, nil)", got, err, digestA)
	}
	got, err = ParseChecksumForFile(content, "interweave-0.4.0-windows-x64.exe")
	if err != nil || got != digestB {
		t.Fatalf("got (%q, %v), want (%q, nil)", got, err, digestB)
	}
	if _, err := ParseChecksumForFile(content, "missing.dmg"); err == nil {
		t.Fatal("expected error for missing file")
	}
	dup := fmt.Sprintf("%s  interweave-0.4.0-macos-arm64.dmg\n%s  ./interweave-0.4.0-macos-arm64.dmg\n", digestA, digestB)
	if _, err := ParseChecksumForFile(dup, "interweave-0.4.0-macos-arm64.dmg"); err == nil {
		t.Fatal("expected error for duplicate entries")
	}
	if _, err := ParseChecksumForFile("not-a-valid-line", "interweave-0.4.0-macos-arm64.dmg"); err == nil {
		t.Fatal("expected error for malformed line")
	}
}

func TestIsAllowedURLProduction(t *testing.T) {
	c := NewReleaseClient(ReleaseClientOptions{GOOS: "darwin", GOARCH: "arm64"})
	allowed := []string{
		"https://api.github.com/repos/pan-Z2l0aHVi/mono/releases",
		"https://github.com/pan-Z2l0aHVi/mono/releases/download/interweave/v0.4.0/interweave-0.4.0-macos-arm64.dmg",
		"https://objects.githubusercontent.com/github-production-release-asset/123",
	}
	for _, raw := range allowed {
		u, _ := url.Parse(raw)
		if !c.isAllowedURL(u) {
			t.Fatalf("expected %s to be allowed", raw)
		}
	}

	blocked := []string{
		"http://github.com/foo",
		"https://evilgithubusercontent.com/payload.exe",
		"https://example.com/interweave.dmg",
		"https://github.com.evil.com/foo",
	}
	for _, raw := range blocked {
		u, _ := url.Parse(raw)
		if c.isAllowedURL(u) {
			t.Fatalf("expected %s to be blocked", raw)
		}
	}
}

func TestFetchLatestStablePaginationAndETagCache(t *testing.T) {
	var page1Hits atomic.Int32
	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Query().Get("page") {
		case "", "1":
			page1Hits.Add(1)
			if r.Header.Get("If-None-Match") == `"etag-v1"` {
				w.WriteHeader(http.StatusNotModified)
				return
			}
			w.Header().Set("ETag", `"etag-v1"`)
			w.Header().Set("Link", fmt.Sprintf(`<%s/repos/pan-Z2l0aHVi/mono/releases?per_page=100&page=2>; rel="next"`, srv.URL))
			// 第 1 页全是 npm release 与 prerelease 噪音
			_ = json.NewEncoder(w).Encode([]githubReleaseDTO{
				{TagName: "@greypan/web-ui@0.9.0"},
				{TagName: "interweave/v0.5.0-beta.1", Prerelease: true},
				{TagName: "interweave/v0.6.0", Draft: true},
			})
		case "2":
			_ = json.NewEncoder(w).Encode([]githubReleaseDTO{
				{
					TagName: "interweave/v0.4.0",
					HTMLURL: srv.URL + "/releases/tag/interweave/v0.4.0",
					Body:    "## 更新\n- 支持检查更新",
					Assets: []githubAssetDTO{
						{Name: "interweave-0.4.0-macos-arm64.dmg", BrowserDownloadURL: srv.URL + "/dmg", Size: 1024},
						{Name: "checksums.txt", BrowserDownloadURL: srv.URL + "/checksums", Size: 128},
						{Name: "checksums.txt.sig", BrowserDownloadURL: srv.URL + "/checksums.sig", Size: 89},
					},
				},
				{
					TagName: "interweave/v0.3.1",
					HTMLURL: srv.URL + "/releases/tag/interweave/v0.3.1",
				},
			})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	cacheDir := t.TempDir()
	client := NewReleaseClient(ReleaseClientOptions{
		APIBaseURL:      srv.URL,
		GOOS:            "darwin",
		GOARCH:          "arm64",
		CacheDir:        cacheDir,
		AllowCustomHost: true,
	})

	info, err := client.FetchLatestStable(context.Background())
	if err != nil {
		t.Fatalf("FetchLatestStable failed: %v", err)
	}
	if info.Version.String() != "0.4.0" {
		t.Fatalf("expected version 0.4.0, got %s", info.Version)
	}

	// 新建实例模拟跨重启，验证持久化 ETag + 快照命中 304 后仍能返回完整 ReleaseInfo。
	client2 := NewReleaseClient(ReleaseClientOptions{
		APIBaseURL:      srv.URL,
		GOOS:            "darwin",
		GOARCH:          "arm64",
		CacheDir:        cacheDir,
		AllowCustomHost: true,
	})
	info2, err := client2.FetchLatestStable(context.Background())
	if err != nil {
		t.Fatalf("second FetchLatestStable (304) failed: %v", err)
	}
	if info2.Version.String() != "0.4.0" || info2.AssetName != "interweave-0.4.0-macos-arm64.dmg" {
		t.Fatalf("unexpected cached release info: %+v", info2)
	}
	if page1Hits.Load() != 2 {
		t.Fatalf("expected 2 requests to page 1, got %d", page1Hits.Load())
	}
}

func TestFetchLatestStableFallsBackToDirectWhenProxyUnreachable(t *testing.T) {
	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode([]githubReleaseDTO{
			{
				TagName: "interweave/v0.4.0",
				HTMLURL: srv.URL + "/releases/tag/interweave/v0.4.0",
				Assets: []githubAssetDTO{
					{Name: "interweave-0.4.0-macos-arm64.dmg", BrowserDownloadURL: srv.URL + "/dmg", Size: 1024},
					{Name: "checksums.txt", BrowserDownloadURL: srv.URL + "/checksums", Size: 128},
					{Name: "checksums.txt.sig", BrowserDownloadURL: srv.URL + "/checksums.sig", Size: 89},
				},
			},
		})
	}))
	defer srv.Close()

	addr := closedUpdaterTCPAddr(t)
	client := NewReleaseClient(ReleaseClientOptions{
		APIBaseURL:      srv.URL,
		GOOS:            "darwin",
		GOARCH:          "arm64",
		CacheDir:        t.TempDir(),
		AllowCustomHost: true,
		Proxy: func(*http.Request) (*url.URL, error) {
			return &url.URL{Scheme: "http", Host: addr}, nil
		},
	})

	info, err := client.FetchLatestStable(context.Background())
	if err != nil {
		t.Fatalf("FetchLatestStable with unreachable proxy failed: %v", err)
	}
	if info.Version.String() != "0.4.0" {
		t.Fatalf("expected version 0.4.0, got %s", info.Version)
	}
}

// closedUpdaterTCPAddr 返回一个刚被释放、当前无人监听的本地地址，用来模拟代理进程退出后的残留配置。
func closedUpdaterTCPAddr(t *testing.T) string {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	addr := listener.Addr().String()
	if err := listener.Close(); err != nil {
		t.Fatalf("close listener: %v", err)
	}
	return addr
}

func TestFetchLatestStableNoMatchAndRateLimit(t *testing.T) {
	noMatchSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode([]githubReleaseDTO{{TagName: "@greypan/js-kit@1.0.0"}})
	}))
	defer noMatchSrv.Close()

	client := NewReleaseClient(ReleaseClientOptions{
		APIBaseURL:      noMatchSrv.URL,
		GOOS:            "windows",
		GOARCH:          "amd64",
		AllowCustomHost: true,
	})
	if _, err := client.FetchLatestStable(context.Background()); !errors.Is(err, ErrNoReleaseFound) {
		t.Fatalf("expected ErrNoReleaseFound, got %v", err)
	}

	rateLimitSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusForbidden)
	}))
	defer rateLimitSrv.Close()

	client2 := NewReleaseClient(ReleaseClientOptions{
		APIBaseURL:      rateLimitSrv.URL,
		WebBaseURL:      rateLimitSrv.URL,
		GOOS:            "windows",
		GOARCH:          "amd64",
		AllowCustomHost: true,
	})
	if _, err := client2.FetchLatestStable(context.Background()); !errors.Is(err, ErrRateLimited) {
		t.Fatalf("expected ErrRateLimited, got %v", err)
	}
}

func TestDownloadAndVerifySuccessAndMismatch(t *testing.T) {
	pub, priv := newTestSigningKeyPair(t)
	payload := []byte("interweave-binary-payload-v0.4.0")
	sum := sha256.Sum256(payload)
	sumHex := hex.EncodeToString(sum[:])

	var badChecksum atomic.Bool
	checksumBody := func() string {
		digest := sumHex
		if badChecksum.Load() {
			digest = strings.Repeat("0", 64)
		}
		return fmt.Sprintf("%s  interweave-0.4.0-windows-x64.exe\n", digest)
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/checksums.txt":
			_, _ = io.WriteString(w, checksumBody())
		case "/checksums.txt.sig":
			_, _ = io.WriteString(w, signTestChecksums(priv, checksumBody()))
		case "/asset.exe":
			_, _ = w.Write(payload)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	client := NewReleaseClient(ReleaseClientOptions{
		GOOS:              "windows",
		GOARCH:            "amd64",
		AllowCustomHost:   true,
		SigningPublicKeys: []ed25519.PublicKey{pub},
		DiskSpace:         func(string) (uint64, error) { return 1 << 30, nil },
	})
	info := &ReleaseInfo{
		Version:         SemVer{0, 4, 0},
		TagName:         "interweave/v0.4.0",
		AssetName:       "interweave-0.4.0-windows-x64.exe",
		AssetURL:        srv.URL + "/asset.exe",
		AssetSize:       int64(len(payload)),
		ChecksumsURL:    srv.URL + "/checksums.txt",
		ChecksumsSigURL: srv.URL + "/checksums.txt.sig",
	}

	sessionDir := filepath.Join(t.TempDir(), "session-1")
	var progressCalled bool
	gotPath, gotHash, err := client.DownloadAndVerify(context.Background(), info, sessionDir, func(p DownloadProgress) {
		if p.Downloaded > 0 {
			progressCalled = true
		}
	})
	if err != nil {
		t.Fatalf("DownloadAndVerify failed: %v", err)
	}
	if !progressCalled || gotHash != sumHex {
		t.Fatalf("progressCalled=%v gotHash=%q want %q", progressCalled, gotHash, sumHex)
	}
	if _, err := os.Stat(gotPath); err != nil {
		t.Fatalf("downloaded file missing: %v", err)
	}

	// 校验不匹配时必须报错且清理落盘文件。
	badChecksum.Store(true)
	sessionDir2 := filepath.Join(t.TempDir(), "session-2")
	if _, _, err := client.DownloadAndVerify(context.Background(), info, sessionDir2, nil); err == nil {
		t.Fatal("expected sha256 mismatch error")
	}
	if _, err := os.Stat(filepath.Join(sessionDir2, info.AssetName)); !os.IsNotExist(err) {
		t.Fatalf("expected corrupted file to be removed, stat err=%v", err)
	}
}

func TestCleanAndTruncateReleaseNotes(t *testing.T) {
	raw := "## 新特性\n- 支持 [检查更新](https://example.com) 与 `SHA-256` **校验**\n- 第二条\n- 第三条\n- 第四条\n- 第五条\n- 第六条\n- 第七条"
	clean := CleanReleaseNotes(raw)
	if strings.Contains(clean, "##") || strings.Contains(clean, "**") || strings.Contains(clean, "https://") {
		t.Fatalf("expected markdown stripped, got:\n%s", clean)
	}
	trunc, isTrunc := TruncateReleaseNotes(clean, 6, 300)
	if !isTrunc || !strings.HasSuffix(trunc, "…") {
		t.Fatalf("expected truncated text ending with ellipsis, got (%q, %v)", trunc, isTrunc)
	}
}

func TestFetchLatestStableFallsBackToWebFeedOnRateLimit(t *testing.T) {
	apiSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-RateLimit-Limit", "60")
		w.Header().Set("X-RateLimit-Remaining", "0")
		w.WriteHeader(http.StatusForbidden)
	}))
	defer apiSrv.Close()

	webSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/pan-Z2l0aHVi/mono/releases.atom":
			w.Header().Set("Content-Type", "application/atom+xml; charset=utf-8")
			_, _ = w.Write([]byte(`<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <entry>
    <id>tag:github.com,2008:Repository/1/interweave/v0.5.0-beta.1</id>
    <link rel="alternate" type="text/html" href="https://github.com/pan-Z2l0aHVi/mono/releases/tag/interweave%2Fv0.5.0-beta.1"/>
    <title>Interweave v0.5.0-beta.1</title>
  </entry>
  <entry>
    <id>tag:github.com,2008:Repository/1/@greypan/web-ui@16.2.0</id>
    <link rel="alternate" type="text/html" href="https://github.com/pan-Z2l0aHVi/mono/releases/tag/%40greypan%2Fweb-ui%4016.2.0"/>
    <title>@greypan/web-ui v16.2.0</title>
  </entry>
  <entry>
    <id>tag:github.com,2008:Repository/1/interweave/v0.4.0</id>
    <link rel="alternate" type="text/html" href="https://github.com/pan-Z2l0aHVi/mono/releases/tag/interweave%2Fv0.4.0"/>
    <title>Interweave v0.4.0</title>
    <content type="html">&lt;h2&gt;更新&lt;/h2&gt;&lt;ul&gt;&lt;li&gt;修复限流问题&lt;/li&gt;&lt;/ul&gt;</content>
  </entry>
</feed>`))
		case "/pan-Z2l0aHVi/mono/releases/expanded_assets/interweave/v0.4.0":
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = w.Write([]byte(`<ul>
  <li><a href="/pan-Z2l0aHVi/mono/releases/download/interweave/v0.4.0/checksums.txt">checksums.txt</a></li>
  <li><a href="/pan-Z2l0aHVi/mono/releases/download/interweave/v0.4.0/checksums.txt.sig">checksums.txt.sig</a></li>
  <li><a href="/pan-Z2l0aHVi/mono/releases/download/interweave/v0.4.0/interweave-0.4.0-windows-x64.exe">interweave-0.4.0-windows-x64.exe</a></li>
</ul>`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer webSrv.Close()

	client := NewReleaseClient(ReleaseClientOptions{
		APIBaseURL:      apiSrv.URL,
		WebBaseURL:      webSrv.URL,
		GOOS:            "windows",
		GOARCH:          "amd64",
		AllowCustomHost: true,
	})

	info, err := client.FetchLatestStable(context.Background())
	if err != nil {
		t.Fatalf("expected web feed fallback to succeed, got %v", err)
	}
	if info.Version.String() != "0.4.0" || info.TagName != "interweave/v0.4.0" {
		t.Fatalf("unexpected version/tag: %+v", info)
	}
	if info.AssetName != "interweave-0.4.0-windows-x64.exe" {
		t.Fatalf("unexpected asset name: %s", info.AssetName)
	}
	if info.AssetURL != webSrv.URL+"/pan-Z2l0aHVi/mono/releases/download/interweave/v0.4.0/interweave-0.4.0-windows-x64.exe" {
		t.Fatalf("unexpected asset URL: %s", info.AssetURL)
	}
	if info.ChecksumsURL != webSrv.URL+"/pan-Z2l0aHVi/mono/releases/download/interweave/v0.4.0/checksums.txt" {
		t.Fatalf("unexpected checksums URL: %s", info.ChecksumsURL)
	}
	if !strings.Contains(info.Body, "修复限流问题") {
		t.Fatalf("expected release notes in Body, got %q", info.Body)
	}
}

func TestFetchLatestStableWebFallbackPropagatesContextCancel(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())

	apiSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusForbidden)
	}))
	defer apiSrv.Close()

	webSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		cancel()
		w.WriteHeader(http.StatusServiceUnavailable)
	}))
	defer webSrv.Close()

	client := NewReleaseClient(ReleaseClientOptions{
		APIBaseURL:      apiSrv.URL,
		WebBaseURL:      webSrv.URL,
		GOOS:            "windows",
		GOARCH:          "amd64",
		AllowCustomHost: true,
	})

	_, err := client.FetchLatestStable(ctx)
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled, got %v", err)
	}
}

func TestExtractAtomReleaseTagWithSlashFallback(t *testing.T) {
	tag, htmlURL := extractAtomReleaseTag(atomEntryDTO{
		ID: "tag:github.com,2008:Repository/1143238665/interweave/v0.4.0",
	}, "https://github.com", "pan-Z2l0aHVi/mono")
	if tag != "interweave/v0.4.0" {
		t.Fatalf("expected tag interweave/v0.4.0, got %q", tag)
	}
	wantURL := "https://github.com/pan-Z2l0aHVi/mono/releases/tag/interweave%2Fv0.4.0"
	if htmlURL != wantURL {
		t.Fatalf("expected htmlURL %q, got %q", wantURL, htmlURL)
	}
}

func TestStreamRangeWithIdleTimeoutReturnsTimeoutError(t *testing.T) {
	pr, pw := io.Pipe()
	defer pw.Close()

	var out bytes.Buffer
	_, err := streamRangeWithIdleTimeout(context.Background(), pr, &out, 0, 0, 40*time.Millisecond, nil)
	if !errors.Is(err, errDownloadIdleTimeout) {
		t.Fatalf("expected errDownloadIdleTimeout, got %v", err)
	}
}

func TestStreamRangeWithIdleTimeoutReturnsContextCanceled(t *testing.T) {
	pr, pw := io.Pipe()
	defer pw.Close()

	ctx, cancel := context.WithCancel(context.Background())
	go func() {
		time.Sleep(25 * time.Millisecond)
		cancel()
	}()

	var out bytes.Buffer
	_, err := streamRangeWithIdleTimeout(ctx, pr, &out, 0, 0, 2*time.Second, nil)
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled, got %v", err)
	}
}

func TestStreamRangeWithIdleTimeoutResetsOnProgress(t *testing.T) {
	pr, pw := io.Pipe()
	defer pr.Close()
	chunks := [][]byte{
		[]byte("chunk-1-"),
		[]byte("chunk-2-"),
		[]byte("chunk-3-"),
		[]byte("chunk-4-"),
		[]byte("chunk-5"),
	}
	want := bytes.Join(chunks, nil)

	go func() {
		defer pw.Close()
		for i, chunk := range chunks {
			if i > 0 {
				time.Sleep(60 * time.Millisecond)
			}
			if _, err := pw.Write(chunk); err != nil {
				return
			}
		}
	}()

	var out bytes.Buffer
	// 总耗时约 240ms（大于 200ms 空闲超时），但每次分块间隔 60ms < 200ms，留足调度裕量且必须正常完成。
	downloaded, err := streamRangeWithIdleTimeout(context.Background(), pr, &out, 0, int64(len(want)), 200*time.Millisecond, nil)
	if err != nil {
		t.Fatalf("expected nil error for active stream, got %v", err)
	}
	if downloaded != int64(len(want)) {
		t.Fatalf("downloaded = %d, want %d", downloaded, len(want))
	}
	if !bytes.Equal(out.Bytes(), want) {
		t.Fatalf("output mismatch: got %q, want %q", out.String(), string(want))
	}
}

func TestIsAllowedURLManifestHostPortAndUserinfo(t *testing.T) {
	c := NewReleaseClient(ReleaseClientOptions{GOOS: "darwin", GOARCH: "arm64"})
	allowed := []*url.URL{
		{Scheme: "https", Host: c.manifestHost, Path: "/interweave/latest.json"},
		{Scheme: "https", Host: c.manifestHost + ":443", Path: "/interweave/v0.4.0/interweave-0.4.0-macos-arm64.dmg"},
	}
	for _, u := range allowed {
		if !c.isAllowedURL(u) {
			t.Fatalf("expected %s to be allowed", u.String())
		}
	}

	userInfoURL := &url.URL{
		Scheme: "https",
		User:   url.UserPassword("u", "p"),
		Host:   c.manifestHost,
		Path:   "/interweave/latest.json",
	}
	if c.isAllowedURL(userInfoURL) {
		t.Fatal("expected URL with userinfo to be blocked")
	}

	non443 := &url.URL{
		Scheme: "https",
		Host:   c.manifestHost + ":8443",
		Path:   "/interweave/latest.json",
	}
	if c.isAllowedURL(non443) {
		t.Fatal("expected non-443 port to be blocked")
	}
}

func TestValidateRedirectStripsCrossHostHeaders(t *testing.T) {
	c := NewReleaseClient(ReleaseClientOptions{GOOS: "darwin", GOARCH: "arm64"})
	prevReq := &http.Request{
		Method: http.MethodGet,
		URL:    &url.URL{Scheme: "https", Host: "github.com", Path: "/pan-Z2l0aHVi/mono/releases/download/interweave/v0.4.0/a.dmg"},
		Header: make(http.Header),
	}
	nextReq := &http.Request{
		Method: http.MethodGet,
		URL:    &url.URL{Scheme: "https", Host: "objects.githubusercontent.com", Path: "/asset/1"},
		Header: make(http.Header),
	}
	nextReq.Header.Set("Authorization", "Bearer secret")
	nextReq.Header.Set("Cookie", "sid=1")
	nextReq.Header.Set("If-None-Match", `"e1"`)
	nextReq.Header.Set("If-Range", `"e1"`)
	nextReq.Header.Set("Range", "bytes=10-")

	if err := c.validateRedirect(nextReq, []*http.Request{prevReq}); err != nil {
		t.Fatalf("expected cross-host redirect to allowed host to succeed, got %v", err)
	}
	for _, h := range []string{"Authorization", "Cookie", "If-None-Match", "If-Range", "Range"} {
		if got := nextReq.Header.Get(h); got != "" {
			t.Fatalf("expected header %s to be stripped on cross-host redirect, got %q", h, got)
		}
	}
}

func TestFetchLatestStableR2FirstAndSourceIsolatedETag(t *testing.T) {
	var r2Hits atomic.Int32
	var ghHits atomic.Int32
	var r2Fail atomic.Bool
	var ghSawIfNoneMatch atomic.Value

	var r2Srv *httptest.Server
	r2Srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/interweave/latest.json" {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		r2Hits.Add(1)
		if r2Fail.Load() {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		if r.Header.Get("If-None-Match") == `"r2-etag-1"` {
			w.WriteHeader(http.StatusNotModified)
			return
		}
		w.Header().Set("ETag", `"r2-etag-1"`)
		_ = json.NewEncoder(w).Encode(r2ReleaseManifestDTO{
			Version:      "v0.4.0",
			TagName:      "interweave/v0.4.0",
			ReleaseURL:   defaultWebBaseURL + "/pan-Z2l0aHVi/mono/releases/tag/interweave%2Fv0.4.0",
			ReleaseNotes: "## 更新\n- 支持 R2 直连",
			MacOSAsset: &r2ReleaseAssetDTO{
				Name:        "interweave-0.4.0-macos-arm64.dmg",
				DownloadURL: r2Srv.URL + "/interweave/v0.4.0/interweave-0.4.0-macos-arm64.dmg",
				SizeBytes:   2048,
				SHA256:      strings.Repeat("a", 64),
			},
			ChecksumsAsset: &r2ReleaseAssetDTO{
				Name:        "checksums.txt",
				DownloadURL: r2Srv.URL + "/interweave/v0.4.0/checksums.txt",
				SizeBytes:   128,
			},
			ChecksumsSignatureAsset: &r2ReleaseAssetDTO{
				Name:        "checksums.txt.sig",
				DownloadURL: r2Srv.URL + "/interweave/v0.4.0/checksums.txt.sig",
				SizeBytes:   89,
			},
		})
	}))
	defer r2Srv.Close()

	var ghSrv *httptest.Server
	ghSrv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ghHits.Add(1)
		ghSawIfNoneMatch.Store(r.Header.Get("If-None-Match"))
		_ = json.NewEncoder(w).Encode([]githubReleaseDTO{
			{
				TagName: "interweave/v0.4.0",
				HTMLURL: ghSrv.URL + "/releases/tag/interweave/v0.4.0",
				Body:    "GitHub fallback notes",
				Assets: []githubAssetDTO{
					{Name: "interweave-0.4.0-macos-arm64.dmg", BrowserDownloadURL: ghSrv.URL + "/dmg", Size: 2048},
					{Name: "checksums.txt", BrowserDownloadURL: ghSrv.URL + "/checksums", Size: 128},
					{Name: "checksums.txt.sig", BrowserDownloadURL: ghSrv.URL + "/checksums.sig", Size: 89},
				},
			},
		})
	}))
	defer ghSrv.Close()

	cacheDir := t.TempDir()
	client := NewReleaseClient(ReleaseClientOptions{
		ManifestBaseURL: r2Srv.URL,
		APIBaseURL:      ghSrv.URL,
		WebBaseURL:      ghSrv.URL,
		GOOS:            "darwin",
		GOARCH:          "arm64",
		CacheDir:        cacheDir,
		AllowCustomHost: true,
	})

	info, err := client.FetchLatestStable(context.Background())
	if err != nil {
		t.Fatalf("R2 FetchLatestStable failed: %v", err)
	}
	if info.Version.String() != "0.4.0" || info.AssetSHA256 != strings.Repeat("a", 64) {
		t.Fatalf("unexpected R2 release info: %+v", info)
	}
	if info.FallbackAssetURL != ghSrv.URL+"/pan-Z2l0aHVi/mono/releases/download/interweave/v0.4.0/interweave-0.4.0-macos-arm64.dmg" {
		t.Fatalf("unexpected fallback asset URL: %s", info.FallbackAssetURL)
	}
	if ghHits.Load() != 0 {
		t.Fatalf("expected 0 GitHub hits when R2 succeeds, got %d", ghHits.Load())
	}

	info2, err := client.FetchLatestStable(context.Background())
	if err != nil || info2.Version.String() != "0.4.0" {
		t.Fatalf("R2 304 cache hit failed: %+v, err=%v", info2, err)
	}
	if r2Hits.Load() != 2 || ghHits.Load() != 0 {
		t.Fatalf("expected r2Hits=2 ghHits=0, got r2=%d gh=%d", r2Hits.Load(), ghHits.Load())
	}

	r2Fail.Store(true)
	info3, err := client.FetchLatestStable(context.Background())
	if err != nil {
		t.Fatalf("GitHub fallback after R2 503 failed: %v", err)
	}
	if info3.Body != "GitHub fallback notes" {
		t.Fatalf("expected GitHub fallback notes, got %q", info3.Body)
	}
	if got, _ := ghSawIfNoneMatch.Load().(string); got != "" {
		t.Fatalf("expected empty If-None-Match on cross-source fallback to GitHub, got %q", got)
	}
}

func TestDownloadAndVerifyStrongETagRangeResume(t *testing.T) {
	pub, priv := newTestSigningKeyPair(t)
	payload := bytes.Repeat([]byte("0123456789abcdef"), 1024)
	sum := sha256.Sum256(payload)
	sumHex := hex.EncodeToString(sum[:])

	var assetAttempts atomic.Int32
	var sawRange atomic.Value
	var sawIfRange atomic.Value

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/checksums.txt":
			_, _ = fmt.Fprintf(w, "%s  interweave-0.4.0-macos-arm64.dmg\n", sumHex)
		case "/checksums.txt.sig":
			_, _ = io.WriteString(w, signTestChecksums(priv, fmt.Sprintf("%s  interweave-0.4.0-macos-arm64.dmg\n", sumHex)))
		case "/asset.dmg":
			n := assetAttempts.Add(1)
			if n == 1 {
				w.Header().Set("ETag", `"strong-etag-1"`)
				w.Header().Set("Content-Length", fmt.Sprintf("%d", len(payload)))
				w.WriteHeader(http.StatusOK)
				_, _ = w.Write(payload[:4096])
				if f, ok := w.(http.Flusher); ok {
					f.Flush()
				}
				return
			}
			sawRange.Store(r.Header.Get("Range"))
			sawIfRange.Store(r.Header.Get("If-Range"))
			w.Header().Set("ETag", `"strong-etag-1"`)
			w.Header().Set("Content-Range", fmt.Sprintf("bytes 4096-%d/%d", len(payload)-1, len(payload)))
			w.Header().Set("Content-Length", fmt.Sprintf("%d", len(payload)-4096))
			w.WriteHeader(http.StatusPartialContent)
			_, _ = w.Write(payload[4096:])
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	client := NewReleaseClient(ReleaseClientOptions{
		GOOS:              "darwin",
		GOARCH:            "arm64",
		AllowCustomHost:   true,
		RetryDelays:       []time.Duration{0, 0, 0},
		SigningPublicKeys: []ed25519.PublicKey{pub},
		DiskSpace:         func(string) (uint64, error) { return 1 << 30, nil },
	})
	info := &ReleaseInfo{
		Version:         SemVer{0, 4, 0},
		TagName:         "interweave/v0.4.0",
		AssetName:       "interweave-0.4.0-macos-arm64.dmg",
		AssetURL:        srv.URL + "/asset.dmg",
		AssetSize:       int64(len(payload)),
		AssetSHA256:     sumHex,
		ChecksumsURL:    srv.URL + "/checksums.txt",
		ChecksumsSigURL: srv.URL + "/checksums.txt.sig",
	}

	gotPath, gotHash, err := client.DownloadAndVerify(context.Background(), info, filepath.Join(t.TempDir(), "resume"), nil)
	if err != nil {
		t.Fatalf("DownloadAndVerify with Range resume failed: %v", err)
	}
	if gotHash != sumHex {
		t.Fatalf("gotHash=%q want %q", gotHash, sumHex)
	}
	if assetAttempts.Load() != 2 {
		t.Fatalf("expected 2 asset attempts, got %d", assetAttempts.Load())
	}
	if got, _ := sawRange.Load().(string); got != "bytes=4096-" {
		t.Fatalf("expected Range bytes=4096-, got %q", got)
	}
	if got, _ := sawIfRange.Load().(string); got != `"strong-etag-1"` {
		t.Fatalf("expected If-Range \"strong-etag-1\", got %q", got)
	}
	data, err := os.ReadFile(gotPath)
	if err != nil || !bytes.Equal(data, payload) {
		t.Fatalf("resumed file content mismatch, len=%d err=%v", len(data), err)
	}
}

func TestDownloadAndVerifyWeakETagRestartsFromZero(t *testing.T) {
	pub, priv := newTestSigningKeyPair(t)
	payload := bytes.Repeat([]byte("weak-etag-test!!"), 512)
	sum := sha256.Sum256(payload)
	sumHex := hex.EncodeToString(sum[:])

	var attempts atomic.Int32
	var secondRange atomic.Value

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/checksums.txt":
			_, _ = fmt.Fprintf(w, "%s  interweave-0.4.0-macos-arm64.dmg\n", sumHex)
		case "/checksums.txt.sig":
			_, _ = io.WriteString(w, signTestChecksums(priv, fmt.Sprintf("%s  interweave-0.4.0-macos-arm64.dmg\n", sumHex)))
		case "/asset.dmg":
			n := attempts.Add(1)
			if n == 1 {
				w.Header().Set("ETag", `W/"weak-etag"`)
				w.Header().Set("Content-Length", fmt.Sprintf("%d", len(payload)))
				w.WriteHeader(http.StatusOK)
				_, _ = w.Write(payload[:1024])
				return
			}
			secondRange.Store(r.Header.Get("Range"))
			w.Header().Set("Content-Length", fmt.Sprintf("%d", len(payload)))
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write(payload)
		}
	}))
	defer srv.Close()

	client := NewReleaseClient(ReleaseClientOptions{
		GOOS:              "darwin",
		GOARCH:            "arm64",
		AllowCustomHost:   true,
		RetryDelays:       []time.Duration{0, 0, 0},
		SigningPublicKeys: []ed25519.PublicKey{pub},
		DiskSpace:         func(string) (uint64, error) { return 1 << 30, nil },
	})
	info := &ReleaseInfo{
		Version:         SemVer{0, 4, 0},
		TagName:         "interweave/v0.4.0",
		AssetName:       "interweave-0.4.0-macos-arm64.dmg",
		AssetURL:        srv.URL + "/asset.dmg",
		AssetSize:       int64(len(payload)),
		ChecksumsURL:    srv.URL + "/checksums.txt",
		ChecksumsSigURL: srv.URL + "/checksums.txt.sig",
	}

	if _, _, err := client.DownloadAndVerify(context.Background(), info, filepath.Join(t.TempDir(), "weak"), nil); err != nil {
		t.Fatalf("weak ETag full restart failed: %v", err)
	}
	if got, _ := secondRange.Load().(string); got != "" {
		t.Fatalf("expected no Range header after weak ETag, got %q", got)
	}
}

func TestDownloadAndVerifyCrossCheckMismatchAndAssetFallbackReset(t *testing.T) {
	pub, priv := newTestSigningKeyPair(t)
	payload := []byte("fallback-installer-bytes-v0.4.0")
	sum := sha256.Sum256(payload)
	sumHex := hex.EncodeToString(sum[:])

	var assetDownloaded atomic.Bool
	var fallbackSawRange atomic.Value

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/checksums.txt":
			_, _ = fmt.Fprintf(w, "%s  interweave-0.4.0-macos-arm64.dmg\n", sumHex)
		case "/checksums.txt.sig":
			_, _ = io.WriteString(w, signTestChecksums(priv, fmt.Sprintf("%s  interweave-0.4.0-macos-arm64.dmg\n", sumHex)))
		case "/r2-asset-404.dmg":
			assetDownloaded.Store(true)
			w.WriteHeader(http.StatusNotFound)
		case "/gh-fallback.dmg":
			fallbackSawRange.Store(r.Header.Get("Range"))
			w.Header().Set("Content-Length", fmt.Sprintf("%d", len(payload)))
			_, _ = w.Write(payload)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	client := NewReleaseClient(ReleaseClientOptions{
		GOOS:              "darwin",
		GOARCH:            "arm64",
		AllowCustomHost:   true,
		RetryDelays:       []time.Duration{0, 0, 0},
		SigningPublicKeys: []ed25519.PublicKey{pub},
		DiskSpace:         func(string) (uint64, error) { return 1 << 30, nil },
	})

	badInfo := &ReleaseInfo{
		Version:          SemVer{0, 4, 0},
		TagName:          "interweave/v0.4.0",
		AssetName:        "interweave-0.4.0-macos-arm64.dmg",
		AssetURL:         srv.URL + "/r2-asset-404.dmg",
		AssetSHA256:      strings.Repeat("f", 64),
		ChecksumsURL:     srv.URL + "/checksums.txt",
		ChecksumsSigURL:  srv.URL + "/checksums.txt.sig",
		FallbackAssetURL: srv.URL + "/gh-fallback.dmg",
	}
	if _, _, err := client.DownloadAndVerify(context.Background(), badInfo, filepath.Join(t.TempDir(), "cross-check"), nil); err == nil {
		t.Fatal("expected fail-closed cross-check mismatch error")
	}
	if assetDownloaded.Load() {
		t.Fatal("expected asset download not to start when manifest SHA256 conflicts with checksums.txt")
	}

	okInfo := &ReleaseInfo{
		Version:          SemVer{0, 4, 0},
		TagName:          "interweave/v0.4.0",
		AssetName:        "interweave-0.4.0-macos-arm64.dmg",
		AssetURL:         srv.URL + "/r2-asset-404.dmg",
		AssetSize:        int64(len(payload)),
		AssetSHA256:      sumHex,
		ChecksumsURL:     srv.URL + "/checksums.txt",
		ChecksumsSigURL:  srv.URL + "/checksums.txt.sig",
		FallbackAssetURL: srv.URL + "/gh-fallback.dmg",
	}
	gotPath, gotHash, err := client.DownloadAndVerify(context.Background(), okInfo, filepath.Join(t.TempDir(), "fallback"), nil)
	if err != nil {
		t.Fatalf("expected GitHub fallback to succeed, got %v", err)
	}
	if gotHash != sumHex {
		t.Fatalf("gotHash=%q want %q", gotHash, sumHex)
	}
	if got, _ := fallbackSawRange.Load().(string); got != "" {
		t.Fatalf("expected clean reset with no Range header on fallback, got %q", got)
	}
	if data, err := os.ReadFile(gotPath); err != nil || !bytes.Equal(data, payload) {
		t.Fatalf("fallback file mismatch: err=%v", err)
	}
}

func TestDownloadAndVerifyPartialR2ThenFallbackTruncatesAndClearsRange(t *testing.T) {
	pub, priv := newTestSigningKeyPair(t)
	payload := bytes.Repeat([]byte("r2-partial-then-fallback-"), 256)
	sum := sha256.Sum256(payload)
	sumHex := hex.EncodeToString(sum[:])

	var r2Calls atomic.Int32
	var ghRange atomic.Value

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/checksums.txt":
			_, _ = fmt.Fprintf(w, "%s  interweave-0.4.0-macos-arm64.dmg\n", sumHex)
		case "/checksums.txt.sig":
			_, _ = io.WriteString(w, signTestChecksums(priv, fmt.Sprintf("%s  interweave-0.4.0-macos-arm64.dmg\n", sumHex)))
		case "/r2-asset.dmg":
			if r2Calls.Add(1) == 1 {
				w.Header().Set("ETag", `"r2-strong-1"`)
				w.Header().Set("Content-Length", fmt.Sprintf("%d", len(payload)))
				w.WriteHeader(http.StatusOK)
				_, _ = w.Write(payload[:1024])
				return
			}
			w.WriteHeader(http.StatusNotFound)
		case "/gh-asset.dmg":
			ghRange.Store(r.Header.Get("Range"))
			w.Header().Set("Content-Length", fmt.Sprintf("%d", len(payload)))
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write(payload)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	client := NewReleaseClient(ReleaseClientOptions{
		GOOS:              "darwin",
		GOARCH:            "arm64",
		AllowCustomHost:   true,
		RetryDelays:       []time.Duration{0, 0, 0},
		SigningPublicKeys: []ed25519.PublicKey{pub},
		DiskSpace:         func(string) (uint64, error) { return 1 << 30, nil },
	})
	info := &ReleaseInfo{
		Version:          SemVer{0, 4, 0},
		TagName:          "interweave/v0.4.0",
		AssetName:        "interweave-0.4.0-macos-arm64.dmg",
		AssetURL:         srv.URL + "/r2-asset.dmg",
		AssetSize:        int64(len(payload)),
		AssetSHA256:      sumHex,
		ChecksumsURL:     srv.URL + "/checksums.txt",
		ChecksumsSigURL:  srv.URL + "/checksums.txt.sig",
		FallbackAssetURL: srv.URL + "/gh-asset.dmg",
	}

	gotPath, gotHash, err := client.DownloadAndVerify(context.Background(), info, filepath.Join(t.TempDir(), "partial-fb"), nil)
	if err != nil {
		t.Fatalf("partial R2 -> fallback failed: %v", err)
	}
	if gotHash != sumHex {
		t.Fatalf("gotHash=%q want %q", gotHash, sumHex)
	}
	if got, _ := ghRange.Load().(string); got != "" {
		t.Fatalf("expected empty Range header on fallback after partial R2, got %q", got)
	}
	if data, err := os.ReadFile(gotPath); err != nil || !bytes.Equal(data, payload) {
		t.Fatalf("file content mismatch after partial R2 -> fallback, len=%d err=%v", len(data), err)
	}
}

func TestDownloadAndVerifyRange200And416Boundaries(t *testing.T) {
	pub, priv := newTestSigningKeyPair(t)
	payload := bytes.Repeat([]byte("range-200-416-check!"), 256)
	sum := sha256.Sum256(payload)
	sumHex := hex.EncodeToString(sum[:])

	t.Run("200 OK after Range truncates and writes full body", func(t *testing.T) {
		var attempts atomic.Int32
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			switch r.URL.Path {
			case "/checksums.txt":
				_, _ = fmt.Fprintf(w, "%s  interweave-0.4.0-macos-arm64.dmg\n", sumHex)
			case "/checksums.txt.sig":
				_, _ = io.WriteString(w, signTestChecksums(priv, fmt.Sprintf("%s  interweave-0.4.0-macos-arm64.dmg\n", sumHex)))
			case "/asset.dmg":
				if attempts.Add(1) == 1 {
					w.Header().Set("ETag", `"strong-200"`)
					w.Header().Set("Content-Length", fmt.Sprintf("%d", len(payload)))
					w.WriteHeader(http.StatusOK)
					_, _ = w.Write(payload[:512])
					return
				}
				w.Header().Set("Content-Length", fmt.Sprintf("%d", len(payload)))
				w.WriteHeader(http.StatusOK)
				_, _ = w.Write(payload)
			}
		}))
		defer srv.Close()

		client := NewReleaseClient(ReleaseClientOptions{
			GOOS:              "darwin",
			GOARCH:            "arm64",
			AllowCustomHost:   true,
			RetryDelays:       []time.Duration{0, 0, 0},
			SigningPublicKeys: []ed25519.PublicKey{pub},
			DiskSpace:         func(string) (uint64, error) { return 1 << 30, nil },
		})
		info := &ReleaseInfo{
			Version:         SemVer{0, 4, 0},
			TagName:         "interweave/v0.4.0",
			AssetName:       "interweave-0.4.0-macos-arm64.dmg",
			AssetURL:        srv.URL + "/asset.dmg",
			AssetSize:       int64(len(payload)),
			ChecksumsURL:    srv.URL + "/checksums.txt",
			ChecksumsSigURL: srv.URL + "/checksums.txt.sig",
		}
		gotPath, gotHash, err := client.DownloadAndVerify(context.Background(), info, filepath.Join(t.TempDir(), "r200"), nil)
		if err != nil || gotHash != sumHex {
			t.Fatalf("200 OK after Range failed: hash=%q err=%v", gotHash, err)
		}
		if data, err := os.ReadFile(gotPath); err != nil || !bytes.Equal(data, payload) {
			t.Fatalf("200 OK file mismatch: len=%d err=%v", len(data), err)
		}
	})

	t.Run("416 invalid range restarts cleanly from 0", func(t *testing.T) {
		var attempts atomic.Int32
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			switch r.URL.Path {
			case "/checksums.txt":
				_, _ = fmt.Fprintf(w, "%s  interweave-0.4.0-macos-arm64.dmg\n", sumHex)
			case "/checksums.txt.sig":
				_, _ = io.WriteString(w, signTestChecksums(priv, fmt.Sprintf("%s  interweave-0.4.0-macos-arm64.dmg\n", sumHex)))
			case "/asset.dmg":
				switch attempts.Add(1) {
				case 1:
					w.Header().Set("ETag", `"strong-416"`)
					w.Header().Set("Content-Length", fmt.Sprintf("%d", len(payload)))
					w.WriteHeader(http.StatusOK)
					_, _ = w.Write(payload[:512])
				case 2:
					w.Header().Set("Content-Range", fmt.Sprintf("bytes */%d", len(payload)))
					w.WriteHeader(http.StatusRequestedRangeNotSatisfiable)
				default:
					w.Header().Set("Content-Length", fmt.Sprintf("%d", len(payload)))
					w.WriteHeader(http.StatusOK)
					_, _ = w.Write(payload)
				}
			}
		}))
		defer srv.Close()

		client := NewReleaseClient(ReleaseClientOptions{
			GOOS:              "darwin",
			GOARCH:            "arm64",
			AllowCustomHost:   true,
			RetryDelays:       []time.Duration{0, 0, 0},
			SigningPublicKeys: []ed25519.PublicKey{pub},
			DiskSpace:         func(string) (uint64, error) { return 1 << 30, nil },
		})
		info := &ReleaseInfo{
			Version:         SemVer{0, 4, 0},
			TagName:         "interweave/v0.4.0",
			AssetName:       "interweave-0.4.0-macos-arm64.dmg",
			AssetURL:        srv.URL + "/asset.dmg",
			AssetSize:       int64(len(payload)),
			ChecksumsURL:    srv.URL + "/checksums.txt",
			ChecksumsSigURL: srv.URL + "/checksums.txt.sig",
		}
		gotPath, gotHash, err := client.DownloadAndVerify(context.Background(), info, filepath.Join(t.TempDir(), "r416"), nil)
		if err != nil || gotHash != sumHex {
			t.Fatalf("416 restart failed: hash=%q err=%v", gotHash, err)
		}
		if attempts.Load() != 3 {
			t.Fatalf("expected 3 attempts for 416 restart, got %d", attempts.Load())
		}
		if data, err := os.ReadFile(gotPath); err != nil || !bytes.Equal(data, payload) {
			t.Fatalf("416 file mismatch: len=%d err=%v", len(data), err)
		}
	})

	t.Run("SHA256 mismatch deletes file and does not fall back to GitHub", func(t *testing.T) {
		var fallbackCalled atomic.Bool
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			switch r.URL.Path {
			case "/checksums.txt":
				_, _ = fmt.Fprintf(w, "%s  interweave-0.4.0-macos-arm64.dmg\n", sumHex)
			case "/checksums.txt.sig":
				_, _ = io.WriteString(w, signTestChecksums(priv, fmt.Sprintf("%s  interweave-0.4.0-macos-arm64.dmg\n", sumHex)))
			case "/tampered-r2.dmg":
				_, _ = w.Write([]byte("corrupted-payload-bytes"))
			case "/gh-fallback.dmg":
				fallbackCalled.Store(true)
				_, _ = w.Write(payload)
			}
		}))
		defer srv.Close()

		client := NewReleaseClient(ReleaseClientOptions{
			GOOS:              "darwin",
			GOARCH:            "arm64",
			AllowCustomHost:   true,
			RetryDelays:       []time.Duration{0, 0, 0},
			SigningPublicKeys: []ed25519.PublicKey{pub},
			DiskSpace:         func(string) (uint64, error) { return 1 << 30, nil },
		})
		sessionDir := filepath.Join(t.TempDir(), "mismatch-no-fb")
		info := &ReleaseInfo{
			Version:          SemVer{0, 4, 0},
			TagName:          "interweave/v0.4.0",
			AssetName:        "interweave-0.4.0-macos-arm64.dmg",
			AssetURL:         srv.URL + "/tampered-r2.dmg",
			AssetSHA256:      sumHex,
			ChecksumsURL:     srv.URL + "/checksums.txt",
			ChecksumsSigURL:  srv.URL + "/checksums.txt.sig",
			FallbackAssetURL: srv.URL + "/gh-fallback.dmg",
		}
		if _, _, err := client.DownloadAndVerify(context.Background(), info, sessionDir, nil); err == nil {
			t.Fatal("expected SHA256 mismatch error")
		}
		if fallbackCalled.Load() {
			t.Fatal("expected SHA256 mismatch not to fall back to GitHub")
		}
		if _, err := os.Stat(filepath.Join(sessionDir, info.AssetName)); !os.IsNotExist(err) {
			t.Fatalf("expected tampered file to be deleted, stat err=%v", err)
		}
	})
}

func TestFetchLatestStablePreservesR2ErrorWhenFallbackFails(t *testing.T) {
	r2Srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusServiceUnavailable)
	}))
	defer r2Srv.Close()

	ghSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusForbidden)
	}))
	defer ghSrv.Close()

	client := NewReleaseClient(ReleaseClientOptions{
		ManifestBaseURL: r2Srv.URL,
		APIBaseURL:      ghSrv.URL,
		WebBaseURL:      ghSrv.URL,
		GOOS:            "darwin",
		GOARCH:          "arm64",
		AllowCustomHost: true,
	})

	_, err := client.FetchLatestStable(context.Background())
	if !errors.Is(err, ErrRateLimited) {
		t.Fatalf("expected wrapped ErrRateLimited, got %v", err)
	}
	if !strings.Contains(err.Error(), "HTTP 503") {
		t.Fatalf("expected merged error to preserve R2 503 context, got %q", err.Error())
	}
}

func TestDownloadAndVerifySignatureFailClosed(t *testing.T) {
	pub, priv := newTestSigningKeyPair(t)
	_, otherPriv := newTestSigningKeyPair(t)
	payload := []byte("signed-payload-v0.4.0")
	sum := sha256.Sum256(payload)
	sumHex := hex.EncodeToString(sum[:])
	checksumsText := fmt.Sprintf("%s  interweave-0.4.0-macos-arm64.dmg\n", sumHex)
	validSig := signTestChecksums(priv, checksumsText)
	wrongKeySig := signTestChecksums(otherPriv, checksumsText)

	cases := []struct {
		name      string
		checksums string
		sig       string
	}{
		{
			name:      "tampered checksums rejected before download",
			checksums: fmt.Sprintf("%s  interweave-0.4.0-macos-arm64.dmg\n", strings.Repeat("0", 64)),
			sig:       validSig,
		},
		{
			name:      "wrong signing key rejected before download",
			checksums: checksumsText,
			sig:       wrongKeySig,
		},
		{
			name:      "non-canonical base64 signature rejected",
			checksums: checksumsText,
			sig:       validSig + "\n",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var assetRequested atomic.Bool
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				switch r.URL.Path {
				case "/checksums.txt":
					_, _ = io.WriteString(w, tc.checksums)
				case "/checksums.txt.sig":
					_, _ = io.WriteString(w, tc.sig)
				case "/asset.dmg":
					assetRequested.Store(true)
					_, _ = w.Write(payload)
				default:
					w.WriteHeader(http.StatusNotFound)
				}
			}))
			defer srv.Close()

			client := NewReleaseClient(ReleaseClientOptions{
				GOOS:              "darwin",
				GOARCH:            "arm64",
				AllowCustomHost:   true,
				SigningPublicKeys: []ed25519.PublicKey{pub},
				DiskSpace:         func(string) (uint64, error) { return 1 << 30, nil },
			})
			info := &ReleaseInfo{
				Version:         SemVer{0, 4, 0},
				TagName:         "interweave/v0.4.0",
				AssetName:       "interweave-0.4.0-macos-arm64.dmg",
				AssetURL:        srv.URL + "/asset.dmg",
				AssetSize:       int64(len(payload)),
				ChecksumsURL:    srv.URL + "/checksums.txt",
				ChecksumsSigURL: srv.URL + "/checksums.txt.sig",
			}
			_, _, err := client.DownloadAndVerify(context.Background(), info, filepath.Join(t.TempDir(), "sig-fail"), nil)
			if !errors.Is(err, ErrSignatureInvalid) {
				t.Fatalf("expected ErrSignatureInvalid, got: %v", err)
			}
			if assetRequested.Load() {
				t.Fatal("installer binary must not be downloaded when signature verification fails")
			}
		})
	}
}

func TestDownloadAndVerifyPairedChecksumsFallback(t *testing.T) {
	pub, priv := newTestSigningKeyPair(t)
	payload := []byte("paired-fallback-payload-v0.4.0")
	sum := sha256.Sum256(payload)
	sumHex := hex.EncodeToString(sum[:])
	checksumsText := fmt.Sprintf("%s  interweave-0.4.0-macos-arm64.dmg\n", sumHex)
	validSig := signTestChecksums(priv, checksumsText)

	var fallbackChecksumsHits atomic.Int32
	var fallbackSigHits atomic.Int32

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/primary/checksums.txt":
			_, _ = io.WriteString(w, checksumsText)
		case "/primary/checksums.txt.sig":
			w.WriteHeader(http.StatusServiceUnavailable)
		case "/fallback/checksums.txt":
			fallbackChecksumsHits.Add(1)
			_, _ = io.WriteString(w, checksumsText)
		case "/fallback/checksums.txt.sig":
			fallbackSigHits.Add(1)
			_, _ = io.WriteString(w, validSig)
		case "/asset.dmg":
			_, _ = w.Write(payload)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	client := NewReleaseClient(ReleaseClientOptions{
		GOOS:              "darwin",
		GOARCH:            "arm64",
		AllowCustomHost:   true,
		SigningPublicKeys: []ed25519.PublicKey{pub},
		DiskSpace:         func(string) (uint64, error) { return 1 << 30, nil },
	})
	info := &ReleaseInfo{
		Version:                 SemVer{0, 4, 0},
		TagName:                 "interweave/v0.4.0",
		AssetName:               "interweave-0.4.0-macos-arm64.dmg",
		AssetURL:                srv.URL + "/asset.dmg",
		AssetSize:               int64(len(payload)),
		ChecksumsURL:            srv.URL + "/primary/checksums.txt",
		ChecksumsSigURL:         srv.URL + "/primary/checksums.txt.sig",
		FallbackChecksumsURL:    srv.URL + "/fallback/checksums.txt",
		FallbackChecksumsSigURL: srv.URL + "/fallback/checksums.txt.sig",
	}

	gotPath, gotHash, err := client.DownloadAndVerify(context.Background(), info, filepath.Join(t.TempDir(), "paired-fb"), nil)
	if err != nil {
		t.Fatalf("expected paired fallback to succeed, got: %v", err)
	}
	if gotHash != sumHex {
		t.Fatalf("gotHash=%q want %q", gotHash, sumHex)
	}
	if fallbackChecksumsHits.Load() != 1 || fallbackSigHits.Load() != 1 {
		t.Fatalf("expected both fallback checksums and sig to be fetched as a pair, got checksums=%d sig=%d",
			fallbackChecksumsHits.Load(), fallbackSigHits.Load())
	}
	if _, err := os.Stat(gotPath); err != nil {
		t.Fatalf("downloaded file missing: %v", err)
	}
}

func TestFetchLatestStableRejectsMissingSignatureAsset(t *testing.T) {
	var r2Srv *httptest.Server
	r2Srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(r2ReleaseManifestDTO{
			Version: "v0.4.0",
			TagName: "interweave/v0.4.0",
			MacOSAsset: &r2ReleaseAssetDTO{
				Name:        "interweave-0.4.0-macos-arm64.dmg",
				DownloadURL: r2Srv.URL + "/dmg",
				SizeBytes:   1024,
			},
			ChecksumsAsset: &r2ReleaseAssetDTO{
				Name:        "checksums.txt",
				DownloadURL: r2Srv.URL + "/checksums.txt",
				SizeBytes:   128,
			},
		})
	}))
	defer r2Srv.Close()

	var ghSrv *httptest.Server
	ghSrv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode([]githubReleaseDTO{
			{
				TagName: "interweave/v0.4.0",
				HTMLURL: ghSrv.URL + "/releases/tag/interweave/v0.4.0",
				Assets: []githubAssetDTO{
					{Name: "interweave-0.4.0-macos-arm64.dmg", BrowserDownloadURL: ghSrv.URL + "/dmg", Size: 1024},
					{Name: "checksums.txt", BrowserDownloadURL: ghSrv.URL + "/checksums.txt", Size: 128},
				},
			},
		})
	}))
	defer ghSrv.Close()

	client := NewReleaseClient(ReleaseClientOptions{
		ManifestBaseURL: r2Srv.URL,
		APIBaseURL:      ghSrv.URL,
		WebBaseURL:      ghSrv.URL,
		GOOS:            "darwin",
		GOARCH:          "arm64",
		AllowCustomHost: true,
	})
	if _, err := client.FetchLatestStable(context.Background()); !errors.Is(err, ErrIncompleteRelease) {
		t.Fatalf("expected ErrIncompleteRelease when checksums.txt.sig is missing, got: %v", err)
	}
}

func TestFetchLatestStableInvalidatesSchemaV2Cache(t *testing.T) {
	var sawIfNoneMatch atomic.Value
	var r2Srv *httptest.Server
	r2Srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		sawIfNoneMatch.Store(r.Header.Get("If-None-Match"))
		w.Header().Set("ETag", `"r2-etag-v3"`)
		_ = json.NewEncoder(w).Encode(r2ReleaseManifestDTO{
			Version: "v0.4.0",
			TagName: "interweave/v0.4.0",
			MacOSAsset: &r2ReleaseAssetDTO{
				Name:        "interweave-0.4.0-macos-arm64.dmg",
				DownloadURL: r2Srv.URL + "/dmg",
				SizeBytes:   1024,
			},
			ChecksumsAsset: &r2ReleaseAssetDTO{
				Name:        "checksums.txt",
				DownloadURL: r2Srv.URL + "/checksums.txt",
				SizeBytes:   128,
			},
			ChecksumsSignatureAsset: &r2ReleaseAssetDTO{
				Name:        "checksums.txt.sig",
				DownloadURL: r2Srv.URL + "/checksums.txt.sig",
				SizeBytes:   89,
			},
		})
	}))
	defer r2Srv.Close()

	cacheDir := t.TempDir()
	staleV2 := releaseCacheRecord{
		SchemaVersion: 2,
		Source:        "r2",
		ManifestURL:   r2Srv.URL + "/interweave/latest.json",
		ETag:          `"stale-v2-etag"`,
		LatestRelease: &ReleaseInfo{
			Version:      SemVer{0, 4, 0},
			TagName:      "interweave/v0.4.0",
			AssetName:    "interweave-0.4.0-macos-arm64.dmg",
			AssetURL:     r2Srv.URL + "/dmg",
			ChecksumsURL: r2Srv.URL + "/checksums.txt",
		},
		CheckedAt: time.Now().UTC(),
	}
	raw, err := json.Marshal(staleV2)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(cacheDir, releaseCacheFileName), raw, 0o600); err != nil {
		t.Fatal(err)
	}

	client := NewReleaseClient(ReleaseClientOptions{
		ManifestBaseURL: r2Srv.URL,
		GOOS:            "darwin",
		GOARCH:          "arm64",
		CacheDir:        cacheDir,
		AllowCustomHost: true,
	})
	info, err := client.FetchLatestStable(context.Background())
	if err != nil {
		t.Fatalf("FetchLatestStable failed: %v", err)
	}
	if got, _ := sawIfNoneMatch.Load().(string); got != "" {
		t.Fatalf("expected schema v2 cache to be ignored (empty If-None-Match), got %q", got)
	}
	if info.ChecksumsSigURL != r2Srv.URL+"/checksums.txt.sig" {
		t.Fatalf("expected ChecksumsSigURL to be populated from fresh v3 fetch, got %q", info.ChecksumsSigURL)
	}
}
