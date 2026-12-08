//go:build linux

package assets

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"testing"
	"time"
)

var minimalJPEG = []byte{0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10}

func TestExtractLinuxVideoThumbFallsBackToFFmpegWithSafeFlags(t *testing.T) {
	var seenName string
	var seenArgs []string
	deps := linuxThumbDeps{
		lookPath: func(name string) (string, error) {
			if name == "ffmpeg" {
				return "/usr/bin/ffmpeg", nil
			}
			return "", exec.ErrNotFound
		},
		runCmd: func(_ context.Context, name string, args ...string) ([]byte, error) {
			seenName = name
			seenArgs = append([]string(nil), args...)
			return minimalJPEG, nil
		},
	}

	got, err := extractLinuxThumbnailWithDeps(context.Background(), "-weird.mp4", nativeThumbVideoFrame, 400, deps)
	if err != nil {
		t.Fatalf("extractLinuxThumbnailWithDeps: %v", err)
	}
	if !slices.Equal(got, minimalJPEG) {
		t.Fatalf("unexpected jpeg bytes: %x", got)
	}
	if seenName != "ffmpeg" {
		t.Fatalf("tool = %q, want ffmpeg", seenName)
	}
	for _, flag := range []string{"-nostdin", "-protocol_whitelist", "file", "-an", "-sn", "-dn", "-frames:v"} {
		if !slices.Contains(seenArgs, flag) {
			t.Fatalf("ffmpeg args missing %q: %v", flag, seenArgs)
		}
	}
	absPath, _ := filepath.Abs("-weird.mp4")
	if !slices.Contains(seenArgs, "file:"+absPath) {
		t.Fatalf("ffmpeg args must prefix absolute path with file:, got %v", seenArgs)
	}
}

func TestExtractLinuxPDFThumbAndNonPDFReject(t *testing.T) {
	depsMissing := linuxThumbDeps{
		lookPath: func(string) (string, error) { return "", exec.ErrNotFound },
	}
	if _, err := extractLinuxThumbnailWithDeps(context.Background(), "notes.docx", nativeThumbStill, 400, depsMissing); !errors.Is(err, ErrUnsupportedThumbnail) {
		t.Fatalf("non-pdf still err = %v, want ErrUnsupportedThumbnail", err)
	}

	depsPDF := linuxThumbDeps{
		lookPath: func(name string) (string, error) {
			if name == "pdftoppm" {
				return "/usr/bin/pdftoppm", nil
			}
			return "", exec.ErrNotFound
		},
		runCmd: func(_ context.Context, name string, args ...string) ([]byte, error) {
			if name != "pdftoppm" {
				t.Fatalf("unexpected tool %q", name)
			}
			if !slices.Contains(args, "-singlefile") || !slices.Contains(args, "-jpeg") {
				t.Fatalf("pdftoppm args missing -jpeg/-singlefile: %v", args)
			}
			prefix := args[len(args)-1]
			if err := os.WriteFile(prefix+".jpg", minimalJPEG, 0o600); err != nil {
				return nil, err
			}
			return nil, nil
		},
	}
	got, err := extractLinuxThumbnailWithDeps(context.Background(), "sample.pdf", nativeThumbStill, 400, depsPDF)
	if err != nil {
		t.Fatalf("extractLinuxThumbnailWithDeps PDF: %v", err)
	}
	if !slices.Equal(got, minimalJPEG) {
		t.Fatalf("unexpected pdf jpeg bytes: %x", got)
	}
}

func TestLinuxThumbLimiterCancelsInFlightOnClose(t *testing.T) {
	limiter := newLinuxThumbLimiter(2)
	runCtx, release, err := limiter.acquire(context.Background())
	if err != nil {
		t.Fatalf("acquire: %v", err)
	}

	canceled := make(chan struct{})
	go func() {
		<-runCtx.Done()
		close(canceled)
		release()
	}()

	limiter.closeAndReset(time.Second)
	select {
	case <-canceled:
	case <-time.After(time.Second):
		t.Fatal("expected closeAndReset to cancel in-flight thumbnail context")
	}
}
