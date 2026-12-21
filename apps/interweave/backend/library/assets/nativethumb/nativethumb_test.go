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

func TestSampleTimestampsForModeRandom(t *testing.T) {
	if got := SampleTimestampsForMode(60.0, false); got != SampleTimestamps(60.0) {
		t.Fatalf("randomFrame=false got %v, want %v", got, SampleTimestamps(60.0))
	}

	// 已知时长：t1 位于 [0.10*d, 0.85*d)，t2 也在 [0.10*d, 0.85*d)。
	for _, d := range []float64{2.0, 10.0, 120.0} {
		minT := d * 0.10
		maxT := d * 0.85
		for range 50 {
			ts := SampleTimestampsForMode(d, true)
			if ts[0] < minT || ts[0] >= maxT {
				t.Fatalf("duration=%v t1=%v out of [%v, %v)", d, ts[0], minT, maxT)
			}
			if ts[1] < minT || ts[1] >= maxT {
				t.Fatalf("duration=%v t2=%v out of [%v, %v)", d, ts[1], minT, maxT)
			}

		}
	}

	// 未知时长：t1 位于 [0.5, 3.0)，t2 为 t1 ± 1.0 且收敛于 [0.5, 3.0]（与 t1 不同）。
	for range 50 {
		ts := SampleTimestampsForMode(0, true)
		if ts[0] < 0.5 || ts[0] >= 3.0 {
			t.Fatalf("unknown duration t1=%v out of [0.5, 3.0)", ts[0])
		}
		if ts[1] < 0.5 || ts[1] >= 3.0 || ts[1] == ts[0] {
			t.Fatalf("unknown duration t2=%v invalid for t1=%v", ts[1], ts[0])
		}
	}
}
