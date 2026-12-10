package download

import (
	"context"
	"errors"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

type errReadCloser struct {
	prefix string
	err    error
	sent   bool
}

func (r *errReadCloser) Read(p []byte) (int, error) {
	if !r.sent && len(r.prefix) > 0 {
		r.sent = true
		n := copy(p, r.prefix)
		return n, nil
	}
	return 0, r.err
}

func (r *errReadCloser) Close() error { return nil }

func TestURLToPath_SuccessOverwriteAndPermissions(t *testing.T) {
	dir := t.TempDir()
	dest := filepath.Join(dir, "sample.txt")

	err := URLToPath(context.Background(), "https://example.com/sample.txt", dest, func(_ context.Context, rawURL string) (io.ReadCloser, error) {
		if rawURL != "https://example.com/sample.txt" {
			t.Fatalf("unexpected url: %s", rawURL)
		}
		return io.NopCloser(strings.NewReader("hello interweave")), nil
	})
	if err != nil {
		t.Fatalf("URLToPath failed: %v", err)
	}

	got, err := os.ReadFile(dest)
	if err != nil {
		t.Fatalf("read downloaded file: %v", err)
	}
	if string(got) != "hello interweave" {
		t.Fatalf("content mismatch: got %q", string(got))
	}

	if runtime.GOOS != "windows" {
		info, statErr := os.Stat(dest)
		if statErr != nil {
			t.Fatalf("stat downloaded file: %v", statErr)
		}
		if mode := info.Mode().Perm(); mode != 0o644 {
			t.Fatalf("expected file mode 0644, got %04o", mode)
		}
	}

	// Overwrite existing file atomically
	err = URLToPath(context.Background(), "https://example.com/sample.txt", dest, func(context.Context, string) (io.ReadCloser, error) {
		return io.NopCloser(strings.NewReader("updated payload")), nil
	})
	if err != nil {
		t.Fatalf("second URLToPath failed: %v", err)
	}
	got2, err := os.ReadFile(dest)
	if err != nil {
		t.Fatalf("read overwritten file: %v", err)
	}
	if string(got2) != "updated payload" {
		t.Fatalf("overwritten content mismatch: got %q", string(got2))
	}
}

func TestURLToPath_StreamErrorDoesNotClobberOrLeakTempFile(t *testing.T) {
	dir := t.TempDir()
	dest := filepath.Join(dir, "existing.bin")
	if err := os.WriteFile(dest, []byte("original"), 0o644); err != nil {
		t.Fatalf("seed existing file: %v", err)
	}

	err := URLToPath(context.Background(), "https://example.com/existing.bin", dest, func(context.Context, string) (io.ReadCloser, error) {
		return &errReadCloser{prefix: "partial", err: errors.New("connection reset")}, nil
	})
	if err == nil || !strings.Contains(err.Error(), "connection reset") {
		t.Fatalf("expected stream error, got: %v", err)
	}

	got, readErr := os.ReadFile(dest)
	if readErr != nil {
		t.Fatalf("read existing file: %v", readErr)
	}
	if string(got) != "original" {
		t.Fatalf("existing file should remain untouched, got %q", string(got))
	}

	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("readdir: %v", err)
	}
	if len(entries) != 1 || entries[0].Name() != "existing.bin" {
		t.Fatalf("unexpected leftover files in temp dir: %v", entries)
	}
}

func TestURLToPath_Guards(t *testing.T) {
	dir := t.TempDir()
	dest := filepath.Join(dir, "out.bin")
	okFetcher := func(context.Context, string) (io.ReadCloser, error) {
		return io.NopCloser(strings.NewReader("ok")), nil
	}

	if err := URLToPath(context.Background(), " ", dest, okFetcher); err == nil {
		t.Fatal("expected error for empty URL")
	}
	if err := URLToPath(context.Background(), "file:///etc/passwd", dest, okFetcher); err == nil {
		t.Fatal("expected error for non-http scheme")
	}
	if err := URLToPath(context.Background(), "https://example.com/a.bin", " ", okFetcher); err == nil {
		t.Fatal("expected error for empty destination")
	}
	if err := URLToPath(context.Background(), "https://example.com/a.bin", dest, nil); err == nil {
		t.Fatal("expected error when fetcher is nil")
	}
}
