package extensions

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"testing/fstest"
)

func buildExtensionZipBytes(t *testing.T, files map[string]string, includeChecksums bool) []byte {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)

	var checksumLines bytes.Buffer
	for name, content := range files {
		w, err := zw.Create(name)
		if err != nil {
			t.Fatalf("create zip entry %s: %v", name, err)
		}
		if _, err := w.Write([]byte(content)); err != nil {
			t.Fatalf("write zip entry %s: %v", name, err)
		}
		if includeChecksums {
			sum := sha256.Sum256([]byte(content))
			fmt.Fprintf(&checksumLines, "%s  %s\n", hex.EncodeToString(sum[:]), name)
		}
	}
	if includeChecksums {
		w, err := zw.Create("checksums.txt")
		if err != nil {
			t.Fatalf("create checksums.txt: %v", err)
		}
		if _, err := w.Write(checksumLines.Bytes()); err != nil {
			t.Fatalf("write checksums.txt: %v", err)
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatalf("close zip: %v", err)
	}
	return buf.Bytes()
}

func makeBuiltinTestFS() fstest.MapFS {
	return fstest.MapFS{
		"text-editor/manifest.json": &fstest.MapFile{
			Data: []byte(`{
				"schemaVersion": 1,
				"id": "builtin.document-editor",
				"name": "纯文本编辑",
				"version": "0.1.0",
				"description": "Catalog description",
				"logo": "./logo.svg",
				"connectivity": "offline",
				"frontend": {
					"preview": { "entry": "builtin:preview", "arg1": [".txt"] }
				}
			}`),
		},
	}
}

func TestInstallBuiltin_PaginationSemVerProgressChecksumsAndUninstall(t *testing.T) {
	t.Parallel()

	userDir := t.TempDir()
	extID := "builtin.document-editor"

	zipV020 := buildExtensionZipBytes(t, map[string]string{
		"manifest.json": `{
			"schemaVersion": 1,
			"id": "builtin.document-editor",
			"name": "纯文本编辑",
			"version": "0.2.0",
			"description": "Downloaded v0.2.0 description",
			"logo": "./logo.svg",
			"connectivity": "offline",
			"frontend": {
				"preview": { "entry": "builtin:preview", "arg1": [".txt", ".log"] }
			}
		}`,
		"dist/index.mjs": "export const version = '0.2.0';\n",
	}, true)
	zipHash := sha256.Sum256(zipV020)
	zipHashHex := hex.EncodeToString(zipHash[:])

	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/repos/pan-Z2l0aHVi/mono/releases":
			page := r.URL.Query().Get("page")
			if page == "" || page == "1" {
				w.Header().Set("Link", fmt.Sprintf(`<%s/repos/pan-Z2l0aHVi/mono/releases?page=2>; rel="next"`, srv.URL))
				_ = json.NewEncoder(w).Encode([]githubReleaseEntry{
					{
						TagName: "ext/builtin.document-editor/v0.3.0",
						Draft:   true,
						Assets:  []githubReleaseAsset{{Name: extID + "-v0.3.0.zip", BrowserDownloadURL: srv.URL + "/bad.zip"}},
					},
					{
						TagName:    "ext/builtin.document-editor/v0.2.1",
						Prerelease: true,
						Assets:     []githubReleaseAsset{{Name: extID + "-v0.2.1.zip", BrowserDownloadURL: srv.URL + "/bad.zip"}},
					},
					{
						TagName: "ext/builtin.document-editor/v0.1.5",
						Assets:  []githubReleaseAsset{{Name: extID + "-v0.1.5.zip", BrowserDownloadURL: srv.URL + "/old.zip"}},
					},
				})
				return
			}
			_ = json.NewEncoder(w).Encode([]githubReleaseEntry{
				{
					TagName: "ext/builtin.document-editor/v0.2.0",
					Assets: []githubReleaseAsset{
						{
							Name:               extID + "-v0.2.0.zip",
							BrowserDownloadURL: srv.URL + "/downloads/" + extID + "-v0.2.0.zip",
							Size:               int64(len(zipV020)),
						},
						{
							Name:               "checksums.txt",
							BrowserDownloadURL: srv.URL + "/downloads/checksums.txt",
						},
					},
				},
			})
		case "/downloads/" + extID + "-v0.2.0.zip":
			w.Header().Set("Content-Length", fmt.Sprintf("%d", len(zipV020)))
			_, _ = w.Write(zipV020)
		case "/downloads/checksums.txt":
			_, _ = fmt.Fprintf(w, "%s  %s-v0.2.0.zip\n", zipHashHex, extID)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	var (
		eventsMu sync.Mutex
		events   []ExtensionEvent
	)
	svc := NewService(ServiceOptions{
		BuiltinManifestFS:  makeBuiltinTestFS(),
		UserDir:            userDir,
		ReleasesAPIBaseURL: srv.URL,
		AllowCustomHost:    true,
		EventEmitter: func(name string, data any) {
			if name != EventName {
				return
			}
			if ev, ok := data.(ExtensionEvent); ok {
				eventsMu.Lock()
				events = append(events, ev)
				eventsMu.Unlock()
			}
		},
	})

	// 初始为未安装态
	initial := svc.List()
	if len(initial) != 1 || initial[0].Installed || initial[0].Enabled {
		t.Fatalf("expected initial builtin uninstalled, got %+v", initial)
	}

	// 安装内置扩展
	installed, err := svc.InstallBuiltin(context.Background(), extID)
	if err != nil {
		t.Fatalf("InstallBuiltin failed: %v", err)
	}
	if !installed.Installed || !installed.Enabled || installed.Manifest.Version != "0.2.0" {
		t.Fatalf("unexpected installed state: %+v", installed)
	}

	// 验证磁盘已落盘且重启后仍为已安装态
	reloaded := NewService(ServiceOptions{
		BuiltinManifestFS: makeBuiltinTestFS(),
		UserDir:           userDir,
	})
	reloadedList := reloaded.List()
	if len(reloadedList) != 1 || !reloadedList[0].Installed || !reloadedList[0].Enabled || reloadedList[0].Manifest.Version != "0.2.0" {
		t.Fatalf("expected persisted installed state after restart, got %+v", reloadedList)
	}

	// 验证进度事件和 installed 事件均已发出
	eventsMu.Lock()
	hasProgress := false
	hasInstalled := false
	for _, ev := range events {
		if ev.Action == "install_progress" {
			hasProgress = true
		}
		if ev.Action == "installed" {
			hasInstalled = true
		}
	}
	eventsMu.Unlock()
	if !hasProgress || !hasInstalled {
		t.Fatalf("expected install_progress and installed events, got progress=%v installed=%v", hasProgress, hasInstalled)
	}

	// 验证静态资产中间件：dist/index.mjs 从 userDir 读取，logo.svg 回退到 builtinAssetsFS
	builtinAssets := fstest.MapFS{
		extID + "/logo.svg": &fstest.MapFile{Data: []byte("<svg>builtin-logo</svg>")},
	}
	mw := NewAssetMiddleware(svc, builtinAssets, userDir)(http.NotFoundHandler())

	rec := httptest.NewRecorder()
	mw.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/extensions-assets/"+extID+"/dist/index.mjs", nil))
	if rec.Code != http.StatusOK || !bytes.Contains(rec.Body.Bytes(), []byte("0.2.0")) {
		t.Fatalf("expected disk dist/index.mjs, got %d %q", rec.Code, rec.Body.String())
	}

	rec = httptest.NewRecorder()
	mw.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/extensions-assets/"+extID+"/logo.svg", nil))
	if rec.Code != http.StatusOK || rec.Body.String() != "<svg>builtin-logo</svg>" {
		t.Fatalf("expected builtin fallback logo.svg, got %d %q", rec.Code, rec.Body.String())
	}

	// 卸载内置扩展：删除本地目录并恢复目录清单回到未安装态
	if err := svc.Uninstall(extID); err != nil {
		t.Fatalf("Uninstall failed: %v", err)
	}
	afterUninstall := svc.List()
	if len(afterUninstall) != 1 || afterUninstall[0].Installed || afterUninstall[0].Enabled || afterUninstall[0].Manifest.Version != "0.1.0" {
		t.Fatalf("expected builtin reverted to catalog after uninstall, got %+v", afterUninstall)
	}
	if _, err := os.Stat(filepath.Join(userDir, extID)); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("expected extension dir removed, got err=%v", err)
	}

	// 再次卸载未安装扩展应幂等成功
	if err := svc.Uninstall(extID); err != nil {
		t.Fatalf("idempotent Uninstall failed: %v", err)
	}
}

func TestInstallBuiltin_ErrorsSecurityAndConcurrency(t *testing.T) {
	t.Parallel()

	t.Run("url allowlist rejects non-https and non-github hosts in production mode", func(t *testing.T) {
		d := newReleaseDownloader(releaseDownloaderOptions{AllowCustomHost: false})
		if err := d.isAllowedURL("http://api.github.com/repos/pan-Z2l0aHVi/mono/releases"); !errors.Is(err, ErrReleaseNetwork) {
			t.Fatalf("expected http rejected, got %v", err)
		}
		if err := d.isAllowedURL("https://evilgithub.com/file.zip"); !errors.Is(err, ErrReleaseNetwork) {
			t.Fatalf("expected lookalike host rejected, got %v", err)
		}
		if err := d.isAllowedURL("https://objects.githubusercontent.com/assets/test.zip"); err != nil {
			t.Fatalf("expected githubusercontent allowed, got %v", err)
		}
	})

	t.Run("rate limited returns ErrReleaseRateLimited", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusTooManyRequests)
		}))
		defer srv.Close()

		svc := NewService(ServiceOptions{
			BuiltinManifestFS:  makeBuiltinTestFS(),
			UserDir:            t.TempDir(),
			ReleasesAPIBaseURL: srv.URL,
			AllowCustomHost:    true,
		})
		_, err := svc.InstallBuiltin(context.Background(), "builtin.document-editor")
		if !errors.Is(err, ErrReleaseRateLimited) {
			t.Fatalf("expected ErrReleaseRateLimited, got %v", err)
		}
	})

	t.Run("staging checksum mismatch rejected without polluting userDir", func(t *testing.T) {
		badZip := buildExtensionZipBytes(t, map[string]string{
			"manifest.json": `{
				"schemaVersion": 1,
				"id": "builtin.document-editor",
				"name": "纯文本编辑",
				"version": "0.2.0",
				"description": "Tampered",
				"connectivity": "offline"
			}`,
			"checksums.txt": "0000000000000000000000000000000000000000000000000000000000000000  manifest.json\n",
		}, false)

		var srv *httptest.Server
		srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/repos/pan-Z2l0aHVi/mono/releases" {
				_ = json.NewEncoder(w).Encode([]githubReleaseEntry{{
					TagName: "ext/builtin.document-editor/v0.2.0",
					Assets: []githubReleaseAsset{{
						Name:               "builtin.document-editor-v0.2.0.zip",
						BrowserDownloadURL: srv.URL + "/bad.zip",
					}},
				}})
				return
			}
			_, _ = w.Write(badZip)
		}))
		defer srv.Close()

		userDir := t.TempDir()
		svc := NewService(ServiceOptions{
			BuiltinManifestFS:  makeBuiltinTestFS(),
			UserDir:            userDir,
			ReleasesAPIBaseURL: srv.URL,
			AllowCustomHost:    true,
		})
		_, err := svc.InstallBuiltin(context.Background(), "builtin.document-editor")
		if !errors.Is(err, ErrReleaseChecksumMismatch) {
			t.Fatalf("expected ErrReleaseChecksumMismatch, got %v", err)
		}
		if _, statErr := os.Stat(filepath.Join(userDir, "builtin.document-editor")); !errors.Is(statErr, os.ErrNotExist) {
			t.Fatalf("expected target dir not created on checksum error, got %v", statErr)
		}
	})

	t.Run("concurrent install rejected with ErrInstallInProgress", func(t *testing.T) {
		started := make(chan struct{})
		release := make(chan struct{})
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			close(started)
			<-release
			w.WriteHeader(http.StatusNotFound)
		}))
		defer srv.Close()

		svc := NewService(ServiceOptions{
			BuiltinManifestFS:  makeBuiltinTestFS(),
			UserDir:            t.TempDir(),
			ReleasesAPIBaseURL: srv.URL,
			AllowCustomHost:    true,
		})

		var wg sync.WaitGroup
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, _ = svc.InstallBuiltin(context.Background(), "builtin.document-editor")
		}()

		<-started
		_, err := svc.InstallBuiltin(context.Background(), "builtin.document-editor")
		if !errors.Is(err, ErrInstallInProgress) {
			t.Fatalf("expected ErrInstallInProgress on concurrent install, got %v", err)
		}
		if err := svc.Uninstall("builtin.document-editor"); !errors.Is(err, ErrInstallInProgress) {
			t.Fatalf("expected ErrInstallInProgress on uninstall during install, got %v", err)
		}
		close(release)
		wg.Wait()
	})
}

func TestUninstallThirdPartyAndCleanupDownloadTemps(t *testing.T) {
	t.Parallel()

	userDir := t.TempDir()
	// 放一个残留 .download-* 临时文件，验证 NewService 启动时会被清理
	staleDownload := filepath.Join(userDir, ".download-builtin.document-editor-123.zip")
	if err := os.WriteFile(staleDownload, []byte("partial"), 0o600); err != nil {
		t.Fatalf("write stale download: %v", err)
	}

	thirdDir := filepath.Join(userDir, "third.sample")
	if err := os.MkdirAll(thirdDir, 0o750); err != nil {
		t.Fatalf("mkdir third party: %v", err)
	}
	if err := os.WriteFile(filepath.Join(thirdDir, "manifest.json"), []byte(`{
		"schemaVersion": 1,
		"id": "third.sample",
		"name": "Third Sample",
		"version": "1.0.0",
		"description": "Sample",
		"connectivity": "offline"
	}`), 0o600); err != nil {
		t.Fatalf("write third manifest: %v", err)
	}

	svc := NewService(ServiceOptions{
		BuiltinManifestFS: makeBuiltinTestFS(),
		UserDir:           userDir,
	})

	if _, err := os.Stat(staleDownload); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("expected stale .download-* cleaned up, got %v", err)
	}

	if err := svc.Uninstall("third.sample"); err != nil {
		t.Fatalf("uninstall third party failed: %v", err)
	}
	for _, item := range svc.List() {
		if item.Manifest.ID == "third.sample" {
			t.Fatalf("expected third.sample removed from list")
		}
	}
	if _, err := os.Stat(thirdDir); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("expected third.sample dir deleted, got %v", err)
	}
}

func TestInstallBuiltinSecurityBoundaries(t *testing.T) {
	t.Parallel()

	t.Run("missing both standalone and in-zip checksums fails closed", func(t *testing.T) {
		zipBytes := buildExtensionZipBytes(t, map[string]string{
			"manifest.json": `{
				"schemaVersion": 1,
				"id": "builtin.document-editor",
				"name": "纯文本编辑",
				"version": "0.2.0",
				"description": "无校验包",
				"logo": "./logo.svg",
				"connectivity": "offline"
			}`,
			"logo.svg": `<svg xmlns="http://www.w3.org/2000/svg"></svg>`,
		}, false)

		var srv *httptest.Server
		srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/repos/pan-Z2l0aHVi/mono/releases" {
				_ = json.NewEncoder(w).Encode([]githubReleaseEntry{
					{
						TagName: "ext/builtin.document-editor/v0.2.0",
						Assets: []githubReleaseAsset{
							{
								Name:               "builtin.document-editor-v0.2.0.zip",
								Size:               int64(len(zipBytes)),
								BrowserDownloadURL: srv.URL + "/dl/ext.zip",
							},
						},
					},
				})
				return
			}
			_, _ = w.Write(zipBytes)
		}))
		defer srv.Close()

		svc := NewService(ServiceOptions{
			BuiltinManifestFS:  makeBuiltinTestFS(),
			UserDir:            t.TempDir(),
			ReleasesAPIBaseURL: srv.URL,
			AllowCustomHost:    true,
		})
		_, err := svc.InstallBuiltin(context.Background(), "builtin.document-editor")
		if !errors.Is(err, ErrReleaseChecksumMismatch) {
			t.Fatalf("expected ErrReleaseChecksumMismatch when checksums missing, got %v", err)
		}
	})

	t.Run("standalone checksums mismatch fails closed", func(t *testing.T) {
		zipBytes := buildExtensionZipBytes(t, map[string]string{
			"manifest.json": `{
				"schemaVersion": 1,
				"id": "builtin.document-editor",
				"name": "纯文本编辑",
				"version": "0.2.0",
				"description": "独立校验失败",
				"logo": "./logo.svg",
				"connectivity": "offline"
			}`,
			"logo.svg": `<svg xmlns="http://www.w3.org/2000/svg"></svg>`,
		}, false)

		var srv *httptest.Server
		srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			switch r.URL.Path {
			case "/repos/pan-Z2l0aHVi/mono/releases":
				_ = json.NewEncoder(w).Encode([]githubReleaseEntry{
					{
						TagName: "ext/builtin.document-editor/v0.2.0",
						Assets: []githubReleaseAsset{
							{
								Name:               "builtin.document-editor-v0.2.0.zip",
								Size:               int64(len(zipBytes)),
								BrowserDownloadURL: srv.URL + "/dl/ext.zip",
							},
							{
								Name:               "checksums.txt",
								Size:               128,
								BrowserDownloadURL: srv.URL + "/dl/checksums.txt",
							},
						},
					},
				})
			case "/dl/ext.zip":
				_, _ = w.Write(zipBytes)
			case "/dl/checksums.txt":
				_, _ = w.Write([]byte("0000000000000000000000000000000000000000000000000000000000000000  builtin.document-editor-v0.2.0.zip\n"))
			}
		}))
		defer srv.Close()

		svc := NewService(ServiceOptions{
			BuiltinManifestFS:  makeBuiltinTestFS(),
			UserDir:            t.TempDir(),
			ReleasesAPIBaseURL: srv.URL,
			AllowCustomHost:    true,
		})
		_, err := svc.InstallBuiltin(context.Background(), "builtin.document-editor")
		if !errors.Is(err, ErrReleaseChecksumMismatch) {
			t.Fatalf("expected ErrReleaseChecksumMismatch on standalone mismatch, got %v", err)
		}
	})

	t.Run("installed builtin symlink escape returns 403 without fallback to builtinAssetsFS", func(t *testing.T) {
		userDir := t.TempDir()
		outsideFile := filepath.Join(t.TempDir(), "secret.svg")
		if err := os.WriteFile(outsideFile, []byte("<svg>secret</svg>"), 0o600); err != nil {
			t.Fatalf("write outside file: %v", err)
		}
		extDir := filepath.Join(userDir, "builtin.document-editor")
		if err := os.MkdirAll(extDir, 0o750); err != nil {
			t.Fatalf("mkdir extDir: %v", err)
		}
		if err := os.WriteFile(filepath.Join(extDir, "manifest.json"), []byte(`{
			"schemaVersion": 1,
			"id": "builtin.document-editor",
			"name": "纯文本编辑",
			"version": "0.2.0",
			"description": "symlink test",
			"logo": "./logo.svg",
			"connectivity": "offline"
		}`), 0o600); err != nil {
			t.Fatalf("write manifest: %v", err)
		}
		if err := os.Symlink(outsideFile, filepath.Join(extDir, "logo.svg")); err != nil {
			t.Skipf("symlink not supported: %v", err)
		}

		builtinFS := makeBuiltinTestFS()
		builtinFS["text-editor/logo.svg"] = &fstest.MapFile{Data: []byte("<svg>builtin</svg>")}
		svc := NewService(ServiceOptions{
			BuiltinManifestFS: builtinFS,
			UserDir:           userDir,
		})

		handler := NewAssetMiddleware(svc, builtinFS, userDir)(http.NotFoundHandler())
		req := httptest.NewRequest(http.MethodGet, "/extensions-assets/builtin.document-editor/logo.svg", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusForbidden {
			t.Fatalf("expected 403 Forbidden on symlink escape without fallback, got %d", rec.Code)
		}
	})
}
