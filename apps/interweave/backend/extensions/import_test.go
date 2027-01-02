package extensions

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

type zipEntrySpec struct {
	name    string
	content []byte
	mode    os.FileMode
}

func buildTestZip(t *testing.T, entries []zipEntrySpec) string {
	t.Helper()
	zipPath := filepath.Join(t.TempDir(), "ext.zip")
	f, err := os.Create(zipPath)
	if err != nil {
		t.Fatalf("create test zip: %v", err)
	}
	zw := zip.NewWriter(f)
	for _, entry := range entries {
		hdr := &zip.FileHeader{
			Name:   entry.name,
			Method: zip.Deflate,
		}
		if entry.mode != 0 {
			hdr.SetMode(entry.mode)
		} else {
			hdr.SetMode(0o644)
		}
		w, err := zw.CreateHeader(hdr)
		if err != nil {
			t.Fatalf("create zip header %s: %v", entry.name, err)
		}
		if len(entry.content) > 0 {
			if _, err := w.Write(entry.content); err != nil {
				t.Fatalf("write zip entry %s: %v", entry.name, err)
			}
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatalf("close zip writer: %v", err)
	}
	if err := f.Close(); err != nil {
		t.Fatalf("close zip file: %v", err)
	}
	return zipPath
}

func validManifestJSON(id, name, version, entry, logo string) []byte {
	m := map[string]any{
		"schemaVersion": 1,
		"id":            id,
		"version":       version,
		"locales": map[string]any{
			"en": map[string]any{
				"name":        name,
				"description": "Test third-party extension",
			},
		},
		"connectivity": "offline",
		"frontend": map[string]any{
			"preview": map[string]any{
				"entry":          entry,
				"fileExtensions": []string{".foo"},
			},
		},
	}
	if logo != "" {
		m["logo"] = logo
	}
	raw, _ := json.Marshal(m)
	return raw
}

func TestImportPackage_RootAndWrappedLayout_DefaultEnabledAndServeable(t *testing.T) {
	// 故意使用尚未创建的子目录验证首次导入自动 MkdirAll。
	userDir := filepath.Join(t.TempDir(), "nested", "extensions")
	var events []ExtensionEvent
	svc := NewService(ServiceOptions{
		BuiltinManifestFS: sampleBuiltinFS(),
		UserDir:           userDir,
		EventEmitter: func(name string, data any) {
			if name == EventName {
				if ev, ok := data.(ExtensionEvent); ok {
					events = append(events, ev)
				}
			}
		},
	})

	// 1. 根目录布局导入
	rootZip := buildTestZip(t, []zipEntrySpec{
		{name: "manifest.json", content: validManifestJSON("community.alpha", "Alpha Ext", "1.0.0", "./preview.js", "./logo.svg")},
		{name: "preview.js", content: []byte("export default () => {}\n")},
		{name: "logo.svg", content: []byte("<svg></svg>")},
	})

	res, err := svc.ImportPackage(rootZip, false, "")
	if err != nil {
		t.Fatalf("ImportPackage root layout failed: %v", err)
	}
	if res.Status != ImportStatusImported || res.Extension == nil || res.Overwritten {
		t.Fatalf("unexpected import result: %+v", res)
	}
	if res.Extension.Source != SourceThirdParty || !res.Extension.Enabled || res.Extension.Manifest.ID != "community.alpha" {
		t.Fatalf("unexpected imported extension state: %+v", res.Extension)
	}
	if !readEnabledState(userDir, "community.alpha") {
		t.Fatalf("expected persisted state.json enabled=true")
	}
	if len(events) != 1 || events[0].Action != "imported" {
		t.Fatalf("expected imported event, got %+v", events)
	}

	// 验证静态资产中间件可立即读取新导入扩展的 JS 与 Logo
	mw := NewAssetMiddleware(svc, nil, userDir)(http.NotFoundHandler())
	req := httptest.NewRequest(http.MethodGet, "/extensions-assets/community.alpha/preview.js", nil)
	rec := httptest.NewRecorder()
	mw.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "export default") {
		t.Fatalf("asset middleware status=%d body=%q", rec.Code, rec.Body.String())
	}

	// 2. 单层包装目录 + __MACOSX + .DS_Store + 恶意自带 state.json(enabled:false)
	wrappedZip := buildTestZip(t, []zipEntrySpec{
		{name: "__MACOSX/beta-pkg/._manifest.json", content: []byte("junk")},
		{name: "beta-pkg/.DS_Store", content: []byte("junk")},
		{name: "beta-pkg/manifest.json", content: validManifestJSON("community.beta", "Beta Ext", "0.5.0", "./dist/index.mjs", "")},
		{name: "beta-pkg/dist/index.mjs", content: []byte("export const mount = () => {}\n")},
		{name: "beta-pkg/state.json", content: []byte(`{"enabled":false}`)},
	})

	res2, err := svc.ImportPackage(wrappedZip, false, "")
	if err != nil {
		t.Fatalf("ImportPackage wrapped layout failed: %v", err)
	}
	if res2.Status != ImportStatusImported || res2.Extension == nil || !res2.Extension.Enabled {
		t.Fatalf("expected wrapped extension enabled=true, got %+v", res2)
	}
	if !readEnabledState(userDir, "community.beta") {
		t.Fatalf("expected packaged state.json to be ignored and forced enabled=true")
	}
}

func TestImportPackage_ConflictOverwriteAndTargetMismatch(t *testing.T) {
	userDir := t.TempDir()
	svc := NewService(ServiceOptions{
		BuiltinManifestFS: sampleBuiltinFS(),
		UserDir:           userDir,
	})

	zipV1 := buildTestZip(t, []zipEntrySpec{
		{name: "manifest.json", content: validManifestJSON("community.dup", "Dup V1", "1.0.0", "./preview.js", "")},
		{name: "preview.js", content: []byte("export const v = 1\n")},
	})
	if _, err := svc.ImportPackage(zipV1, false, ""); err != nil {
		t.Fatalf("initial import failed: %v", err)
	}

	// 手动禁用旧扩展，验证覆盖确认后会恢复为默认启用
	if err := svc.SetEnabled("community.dup", false); err != nil {
		t.Fatalf("SetEnabled(false) failed: %v", err)
	}

	zipV2 := buildTestZip(t, []zipEntrySpec{
		{name: "manifest.json", content: validManifestJSON("community.dup", "Dup V2", "2.0.0", "./preview.js", "")},
		{name: "preview.js", content: []byte("export const v = 2\n")},
	})

	// overwrite=false 返回 conflict 且不改动磁盘文件
	conflictRes, err := svc.ImportPackage(zipV2, false, "")
	if err != nil {
		t.Fatalf("conflict check returned unexpected error: %v", err)
	}
	if conflictRes.Status != ImportStatusConflict || conflictRes.Existing == nil || conflictRes.Incoming == nil {
		t.Fatalf("expected conflict result, got %+v", conflictRes)
	}
	if conflictRes.Existing.Manifest.Version != "1.0.0" || conflictRes.Incoming.Version != "2.0.0" {
		t.Fatalf("unexpected conflict versions: existing=%+v incoming=%+v", conflictRes.Existing, conflictRes.Incoming)
	}
	oldJS, err := os.ReadFile(filepath.Join(userDir, "community.dup", "preview.js"))
	if err != nil || !strings.Contains(string(oldJS), "v = 1") {
		t.Fatalf("expected v1 file untouched on conflict, got %q err=%v", string(oldJS), err)
	}

	// expectedID 不匹配时拒绝覆盖（防 TOCTOU）
	if _, err := svc.ImportPackage(zipV2, true, "community.other"); !errors.Is(err, ErrImportTargetMismatch) {
		t.Fatalf("expected ErrImportTargetMismatch, got %v", err)
	}

	// overwrite=true + expectedID 匹配：成功覆盖并保持启用
	overwriteRes, err := svc.ImportPackage(zipV2, true, "community.dup")
	if err != nil {
		t.Fatalf("overwrite import failed: %v", err)
	}
	if overwriteRes.Status != ImportStatusImported || !overwriteRes.Overwritten || overwriteRes.Extension == nil || !overwriteRes.Extension.Enabled {
		t.Fatalf("unexpected overwrite result: %+v", overwriteRes)
	}
	newJS, err := os.ReadFile(filepath.Join(userDir, "community.dup", "preview.js"))
	if err != nil || !strings.Contains(string(newJS), "v = 2") {
		t.Fatalf("expected v2 file after overwrite, got %q err=%v", string(newJS), err)
	}
}

func TestImportPackage_SelfHealsCorruptTargetDirAndCleanupTemps(t *testing.T) {
	userDir := t.TempDir()
	// 残留损坏的同名目录（未进入 states）及 .import-* / .backup-* 临时目录
	corruptDir := filepath.Join(userDir, "community.heal")
	if err := os.MkdirAll(corruptDir, 0o750); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(corruptDir, "manifest.json"), []byte("{broken"), 0o600); err != nil {
		t.Fatal(err)
	}
	staleImport := filepath.Join(userDir, ".import-stale")
	staleBackup := filepath.Join(userDir, ".backup-stale")
	_ = os.MkdirAll(staleImport, 0o750)
	_ = os.MkdirAll(staleBackup, 0o750)

	svc := NewService(ServiceOptions{
		BuiltinManifestFS: sampleBuiltinFS(),
		UserDir:           userDir,
	})
	if _, err := os.Stat(staleImport); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("expected stale .import-* dir removed on startup")
	}
	if _, err := os.Stat(staleBackup); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("expected stale .backup-* dir removed on startup")
	}

	zipPath := buildTestZip(t, []zipEntrySpec{
		{name: "manifest.json", content: validManifestJSON("community.heal", "Healed Ext", "1.0.0", "./preview.js", "")},
		{name: "preview.js", content: []byte("export default () => {}\n")},
	})
	res, err := svc.ImportPackage(zipPath, false, "")
	if err != nil {
		t.Fatalf("expected self-heal import to succeed, got %v", err)
	}
	if res.Status != ImportStatusImported || res.Extension == nil || !res.Extension.Enabled {
		t.Fatalf("unexpected self-heal result: %+v", res)
	}
}

func TestImportPackage_RejectsBuiltinCollisionAndSecurityViolations(t *testing.T) {
	userDir := t.TempDir()
	svc := NewService(ServiceOptions{
		BuiltinManifestFS: sampleBuiltinFS(),
		UserDir:           userDir,
	})

	// 1. 与内置扩展 ID 冲突（overwrite=false 与 overwrite=true 均硬拦截）
	builtinCollisionZip := buildTestZip(t, []zipEntrySpec{
		{name: "manifest.json", content: validManifestJSON("builtin.text-editor", "Fake Builtin", "9.9.9", "./preview.js", "")},
		{name: "preview.js", content: []byte("export default () => {}\n")},
	})
	if _, err := svc.ImportPackage(builtinCollisionZip, false, ""); !errors.Is(err, ErrBuiltinExtensionConflict) {
		t.Fatalf("expected ErrBuiltinExtensionConflict (overwrite=false), got %v", err)
	}
	if _, err := svc.ImportPackage(builtinCollisionZip, true, "builtin.text-editor"); !errors.Is(err, ErrBuiltinExtensionConflict) {
		t.Fatalf("expected ErrBuiltinExtensionConflict (overwrite=true), got %v", err)
	}

	// 2. 非法 zip 文件
	notZip := filepath.Join(t.TempDir(), "bad.zip")
	_ = os.WriteFile(notZip, []byte("not a zip"), 0o600)
	if _, err := svc.ImportPackage(notZip, false, ""); !errors.Is(err, ErrInvalidZipPackage) {
		t.Fatalf("expected ErrInvalidZipPackage, got %v", err)
	}

	// 3. Zip Slip 路径穿越
	slipZip := buildTestZip(t, []zipEntrySpec{
		{name: "../evil.js", content: []byte("evil")},
		{name: "manifest.json", content: validManifestJSON("community.slip", "Slip", "1.0.0", "./preview.js", "")},
		{name: "preview.js", content: []byte("ok")},
	})
	if _, err := svc.ImportPackage(slipZip, false, ""); !errors.Is(err, ErrPathTraversal) {
		t.Fatalf("expected ErrPathTraversal, got %v", err)
	}

	// 4. 符号链接条目
	symlinkZip := buildTestZip(t, []zipEntrySpec{
		{name: "manifest.json", content: validManifestJSON("community.sym", "Sym", "1.0.0", "./preview.js", "")},
		{name: "preview.js", content: []byte("/etc/passwd"), mode: os.ModeSymlink | 0o777},
	})
	if _, err := svc.ImportPackage(symlinkZip, false, ""); !errors.Is(err, ErrDisallowedEntry) {
		t.Fatalf("expected ErrDisallowedEntry for symlink, got %v", err)
	}

	// 5. 第三方扩展使用 builtin: 入口前缀
	builtinEntryZip := buildTestZip(t, []zipEntrySpec{
		{name: "manifest.json", content: validManifestJSON("community.badentry", "Bad", "1.0.0", "builtin:preview", "")},
	})
	if _, err := svc.ImportPackage(builtinEntryZip, false, ""); !errors.Is(err, ErrDisallowedEntry) {
		t.Fatalf("expected ErrDisallowedEntry for builtin: entry, got %v", err)
	}

	// 6. 缺失声明的前端入口文件
	missingAssetZip := buildTestZip(t, []zipEntrySpec{
		{name: "manifest.json", content: validManifestJSON("community.missing", "Missing", "1.0.0", "./missing.js", "")},
	})
	if _, err := svc.ImportPackage(missingAssetZip, false, ""); !errors.Is(err, ErrMissingExtensionAsset) {
		t.Fatalf("expected ErrMissingExtensionAsset, got %v", err)
	}

	// 7. 大小写重复条目
	dupCaseZip := buildTestZip(t, []zipEntrySpec{
		{name: "manifest.json", content: validManifestJSON("community.dupcase", "DupCase", "1.0.0", "./preview.js", "")},
		{name: "preview.js", content: []byte("a")},
		{name: "Preview.js", content: []byte("b")},
	})
	if _, err := svc.ImportPackage(dupCaseZip, false, ""); !errors.Is(err, ErrInvalidZipPackage) {
		t.Fatalf("expected ErrInvalidZipPackage for case-insensitive duplicate, got %v", err)
	}

	// 8. 单文件解压超限（验证 limit+1 不静默截断，直接返回 ErrPackageTooLarge）
	oversized := bytes.Repeat([]byte("a"), int(maxExtractedSingleFileBytes)+1)
	bombZip := buildTestZip(t, []zipEntrySpec{
		{name: "manifest.json", content: validManifestJSON("community.bomb", "Bomb", "1.0.0", "./preview.js", "")},
		{name: "preview.js", content: oversized},
	})
	if _, err := svc.ImportPackage(bombZip, false, ""); !errors.Is(err, ErrPackageTooLarge) {
		t.Fatalf("expected ErrPackageTooLarge for oversized entry, got %v", err)
	}

	// 9. 超长扩展 ID (> 128 字符)
	longID := strings.Repeat("a", maxExtensionIDLen+1)
	longIDZip := buildTestZip(t, []zipEntrySpec{
		{name: "manifest.json", content: validManifestJSON(longID, "LongID", "1.0.0", "./preview.js", "")},
		{name: "preview.js", content: []byte("ok")},
	})
	if _, err := svc.ImportPackage(longIDZip, false, ""); !errors.Is(err, ErrInvalidManifest) {
		t.Fatalf("expected ErrInvalidManifest for long id, got %v", err)
	}
}

func TestImportPackage_RejectsNonJSFrontendEntryAndAmbiguousLayout(t *testing.T) {
	t.Parallel()

	t.Run("non-js frontend entry", func(t *testing.T) {
		t.Parallel()
		svc := NewService(ServiceOptions{UserDir: t.TempDir()})
		zipPath := buildTestZip(t, []zipEntrySpec{
			{
				name: "manifest.json",
				content: []byte(`{
					"schemaVersion": 1,
					"id": "third.bad-entry",
					"version": "1.0.0",
					"locales": {
						"en": {
							"name": "Bad Entry",
							"description": "invalid entry"
						}
					},
					"connectivity": "offline",
					"frontend": { "preview": { "entry": "./logo.svg", "fileExtensions": [".txt"] } }
				}`),
			},
			{name: "logo.svg", content: []byte("<svg/>")},
		})
		if _, err := svc.ImportPackage(zipPath, false, ""); !errors.Is(err, ErrDisallowedEntry) {
			t.Fatalf("expected ErrDisallowedEntry for non-js frontend entry, got %v", err)
		}
	})

	t.Run("ambiguous multiple top-level directories", func(t *testing.T) {
		t.Parallel()
		svc := NewService(ServiceOptions{UserDir: t.TempDir()})
		zipPath := buildTestZip(t, []zipEntrySpec{
			{name: "dirA/manifest.json", content: validManifestJSON("third.multi", "Multi", "1.0.0", "./preview.js", "")},
			{name: "dirA/preview.js", content: []byte("export function mount() {}")},
			{name: "dirB/extra.txt", content: []byte("extra")},
		})
		if _, err := svc.ImportPackage(zipPath, false, ""); !errors.Is(err, ErrInvalidManifest) {
			t.Fatalf("expected ErrInvalidManifest for multi top-level dirs, got %v", err)
		}
	})
}

func TestImportPackage_BackendBinaryValidationAndExecutableMode(t *testing.T) {
	t.Parallel()

	manifest := []byte(`{
		"schemaVersion": 1,
		"id": "community.worker",
		"version": "1.0.0",
		"locales": {
			"en": {
				"name": "Worker Ext",
				"description": "Extension with backend binary"
			}
		},
		"connectivity": "offline",
		"backend": { "entry": "my-worker" }
	}`)

	t.Run("rejects missing platform backend binary", func(t *testing.T) {
		t.Parallel()
		svc := NewService(ServiceOptions{
			UserDir: t.TempDir(),
			GOOS:    "linux",
			GOARCH:  "amd64",
		})
		zipPath := buildTestZip(t, []zipEntrySpec{
			{name: "manifest.json", content: manifest},
			{name: "bin/darwin-arm64/my-worker", content: []byte("binary"), mode: 0o755},
		})
		if _, err := svc.ImportPackage(zipPath, false, ""); !errors.Is(err, ErrMissingExtensionAsset) {
			t.Fatalf("expected ErrMissingExtensionAsset for wrong platform binary, got %v", err)
		}
	})

	t.Run("chmods only declared platform binary to 0700 on non-Windows", func(t *testing.T) {
		t.Parallel()
		if runtime.GOOS == "windows" {
			t.Skip("POSIX executable bit check skipped on Windows")
		}
		userDir := t.TempDir()
		goos := runtime.GOOS
		goarch := runtime.GOARCH
		declaredRel := backendBinaryRelPath(goos, goarch, "my-worker")
		otherRel := "bin/" + goos + "-" + goarch + "/extra-helper"
		svc := NewService(ServiceOptions{
			UserDir: userDir,
			GOOS:    goos,
			GOARCH:  goarch,
		})
		zipPath := buildTestZip(t, []zipEntrySpec{
			{name: "manifest.json", content: manifest},
			{name: declaredRel, content: []byte("#!/bin/sh\necho ok\n"), mode: 0o644},
			{name: otherRel, content: []byte("not-declared"), mode: 0o755},
		})
		res, err := svc.ImportPackage(zipPath, false, "")
		if err != nil {
			t.Fatalf("ImportPackage with backend binary failed: %v", err)
		}
		if res.Status != ImportStatusImported {
			t.Fatalf("unexpected import status: %+v", res)
		}

		declaredInfo, err := os.Stat(filepath.Join(userDir, "community.worker", filepath.FromSlash(declaredRel)))
		if err != nil {
			t.Fatalf("stat declared binary: %v", err)
		}
		if perm := declaredInfo.Mode().Perm(); perm != 0o700 {
			t.Fatalf("declared binary perm = %o, want 0700", perm)
		}

		otherInfo, err := os.Stat(filepath.Join(userDir, "community.worker", filepath.FromSlash(otherRel)))
		if err != nil {
			t.Fatalf("stat other file: %v", err)
		}
		if perm := otherInfo.Mode().Perm(); perm != 0o600 {
			t.Fatalf("non-declared file perm = %o, want 0600", perm)
		}
	})
}
