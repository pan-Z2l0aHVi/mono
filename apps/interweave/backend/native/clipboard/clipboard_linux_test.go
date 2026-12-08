//go:build linux

package clipboard

import (
	"context"
	"encoding/binary"
	"errors"
	"os/exec"
	"reflect"
	"testing"
	"time"
	"unicode/utf16"
)

func TestPreferredLinuxBackendsRouting(t *testing.T) {
	wayland := preferredLinuxBackends(func(k string) string {
		if k == "WAYLAND_DISPLAY" {
			return "wayland-0"
		}
		if k == "DISPLAY" {
			return ":0"
		}
		return ""
	}, true)
	if !reflect.DeepEqual(wayland, []linuxClipboardBackend{linuxBackendWayland, linuxBackendXclip, linuxBackendXsel}) {
		t.Fatalf("wayland order = %v", wayland)
	}

	x11 := preferredLinuxBackends(func(k string) string {
		if k == "DISPLAY" {
			return ":0"
		}
		return ""
	}, true)
	if !reflect.DeepEqual(x11, []linuxClipboardBackend{linuxBackendXclip, linuxBackendXsel, linuxBackendWayland}) {
		t.Fatalf("x11 order = %v", x11)
	}
}

func TestReadClipboardTextLinuxEmptyAndMissingTools(t *testing.T) {
	// 工具存在但剪贴板为空（返回 exit error）→ 必须返回 "", nil。
	depsEmpty := linuxClipboardDeps{
		getenv:   func(k string) string { return "" },
		lookPath: func(name string) (string, error) { return "/usr/bin/" + name, nil },
		readCmd:  func(context.Context, string, ...string) ([]byte, error) { return nil, errors.New("exit status 1") },
	}
	got, err := readClipboardTextWithDeps(context.Background(), depsEmpty)
	if err != nil || got != "" {
		t.Fatalf("empty clipboard = (%q, %v), want (\"\", nil)", got, err)
	}

	// 所有剪贴板工具都缺失 → 返回错误。
	depsMissing := linuxClipboardDeps{
		getenv:   func(k string) string { return "" },
		lookPath: func(name string) (string, error) { return "", exec.ErrNotFound },
	}
	if _, err := readClipboardTextWithDeps(context.Background(), depsMissing); err == nil {
		t.Fatal("expected error when no clipboard CLI is installed")
	}
}

func TestReadAndWriteClipboardTextLinuxSessionOrder(t *testing.T) {
	var calls []string
	deps := linuxClipboardDeps{
		getenv: func(k string) string {
			if k == "DISPLAY" {
				return ":0"
			}
			return ""
		},
		lookPath: func(name string) (string, error) { return "/usr/bin/" + name, nil },
		readCmd: func(_ context.Context, name string, args ...string) ([]byte, error) {
			calls = append(calls, name)
			return []byte("hello linux"), nil
		},
		writeCmd: func(_ context.Context, payload string, name string, args ...string) error {
			calls = append(calls, name+":"+payload)
			return nil
		},
	}

	text, err := readClipboardTextWithDeps(context.Background(), deps)
	if err != nil || text != "hello linux" {
		t.Fatalf("readClipboardTextWithDeps = (%q, %v)", text, err)
	}
	if err := writeClipboardTextWithDeps(context.Background(), deps, "copied"); err != nil {
		t.Fatalf("writeClipboardTextWithDeps: %v", err)
	}
	if !reflect.DeepEqual(calls, []string{"xclip", "xclip:copied"}) {
		t.Fatalf("calls = %v, want xclip first on X11", calls)
	}
}

func TestReadClipboardHTMLLinuxUTF16AndNUL(t *testing.T) {
	rawHTML := `<a href="https://example.com">Example</a>` + "\x00\x00"
	encoded := utf16.Encode([]rune(rawHTML))
	buf := make([]byte, 2+len(encoded)*2)
	buf[0], buf[1] = 0xFF, 0xFE // UTF-16LE BOM
	for i, u := range encoded {
		binary.LittleEndian.PutUint16(buf[2+i*2:], u)
	}

	deps := linuxClipboardDeps{
		getenv:   func(k string) string { return "" },
		lookPath: func(name string) (string, error) { return "/usr/bin/" + name, nil },
		readCmd: func(_ context.Context, _ string, _ ...string) ([]byte, error) {
			return buf, nil
		},
	}
	html, sourceURL, err := readClipboardHTMLWithDeps(context.Background(), deps)
	if err != nil {
		t.Fatalf("readClipboardHTMLWithDeps: %v", err)
	}
	if html != `<a href="https://example.com">Example</a>` || sourceURL != "" {
		t.Fatalf("got (%q, %q)", html, sourceURL)
	}
}

func TestRunLinuxClipboardWriteHonorsContextCancel(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 80*time.Millisecond)
	defer cancel()

	start := time.Now()
	err := runLinuxClipboardWrite(ctx, "payload", "sh", "-c", "sleep 5")
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("expected context.DeadlineExceeded when clipboard writer hangs, got: %v", err)
	}
	if elapsed := time.Since(start); elapsed >= time.Second {
		t.Fatalf("hanging clipboard write was not aborted promptly by caller context: %v", elapsed)
	}
}
