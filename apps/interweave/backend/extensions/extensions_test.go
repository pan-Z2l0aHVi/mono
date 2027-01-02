package extensions

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
	"time"
)

type stubResolver struct {
	files map[string]struct {
		sourceID string
		path     string
	}
}

func (r *stubResolver) ResolveLocalFile(_ context.Context, resourceID string, sourceID string) (string, string, error) {
	entry, ok := r.files[resourceID]
	if !ok {
		return "", "", ErrResourceNotFound
	}
	if sourceID != "" && sourceID != entry.sourceID {
		return "", "", ErrResourceNotFound
	}
	return entry.sourceID, entry.path, nil
}

func sampleBuiltinFS() fstest.MapFS {
	return fstest.MapFS{
		"text-editor/manifest.json": &fstest.MapFile{
			Data: []byte(`{
				"schemaVersion": 1,
				"id": "builtin.text-editor",
				"version": "0.1.0",
				"locales": {
					"zh-CN": {
						"name": "文档编辑",
						"description": "在预览中直接编辑纯文本与 Markdown 文档"
					}
				},
				"connectivity": "offline",
				"frontend": {
					"preview": {
						"entry": "./frontend/dist/preview.js",
						"fileExtensions": [".md", ".txt"]
					}
				}
			}`),
		},
	}
}

func TestDefaultExtensionsDirIsShared(t *testing.T) {
	got := DefaultExtensionsDir("/data-home")
	want := filepath.Join("/data-home", "interweave", "extensions")
	if got != want {
		t.Fatalf("DefaultExtensionsDir = %q, want %q", got, want)
	}
}

func TestServiceDiscoveryStateAndEvents(t *testing.T) {
	userDir := t.TempDir()

	// 写入损坏的 state.json 与遗留临时文件，启动时应安全回退 disabled 并清理临时文件。
	builtinStateDir := filepath.Join(userDir, "builtin.text-editor")
	if err := os.MkdirAll(builtinStateDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(builtinStateDir, "state.json"), []byte("{corrupt"), 0o600); err != nil {
		t.Fatal(err)
	}
	staleTemp := filepath.Join(builtinStateDir, ".state.json-stale123")
	if err := os.WriteFile(staleTemp, []byte("tmp"), 0o600); err != nil {
		t.Fatal(err)
	}

	// 放入一个合法第三方扩展（已启用）。
	thirdDir := filepath.Join(userDir, "community.markdown-plus")
	if err := os.MkdirAll(thirdDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(thirdDir, "manifest.json"), []byte(`{
		"schemaVersion": 1,
		"id": "community.markdown-plus",
		"version": "1.0.0",
		"locales": {
			"en": {
				"name": "Markdown Plus",
				"description": "Third party preview"
			}
		},
		"connectivity": "online",
		"frontend": {
			"preview": { "entry": "./index.js", "fileExtensions": [".md"] }
		}
	}`), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(thirdDir, "state.json"), []byte(`{"enabled":true}`), 0o600); err != nil {
		t.Fatal(err)
	}

	var events []ExtensionEvent
	svc := NewService(ServiceOptions{
		BuiltinManifestFS: sampleBuiltinFS(),
		UserDir:           userDir,
		EventEmitter: func(name string, data any) {
			if name != EventName {
				t.Errorf("unexpected event name %q", name)
			}
			ev, ok := data.(ExtensionEvent)
			if !ok {
				t.Errorf("unexpected event payload type %T", data)
				return
			}
			events = append(events, ev)
		},
	})

	if _, err := os.Stat(staleTemp); !os.IsNotExist(err) {
		t.Fatalf("expected stale temp file %s to be removed", staleTemp)
	}

	list := svc.List()
	if len(list) != 2 {
		t.Fatalf("len(List) = %d, want 2", len(list))
	}
	if list[0].Manifest.ID != "builtin.text-editor" || list[0].Source != SourceBuiltin || list[0].Enabled || list[0].SizeBytes != 0 {
		t.Fatalf("unexpected builtin state: %+v", list[0])
	}
	if list[1].Manifest.ID != "community.markdown-plus" || list[1].Source != SourceThirdParty || !list[1].Enabled {
		t.Fatalf("unexpected third-party state: %+v", list[1])
	}

	// 未安装的内置扩展不可直接 SetEnabled，必须先安装。
	if err := svc.SetEnabled("builtin.text-editor", true); !errors.Is(err, ErrExtensionNotInstalled) {
		t.Fatalf("expected ErrExtensionNotInstalled for uninstalled builtin, got %v", err)
	}

	// 已安装的第三方扩展可切换启用态并广播事件。
	if err := svc.SetEnabled("community.markdown-plus", false); err != nil {
		t.Fatalf("SetEnabled failed: %v", err)
	}
	if len(events) != 1 || events[0].Action != "enabled" || events[0].Revision != 1 {
		t.Fatalf("unexpected emitted events: %+v", events)
	}
	if err := svc.SetEnabled("community.markdown-plus", true); err != nil {
		t.Fatalf("SetEnabled restore failed: %v", err)
	}

	// 非法 ID / 不存在的扩展。
	if err := svc.SetEnabled("../bad", true); !errors.Is(err, ErrInvalidExtensionID) {
		t.Fatalf("expected ErrInvalidExtensionID, got %v", err)
	}
	if err := svc.SetEnabled("missing.ext", true); !errors.Is(err, ErrExtensionNotFound) {
		t.Fatalf("expected ErrExtensionNotFound, got %v", err)
	}

	// Invoke 校验未安装态与未配置 backend。
	if _, err := svc.Invoke(context.Background(), "builtin.text-editor", "ping", json.RawMessage(`{}`)); !errors.Is(err, ErrExtensionDisabled) {
		t.Fatalf("expected ErrExtensionDisabled, got %v", err)
	}
	if _, err := svc.Invoke(context.Background(), "community.markdown-plus", "ping", json.RawMessage(`{}`)); !errors.Is(err, ErrBackendNotFound) {
		t.Fatalf("expected ErrBackendNotFound, got %v", err)
	}
}

func TestHostServiceReadWriteAndGuards(t *testing.T) {
	dir := t.TempDir()
	filePath := filepath.Join(dir, "note.md")
	initialBytes := append([]byte{}, utf8BOM...)
	initialBytes = append(initialBytes, []byte("hello\r\nworld\r\n")...)
	if err := os.WriteFile(filePath, initialBytes, 0o640); err != nil {
		t.Fatal(err)
	}

	resolver := &stubResolver{
		files: map[string]struct {
			sourceID string
			path     string
		}{
			"res-1": {sourceID: "src-1", path: filePath},
		},
	}
	host := NewHostService(resolver)

	doc, err := host.ReadResourceText(context.Background(), "res-1", "")
	if err != nil {
		t.Fatalf("ReadResourceText failed: %v", err)
	}
	if !doc.HasBOM || doc.LineEnding != "\r\n" || doc.Content != "hello\nworld\n" || doc.SourceID != "src-1" {
		t.Fatalf("unexpected doc: %+v", doc)
	}

	// 乐观锁冲突应拒绝写入。
	if _, err := host.WriteResourceText(context.Background(), WriteResourceTextInput{
		ResourceID: "res-1",
		Content:    "stale",
		Revision:   "wrong-revision",
	}); !errors.Is(err, ErrRevisionConflict) {
		t.Fatalf("expected ErrRevisionConflict, got %v", err)
	}

	// 正确版本号应保留 BOM、CRLF 与权限位原子写回。
	written, err := host.WriteResourceText(context.Background(), WriteResourceTextInput{
		ResourceID: "res-1",
		SourceID:   "src-1",
		Content:    "updated\nline 2\n",
		Revision:   doc.Revision,
		LineEnding: doc.LineEnding,
		HasBOM:     doc.HasBOM,
	})
	if err != nil {
		t.Fatalf("WriteResourceText failed: %v", err)
	}
	diskBytes, err := os.ReadFile(filePath)
	if err != nil {
		t.Fatal(err)
	}
	wantBytes := append(append([]byte{}, utf8BOM...), []byte("updated\r\nline 2\r\n")...)
	if !bytes.Equal(diskBytes, wantBytes) {
		t.Fatalf("disk bytes = %q, want %q", diskBytes, wantBytes)
	}
	if written.SizeBytes != int64(len(wantBytes)) {
		t.Fatalf("SizeBytes = %d, want %d", written.SizeBytes, len(wantBytes))
	}

	// 拒绝 >512KB 文件。
	bigPath := filepath.Join(dir, "big.txt")
	if err := os.WriteFile(bigPath, bytes.Repeat([]byte("a"), MaxTextFileBytes+1), 0o644); err != nil {
		t.Fatal(err)
	}
	resolver.files["res-big"] = struct {
		sourceID string
		path     string
	}{sourceID: "src-big", path: bigPath}
	if _, err := host.ReadResourceText(context.Background(), "res-big", ""); !errors.Is(err, ErrFileTooLarge) {
		t.Fatalf("expected ErrFileTooLarge, got %v", err)
	}

	// 拒绝包含 NUL 字节的二进制文件。
	binPath := filepath.Join(dir, "bin.txt")
	if err := os.WriteFile(binPath, []byte("abc\x00def"), 0o644); err != nil {
		t.Fatal(err)
	}
	resolver.files["res-bin"] = struct {
		sourceID string
		path     string
	}{sourceID: "src-bin", path: binPath}
	if _, err := host.ReadResourceText(context.Background(), "res-bin", ""); !errors.Is(err, ErrInvalidUTF8) {
		t.Fatalf("expected ErrInvalidUTF8, got %v", err)
	}

	// 拒绝符号链接。
	linkPath := filepath.Join(dir, "link.md")
	if err := os.Symlink(filePath, linkPath); err == nil {
		resolver.files["res-link"] = struct {
			sourceID string
			path     string
		}{sourceID: "src-link", path: linkPath}
		if _, err := host.ReadResourceText(context.Background(), "res-link", ""); !errors.Is(err, ErrInvalidFileType) {
			t.Fatalf("expected ErrInvalidFileType for symlink, got %v", err)
		}
	}

	// 并发写入下只有一个能拿到当前 revision 成功，其余返回冲突且无数据竞争。
	var wg sync.WaitGroup
	var successCount int
	var conflictCount int
	var mu sync.Mutex
	for i := 0; i < 4; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, err := host.WriteResourceText(context.Background(), WriteResourceTextInput{
				ResourceID: "res-1",
				Content:    "concurrent",
				Revision:   written.Revision,
			})
			mu.Lock()
			defer mu.Unlock()
			if err == nil {
				successCount++
			} else if errors.Is(err, ErrRevisionConflict) {
				conflictCount++
			} else {
				t.Errorf("unexpected concurrent error: %v", err)
			}
		}()
	}
	wg.Wait()
	if successCount != 1 || conflictCount != 3 {
		t.Fatalf("concurrent writes: success=%d conflict=%d, want 1 and 3", successCount, conflictCount)
	}
}

func TestHostServiceReadOnlyProtection(t *testing.T) {
	dir := t.TempDir()
	roPath := filepath.Join(dir, "readonly.txt")
	original := []byte("original readonly content\n")
	if err := os.WriteFile(roPath, original, 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(roPath, 0o444); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = os.Chmod(roPath, 0o644) }()

	beforeInfo, err := os.Stat(roPath)
	if err != nil {
		t.Fatal(err)
	}

	resolver := &stubResolver{
		files: map[string]struct {
			sourceID string
			path     string
		}{
			"res-ro": {sourceID: "src-ro", path: roPath},
		},
	}
	host := NewHostService(resolver)

	doc, err := host.ReadResourceText(context.Background(), "res-ro", "")
	if err != nil {
		t.Fatalf("ReadResourceText readonly failed: %v", err)
	}
	if !doc.ReadOnly {
		t.Fatalf("expected ReadOnly=true for 0444 file")
	}

	if _, err := host.WriteResourceText(context.Background(), WriteResourceTextInput{
		ResourceID: "res-ro",
		Content:    "SHOULD_NOT_SAVE",
		Revision:   doc.Revision,
	}); !errors.Is(err, ErrReadOnlyFile) {
		t.Fatalf("expected ErrReadOnlyFile, got %v", err)
	}

	afterBytes, err := os.ReadFile(roPath)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(afterBytes, original) {
		t.Fatalf("readonly file was modified: got %q, want %q", afterBytes, original)
	}
	afterInfo, err := os.Stat(roPath)
	if err != nil {
		t.Fatal(err)
	}
	if !afterInfo.ModTime().Equal(beforeInfo.ModTime()) {
		t.Fatalf("readonly file mtime changed: before=%v after=%v", beforeInfo.ModTime(), afterInfo.ModTime())
	}

	// 只读父目录场景：文件本身 0644 但父目录 0555，也应判定只读并拒绝写入。
	roDir := filepath.Join(dir, "ro-dir")
	if err := os.Mkdir(roDir, 0o755); err != nil {
		t.Fatal(err)
	}
	dirFile := filepath.Join(roDir, "note.txt")
	if err := os.WriteFile(dirFile, []byte("in readonly dir"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(roDir, 0o555); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = os.Chmod(roDir, 0o755) }()

	resolver.files["res-ro-dir"] = struct {
		sourceID string
		path     string
	}{sourceID: "src-ro-dir", path: dirFile}
	if runtime.GOOS != "windows" && os.Geteuid() != 0 {
		dirDoc, err := host.ReadResourceText(context.Background(), "res-ro-dir", "")
		if err != nil {
			t.Fatalf("ReadResourceText in readonly dir failed: %v", err)
		}
		if !dirDoc.ReadOnly {
			t.Fatalf("expected ReadOnly=true for file in 0555 parent directory")
		}
		if _, err := host.WriteResourceText(context.Background(), WriteResourceTextInput{
			ResourceID: "res-ro-dir",
			Content:    "nope",
			Revision:   dirDoc.Revision,
		}); !errors.Is(err, ErrReadOnlyFile) {
			t.Fatalf("expected ErrReadOnlyFile in readonly dir, got %v", err)
		}
	}
}

func TestAssetMiddlewareSecurityAndServing(t *testing.T) {
	userDir := t.TempDir()
	thirdDir := filepath.Join(userDir, "third.demo")
	if err := os.MkdirAll(filepath.Join(thirdDir, "frontend"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(thirdDir, "manifest.json"), []byte(`{
		"schemaVersion": 1,
		"id": "third.demo",
		"version": "0.1.0",
		"locales": {
			"en": {
				"name": "Third Demo",
				"description": "Demo"
			}
		},
		"connectivity": "offline",
		"frontend": { "preview": { "entry": "./frontend/entry.js", "fileExtensions": [".txt"] } }
	}`), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(thirdDir, "state.json"), []byte(`{"enabled":true}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(thirdDir, "frontend", "entry.js"), []byte("export default () => {}\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	// 在扩展目录外放一个秘密文件，并用 symlink 尝试逃逸。
	outsideSecret := filepath.Join(t.TempDir(), "secret.js")
	if err := os.WriteFile(outsideSecret, []byte("secret"), 0o644); err != nil {
		t.Fatal(err)
	}
	_ = os.Symlink(outsideSecret, filepath.Join(thirdDir, "frontend", "escape.js"))

	svc := NewService(ServiceOptions{
		BuiltinManifestFS: sampleBuiltinFS(),
		UserDir:           userDir,
	})
	builtinAssets := fstest.MapFS{
		"builtin.text-editor/frontend/dist/preview.js": &fstest.MapFile{
			Data: []byte("export function mount() {}\n"),
		},
		"builtin.text-editor/logo.svg": &fstest.MapFile{
			Data: []byte("<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>\n"),
		},
	}

	fallbackCalled := false
	next := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		fallbackCalled = true
		w.WriteHeader(http.StatusOK)
	})
	handler := NewAssetMiddleware(svc, builtinAssets, userDir)(next)

	// 1. 未安装内置扩展的 .js 绝不允许从 builtinAssetsFS 回退读取。
	req := httptest.NewRequest(http.MethodGet, "/extensions-assets/builtin.text-editor/frontend/dist/preview.js", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("uninstalled builtin js asset status = %d, want 404", rec.Code)
	}

	// 1b. 未安装内置扩展的 SVG logo 静态资产允许从 builtinAssetsFS 读取，必须带 CSP sandbox 与 nosniff。
	req = httptest.NewRequest(http.MethodGet, "/extensions-assets/builtin.text-editor/logo.svg", nil)
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("builtin svg logo status = %d, want 200", rec.Code)
	}
	if ct := rec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "image/svg+xml") {
		t.Fatalf("svg Content-Type = %q, want image/svg+xml", ct)
	}
	if rec.Header().Get("Content-Security-Policy") != "sandbox" {
		t.Fatalf("svg Content-Security-Policy = %q, want sandbox", rec.Header().Get("Content-Security-Policy"))
	}

	// 2. 已安装且已启用的第三方资产。
	req = httptest.NewRequest(http.MethodGet, "/extensions-assets/third.demo/frontend/entry.js", nil)
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("third-party asset status = %d, want 200", rec.Code)
	}
	if ct := rec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "text/javascript") {
		t.Fatalf("Content-Type = %q, want text/javascript", ct)
	}
	if rec.Header().Get("X-Content-Type-Options") != "nosniff" || rec.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("unexpected security headers: %v", rec.Header())
	}

	// 2b. 禁用后的第三方扩展拒绝服务 .js。
	if err := svc.SetEnabled("third.demo", false); err != nil {
		t.Fatalf("SetEnabled(false) failed: %v", err)
	}
	req = httptest.NewRequest(http.MethodGet, "/extensions-assets/third.demo/frontend/entry.js", nil)
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("disabled third-party js asset status = %d, want 404", rec.Code)
	}
	if err := svc.SetEnabled("third.demo", true); err != nil {
		t.Fatalf("SetEnabled(true) failed: %v", err)
	}

	// 3. 路径穿越 / 非 JS 后缀 / symlink 逃逸 / POST 方法。
	cases := []struct {
		method string
		target string
		want   int
	}{
		{http.MethodPost, "/extensions-assets/third.demo/frontend/entry.js", http.StatusMethodNotAllowed},
		{http.MethodGet, "/extensions-assets/third.demo/../secret.js", http.StatusForbidden},
		{http.MethodGet, "/extensions-assets/third.demo/manifest.json", http.StatusForbidden},
		{http.MethodGet, "/extensions-assets/third.demo/frontend/escape.js", http.StatusForbidden},
		{http.MethodGet, "/extensions-assets/unknown.ext/entry.js", http.StatusNotFound},
	}
	for _, tc := range cases {
		r := httptest.NewRequest(tc.method, tc.target, nil)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		if w.Code != tc.want {
			t.Errorf("%s %s: status = %d, want %d", tc.method, tc.target, w.Code, tc.want)
		}
	}

	// 4. 非扩展资产路由透传给 next。
	req = httptest.NewRequest(http.MethodGet, "/index.html", nil)
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if !fallbackCalled || rec.Code != http.StatusOK {
		t.Fatal("expected non-extension route to fall through to next handler")
	}
}

func TestAssetMiddlewareETagAndCachePolicy(t *testing.T) {
	userDir := t.TempDir()
	thirdDir := filepath.Join(userDir, "third.cache")
	if err := os.MkdirAll(thirdDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(thirdDir, "manifest.json"), []byte(`{
		"schemaVersion": 1,
		"id": "third.cache",
		"version": "0.1.0",
		"locales": {
			"en": {
				"name": "Third Cache",
				"description": "Cache test"
			}
		},
		"connectivity": "offline",
		"frontend": { "preview": { "entry": "./entry.js", "fileExtensions": [".txt"] } }
	}`), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(thirdDir, "state.json"), []byte(`{"enabled":true}`), 0o600); err != nil {
		t.Fatal(err)
	}
	svgPath := filepath.Join(thirdDir, "logo.svg")
	if err := os.WriteFile(svgPath, []byte(`<svg xmlns="http://www.w3.org/2000/svg"><circle r="1"/></svg>`), 0o644); err != nil {
		t.Fatal(err)
	}
	jsPath := filepath.Join(thirdDir, "entry.js")
	if err := os.WriteFile(jsPath, []byte("export const v = 1;\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	svc := NewService(ServiceOptions{
		BuiltinManifestFS: sampleBuiltinFS(),
		UserDir:           userDir,
	})
	handler := NewAssetMiddleware(svc, nil, userDir)(http.NotFoundHandler())

	// 静态 SVG 首次请求返回 200、ETag、no-cache、nosniff 与 sandbox CSP。
	req := httptest.NewRequest(http.MethodGet, "/extensions-assets/third.cache/logo.svg", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("svg first GET = %d, want 200", rec.Code)
	}
	etag := rec.Header().Get("ETag")
	if etag == "" {
		t.Fatal("expected ETag on static SVG asset")
	}
	if rec.Header().Get("Cache-Control") != "no-cache" {
		t.Fatalf("svg Cache-Control = %q, want no-cache", rec.Header().Get("Cache-Control"))
	}
	if rec.Header().Get("X-Content-Type-Options") != "nosniff" || rec.Header().Get("Content-Security-Policy") != "sandbox" {
		t.Fatalf("unexpected svg headers: %v", rec.Header())
	}

	// 携带匹配 If-None-Match 返回 304 且仍保留 nosniff 与 sandbox CSP。
	req = httptest.NewRequest(http.MethodGet, "/extensions-assets/third.cache/logo.svg", nil)
	req.Header.Set("If-None-Match", etag)
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusNotModified {
		t.Fatalf("svg conditional GET = %d, want 304", rec.Code)
	}
	if rec.Header().Get("X-Content-Type-Options") != "nosniff" || rec.Header().Get("Content-Security-Policy") != "sandbox" {
		t.Fatalf("304 response missing security headers: %v", rec.Header())
	}
	if rec.Body.Len() != 0 {
		t.Fatalf("304 response should have empty body, got %d bytes", rec.Body.Len())
	}

	// 修改 SVG 内容与 mtime 后，携带旧 If-None-Match 必须失效缓存并返回 200 及新 ETag。
	updatedSVG := "<svg xmlns=\"http://www.w3.org/2000/svg\"><circle r=\"4\"/></svg>"
	if err := os.WriteFile(svgPath, []byte(updatedSVG), 0o644); err != nil {
		t.Fatal(err)
	}
	nextMod := time.Now().Add(2 * time.Second)
	if err := os.Chtimes(svgPath, nextMod, nextMod); err != nil {
		t.Fatal(err)
	}
	req = httptest.NewRequest(http.MethodGet, "/extensions-assets/third.cache/logo.svg", nil)
	req.Header.Set("If-None-Match", etag)
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("svg GET after rewrite = %d, want 200", rec.Code)
	}
	newETag := rec.Header().Get("ETag")
	if newETag == "" || newETag == etag {
		t.Fatalf("expected updated ETag after rewrite, old=%q new=%q", etag, newETag)
	}
	if rec.Body.String() != updatedSVG {
		t.Fatalf("expected updated svg body %q, got %q", updatedSVG, rec.Body.String())
	}

	// .js 严禁缓存并强制 no-store，修改后立即返回新内容。
	req = httptest.NewRequest(http.MethodGet, "/extensions-assets/third.cache/entry.js", nil)
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || rec.Header().Get("Cache-Control") != "no-store" || rec.Header().Get("ETag") != "" {
		t.Fatalf("js response headers unexpected: code=%d headers=%v", rec.Code, rec.Header())
	}
	if err := os.WriteFile(jsPath, []byte("export const v = 2;\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	req = httptest.NewRequest(http.MethodGet, "/extensions-assets/third.cache/entry.js", nil)
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if !strings.Contains(rec.Body.String(), "v = 2") {
		t.Fatalf("expected updated js content without caching, got %q", rec.Body.String())
	}

	// 4xx 错误响应也必须带 nosniff（ADR-0020）。
	req = httptest.NewRequest(http.MethodGet, "/extensions-assets/third.cache/missing.svg", nil)
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusNotFound || rec.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("404 response missing nosniff: code=%d headers=%v", rec.Code, rec.Header())
	}
}

func TestManifestSummaryAndLocalesValidationAndFallback(t *testing.T) {
	builtinFS := fstest.MapFS{
		"text-editor/manifest.json": &fstest.MapFile{
			Data: []byte(`{
				"schemaVersion": 1,
				"id": "builtin.text-editor",
				"version": "0.2.0",
				"locales": {
					"zh-CN": {
						"name": "纯文本编辑",
						"summary": "在预览中直接编辑纯文本，支持自动保存",
						"description": "在预览中直接编辑纯文本文件。"
					},
					"en": {
						"name": "Text Editor",
						"summary": "Edit plain text inline",
						"description": "Edit plain text files directly in preview."
					}
				},
				"logo": "./logo.svg",
				"connectivity": "offline",
				"frontend": {
					"preview": { "entry": "./preview.js", "fileExtensions": [".txt"] }
				}
			}`),
		},
	}

	userDir := t.TempDir()
	extDir := filepath.Join(userDir, "builtin.text-editor")
	if err := os.MkdirAll(extDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(extDir, "manifest.json"), []byte(`{
		"schemaVersion": 1,
		"id": "builtin.text-editor",
		"version": "0.1.9",
		"locales": {
			"zh-CN": {
				"name": "纯文本编辑",
				"description": "旧版本描述"
			}
		},
		"connectivity": "offline",
		"frontend": {
			"preview": { "entry": "./preview.js", "fileExtensions": [".txt"] }
		}
	}`), 0o644); err != nil {
		t.Fatal(err)
	}

	svc := NewService(ServiceOptions{
		BuiltinManifestFS: builtinFS,
		UserDir:           userDir,
	})
	list := svc.List()
	if len(list) != 1 {
		t.Fatalf("expected 1 extension, got %d", len(list))
	}
	got := list[0].Manifest
	if got.Logo != "./logo.svg" {
		t.Fatalf("expected fallback logo from builtin catalog, got %q", got.Logo)
	}
	if got.Locales["zh-CN"].Name != "纯文本编辑" {
		t.Fatalf("unexpected zh-CN locale: %+v", got.Locales)
	}

	// 验证 cloneExtensionState 深拷贝 locales 与 frontend.preview.fileExtensions
	got.Locales["zh-CN"] = ManifestLocale{Name: "Mutated", Description: "Mutated"}
	got.Frontend.Preview.FileExtensions[0] = ".mutated"
	listAgain := svc.List()
	if listAgain[0].Manifest.Locales["zh-CN"].Name != "纯文本编辑" {
		t.Fatalf("expected cloned locales to isolate internal state, got %+v", listAgain[0].Manifest.Locales)
	}
	if listAgain[0].Manifest.Frontend.Preview.FileExtensions[0] != ".txt" {
		t.Fatalf("expected cloned fileExtensions to isolate internal state, got %+v", listAgain[0].Manifest.Frontend.Preview.FileExtensions)
	}

	// 验证非法 locale key 被拒绝
	invalid := Manifest{
		SchemaVersion: 1,
		ID:            "third.bad-locale",
		Version:       "0.1.0",
		Connectivity:  ConnectivityOffline,
		Locales: map[string]ManifestLocale{
			"zh CN": {Name: "bad key", Description: "desc"},
		},
		Frontend: &FrontendSlots{
			Preview: &PreviewSlotConfig{Entry: "./preview.js", FileExtensions: []string{".txt"}},
		},
	}
	if err := validateManifest(invalid, ""); err == nil {
		t.Fatal("expected validateManifest to reject locale key containing whitespace")
	}
}

func TestParseAndValidateManifestV1SecurityCases(t *testing.T) {
	t.Parallel()

	cases := []struct {
		name    string
		raw     string
		wantErr bool
	}{
		{
			name: "valid preview and settings",
			raw: `{
				"schemaVersion": 1,
				"id": "third.valid",
				"version": "1.0.0",
				"locales": { "en": { "name": "Valid", "description": "Valid ext" } },
				"logo": "https://example.com/logo.png",
				"connectivity": "offline",
				"frontend": {
					"preview": { "entry": "./preview.js", "fileExtensions": [".md", ".txt"] },
					"settings": { "entry": "./settings.mjs", "section": "library" }
				}
			}`,
			wantErr: false,
		},
		{
			name: "valid backend only",
			raw: `{
				"schemaVersion": 1,
				"id": "third.backend",
				"version": "1.0.0",
				"locales": { "en": { "name": "Backend", "description": "Backend ext" } },
				"connectivity": "offline",
				"backend": { "entry": "my-worker_1.0" }
			}`,
			wantErr: false,
		},
		{
			name: "reject legacy top-level name",
			raw: `{
				"schemaVersion": 1,
				"id": "third.legacy",
				"name": "Old Name",
				"version": "1.0.0",
				"locales": { "en": { "name": "Name", "description": "Desc" } },
				"connectivity": "offline",
				"frontend": { "preview": { "entry": "./preview.js", "fileExtensions": [".txt"] } }
			}`,
			wantErr: true,
		},
		{
			name: "reject unknown field",
			raw: `{
				"schemaVersion": 1,
				"id": "third.unknown",
				"version": "1.0.0",
				"extraField": true,
				"locales": { "en": { "name": "Name", "description": "Desc" } },
				"connectivity": "offline",
				"frontend": { "preview": { "entry": "./preview.js", "fileExtensions": [".txt"] } }
			}`,
			wantErr: true,
		},
		{
			name: "reject trailing JSON token",
			raw: `{
				"schemaVersion": 1,
				"id": "third.trailing",
				"version": "1.0.0",
				"locales": { "en": { "name": "Name", "description": "Desc" } },
				"connectivity": "offline",
				"frontend": { "preview": { "entry": "./preview.js", "fileExtensions": [".txt"] } }
			}{"extra":1}`,
			wantErr: true,
		},
		{
			name: "reject empty frontend object",
			raw: `{
				"schemaVersion": 1,
				"id": "third.empty-fe",
				"version": "1.0.0",
				"locales": { "en": { "name": "Name", "description": "Desc" } },
				"connectivity": "offline",
				"frontend": {}
			}`,
			wantErr: true,
		},
		{
			name: "reject builtin pseudo entry",
			raw: `{
				"schemaVersion": 1,
				"id": "builtin.fake",
				"version": "1.0.0",
				"locales": { "en": { "name": "Name", "description": "Desc" } },
				"connectivity": "offline",
				"frontend": { "preview": { "entry": "builtin:preview", "fileExtensions": [".txt"] } }
			}`,
			wantErr: true,
		},
		{
			name: "reject http logo URL",
			raw: `{
				"schemaVersion": 1,
				"id": "third.http-logo",
				"version": "1.0.0",
				"logo": "http://example.com/logo.png",
				"locales": { "en": { "name": "Name", "description": "Desc" } },
				"connectivity": "offline",
				"frontend": { "preview": { "entry": "./preview.js", "fileExtensions": [".txt"] } }
			}`,
			wantErr: true,
		},
		{
			name: "reject disallowed data logo MIME",
			raw: `{
				"schemaVersion": 1,
				"id": "third.bad-mime",
				"version": "1.0.0",
				"logo": "data:text/html,hello",
				"locales": { "en": { "name": "Name", "description": "Desc" } },
				"connectivity": "offline",
				"frontend": { "preview": { "entry": "./preview.js", "fileExtensions": [".txt"] } }
			}`,
			wantErr: true,
		},
		{
			name: "reject oversized data logo URL",
			raw: `{
				"schemaVersion": 1,
				"id": "third.big-logo",
				"version": "1.0.0",
				"logo": "data:image/png;base64,` + strings.Repeat("A", maxLogoDataURLBytes) + `",
				"locales": { "en": { "name": "Name", "description": "Desc" } },
				"connectivity": "offline",
				"frontend": { "preview": { "entry": "./preview.js", "fileExtensions": [".txt"] } }
			}`,
			wantErr: true,
		},
		{
			name: "reject invalid settings section",
			raw: `{
				"schemaVersion": 1,
				"id": "third.bad-section",
				"version": "1.0.0",
				"locales": { "en": { "name": "Name", "description": "Desc" } },
				"connectivity": "offline",
				"frontend": { "settings": { "entry": "./settings.js", "section": "general" } }
			}`,
			wantErr: true,
		},
		{
			name: "reject invalid fileExtension uppercase",
			raw: `{
				"schemaVersion": 1,
				"id": "third.bad-ext",
				"version": "1.0.0",
				"locales": { "en": { "name": "Name", "description": "Desc" } },
				"connectivity": "offline",
				"frontend": { "preview": { "entry": "./preview.js", "fileExtensions": [".MD"] } }
			}`,
			wantErr: true,
		},
		{
			name: "reject backend entry with path separator",
			raw: `{
				"schemaVersion": 1,
				"id": "third.bad-backend",
				"version": "1.0.0",
				"locales": { "en": { "name": "Name", "description": "Desc" } },
				"connectivity": "offline",
				"backend": { "entry": "../bin/worker" }
			}`,
			wantErr: true,
		},
	}

	for _, tc := range cases {
		tc := tc
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			_, err := parseAndValidateManifest([]byte(tc.raw), "")
			if (err != nil) != tc.wantErr {
				t.Fatalf("parseAndValidateManifest error = %v, wantErr %v", err, tc.wantErr)
			}
		})
	}
}
