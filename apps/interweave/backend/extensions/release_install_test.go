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
	"strings"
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
				"id": "builtin.text-editor",
				"version": "0.1.0",
				"locales": {
					"zh-CN": {
						"name": "纯文本编辑",
						"description": "Catalog description"
					}
				},
				"logo": "./logo.svg",
				"connectivity": "offline",
				"frontend": {
					"preview": { "entry": "./dist/index.mjs", "fileExtensions": [".txt"] }
				}
			}`),
		},
	}
}

func TestInstallBuiltin_PaginationSemVerProgressChecksumsAndUninstall(t *testing.T) {
	t.Parallel()

	userDir := t.TempDir()
	extID := "builtin.text-editor"

	zipV020 := buildExtensionZipBytes(t, map[string]string{
		"manifest.json": `{
			"schemaVersion": 1,
			"id": "builtin.text-editor",
			"version": "0.2.0",
			"locales": {
				"zh-CN": {
					"name": "纯文本编辑",
					"description": "Downloaded v0.2.0 description"
				}
			},
			"logo": "./logo.svg",
			"connectivity": "offline",
			"frontend": {
				"preview": { "entry": "./dist/index.mjs", "fileExtensions": [".txt", ".log"] }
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
						TagName: "ext/builtin.text-editor/v0.3.0",
						Draft:   true,
						Assets:  []githubReleaseAsset{{Name: extID + "-v0.3.0.zip", BrowserDownloadURL: srv.URL + "/bad.zip"}},
					},
					{
						TagName:    "ext/builtin.text-editor/v0.2.1",
						Prerelease: true,
						Assets:     []githubReleaseAsset{{Name: extID + "-v0.2.1.zip", BrowserDownloadURL: srv.URL + "/bad.zip"}},
					},
					{
						TagName: "ext/builtin.text-editor/v0.1.5",
						Assets:  []githubReleaseAsset{{Name: extID + "-v0.1.5.zip", BrowserDownloadURL: srv.URL + "/old.zip"}},
					},
				})
				return
			}
			_ = json.NewEncoder(w).Encode([]githubReleaseEntry{
				{
					TagName: "ext/builtin.text-editor/v0.2.0",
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
		_, err := svc.InstallBuiltin(context.Background(), "builtin.text-editor")
		if !errors.Is(err, ErrReleaseRateLimited) {
			t.Fatalf("expected ErrReleaseRateLimited, got %v", err)
		}
	})

	t.Run("staging checksum mismatch rejected without polluting userDir", func(t *testing.T) {
		badZip := buildExtensionZipBytes(t, map[string]string{
			"manifest.json": `{
				"schemaVersion": 1,
				"id": "builtin.text-editor",
				"version": "0.2.0",
				"locales": {
					"zh-CN": {
						"name": "纯文本编辑",
						"description": "Tampered"
					}
				},
				"connectivity": "offline",
				"frontend": { "preview": { "entry": "./dist/index.mjs", "fileExtensions": [".txt"] } }
			}`,
			"checksums.txt": "0000000000000000000000000000000000000000000000000000000000000000  manifest.json\n",
		}, false)

		var srv *httptest.Server
		srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/repos/pan-Z2l0aHVi/mono/releases" {
				_ = json.NewEncoder(w).Encode([]githubReleaseEntry{{
					TagName: "ext/builtin.text-editor/v0.2.0",
					Assets: []githubReleaseAsset{{
						Name:               "builtin.text-editor-v0.2.0.zip",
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
		_, err := svc.InstallBuiltin(context.Background(), "builtin.text-editor")
		if !errors.Is(err, ErrReleaseChecksumMismatch) {
			t.Fatalf("expected ErrReleaseChecksumMismatch, got %v", err)
		}
		if _, statErr := os.Stat(filepath.Join(userDir, "builtin.text-editor")); !errors.Is(statErr, os.ErrNotExist) {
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
			_, _ = svc.InstallBuiltin(context.Background(), "builtin.text-editor")
		}()

		<-started
		_, err := svc.InstallBuiltin(context.Background(), "builtin.text-editor")
		if !errors.Is(err, ErrInstallInProgress) {
			t.Fatalf("expected ErrInstallInProgress on concurrent install, got %v", err)
		}
		if err := svc.Uninstall("builtin.text-editor"); !errors.Is(err, ErrInstallInProgress) {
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
	staleDownload := filepath.Join(userDir, ".download-builtin.text-editor-123.zip")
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
		"version": "1.0.0",
		"locales": {
			"en": {
				"name": "Third Sample",
				"description": "Sample"
			}
		},
		"connectivity": "offline",
		"frontend": { "preview": { "entry": "./preview.js", "fileExtensions": [".txt"] } }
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
				"id": "builtin.text-editor",
				"version": "0.2.0",
				"locales": {
					"zh-CN": {
						"name": "纯文本编辑",
						"description": "无校验包"
					}
				},
				"logo": "./logo.svg",
				"connectivity": "offline",
				"frontend": { "preview": { "entry": "./dist/index.mjs", "fileExtensions": [".txt"] } }
			}`,
			"logo.svg": `<svg xmlns="http://www.w3.org/2000/svg"></svg>`,
		}, false)

		var srv *httptest.Server
		srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/repos/pan-Z2l0aHVi/mono/releases" {
				_ = json.NewEncoder(w).Encode([]githubReleaseEntry{
					{
						TagName: "ext/builtin.text-editor/v0.2.0",
						Assets: []githubReleaseAsset{
							{
								Name:               "builtin.text-editor-v0.2.0.zip",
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
		_, err := svc.InstallBuiltin(context.Background(), "builtin.text-editor")
		if !errors.Is(err, ErrReleaseChecksumMismatch) {
			t.Fatalf("expected ErrReleaseChecksumMismatch when checksums missing, got %v", err)
		}
	})

	t.Run("standalone checksums mismatch fails closed", func(t *testing.T) {
		zipBytes := buildExtensionZipBytes(t, map[string]string{
			"manifest.json": `{
				"schemaVersion": 1,
				"id": "builtin.text-editor",
				"version": "0.2.0",
				"locales": {
					"zh-CN": {
						"name": "纯文本编辑",
						"description": "独立校验失败"
					}
				},
				"logo": "./logo.svg",
				"connectivity": "offline",
				"frontend": { "preview": { "entry": "./dist/index.mjs", "fileExtensions": [".txt"] } }
			}`,
			"logo.svg": `<svg xmlns="http://www.w3.org/2000/svg"></svg>`,
		}, false)

		var srv *httptest.Server
		srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			switch r.URL.Path {
			case "/repos/pan-Z2l0aHVi/mono/releases":
				_ = json.NewEncoder(w).Encode([]githubReleaseEntry{
					{
						TagName: "ext/builtin.text-editor/v0.2.0",
						Assets: []githubReleaseAsset{
							{
								Name:               "builtin.text-editor-v0.2.0.zip",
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
				_, _ = w.Write([]byte("0000000000000000000000000000000000000000000000000000000000000000  builtin.text-editor-v0.2.0.zip\n"))
			}
		}))
		defer srv.Close()

		svc := NewService(ServiceOptions{
			BuiltinManifestFS:  makeBuiltinTestFS(),
			UserDir:            t.TempDir(),
			ReleasesAPIBaseURL: srv.URL,
			AllowCustomHost:    true,
		})
		_, err := svc.InstallBuiltin(context.Background(), "builtin.text-editor")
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
		extDir := filepath.Join(userDir, "builtin.text-editor")
		if err := os.MkdirAll(extDir, 0o750); err != nil {
			t.Fatalf("mkdir extDir: %v", err)
		}
		if err := os.WriteFile(filepath.Join(extDir, "manifest.json"), []byte(`{
			"schemaVersion": 1,
			"id": "builtin.text-editor",
			"version": "0.2.0",
			"locales": {
				"zh-CN": {
					"name": "纯文本编辑",
					"description": "symlink test"
				}
			},
			"logo": "./logo.svg",
			"connectivity": "offline",
			"frontend": { "preview": { "entry": "./dist/index.mjs", "fileExtensions": [".txt"] } }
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
		req := httptest.NewRequest(http.MethodGet, "/extensions-assets/builtin.text-editor/logo.svg", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusForbidden {
			t.Fatalf("expected 403 Forbidden on symlink escape without fallback, got %d", rec.Code)
		}
	})
}

func sha256HexBytes(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

func TestExtensionUpdatesAndR2Fallback(t *testing.T) {
	t.Run("isAllowedURL and validateReleaseIndexBaseURL enforce https, no userinfo, port 443", func(t *testing.T) {
		d := newReleaseDownloader(releaseDownloaderOptions{AllowCustomHost: false})
		allowed := []string{
			"https://cdn.greypan.com/extensions/index.json",
			"https://cdn.greypan.com:443/extensions/a/v1.0.0/a-v1.0.0.zip",
			"https://api.github.com/repos/pan-Z2l0aHVi/mono/releases",
			"https://objects.githubusercontent.com/file.zip",
		}
		for _, u := range allowed {
			if err := d.isAllowedURL(u); err != nil {
				t.Fatalf("expected %q to be allowed, got %v", u, err)
			}
		}
		rejected := []string{
			"http://cdn.greypan.com/extensions/index.json",
			"https://user:pass@cdn.greypan.com/extensions/index.json",
			"https://cdn.greypan.com:8443/extensions/index.json",
			"https://evil.example.com/extensions/index.json",
		}
		for _, u := range rejected {
			if err := d.isAllowedURL(u); err == nil {
				t.Fatalf("expected %q to be rejected", u)
			}
		}
		if _, _, err := validateReleaseIndexBaseURL("http://evil.example:8080", false); err == nil {
			t.Fatal("expected invalid index base url to be rejected")
		}
	})

	t.Run("CheckUpdates and UpdateBuiltin use R2 first, normalize uppercase sha256, preserve disabled state, and emit update events", func(t *testing.T) {
		userDir := t.TempDir()
		extDir := filepath.Join(userDir, "builtin.text-editor")
		if err := os.MkdirAll(extDir, 0o750); err != nil {
			t.Fatalf("mkdir extDir: %v", err)
		}
		if err := os.WriteFile(filepath.Join(extDir, "manifest.json"), []byte(`{
			"schemaVersion": 1,
			"id": "builtin.text-editor",
			"version": "0.1.0",
			"locales": {
				"zh-CN": {
					"name": "纯文本编辑",
					"description": "old version"
				}
			},
			"logo": "./logo.svg",
			"connectivity": "offline",
			"frontend": { "preview": { "entry": "./dist/index.mjs", "fileExtensions": [".txt"] } }
		}`), 0o600); err != nil {
			t.Fatalf("write old manifest: %v", err)
		}
		// 显式置为禁用态，验证更新后不会被静默重新启用。
		if err := writeEnabledState(userDir, "builtin.text-editor", false); err != nil {
			t.Fatalf("write state.json: %v", err)
		}
		// 安装一个第三方扩展，验证 CheckUpdates 不会包含它。
		thirdPartyDir := filepath.Join(userDir, "thirdparty.sample")
		if err := os.MkdirAll(thirdPartyDir, 0o750); err != nil {
			t.Fatalf("mkdir thirdPartyDir: %v", err)
		}
		if err := os.WriteFile(filepath.Join(thirdPartyDir, "manifest.json"), []byte(`{
			"schemaVersion": 1,
			"id": "thirdparty.sample",
			"version": "0.1.0",
			"locales": {
				"zh-CN": {
					"name": "三方扩展",
					"description": "third party"
				}
			},
			"connectivity": "offline",
			"frontend": { "preview": { "entry": "./preview.js", "fileExtensions": [".txt"] } }
		}`), 0o600); err != nil {
			t.Fatalf("write third-party manifest: %v", err)
		}

		zipV2 := buildExtensionZipBytes(t, map[string]string{
			"manifest.json": `{
				"schemaVersion": 1,
				"id": "builtin.text-editor",
				"version": "0.2.0",
				"locales": {
					"zh-CN": {
						"name": "纯文本编辑",
						"description": "new version"
					}
				},
				"logo": "./logo.svg",
				"connectivity": "offline",
				"frontend": { "preview": { "entry": "./dist/index.mjs", "fileExtensions": [".txt"] } }
			}`,
			"dist/index.mjs": "export const version = '0.2.0';\n",
			"logo.svg":       `<svg xmlns="http://www.w3.org/2000/svg"></svg>`,
		}, true)
		upperSHA := strings.ToUpper(sha256HexBytes(zipV2))

		var githubHits int
		var srv *httptest.Server
		srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			switch r.URL.Path {
			case "/extensions/index.json":
				_ = json.NewEncoder(w).Encode(map[string]any{
					"schemaVersion": 1,
					"updatedAt":     "2026-12-30T00:00:00Z",
					"extensions": map[string]any{
						"builtin.text-editor": map[string]any{
							"id":            "builtin.text-editor",
							"hasBackend":    false,
							"latestVersion": "0.2.0",
							"versions": map[string]any{
								"0.2.0": map[string]any{
									"version":    "0.2.0",
									"releaseUrl": "https://github.com/pan-Z2l0aHVi/mono/releases/tag/ext%2Fbuiltin.text-editor%2Fv0.2.0",
									"assets": map[string]any{
										"universal": map[string]any{
											"name":        "builtin.text-editor-v0.2.0.zip",
											"downloadUrl": srv.URL + "/dl/v2.zip",
											"sizeBytes":   len(zipV2),
											"sha256":      upperSHA,
										},
									},
								},
							},
						},
					},
				})
			case "/dl/v2.zip":
				_, _ = w.Write(zipV2)
			case "/repos/pan-Z2l0aHVi/mono/releases":
				githubHits++
				http.Error(w, "should not hit github", http.StatusInternalServerError)
			}
		}))
		defer srv.Close()

		var mu sync.Mutex
		var events []ExtensionEvent
		svc := NewService(ServiceOptions{
			BuiltinManifestFS:    makeBuiltinTestFS(),
			UserDir:              userDir,
			ReleasesIndexBaseURL: srv.URL,
			ReleasesAPIBaseURL:   srv.URL,
			AllowCustomHost:      true,
			EventEmitter: func(name string, data any) {
				if name != EventName {
					return
				}
				if ev, ok := data.(ExtensionEvent); ok {
					mu.Lock()
					events = append(events, ev)
					mu.Unlock()
				}
			},
		})

		updates, err := svc.CheckUpdates(context.Background())
		if err != nil {
			t.Fatalf("CheckUpdates failed: %v", err)
		}
		if len(updates) != 1 || updates[0].ID != "builtin.text-editor" || !updates[0].HasUpdate || updates[0].LatestVersion != "0.2.0" || updates[0].Source != "r2" {
			t.Fatalf("unexpected updates: %+v", updates)
		}
		if githubHits != 0 {
			t.Fatalf("expected 0 github hits when R2 succeeded, got %d", githubHits)
		}

		res, err := svc.UpdateBuiltin(context.Background(), "builtin.text-editor")
		if err != nil {
			t.Fatalf("UpdateBuiltin failed: %v", err)
		}
		if !res.Updated || res.PreviousVersion != "0.1.0" || res.Extension.Manifest.Version != "0.2.0" {
			t.Fatalf("unexpected update result: %+v", res)
		}
		if res.Extension.Enabled {
			t.Fatal("expected UpdateBuiltin to preserve disabled state (enabled=false)")
		}

		// 再次调用 UpdateBuiltin 应幂等返回 Updated=false，不重复下载或报错。
		res2, err := svc.UpdateBuiltin(context.Background(), "builtin.text-editor")
		if err != nil {
			t.Fatalf("second UpdateBuiltin failed: %v", err)
		}
		if res2.Updated {
			t.Fatalf("expected second UpdateBuiltin to be no-op Updated=false, got %+v", res2)
		}

		var sawUpdateProgress, sawUpdatedEvent bool
		for _, ev := range events {
			if ev.Action == "install_progress" {
				if p, ok := ev.Payload.(InstallProgressPayload); ok && p.Phase == "update" {
					sawUpdateProgress = true
				}
			}
			if ev.Action == "updated" {
				sawUpdatedEvent = true
			}
		}
		if !sawUpdateProgress || !sawUpdatedEvent {
			t.Fatalf("expected update progress (phase=update) and updated event, got %+v", events)
		}
	})

	t.Run("R2 invalid sha256 and download 404 both fall back to GitHub Releases", func(t *testing.T) {
		userDir := t.TempDir()
		extDir := filepath.Join(userDir, "builtin.text-editor")
		if err := os.MkdirAll(extDir, 0o750); err != nil {
			t.Fatalf("mkdir extDir: %v", err)
		}
		if err := os.WriteFile(filepath.Join(extDir, "manifest.json"), []byte(`{
			"schemaVersion": 1,
			"id": "builtin.text-editor",
			"version": "0.1.0",
			"locales": {
				"zh-CN": {
					"name": "纯文本编辑",
					"description": "old"
				}
			},
			"logo": "./logo.svg",
			"connectivity": "offline",
			"frontend": { "preview": { "entry": "./dist/index.mjs", "fileExtensions": [".txt"] } }
		}`), 0o600); err != nil {
			t.Fatalf("write manifest: %v", err)
		}

		zipV2 := buildExtensionZipBytes(t, map[string]string{
			"manifest.json": `{
				"schemaVersion": 1,
				"id": "builtin.text-editor",
				"version": "0.2.0",
				"locales": {
					"zh-CN": {
						"name": "纯文本编辑",
						"description": "from github"
					}
				},
				"logo": "./logo.svg",
				"connectivity": "offline",
				"frontend": { "preview": { "entry": "./dist/index.mjs", "fileExtensions": [".txt"] } }
			}`,
			"dist/index.mjs": "export const version = '0.2.0';\n",
			"logo.svg":       `<svg xmlns="http://www.w3.org/2000/svg"></svg>`,
		}, true)
		validSHA := sha256HexBytes(zipV2)

		var mode string
		var srv *httptest.Server
		srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			switch r.URL.Path {
			case "/extensions/index.json":
				sha := "not-a-sha256"
				dlURL := srv.URL + "/dl/r2-missing.zip"
				if mode == "download404" {
					sha = validSHA
				}
				_ = json.NewEncoder(w).Encode(map[string]any{
					"schemaVersion": 1,
					"extensions": map[string]any{
						"builtin.text-editor": map[string]any{
							"id":            "builtin.text-editor",
							"hasBackend":    false,
							"latestVersion": "0.2.0",
							"versions": map[string]any{
								"0.2.0": map[string]any{
									"version": "0.2.0",
									"assets": map[string]any{
										"universal": map[string]any{
											"name":        "builtin.text-editor-v0.2.0.zip",
											"downloadUrl": dlURL,
											"sizeBytes":   len(zipV2),
											"sha256":      sha,
										},
									},
								},
							},
						},
					},
				})
			case "/dl/r2-missing.zip":
				http.NotFound(w, r)
			case "/repos/pan-Z2l0aHVi/mono/releases":
				_ = json.NewEncoder(w).Encode([]githubReleaseEntry{
					{
						TagName: "ext/builtin.text-editor/v0.2.0",
						Assets: []githubReleaseAsset{
							{
								Name:               "builtin.text-editor-v0.2.0.zip",
								Size:               int64(len(zipV2)),
								BrowserDownloadURL: srv.URL + "/dl/gh.zip",
							},
						},
					},
				})
			case "/dl/gh.zip":
				_, _ = w.Write(zipV2)
			}
		}))
		defer srv.Close()

		svc := NewService(ServiceOptions{
			BuiltinManifestFS:    makeBuiltinTestFS(),
			UserDir:              userDir,
			ReleasesIndexBaseURL: srv.URL,
			ReleasesAPIBaseURL:   srv.URL,
			AllowCustomHost:      true,
		})

		mode = "badsha"
		updates, err := svc.CheckUpdates(context.Background())
		if err != nil {
			t.Fatalf("CheckUpdates badsha fallback failed: %v", err)
		}
		if len(updates) != 1 || updates[0].Source != "github" {
			t.Fatalf("expected github fallback on bad sha256, got %+v", updates)
		}

		mode = "download404"
		res, err := svc.UpdateBuiltin(context.Background(), "builtin.text-editor")
		if err != nil {
			t.Fatalf("UpdateBuiltin download404 fallback failed: %v", err)
		}
		if !res.Updated || res.Extension.Manifest.Locales["zh-CN"].Description != "from github" {
			t.Fatalf("expected github download fallback, got %+v", res)
		}
	})

	t.Run("CheckUpdates supports partial success and shares single GitHub pagination pass", func(t *testing.T) {
		builtinFS := fstest.MapFS{
			"ext-a/manifest.json": &fstest.MapFile{Data: []byte(`{"schemaVersion":1,"id":"builtin.ext-a","version":"0.1.0","locales":{"en":{"name":"A","description":"a"}},"connectivity":"offline","frontend":{"preview":{"entry":"./preview.js","fileExtensions":[".txt"]}}}`)},
			"ext-b/manifest.json": &fstest.MapFile{Data: []byte(`{"schemaVersion":1,"id":"builtin.ext-b","version":"0.1.0","locales":{"en":{"name":"B","description":"b"}},"connectivity":"offline","frontend":{"preview":{"entry":"./preview.js","fileExtensions":[".txt"]}}}`)},
		}
		userDir := t.TempDir()
		for _, id := range []string{"builtin.ext-a", "builtin.ext-b"} {
			dir := filepath.Join(userDir, id)
			if err := os.MkdirAll(dir, 0o750); err != nil {
				t.Fatalf("mkdir %s: %v", id, err)
			}
			if err := os.WriteFile(filepath.Join(dir, "manifest.json"), []byte(fmt.Sprintf(`{"schemaVersion":1,"id":%q,"version":"0.1.0","locales":{"en":{"name":%q,"description":"d"}},"connectivity":"offline","frontend":{"preview":{"entry":"./preview.js","fileExtensions":[".txt"]}}}`, id, id)), 0o600); err != nil {
				t.Fatalf("write manifest %s: %v", id, err)
			}
		}

		var ghListHits int
		var srv *httptest.Server
		srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			switch r.URL.Path {
			case "/extensions/index.json":
				http.Error(w, "down", http.StatusBadGateway)
			case "/repos/pan-Z2l0aHVi/mono/releases":
				ghListHits++
				_ = json.NewEncoder(w).Encode([]githubReleaseEntry{
					{
						TagName: "ext/builtin.ext-a/v0.2.0",
						Assets: []githubReleaseAsset{
							{Name: "builtin.ext-a-v0.2.0.zip", Size: 100, BrowserDownloadURL: srv.URL + "/dl/a.zip"},
						},
					},
				})
			}
		}))
		defer srv.Close()

		svc := NewService(ServiceOptions{
			BuiltinManifestFS:    builtinFS,
			UserDir:              userDir,
			ReleasesIndexBaseURL: srv.URL,
			ReleasesAPIBaseURL:   srv.URL,
			AllowCustomHost:      true,
		})

		updates, err := svc.CheckUpdates(context.Background())
		if err != nil {
			t.Fatalf("expected partial success, got error: %v", err)
		}
		if len(updates) != 1 || updates[0].ID != "builtin.ext-a" || updates[0].LatestVersion != "0.2.0" {
			t.Fatalf("unexpected partial updates: %+v", updates)
		}
		if ghListHits != 1 {
			t.Fatalf("expected exactly 1 GitHub releases list call, got %d", ghListHits)
		}
	})

	t.Run("R2 backend platform matching, schema/size/hash failures fall back, failed update preserves old dir, and cancelled ctx does not fall back", func(t *testing.T) {
		userDir := t.TempDir()
		extDir := filepath.Join(userDir, "builtin.text-editor")
		if err := os.MkdirAll(extDir, 0o750); err != nil {
			t.Fatalf("mkdir extDir: %v", err)
		}
		if err := os.WriteFile(filepath.Join(extDir, "manifest.json"), []byte(`{
			"schemaVersion": 1,
			"id": "builtin.text-editor",
			"version": "0.1.0",
			"locales": {
				"zh-CN": {
					"name": "纯文本编辑",
					"description": "original"
				}
			},
			"logo": "./logo.svg",
			"connectivity": "offline",
			"frontend": { "preview": { "entry": "./dist/index.mjs", "fileExtensions": [".txt"] } }
		}`), 0o600); err != nil {
			t.Fatalf("write manifest: %v", err)
		}

		// 1. hasBackend=true 必须精确匹配 <goos>-<goarch>
		d := newReleaseDownloader(releaseDownloaderOptions{
			GOOS:            "darwin",
			GOARCH:          "arm64",
			IndexBaseURL:    "https://cdn.greypan.com",
			AllowCustomHost: false,
		})
		validHash := strings.Repeat("a", 64)
		rel, err := d.resolveReleaseFromR2Index(&r2ExtensionsIndexDTO{
			SchemaVersion: 1,
			Extensions: map[string]r2ExtensionCatalogDTO{
				"builtin.text-editor": {
					ID:            "builtin.text-editor",
					HasBackend:    true,
					LatestVersion: stringPtr("0.2.0"),
					Versions: map[string]r2ExtensionVersionDTO{
						"0.2.0": {
							Version: "0.2.0",
							Assets: map[string]r2ExtAssetDTO{
								"darwin-arm64": {
									Name:        "builtin.text-editor-v0.2.0-darwin-arm64.zip",
									DownloadURL: "https://cdn.greypan.com/ext.zip",
									SizeBytes:   123,
									SHA256:      validHash,
								},
							},
						},
					},
				},
			},
		}, "builtin.text-editor")
		if err != nil || rel.asset.Name != "builtin.text-editor-v0.2.0-darwin-arm64.zip" {
			t.Fatalf("expected darwin-arm64 match, got rel=%+v err=%v", rel, err)
		}
		if _, err := d.resolveReleaseFromR2Index(&r2ExtensionsIndexDTO{
			SchemaVersion: 1,
			Extensions: map[string]r2ExtensionCatalogDTO{
				"builtin.text-editor": {
					ID:            "builtin.text-editor",
					HasBackend:    false,
					LatestVersion: stringPtr("0.2.0"),
					Versions: map[string]r2ExtensionVersionDTO{
						"0.2.0": {
							Version: "0.2.0",
							Assets: map[string]r2ExtAssetDTO{
								"universal": {
									Name:        "builtin.text-editor-v0.2.0.zip",
									DownloadURL: "https://cdn.greypan.com/ext.zip",
									SizeBytes:   maxZipFileBytes + 1,
									SHA256:      validHash,
								},
							},
						},
					},
				},
			},
		}, "builtin.text-editor"); !errors.Is(err, ErrPackageTooLarge) {
			t.Fatalf("expected ErrPackageTooLarge for oversized R2 asset, got %v", err)
		}

		// 2. 更新校验失败时不得破坏原目录；已取消 ctx 不得发起 GitHub 回退
		var ghHits int
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			switch r.URL.Path {
			case "/extensions/index.json":
				_ = json.NewEncoder(w).Encode(map[string]any{
					"schemaVersion": 99,
					"extensions":    map[string]any{},
				})
			case "/repos/pan-Z2l0aHVi/mono/releases":
				ghHits++
				http.Error(w, "gh down", http.StatusBadGateway)
			}
		}))
		defer srv.Close()

		svc := NewService(ServiceOptions{
			BuiltinManifestFS:    makeBuiltinTestFS(),
			UserDir:              userDir,
			ReleasesIndexBaseURL: srv.URL,
			ReleasesAPIBaseURL:   srv.URL,
			AllowCustomHost:      true,
		})
		if _, err := svc.UpdateBuiltin(context.Background(), "builtin.text-editor"); err == nil {
			t.Fatal("expected UpdateBuiltin to fail when both R2 and GitHub fail")
		}
		rawManifest, readErr := os.ReadFile(filepath.Join(extDir, "manifest.json"))
		if readErr != nil || !strings.Contains(string(rawManifest), `"original"`) {
			t.Fatalf("expected original manifest preserved after failed update, err=%v content=%s", readErr, string(rawManifest))
		}

		beforeHits := ghHits
		ctx, cancel := context.WithCancel(context.Background())
		cancel()
		if _, err := svc.CheckUpdates(ctx); !errors.Is(err, context.Canceled) {
			t.Fatalf("expected context.Canceled, got %v", err)
		}
		if ghHits != beforeHits {
			t.Fatalf("expected no GitHub fallback after context cancellation, before=%d after=%d", beforeHits, ghHits)
		}
	})
}

func stringPtr(s string) *string { return &s }
