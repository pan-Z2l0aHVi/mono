//go:build linux && (amd64 || arm64)

// cspell:ignore pixbuf libgdk libgstreamer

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
	"path/filepath"
	"testing"
)

func TestExtractLinuxStillGdkPixbuf_LiveIfInstalled(t *testing.T) {
	if loadGdkPixbuf() == nil {
		t.Skip("libgdk_pixbuf-2.0.so.0 not installed in test environment")
	}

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
