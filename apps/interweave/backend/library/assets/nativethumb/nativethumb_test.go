package nativethumb

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/color"
	"image/jpeg"
	"testing"
)

func TestValidateLoopbackURL(t *testing.T) {
	if err := ValidateLoopbackURL("http://127.0.0.1:43210/t/deadbeef/video.mp4"); err != nil {
		t.Fatalf("unexpected error for valid loopback url: %v", err)
	}
	for _, bad := range []string{
		"https://127.0.0.1:43210/t/deadbeef/video.mp4",
		"http://127.0.0.1.evil.com:43210/t/deadbeef/video.mp4",
		"http://127.0.0.1@evil.com:43210/t/deadbeef/video.mp4",
		"http://localhost:43210/t/deadbeef/video.mp4",
		"http://127.0.0.1/t/deadbeef/video.mp4",
		"http://127.0.0.1:43210/other/deadbeef/video.mp4",
	} {
		if err := ValidateLoopbackURL(bad); err == nil {
			t.Fatalf("expected %q to fail validation", bad)
		}
		if _, err := Extract(context.Background(), Input{LoopbackURL: bad}, ModeVideoFrame, 320); !errors.Is(err, ErrUnsupported) {
			t.Fatalf("Extract(%q) err=%v, want ErrUnsupported", bad, err)
		}
	}
}

func TestSampleTimestamps(t *testing.T) {
	unknown := SampleTimestamps(0)
	if unknown[0] != 1.0 || unknown[1] != 3.0 {
		t.Fatalf("unknown duration timestamps=%v, want [1 3]", unknown)
	}
	short := SampleTimestamps(4.0)
	if short[0] != 0.4 || short[1] != 1.0 {
		t.Fatalf("short duration timestamps=%v, want [0.4 1.0]", short)
	}
	long := SampleTimestamps(60.0)
	if long[0] != 1.0 || long[1] != 3.0 {
		t.Fatalf("long duration timestamps=%v, want [1 3]", long)
	}
}

func TestIsBlackImageAndResize(t *testing.T) {
	black := image.NewRGBA(image.Rect(0, 0, 64, 64))
	if !IsBlackImage(black) {
		t.Fatal("expected black image to be detected as black")
	}

	bright := image.NewRGBA(image.Rect(0, 0, 800, 400))
	for y := 0; y < 400; y++ {
		for x := 0; x < 800; x++ {
			bright.SetRGBA(x, y, color.RGBA{R: 200, G: 180, B: 160, A: 255})
		}
	}
	if IsBlackImage(bright) {
		t.Fatal("expected bright image not to be detected as black")
	}

	encoded, err := ResizeAndEncodeJPEG(bright, 320, DefaultJPEGQuality)
	if err != nil {
		t.Fatal(err)
	}
	if IsBlackJPEG(encoded) {
		t.Fatal("expected bright JPEG not to be black")
	}
	cfg, err := jpeg.DecodeConfig(bytes.NewReader(encoded))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Width != 320 || cfg.Height != 160 {
		t.Fatalf("resized dims=%dx%d, want 320x160", cfg.Width, cfg.Height)
	}
}
