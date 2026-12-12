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

func TestURLToPathWithMeta_InfersMissingExtension(t *testing.T) {
	t.Run("URL query param format", func(t *testing.T) {
		dir := t.TempDir()
		dest := filepath.Join(dir, "photo")
		err := URLToPathWithMeta(context.Background(), "https://pbs.twimg.com/media/abc?format=jpg&name=large", dest, func(context.Context, string) (io.ReadCloser, Meta, error) {
			return io.NopCloser(strings.NewReader("jpeg-bytes")), Meta{}, nil
		})
		if err != nil {
			t.Fatalf("URLToPathWithMeta failed: %v", err)
		}
		if _, err := os.Stat(dest + ".jpg"); err != nil {
			t.Fatalf("expected inferred .jpg file, stat err: %v", err)
		}
	})

	t.Run("Content-Disposition filename", func(t *testing.T) {
		dir := t.TempDir()
		dest := filepath.Join(dir, "report")
		err := URLToPathWithMeta(context.Background(), "https://example.com/files/42", dest, func(context.Context, string) (io.ReadCloser, Meta, error) {
			return io.NopCloser(strings.NewReader("doc-bytes")), Meta{
				ContentDisposition: `attachment; filename="quarterly.pdf"`,
			}, nil
		})
		if err != nil {
			t.Fatalf("URLToPathWithMeta failed: %v", err)
		}
		if _, err := os.Stat(dest + ".pdf"); err != nil {
			t.Fatalf("expected inferred .pdf file, stat err: %v", err)
		}
	})

	t.Run("Content-Type Office OOXML and Matroska", func(t *testing.T) {
		cases := []struct {
			name string
			ct   string
			want string
		}{
			{"docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".docx"},
			{"xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".xlsx"},
			{"pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation", ".pptx"},
			{"mkv", "video/x-matroska", ".mkv"},
			{"avi", "video/x-msvideo", ".avi"},
		}
		for _, tc := range cases {
			dir := t.TempDir()
			dest := filepath.Join(dir, tc.name)
			err := URLToPathWithMeta(context.Background(), "https://example.com/blob", dest, func(context.Context, string) (io.ReadCloser, Meta, error) {
				return io.NopCloser(strings.NewReader("payload")), Meta{ContentType: tc.ct}, nil
			})
			if err != nil {
				t.Fatalf("%s: URLToPathWithMeta failed: %v", tc.name, err)
			}
			if _, err := os.Stat(dest + tc.want); err != nil {
				t.Fatalf("%s: expected %s file, stat err: %v", tc.name, tc.want, err)
			}
		}
	})

	t.Run("Magic bytes ISO BMFF heix and PNG", func(t *testing.T) {
		dir := t.TempDir()
		heicDest := filepath.Join(dir, "live")
		heicPayload := append([]byte{0x00, 0x00, 0x00, 0x18, 'f', 't', 'y', 'p', 'h', 'e', 'i', 'x'}, make([]byte, 16)...)
		err := URLToPathWithMeta(context.Background(), "https://example.com/media/1", heicDest, func(context.Context, string) (io.ReadCloser, Meta, error) {
			return io.NopCloser(strings.NewReader(string(heicPayload))), Meta{ContentType: "application/octet-stream"}, nil
		})
		if err != nil {
			t.Fatalf("heix download failed: %v", err)
		}
		if _, err := os.Stat(heicDest + ".heic"); err != nil {
			t.Fatalf("expected .heic file, stat err: %v", err)
		}

		pngDest := filepath.Join(dir, "img")
		pngPayload := []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n', 0, 0, 0, 0}
		err = URLToPathWithMeta(context.Background(), "https://example.com/media/2", pngDest, func(context.Context, string) (io.ReadCloser, Meta, error) {
			return io.NopCloser(strings.NewReader(string(pngPayload))), Meta{}, nil
		})
		if err != nil {
			t.Fatalf("png download failed: %v", err)
		}
		if _, err := os.Stat(pngDest + ".png"); err != nil {
			t.Fatalf("expected .png file, stat err: %v", err)
		}
	})
}
