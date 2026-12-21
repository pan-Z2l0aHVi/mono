package wallpaper

// cspell:ignore xfconf busctl qdbus gsettings

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"hash/crc32"
	"image"
	"image/jpeg"
	"image/png"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

type fakeCommandRunner struct {
	runFn    func(ctx context.Context, name string, args ...string) error
	outputFn func(ctx context.Context, name string, args ...string) ([]byte, error)
	ran      [][]string
}

func (f *fakeCommandRunner) Run(ctx context.Context, name string, args ...string) error {
	f.ran = append(f.ran, append([]string{name}, args...))
	if f.runFn != nil {
		return f.runFn(ctx, name, args...)
	}
	return nil
}

func (f *fakeCommandRunner) Output(ctx context.Context, name string, args ...string) ([]byte, error) {
	if f.outputFn != nil {
		return f.outputFn(ctx, name, args...)
	}
	return nil, errors.New("not configured")
}

func TestWallpaperPlanFor(t *testing.T) {
	t.Run("GNOME：picture-uri 必需，dark 尽力而为", func(t *testing.T) {
		plan := wallpaperPlanFor("GNOME", "file:///tmp/w.png")
		if len(plan) != 2 {
			t.Fatalf("expected 2 steps, got %v", plan)
		}
		if plan[0].kind != wallpaperStepRequired || plan[0].commands[0][3] != "picture-uri" {
			t.Fatalf("unexpected first step: %+v", plan[0])
		}
		if plan[1].kind != wallpaperStepOptional || plan[1].commands[0][3] != "picture-uri-dark" {
			t.Fatalf("unexpected optional step: %+v", plan[1])
		}
	})

	t.Run("KDE 是备选步，脚本只引用一次 URI 并安全转义单引号与特殊字符", func(t *testing.T) {
		uri := "file:///home/user/O'Brien \"quote\" \\pic.png"
		plan := wallpaperPlanFor("KDE", uri)
		if plan[0].kind != wallpaperStepAlternative || len(plan[0].commands) != 2 {
			t.Fatalf("expected one alternative step with two commands: %+v", plan[0])
		}
		script := plan[0].commands[0][len(plan[0].commands[0])-1]
		if strings.Count(script, "file://") != 1 {
			t.Fatalf("script should reference the URI exactly once: %s", script)
		}
		if !strings.Contains(script, "for (var i = 0;") {
			t.Fatalf("script loop variable must not shadow: %s", script)
		}
		if !strings.Contains(script, `d.writeConfig('Image', "file:///home/user/O'Brien \"quote\" \\pic.png")`) {
			t.Fatalf("expected double-quoted JSON string literal in KDE script: %s", script)
		}
		if strings.Contains(script, "d.writeConfig('Image', '") {
			t.Fatalf("must not wrap image URI in single quotes: %s", script)
		}
	})

	t.Run("别名归一：ubuntu 视作 GNOME，X-Cinnamon 归 CINNAMON", func(t *testing.T) {
		if plan := wallpaperPlanFor("ubuntu", "file:///tmp/w.png"); len(plan) == 0 || plan[0].commands[0][2] != "org.gnome.desktop.background" {
			t.Fatalf("ubuntu should map to GNOME plan, got %+v", plan)
		}
		if plan := wallpaperPlanFor("X-Cinnamon", "file:///tmp/w.png"); len(plan) == 0 || plan[0].commands[0][2] != "org.cinnamon.desktop.background" {
			t.Fatalf("X-Cinnamon should map to CINNAMON plan, got %+v", plan)
		}
	})

	t.Run("未知桌面无计划（调用方不得假成功）", func(t *testing.T) {
		if plan := wallpaperPlanFor("LXQT", "file:///tmp/w.png"); plan != nil {
			t.Fatalf("expected nil, got %v", plan)
		}
	})
}

func TestLinuxWallpaperApplier(t *testing.T) {
	t.Run("GNOME required 成功且 optional 失败仍视为成功", func(t *testing.T) {
		runner := &fakeCommandRunner{
			runFn: func(_ context.Context, name string, args ...string) error {
				if name == "gsettings" && len(args) >= 4 && args[3] == "picture-uri-dark" {
					return errors.New("no dark schema")
				}
				return nil
			},
		}
		applier := newLinuxWallpaperApplier(func(string) string { return "ubuntu:GNOME" }, runner)
		if err := applier.Apply(context.Background(), "/tmp/w.png"); err != nil {
			t.Fatalf("expected GNOME apply success, got %v", err)
		}
		if len(runner.ran) != 2 {
			t.Fatalf("expected 2 gsettings calls, got %v", runner.ran)
		}
	})

	t.Run("KDE busctl 失败时回落 qdbus", func(t *testing.T) {
		runner := &fakeCommandRunner{
			runFn: func(_ context.Context, name string, _ ...string) error {
				if name == "busctl" {
					return errors.New("busctl missing")
				}
				return nil
			},
		}
		applier := newLinuxWallpaperApplier(func(string) string { return "KDE" }, runner)
		if err := applier.Apply(context.Background(), "/tmp/O'Brien.png"); err != nil {
			t.Fatalf("expected KDE fallback to qdbus to succeed, got %v", err)
		}
		if len(runner.ran) != 2 || runner.ran[0][0] != "busctl" || runner.ran[1][0] != "qdbus" {
			t.Fatalf("unexpected KDE command sequence: %v", runner.ran)
		}
	})

	t.Run("XFCE 枚举多屏属性并逐条写入", func(t *testing.T) {
		runner := &fakeCommandRunner{
			outputFn: func(context.Context, string, ...string) ([]byte, error) {
				return []byte("" +
					"/backdrop/screen0/monitor0/workspace0/image-path: /old/a.png\n" +
					"/backdrop/screen0/monitorDP-1/workspace0/last-image: /old/b.png\n"), nil
			},
		}
		applier := newLinuxWallpaperApplier(func(string) string { return "XFCE" }, runner)
		if err := applier.Apply(context.Background(), "/tmp/new.png"); err != nil {
			t.Fatalf("expected XFCE apply success, got %v", err)
		}
		if len(runner.ran) != 2 {
			t.Fatalf("expected 2 xfconf-query writes, got %v", runner.ran)
		}
	})

	t.Run("无受支持桌面时返回错误", func(t *testing.T) {
		runner := &fakeCommandRunner{}
		applier := newLinuxWallpaperApplier(func(string) string { return "LXQT" }, runner)
		if err := applier.Apply(context.Background(), "/tmp/w.png"); err == nil || !strings.Contains(err.Error(), "unsupported desktop") {
			t.Fatalf("expected unsupported desktop error, got %v", err)
		}
	})
}

func TestXfceWallpaperProps(t *testing.T) {
	output := "" +
		"/backdrop/screen0/monitor0/workspace0/color-style: 0\n" +
		"/backdrop/screen0/monitorDP-1/workspace0/last-image:  /home/u/old.png\n" +
		"/backdrop/screen0/monitor0/workspace0/image-path: /home/u/a.jpg\n" +
		"/single-workspace-mode: false\n"
	props := xfceWallpaperProps(output)
	if len(props) != 2 {
		t.Fatalf("expected 2 props, got %v", props)
	}
	if props[0] != "/backdrop/screen0/monitorDP-1/workspace0/last-image" || props[1] != "/backdrop/screen0/monitor0/workspace0/image-path" {
		t.Fatalf("unexpected props: %v", props)
	}
	if command := xfceSetCommandFor(props[1], "/tmp/w.png"); strings.Join(command, " ") != "xfconf-query -c xfce4-desktop -p /backdrop/screen0/monitor0/workspace0/image-path -s /tmp/w.png" {
		t.Fatalf("unexpected set command: %v", command)
	}
}

func TestWallpaperCacheName(t *testing.T) {
	name := wallpaperCacheName("https://example.com/pic/Photo.PNG?v=2")
	if !strings.HasSuffix(name, ".png") {
		t.Fatalf("extension should be normalized to lowercase suffix, got %q", name)
	}
	if strings.Contains(name, "/") || strings.Contains(name, "?") {
		t.Fatalf("name must be a flat filename: %q", name)
	}
	other := wallpaperCacheName("https://example.com/pic/other.png")
	if other == name {
		t.Fatalf("different locations must map to different cache names")
	}
	if weird := wallpaperCacheName("https://example.com/pic/exit<br>.png"); !strings.HasSuffix(weird, ".png") {
		t.Fatalf("hostile extension must fall back to .png, got %q", weird)
	}
}

func TestSetWallpaperGuardsAndCaching(t *testing.T) {
	t.Run("空路径与缺失文件校验", func(t *testing.T) {
		service := New(withApplier(func(context.Context, string) error {
			t.Fatalf("applier must not be called on guard failure")
			return nil
		}))
		if err := service.SetWallpaper(context.Background(), "  ", true); err == nil {
			t.Fatalf("expected error for empty location")
		}
		if err := service.SetWallpaper(context.Background(), "/definitely/missing/file.png", false); err == nil || !strings.Contains(err.Error(), "unreadable") {
			t.Fatalf("expected unreadable error, got %v", err)
		}
	})

	t.Run("远程壁纸缺少下载器时报错", func(t *testing.T) {
		service := New(
			WithCacheDir(t.TempDir()),
			withApplier(func(context.Context, string) error {
				t.Fatalf("applier must not be called without fetcher")
				return nil
			}),
		)
		if err := service.SetWallpaper(context.Background(), "https://example.com/a.png", true); err == nil || !strings.Contains(err.Error(), "downloader") {
			t.Fatalf("expected downloader error, got %v", err)
		}
	})

	t.Run("远程壁纸经公开 SetWallpaper 下载、缓存复用并透传给 applier", func(t *testing.T) {
		dir := t.TempDir()
		fetchCalls := 0
		var applied []string
		fetcher := StreamFetcher(func(context.Context, string) (io.ReadCloser, error) {
			fetchCalls++
			return io.NopCloser(bytes.NewReader(tinyPNGBytes(t))), nil
		})
		service := New(
			WithStreamFetcher(fetcher),
			WithCacheDir(dir),
			withApplier(func(_ context.Context, path string) error {
				applied = append(applied, path)
				return nil
			}),
		)
		if err := service.SetWallpaper(context.Background(), "https://example.com/a.png", true); err != nil {
			t.Fatalf("first SetWallpaper failed: %v", err)
		}
		if err := service.SetWallpaper(context.Background(), "https://example.com/a.png", true); err != nil {
			t.Fatalf("second SetWallpaper failed: %v", err)
		}
		if fetchCalls != 1 || len(applied) != 2 || applied[0] != applied[1] {
			t.Fatalf("expected 1 fetch and 2 identical applies, got fetch=%d applied=%v", fetchCalls, applied)
		}
		if _, err := os.Stat(filepath.Join(dir, wallpaperCacheName("https://example.com/a.png"))); err != nil {
			t.Fatalf("cached file missing: %v", err)
		}
	})
}

func TestFileURIFromPath(t *testing.T) {
	if got := fileURIFromPath("/home/u/w.png"); got != "file:///home/u/w.png" {
		t.Fatalf("unexpected URI %q", got)
	}
	if got := fileURIFromPath("file:///already/a.png"); got != "file:///already/a.png" {
		t.Fatalf("URI should pass through: %q", got)
	}
	_, err := url.Parse(fileURIFromPath("/home/u/带空格 w.png"))
	if err != nil {
		t.Fatalf("URI must parse: %v", err)
	}
}

func TestKdeWallpaperScriptPreservesHTMLCharsAndEscapesJSLineSeparators(t *testing.T) {
	uri := "file:///tmp/a<b>&c\u2028d\u2029e'\"\\f\ng"
	script := kdeWallpaperScript(uri)
	if strings.Contains(script, `\u003c`) || strings.Contains(script, `\u003e`) || strings.Contains(script, `\u0026`) {
		t.Fatalf("must not HTML-escape <, >, &: %s", script)
	}
	if !strings.Contains(script, `"file:///tmp/a<b>&c\u2028d\u2029e'\"\\f\ng"`) {
		t.Fatalf("unexpected JS string encoding: %s", script)
	}
}

func TestLinuxWallpaperApplierCancelsAlternativeAndFailsPartialXfce(t *testing.T) {
	t.Run("KDE 备选命令在上下文取消后不再启动后续命令", func(t *testing.T) {
		ctx, cancel := context.WithCancel(context.Background())
		runner := &fakeCommandRunner{
			runFn: func(_ context.Context, _ string, _ ...string) error {
				cancel()
				return context.Canceled
			},
		}
		applier := newLinuxWallpaperApplier(func(string) string { return "KDE" }, runner)
		if err := applier.Apply(ctx, "/tmp/a.png"); err == nil {
			t.Fatalf("expected error on canceled KDE apply")
		}
		if len(runner.ran) != 1 || runner.ran[0][0] != "busctl" {
			t.Fatalf("expected only busctl to be invoked before cancel, got %v", runner.ran)
		}
	})

	t.Run("XFCE 多显示器部分写入失败时尝试全部显示器并保留错误链", func(t *testing.T) {
		monitor1Err := errors.New("write monitor1 failed")
		runner := &fakeCommandRunner{
			outputFn: func(_ context.Context, _ string, _ ...string) ([]byte, error) {
				return []byte("/backdrop/screen0/monitor0/image-path /old1\n/backdrop/screen0/monitor1/image-path /old2\n"), nil
			},
			runFn: func(_ context.Context, _ string, args ...string) error {
				for _, arg := range args {
					if strings.Contains(arg, "monitor1") {
						return monitor1Err
					}
				}
				return nil
			},
		}
		applier := newLinuxWallpaperApplier(func(string) string { return "XFCE" }, runner)
		err := applier.Apply(context.Background(), "/tmp/a.png")
		if err == nil {
			t.Fatalf("expected error when one XFCE monitor fails to update")
		}
		if !errors.Is(err, monitor1Err) || !strings.Contains(err.Error(), "monitor1") {
			t.Fatalf("expected wrapped monitor1 error, got %v", err)
		}
		if len(runner.ran) != 2 {
			t.Fatalf("expected both monitors to be attempted, got %d commands: %v", len(runner.ran), runner.ran)
		}
	})

	t.Run("空桌面环境与命令失败返回明确错误链", func(t *testing.T) {
		emptyApplier := newLinuxWallpaperApplier(func(string) string { return "" }, &fakeCommandRunner{})
		if err := emptyApplier.Apply(context.Background(), "/tmp/a.png"); err == nil || !strings.Contains(err.Error(), "no desktop environment detected") {
			t.Fatalf("expected undetected desktop error, got %v", err)
		}

		cmdErr := errors.New("gsettings schema missing")
		gnomeApplier := newLinuxWallpaperApplier(func(string) string { return "GNOME" }, &fakeCommandRunner{
			runFn: func(_ context.Context, _ string, _ ...string) error { return cmdErr },
		})
		if err := gnomeApplier.Apply(context.Background(), "/tmp/a.png"); !errors.Is(err, cmdErr) {
			t.Fatalf("expected wrapped gsettings error, got %v", err)
		}
	})
}

func tinyPNGBytes(t *testing.T) []byte {
	t.Helper()
	var buf bytes.Buffer
	img := image.NewRGBA(image.Rect(0, 0, 1, 1))
	if err := png.Encode(&buf, img); err != nil {
		t.Fatalf("encode png: %v", err)
	}
	return buf.Bytes()
}

func TestSetWallpaper_RejectsInvalidImageAndEvictsLRU(t *testing.T) {
	t.Run("rejects non-image payload", func(t *testing.T) {
		dir := t.TempDir()
		svc := New(
			WithStreamFetcher(func(context.Context, string) (io.ReadCloser, error) {
				return io.NopCloser(strings.NewReader("not an image")), nil
			}),
			WithCacheDir(dir),
			withApplier(func(context.Context, string) error {
				t.Fatalf("applier must not run for invalid image")
				return nil
			}),
		)
		if err := svc.SetWallpaper(context.Background(), "https://example.com/bad.png", true); !errors.Is(err, ErrWallpaperInvalidImage) {
			t.Fatalf("expected ErrWallpaperInvalidImage, got %v", err)
		}
	})

	t.Run("evictWallpaperCacheLRU removes oldest files while keeping newest", func(t *testing.T) {
		dir := t.TempDir()
		oldPath := filepath.Join(dir, "old.png")
		midPath := filepath.Join(dir, "mid.png")
		newPath := filepath.Join(dir, "new.png")
		payload := bytes.Repeat([]byte("a"), 100)
		_ = os.WriteFile(oldPath, payload, 0o644)
		_ = os.WriteFile(midPath, payload, 0o644)
		_ = os.WriteFile(newPath, payload, 0o644)
		now := time.Now()
		_ = os.Chtimes(oldPath, now.Add(-2*time.Hour), now.Add(-2*time.Hour))
		_ = os.Chtimes(midPath, now.Add(-1*time.Hour), now.Add(-1*time.Hour))
		_ = os.Chtimes(newPath, now, now)

		evictWallpaperCacheLRU(dir, 200, map[string]int{"new.png": 1})

		if _, err := os.Stat(oldPath); !os.IsNotExist(err) {
			t.Fatalf("expected oldest cache file evicted")
		}
		if _, err := os.Stat(midPath); err != nil {
			t.Fatalf("expected mid cache file retained: %v", err)
		}
		if _, err := os.Stat(newPath); err != nil {
			t.Fatalf("expected newest cache file retained: %v", err)
		}
	})
}

func TestSetWallpaper_PixelBombSizeCapAndCorruptCache(t *testing.T) {
	t.Run("rejects pixel-bomb PNG header", func(t *testing.T) {
		// Minimal PNG signature + image header chunk declaring 20000x20000 dimensions (exceeds 16384 / 100MP)
		chunk := []byte{
			'I', 'H', 'D', 'R',
			0x00, 0x00, 0x4e, 0x20, // width = 20000
			0x00, 0x00, 0x4e, 0x20, // height = 20000
			0x08, 0x02, 0x00, 0x00, 0x00,
		}
		crc := make([]byte, 4)
		binary.BigEndian.PutUint32(crc, crc32.ChecksumIEEE(chunk))
		header := append([]byte{0x89, 'P', 'N', 'G', 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d}, chunk...)
		header = append(header, crc...)
		path := filepath.Join(t.TempDir(), "bomb.png")
		_ = os.WriteFile(path, header, 0o644)
		svc := New(withApplier(func(context.Context, string) error {
			t.Fatalf("applier must not run for pixel bomb")
			return nil
		}))
		if err := svc.SetWallpaper(context.Background(), path, false); !errors.Is(err, ErrWallpaperPixelLimit) {
			t.Fatalf("expected ErrWallpaperPixelLimit, got %v", err)
		}
	})

	t.Run("rejects remote stream exceeding 32 MiB", func(t *testing.T) {
		dir := t.TempDir()
		svc := New(
			WithStreamFetcher(func(context.Context, string) (io.ReadCloser, error) {
				return io.NopCloser(io.LimitReader(zeroReader{}, maxWallpaperBytes+10)), nil
			}),
			WithCacheDir(dir),
			withApplier(func(context.Context, string) error {
				t.Fatalf("applier must not run for oversized stream")
				return nil
			}),
		)
		if err := svc.SetWallpaper(context.Background(), "https://example.com/huge.png", true); !errors.Is(err, ErrWallpaperTooLarge) {
			t.Fatalf("expected ErrWallpaperTooLarge, got %v", err)
		}
	})

	t.Run("corrupted cached file is evicted and re-downloaded", func(t *testing.T) {
		dir := t.TempDir()
		targetURL := "https://example.com/evil.exe"
		cacheName := wallpaperCacheName(targetURL)
		if filepath.Ext(cacheName) != ".png" {
			t.Fatalf("expected unsafe .exe extension sanitized to .png, got %q", cacheName)
		}
		_ = os.WriteFile(filepath.Join(dir, cacheName), []byte("corrupted"), 0o644)

		fetched := 0
		svc := New(
			WithStreamFetcher(func(context.Context, string) (io.ReadCloser, error) {
				fetched++
				return io.NopCloser(bytes.NewReader(tinyPNGBytes(t))), nil
			}),
			WithCacheDir(dir),
			withApplier(func(context.Context, string) error { return nil }),
		)
		if err := svc.SetWallpaper(context.Background(), targetURL, true); err != nil {
			t.Fatalf("SetWallpaper should recover corrupted cache: %v", err)
		}
		if fetched != 1 {
			t.Fatalf("expected corrupted cache to trigger 1 re-download, got %d", fetched)
		}
	})
}

type zeroReader struct{}

func (zeroReader) Read(p []byte) (int, error) {
	for i := range p {
		p[i] = 0
	}
	return len(p), nil
}

func tinyJPEGBytes(t *testing.T) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, image.NewRGBA(image.Rect(0, 0, 2, 2)), nil); err != nil {
		t.Fatalf("encode tiny jpeg: %v", err)
	}
	return buf.Bytes()
}

func TestSetWallpaper_CachesByDecodedFormatAndSetsDownloadDeadline(t *testing.T) {
	t.Run("无后缀链接返回 JPEG 时按 .jpg 落盘并命中缓存，且向下载器传入带超时的 ctx", func(t *testing.T) {
		dir := t.TempDir()
		targetURL := "https://images.unsplash.com/photo-12345?auto=format&fit=crop&w=1920"
		fetchCalls := 0
		var sawDeadline bool
		var applied []string

		svc := New(
			WithStreamFetcher(func(ctx context.Context, _ string) (io.ReadCloser, error) {
				fetchCalls++
				_, sawDeadline = ctx.Deadline()
				return io.NopCloser(bytes.NewReader(tinyJPEGBytes(t))), nil
			}),
			WithCacheDir(dir),
			withApplier(func(_ context.Context, path string) error {
				applied = append(applied, path)
				return nil
			}),
		)

		if err := svc.SetWallpaper(context.Background(), targetURL, true); err != nil {
			t.Fatalf("first SetWallpaper failed: %v", err)
		}
		if err := svc.SetWallpaper(context.Background(), targetURL, true); err != nil {
			t.Fatalf("second SetWallpaper failed: %v", err)
		}
		if !sawDeadline {
			t.Fatalf("expected download context to carry a timeout deadline")
		}
		if fetchCalls != 1 || len(applied) != 2 || applied[0] != applied[1] {
			t.Fatalf("expected 1 fetch and 2 identical applies, got fetch=%d applied=%v", fetchCalls, applied)
		}
		if filepath.Ext(applied[0]) != ".jpg" {
			t.Fatalf("expected cached wallpaper to use decoded .jpg extension, got %q", applied[0])
		}
	})

	t.Run("历史缓存后缀与实际格式不符时自动原地更正后缀且不重复下载", func(t *testing.T) {
		dir := t.TempDir()
		targetURL := "https://pbs.twimg.com/media/abc?format=jpg&name=orig"
		legacyPath := filepath.Join(dir, wallpaperCachePrefix(targetURL)+".png")
		if err := os.WriteFile(legacyPath, tinyJPEGBytes(t), 0o644); err != nil {
			t.Fatalf("write legacy cache: %v", err)
		}

		fetchCalls := 0
		var appliedPath string
		svc := New(
			WithStreamFetcher(func(context.Context, string) (io.ReadCloser, error) {
				fetchCalls++
				return io.NopCloser(bytes.NewReader(tinyJPEGBytes(t))), nil
			}),
			WithCacheDir(dir),
			withApplier(func(_ context.Context, path string) error {
				appliedPath = path
				return nil
			}),
		)

		if err := svc.SetWallpaper(context.Background(), targetURL, true); err != nil {
			t.Fatalf("SetWallpaper failed: %v", err)
		}
		if fetchCalls != 0 {
			t.Fatalf("expected legacy cache to be renamed in-place without re-downloading, got %d fetches", fetchCalls)
		}
		if filepath.Ext(appliedPath) != ".jpg" {
			t.Fatalf("expected normalized .jpg path, got %q", appliedPath)
		}
		if _, err := os.Stat(legacyPath); !os.IsNotExist(err) {
			t.Fatalf("expected legacy .png cache file to be renamed away, stat err=%v", err)
		}
	})
}

func TestSetWallpaper_LegacyCachePinAndCanonicalCoexistence(t *testing.T) {
	t.Run("历史缓存文件被 activeCacheFiles 占用时不原地重命名，仍直接复用", func(t *testing.T) {
		dir := t.TempDir()
		targetURL := "https://pbs.twimg.com/media/pinned?format=jpg&name=orig"
		legacyPath := filepath.Join(dir, wallpaperCachePrefix(targetURL)+".png")
		if err := os.WriteFile(legacyPath, tinyJPEGBytes(t), 0o644); err != nil {
			t.Fatalf("write legacy cache: %v", err)
		}

		fetchCalls := 0
		var appliedPath string
		svc := New(
			WithStreamFetcher(func(context.Context, string) (io.ReadCloser, error) {
				fetchCalls++
				return io.NopCloser(bytes.NewReader(tinyJPEGBytes(t))), nil
			}),
			WithCacheDir(dir),
			withApplier(func(_ context.Context, path string) error {
				appliedPath = path
				return nil
			}),
		)
		svc.activeCacheFiles[filepath.Base(legacyPath)] = 1

		if err := svc.SetWallpaper(context.Background(), targetURL, true); err != nil {
			t.Fatalf("SetWallpaper failed: %v", err)
		}
		if fetchCalls != 0 {
			t.Fatalf("expected pinned legacy cache to be reused without re-downloading, got %d fetches", fetchCalls)
		}
		if appliedPath != legacyPath {
			t.Fatalf("expected pinned legacy path %q to be used directly, got %q", legacyPath, appliedPath)
		}
		if _, err := os.Stat(legacyPath); err != nil {
			t.Fatalf("expected pinned legacy file to remain on disk, stat err=%v", err)
		}
	})

	t.Run("历史错后缀缓存与规范后缀缓存并存时优先复用规范缓存并清理未占用旧文件", func(t *testing.T) {
		dir := t.TempDir()
		targetURL := "https://pbs.twimg.com/media/both?format=jpg&name=orig"
		prefix := wallpaperCachePrefix(targetURL)
		legacyPath := filepath.Join(dir, prefix+".png")
		canonicalPath := filepath.Join(dir, prefix+".jpg")
		if err := os.WriteFile(legacyPath, tinyJPEGBytes(t), 0o644); err != nil {
			t.Fatalf("write legacy cache: %v", err)
		}
		if err := os.WriteFile(canonicalPath, tinyJPEGBytes(t), 0o644); err != nil {
			t.Fatalf("write canonical cache: %v", err)
		}

		fetchCalls := 0
		var appliedPath string
		svc := New(
			WithStreamFetcher(func(context.Context, string) (io.ReadCloser, error) {
				fetchCalls++
				return io.NopCloser(bytes.NewReader(tinyJPEGBytes(t))), nil
			}),
			WithCacheDir(dir),
			withApplier(func(_ context.Context, path string) error {
				appliedPath = path
				return nil
			}),
		)

		if err := svc.SetWallpaper(context.Background(), targetURL, true); err != nil {
			t.Fatalf("SetWallpaper failed: %v", err)
		}
		if fetchCalls != 0 {
			t.Fatalf("expected existing canonical cache to be reused, got %d fetches", fetchCalls)
		}
		if appliedPath != canonicalPath {
			t.Fatalf("expected canonical path %q, got %q", canonicalPath, appliedPath)
		}
		if _, err := os.Stat(canonicalPath); err != nil {
			t.Fatalf("expected canonical file to remain on disk, stat err=%v", err)
		}
		if _, err := os.Stat(legacyPath); !os.IsNotExist(err) {
			t.Fatalf("expected unpinned legacy .png duplicate to be cleaned up, stat err=%v", err)
		}
	})
	t.Run("带规范后缀的 URL 优先命中规范缓存时也会清理同前缀未占用的旧错配副本", func(t *testing.T) {
		dir := t.TempDir()
		targetURL := "https://example.com/wallpapers/hero.jpg"
		prefix := wallpaperCachePrefix(targetURL)
		canonicalPath := filepath.Join(dir, prefix+".jpg")
		legacyPath := filepath.Join(dir, prefix+".png")
		if err := os.WriteFile(canonicalPath, tinyJPEGBytes(t), 0o644); err != nil {
			t.Fatalf("write canonical cache: %v", err)
		}
		if err := os.WriteFile(legacyPath, tinyJPEGBytes(t), 0o644); err != nil {
			t.Fatalf("write legacy cache: %v", err)
		}

		fetchCalls := 0
		var appliedPath string
		svc := New(
			WithStreamFetcher(func(context.Context, string) (io.ReadCloser, error) {
				fetchCalls++
				return io.NopCloser(bytes.NewReader(tinyJPEGBytes(t))), nil
			}),
			WithCacheDir(dir),
			withApplier(func(_ context.Context, path string) error {
				appliedPath = path
				return nil
			}),
		)

		if err := svc.SetWallpaper(context.Background(), targetURL, true); err != nil {
			t.Fatalf("SetWallpaper failed: %v", err)
		}
		if fetchCalls != 0 {
			t.Fatalf("expected canonical cache hit without re-download, got %d fetches", fetchCalls)
		}
		if appliedPath != canonicalPath {
			t.Fatalf("expected canonical path %q, got %q", canonicalPath, appliedPath)
		}
		if _, err := os.Stat(legacyPath); !os.IsNotExist(err) {
			t.Fatalf("expected stale unpinned sibling .png to be removed, stat err=%v", err)
		}
	})
}
