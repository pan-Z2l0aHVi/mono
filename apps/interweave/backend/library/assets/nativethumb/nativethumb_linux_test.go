//go:build linux

// cspell:ignore pdftoppm singlefile

package nativethumb

import (
	"bytes"
	"context"
	"errors"
	"os"
	"os/exec"
	"slices"
	"testing"
	"time"
)

var minimalJPEG = []byte{0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10}

func TestExtractLinuxPDFThumb_FileAndMemoryData(t *testing.T) {
	depsMissing := linuxThumbDeps{
		lookPath: func(string) (string, error) { return "", exec.ErrNotFound },
	}
	if _, err := extractLinuxPDFThumbInput(context.Background(), Input{FilePath: "sample.pdf"}, 400, depsMissing); !errors.Is(err, ErrPlatformUnsupported) {
		t.Fatalf("missing pdftoppm err = %v, want ErrPlatformUnsupported", err)
	}

	var seenPDFBytes []byte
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
			pdfArg := args[len(args)-2]
			if raw, err := os.ReadFile(pdfArg); err == nil {
				seenPDFBytes = raw
			}
			prefix := args[len(args)-1]
			if err := os.WriteFile(prefix+".jpg", minimalJPEG, 0o600); err != nil {
				return nil, err
			}
			return nil, nil
		},
	}

	// 1. 本地文件
	got, err := extractLinuxPDFThumbInput(context.Background(), Input{FilePath: "sample.pdf"}, 400, depsPDF)
	if err != nil {
		t.Fatalf("extractLinuxPDFThumbInput file: %v", err)
	}
	if !slices.Equal(got, minimalJPEG) {
		t.Fatalf("unexpected file pdf jpeg bytes: %x", got)
	}

	// 2. 远程内存 PDF 字节
	payload := []byte("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n")
	gotMem, err := extractLinuxPDFThumbInput(context.Background(), Input{Data: payload}, 1280, depsPDF)
	if err != nil {
		t.Fatalf("extractLinuxPDFThumbInput data: %v", err)
	}
	if !slices.Equal(gotMem, minimalJPEG) {
		t.Fatalf("unexpected memory pdf jpeg bytes: %x", gotMem)
	}
	if !bytes.Equal(seenPDFBytes, payload) {
		t.Fatalf("temp pdf content mismatch: got %q", seenPDFBytes)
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
