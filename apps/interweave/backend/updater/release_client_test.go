package updater

import (
	"bytes"
	"context"
	"crypto/sha256"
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
	payload := []byte("interweave-binary-payload-v0.4.0")
	sum := sha256.Sum256(payload)
	sumHex := hex.EncodeToString(sum[:])

	var badChecksum atomic.Bool
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/checksums.txt":
			digest := sumHex
			if badChecksum.Load() {
				digest = strings.Repeat("0", 64)
			}
			_, _ = fmt.Fprintf(w, "%s  interweave-0.4.0-windows-x64.exe\n", digest)
		case "/asset.exe":
			_, _ = w.Write(payload)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	client := NewReleaseClient(ReleaseClientOptions{
		GOOS:            "windows",
		GOARCH:          "amd64",
		AllowCustomHost: true,
		DiskSpace:       func(string) (uint64, error) { return 1 << 30, nil },
	})
	info := &ReleaseInfo{
		Version:      SemVer{0, 4, 0},
		TagName:      "interweave/v0.4.0",
		AssetName:    "interweave-0.4.0-windows-x64.exe",
		AssetURL:     srv.URL + "/asset.exe",
		AssetSize:    int64(len(payload)),
		ChecksumsURL: srv.URL + "/checksums.txt",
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

func TestStreamWithIdleTimeoutReturnsTimeoutError(t *testing.T) {
	pr, pw := io.Pipe()
	defer pw.Close()

	var out, hasher bytes.Buffer
	_, err := streamWithIdleTimeout(context.Background(), pr, &out, &hasher, 0, 40*time.Millisecond, nil)
	if !errors.Is(err, errDownloadIdleTimeout) {
		t.Fatalf("expected errDownloadIdleTimeout, got %v", err)
	}
}

func TestStreamWithIdleTimeoutReturnsContextCanceled(t *testing.T) {
	pr, pw := io.Pipe()
	defer pw.Close()

	ctx, cancel := context.WithCancel(context.Background())
	go func() {
		time.Sleep(25 * time.Millisecond)
		cancel()
	}()

	var out, hasher bytes.Buffer
	_, err := streamWithIdleTimeout(ctx, pr, &out, &hasher, 0, 2*time.Second, nil)
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled, got %v", err)
	}
}

func TestStreamWithIdleTimeoutResetsOnProgress(t *testing.T) {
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
	wantHash := sha256.Sum256(want)
	wantDigest := hex.EncodeToString(wantHash[:])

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
	hasher := sha256.New()
	// 总耗时约 240ms（大于 200ms 空闲超时），但每次分块间隔 60ms < 200ms，留足调度裕量且必须正常完成。
	downloaded, err := streamWithIdleTimeout(context.Background(), pr, &out, hasher, int64(len(want)), 200*time.Millisecond, nil)
	if err != nil {
		t.Fatalf("expected nil error for active stream, got %v", err)
	}
	if downloaded != int64(len(want)) {
		t.Fatalf("downloaded = %d, want %d", downloaded, len(want))
	}
	if !bytes.Equal(out.Bytes(), want) {
		t.Fatalf("output mismatch: got %q, want %q", out.String(), string(want))
	}
	if gotDigest := hex.EncodeToString(hasher.Sum(nil)); gotDigest != wantDigest {
		t.Fatalf("sha256 mismatch: got %s, want %s", gotDigest, wantDigest)
	}
}
