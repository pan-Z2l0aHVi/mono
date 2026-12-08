//go:build linux

// cspell:ignore pdftoppm singlefile pixbuf libgdk libgstreamer

package nativethumb

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"os"
	"os/exec"
	"path/filepath"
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

func TestExtractLinuxStillGdkPixbuf_LiveIfInstalled(t *testing.T) {
	if loadGdkPixbuf() == nil {
		t.Skip("libgdk_pixbuf-2.0.so.0 not installed in test environment")
	}

	// 构造 64x32 蓝色半透明 PNG，验证内存字节与本地文件两种路径均能由 purego GdkPixbuf 正确解码为 JPEG。
	src := image.NewNRGBA(image.Rect(0, 0, 64, 32))
	for y := 0; y < 32; y++ {
		for x := 0; x < 64; x++ {
			src.SetNRGBA(x, y, color.NRGBA{R: 20, G: 120, B: 240, A: 200})
		}
	}
	var pngBuf bytes.Buffer
	if err := png.Encode(&pngBuf, src); err != nil {
		t.Fatal(err)
	}

	// 1. 内存字节路径
	memJPEG, err := Extract(context.Background(), Input{Data: pngBuf.Bytes()}, ModeStill, 32)
	if err != nil {
		t.Fatalf("GdkPixbuf memory decode failed: %v", err)
	}
	img, err := jpeg.Decode(bytes.NewReader(memJPEG))
	if err != nil {
		t.Fatalf("invalid JPEG from memory decode: %v", err)
	}
	if img.Bounds().Dx() != 32 || img.Bounds().Dy() != 16 {
		t.Fatalf("memory decoded size = %dx%d, want 32x16", img.Bounds().Dx(), img.Bounds().Dy())
	}

	// 2. 本地文件路径
	pngPath := filepath.Join(t.TempDir(), "sample.png")
	if err := os.WriteFile(pngPath, pngBuf.Bytes(), 0o600); err != nil {
		t.Fatal(err)
	}
	fileJPEG, err := Extract(context.Background(), Input{FilePath: pngPath}, ModeStill, 32)
	if err != nil {
		t.Fatalf("GdkPixbuf file decode failed: %v", err)
	}
	imgFile, err := jpeg.Decode(bytes.NewReader(fileJPEG))
	if err != nil {
		t.Fatalf("invalid JPEG from file decode: %v", err)
	}
	if imgFile.Bounds().Dx() != 32 || imgFile.Bounds().Dy() != 16 {
		t.Fatalf("file decoded size = %dx%d, want 32x16", imgFile.Bounds().Dx(), imgFile.Bounds().Dy())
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

func TestLoadGStreamerAndGracefulFailure_LiveIfInstalled(t *testing.T) {
	if loadGStreamer() == nil {
		t.Skip("libgstreamer-1.0.so.0 not installed in test environment")
	}
	bogusPath := filepath.Join(t.TempDir(), "not-a-video.mp4")
	if err := os.WriteFile(bogusPath, []byte("not a valid video"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := Extract(context.Background(), Input{FilePath: bogusPath}, ModeVideoFrame, 320); !errors.Is(err, ErrUnsupported) {
		t.Fatalf("bogus video err = %v, want ErrUnsupported", err)
	}
}

func TestExtractLinuxStillGdkPixbuf_WideOver4096InMemory_LiveIfInstalled(t *testing.T) {
	if loadGdkPixbuf() == nil {
		t.Skip("libgdk_pixbuf-2.0.so.0 not installed in test environment")
	}
	// 4200x100 (>4096 edge, 0.42 MP <= 64 MP) in-memory PNG must succeed and scale down to 320px.
	src := image.NewNRGBA(image.Rect(0, 0, 4200, 100))
	for y := 0; y < 100; y++ {
		for x := 0; x < 4200; x++ {
			src.SetNRGBA(x, y, color.NRGBA{R: 180, G: 60, B: 40, A: 255})
		}
	}
	var pngBuf bytes.Buffer
	if err := png.Encode(&pngBuf, src); err != nil {
		t.Fatal(err)
	}
	outJPEG, err := Extract(context.Background(), Input{Data: pngBuf.Bytes()}, ModeStill, 320)
	if err != nil {
		t.Fatalf("GdkPixbuf >4096px memory decode failed: %v", err)
	}
	img, err := jpeg.Decode(bytes.NewReader(outJPEG))
	if err != nil {
		t.Fatalf("invalid JPEG: %v", err)
	}
	if img.Bounds().Dx() != 320 || img.Bounds().Dy() != 8 {
		t.Fatalf("scaled size = %dx%d, want 320x8", img.Bounds().Dx(), img.Bounds().Dy())
	}
}
