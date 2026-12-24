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

	savedPath, err := URLToPath(context.Background(), "https://example.com/sample.txt", dest, func(_ context.Context, rawURL string) (io.ReadCloser, error) {
		if rawURL != "https://example.com/sample.txt" {
			t.Fatalf("unexpected url: %s", rawURL)
		}
		return io.NopCloser(strings.NewReader("hello interweave")), nil
	})
	if err != nil {
		t.Fatalf("URLToPath failed: %v", err)
	}
	if savedPath != dest {
		t.Fatalf("expected savedPath %q, got %q", dest, savedPath)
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
	savedPath2, err := URLToPath(context.Background(), "https://example.com/sample.txt", dest, func(context.Context, string) (io.ReadCloser, error) {
		return io.NopCloser(strings.NewReader("updated payload")), nil
	})
	if err != nil {
		t.Fatalf("second URLToPath failed: %v", err)
	}
	if savedPath2 != dest {
		t.Fatalf("expected overwritten savedPath %q, got %q", dest, savedPath2)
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

	_, err := URLToPath(context.Background(), "https://example.com/existing.bin", dest, func(context.Context, string) (io.ReadCloser, error) {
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

	if _, err := URLToPath(context.Background(), " ", dest, okFetcher); err == nil {
		t.Fatal("expected error for empty URL")
	}
	if _, err := URLToPath(context.Background(), "file:///etc/passwd", dest, okFetcher); err == nil {
		t.Fatal("expected error for non-http scheme")
	}
	if _, err := URLToPath(context.Background(), "https://example.com/a.bin", " ", okFetcher); err == nil {
		t.Fatal("expected error for empty destination")
	}
	if _, err := URLToPath(context.Background(), "https://example.com/a.bin", dest, nil); err == nil {
		t.Fatal("expected error when fetcher is nil")
	}
}

func TestURLToPathWithMeta_InfersMissingExtension(t *testing.T) {
	t.Run("URL query param format", func(t *testing.T) {
		dir := t.TempDir()
		dest := filepath.Join(dir, "photo")
		savedPath, err := URLToPathWithMeta(context.Background(), "https://pbs.twimg.com/media/abc?format=jpg&name=large", dest, func(context.Context, string) (io.ReadCloser, Meta, error) {
			return io.NopCloser(strings.NewReader("jpeg-bytes")), Meta{}, nil
		})
		if err != nil {
			t.Fatalf("URLToPathWithMeta failed: %v", err)
		}
		if savedPath != dest+".jpg" {
			t.Fatalf("expected savedPath %q, got %q", dest+".jpg", savedPath)
		}
		if _, err := os.Stat(dest + ".jpg"); err != nil {
			t.Fatalf("expected inferred .jpg file, stat err: %v", err)
		}
	})

	t.Run("Content-Disposition filename", func(t *testing.T) {
		dir := t.TempDir()
		dest := filepath.Join(dir, "report")
		savedPath, err := URLToPathWithMeta(context.Background(), "https://example.com/files/42", dest, func(context.Context, string) (io.ReadCloser, Meta, error) {
			return io.NopCloser(strings.NewReader("doc-bytes")), Meta{
				ContentDisposition: `attachment; filename="quarterly.pdf"`,
			}, nil
		})
		if err != nil {
			t.Fatalf("URLToPathWithMeta failed: %v", err)
		}
		if savedPath != dest+".pdf" {
			t.Fatalf("expected savedPath %q, got %q", dest+".pdf", savedPath)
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
			savedPath, err := URLToPathWithMeta(context.Background(), "https://example.com/blob", dest, func(context.Context, string) (io.ReadCloser, Meta, error) {
				return io.NopCloser(strings.NewReader("payload")), Meta{ContentType: tc.ct}, nil
			})
			if err != nil {
				t.Fatalf("%s: URLToPathWithMeta failed: %v", tc.name, err)
			}
			if savedPath != dest+tc.want {
				t.Fatalf("%s: expected savedPath %q, got %q", tc.name, dest+tc.want, savedPath)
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
		heicSaved, err := URLToPathWithMeta(context.Background(), "https://example.com/media/1", heicDest, func(context.Context, string) (io.ReadCloser, Meta, error) {
			return io.NopCloser(strings.NewReader(string(heicPayload))), Meta{ContentType: "application/octet-stream"}, nil
		})
		if err != nil {
			t.Fatalf("heix download failed: %v", err)
		}
		if heicSaved != heicDest+".heic" {
			t.Fatalf("expected savedPath %q, got %q", heicDest+".heic", heicSaved)
		}
		if _, err := os.Stat(heicDest + ".heic"); err != nil {
			t.Fatalf("expected .heic file, stat err: %v", err)
		}

		pngDest := filepath.Join(dir, "img")
		pngPayload := []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n', 0, 0, 0, 0}
		pngSaved, err := URLToPathWithMeta(context.Background(), "https://example.com/media/2", pngDest, func(context.Context, string) (io.ReadCloser, Meta, error) {
			return io.NopCloser(strings.NewReader(string(pngPayload))), Meta{}, nil
		})
		if err != nil {
			t.Fatalf("png download failed: %v", err)
		}
		if pngSaved != pngDest+".png" {
			t.Fatalf("expected savedPath %q, got %q", pngDest+".png", pngSaved)
		}
		if _, err := os.Stat(pngDest + ".png"); err != nil {
			t.Fatalf("expected .png file, stat err: %v", err)
		}
	})
}

func TestURLToPathWithMeta_VideoDomainDestTrailingSlashAndMagicSniff(t *testing.T) {
	mp4Payload := append([]byte{0x00, 0x00, 0x00, 0x18, 'f', 't', 'y', 'p', 'i', 's', 'o', 'm', 0, 0, 0, 1}, make([]byte, 64)...)

	t.Run("domain-like destination (.com) gets real .mp4 extension", func(t *testing.T) {
		dir := t.TempDir()
		dest := filepath.Join(dir, "video.example.com")
		savedPath, err := URLToPathWithMeta(
			context.Background(),
			"https://video.example.com/get_file/58/hash/4775000/4775540/4775540_1080p.mp4/?v-acctoken=redacted&rnd=123",
			dest,
			func(context.Context, string) (io.ReadCloser, Meta, error) {
				return io.NopCloser(strings.NewReader(string(mp4Payload))), Meta{ContentType: "text/plain"}, nil
			},
		)
		if err != nil {
			t.Fatalf("URLToPathWithMeta failed: %v", err)
		}
		if savedPath != dest+".mp4" {
			t.Fatalf("expected savedPath %q, got %q", dest+".mp4", savedPath)
		}
		if _, err := os.Stat(dest + ".mp4"); err != nil {
			t.Fatalf("expected .mp4 file appended to domain destination, stat err: %v", err)
		}
	})

	t.Run("mismatched .mp4 destination corrected to actual WebM container", func(t *testing.T) {
		dir := t.TempDir()
		dest := filepath.Join(dir, "clip.mp4")
		webmPayload := append([]byte{0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 'w', 'e', 'b', 'm'}, make([]byte, 32)...)
		savedPath, err := URLToPathWithMeta(
			context.Background(),
			"https://video.example.com/get_file/clip.mp4/?rnd=1",
			dest,
			func(context.Context, string) (io.ReadCloser, Meta, error) {
				return io.NopCloser(strings.NewReader(string(webmPayload))), Meta{ContentType: "application/octet-stream"}, nil
			},
		)
		if err != nil {
			t.Fatalf("URLToPathWithMeta failed: %v", err)
		}
		want := filepath.Join(dir, "clip.webm")
		if savedPath != want {
			t.Fatalf("expected savedPath %q, got %q", want, savedPath)
		}
		if _, err := os.Stat(want); err != nil {
			t.Fatalf("expected corrected .webm file, stat err: %v", err)
		}
	})

	t.Run("HTML error page rejected instead of saving unplayable .mp4", func(t *testing.T) {
		dir := t.TempDir()
		dest := filepath.Join(dir, "clip.mp4")
		_, err := URLToPathWithMeta(
			context.Background(),
			"https://video.example.com/get_file/4775540_1080p.mp4/?v-acctoken=expired",
			dest,
			func(context.Context, string) (io.ReadCloser, Meta, error) {
				return io.NopCloser(strings.NewReader("<!DOCTYPE html><html><body>Forbidden</body></html>")), Meta{ContentType: "text/html; charset=utf-8"}, nil
			},
		)
		if err == nil || !strings.Contains(err.Error(), "HTML") {
			t.Fatalf("expected HTML rejection error, got: %v", err)
		}
		if _, statErr := os.Stat(dest); !os.IsNotExist(statErr) {
			t.Fatalf("unplayable HTML file must not be written to %s", dest)
		}
	})

	t.Run("progress callback reports written and total bytes", func(t *testing.T) {
		dir := t.TempDir()
		dest := filepath.Join(dir, "clip.mp4")
		var events []Progress
		savedPath, err := URLToPathWithMetaAndProgress(
			context.Background(),
			"https://video.example.com/clip.mp4",
			dest,
			func(context.Context, string) (io.ReadCloser, Meta, error) {
				return io.NopCloser(strings.NewReader(string(mp4Payload))), Meta{
					ContentType:   "video/mp4",
					ContentLength: int64(len(mp4Payload)),
				}, nil
			},
			func(p Progress) {
				events = append(events, p)
			},
		)
		if err != nil {
			t.Fatalf("URLToPathWithMetaAndProgress failed: %v", err)
		}
		if savedPath != dest {
			t.Fatalf("expected savedPath %q, got %q", dest, savedPath)
		}
		if len(events) < 2 {
			t.Fatalf("expected at least 2 progress callbacks, got %d", len(events))
		}
		last := events[len(events)-1]
		if last.BytesWritten != int64(len(mp4Payload)) || last.TotalBytes != int64(len(mp4Payload)) {
			t.Fatalf("unexpected final progress: %+v", last)
		}
	})
}

func TestURLToPathWithMeta_AvoidsSilentOverwriteWhenResolvedDestDiffers(t *testing.T) {
	dir := t.TempDir()
	existing := filepath.Join(dir, "clip.webm")
	if err := os.WriteFile(existing, []byte("precious-existing-webm"), 0o644); err != nil {
		t.Fatalf("seed existing file: %v", err)
	}

	dest := filepath.Join(dir, "clip.mp4")
	webmPayload := append([]byte{0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 'w', 'e', 'b', 'm'}, make([]byte, 32)...)
	savedPath, err := URLToPathWithMeta(
		context.Background(),
		"https://video.example.com/get_file/clip.mp4",
		dest,
		func(context.Context, string) (io.ReadCloser, Meta, error) {
			return io.NopCloser(strings.NewReader(string(webmPayload))), Meta{ContentType: "application/octet-stream"}, nil
		},
	)
	if err != nil {
		t.Fatalf("URLToPathWithMeta failed: %v", err)
	}

	want := filepath.Join(dir, "clip (1).webm")
	if savedPath != want {
		t.Fatalf("expected deduplicated savedPath %q, got %q", want, savedPath)
	}

	origBytes, err := os.ReadFile(existing)
	if err != nil || string(origBytes) != "precious-existing-webm" {
		t.Fatalf("existing file must remain untouched, got %q, err=%v", string(origBytes), err)
	}

	newBytes, err := os.ReadFile(want)
	if err != nil || len(newBytes) != len(webmPayload) {
		t.Fatalf("new deduplicated file mismatch: len=%d, err=%v", len(newBytes), err)
	}
}

func TestReserveUniquePath_FailsFastOnNonExistError(t *testing.T) {
	missingDirTarget := filepath.Join(t.TempDir(), "does-not-exist", "file.png")
	if _, err := reserveUniquePath(missingDirTarget); err == nil || errors.Is(err, os.ErrExist) {
		t.Fatalf("expected non-ErrExist error for missing parent dir, got: %v", err)
	}
}
