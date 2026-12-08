package nativethumb

import (
	"bytes"
	"image"
	"image/color"
	"image/jpeg"
	"testing"
)

func TestBGRAToThumbnailJPEGHandlesBGRXAndDownscales(t *testing.T) {
	// 640x360 BGRX（全部 alpha == 0），期望按不透明 RGB 编码并等比缩放到 320x180。
	w, h := 640, 360
	pixels := make([]byte, w*h*4)
	for i := 0; i < len(pixels); i += 4 {
		pixels[i+0] = 20  // B
		pixels[i+1] = 180 // G
		pixels[i+2] = 240 // R
		pixels[i+3] = 0   // X (alpha=0)
	}

	jpg, err := bgraToThumbnailJPEG(pixels, w, h, 320)
	if err != nil {
		t.Fatalf("bgraToThumbnailJPEG error: %v", err)
	}
	img, err := jpeg.Decode(bytes.NewReader(jpg))
	if err != nil {
		t.Fatalf("decode output jpeg: %v", err)
	}
	if img.Bounds().Dx() != 320 || img.Bounds().Dy() != 180 {
		t.Fatalf("expected 320x180, got %dx%d", img.Bounds().Dx(), img.Bounds().Dy())
	}
	r, g, b, _ := img.At(160, 90).RGBA()
	if (r>>8) < 200 || (g>>8) < 150 || (b>>8) > 60 {
		t.Fatalf("expected warm orange-ish opaque pixel, got R=%d G=%d B=%d", r>>8, g>>8, b>>8)
	}
}

func TestBGRAToThumbnailJPEGCompositesPremulBGRAAndGuardsMaxDimension(t *testing.T) {
	w, h := 16, 16
	pixels := make([]byte, w*h*4)
	for i := 0; i < len(pixels); i += 4 {
		pixels[i+0] = 0   // B
		pixels[i+1] = 0   // G
		pixels[i+2] = 100 // R (premultiplied)
		pixels[i+3] = 128 // A
	}
	jpg, err := bgraToThumbnailJPEG(pixels, w, h, 320)
	if err != nil {
		t.Fatalf("bgraToThumbnailJPEG premultiplied error: %v", err)
	}
	if _, err := jpeg.Decode(bytes.NewReader(jpg)); err != nil {
		t.Fatal("expected valid thumbnail jpeg")
	}

	// 超出 4096px 保护阈值应被拒绝。
	if _, err := bgraToThumbnailJPEG(make([]byte, 4), 4097, 1, 320); err == nil {
		t.Fatal("expected oversized bitmap to be rejected")
	}
}

func TestIsLikelyBlackFrame(t *testing.T) {
	black := image.NewRGBA(image.Rect(0, 0, 16, 16))
	for y := 0; y < 16; y++ {
		for x := 0; x < 16; x++ {
			black.SetRGBA(x, y, color.RGBA{R: 5, G: 5, B: 5, A: 255})
		}
	}
	if !isLikelyBlackFrame(black) {
		t.Fatal("expected dark frame to be detected as black")
	}
	bright := image.NewRGBA(image.Rect(0, 0, 16, 16))
	for y := 0; y < 16; y++ {
		for x := 0; x < 16; x++ {
			bright.SetRGBA(x, y, color.RGBA{R: 180, G: 180, B: 180, A: 255})
		}
	}
	if isLikelyBlackFrame(bright) {
		t.Fatal("expected bright frame not to be detected as black")
	}
}
