// cspell:ignore bgrx Strided scanline

package nativethumb

import (
	"bytes"
	"image"
	"image/color"
	"math"
	"testing"
)

func TestBGRXStridedToRGBA_TopDownWithPadding(t *testing.T) {
	// 2x2 frame, stride=12 (4 bytes padding per row), A=0 (BGRX)
	src := make([]byte, 24)
	// row 0: pixel(0,0)=R=10,G=20,B=30; pixel(1,0)=R=40,G=50,B=60
	src[0], src[1], src[2], src[3] = 30, 20, 10, 0
	src[4], src[5], src[6], src[7] = 60, 50, 40, 0
	// row 1: pixel(0,1)=R=70,G=80,B=90; pixel(1,1)=R=100,G=110,B=120
	src[12], src[13], src[14], src[15] = 90, 80, 70, 0
	src[16], src[17], src[18], src[19] = 120, 110, 100, 0

	img, err := bgrxStridedToRGBA(src, 2, 2, 12)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if got := img.RGBAAt(0, 0); got != (color.RGBA{10, 20, 30, 255}) {
		t.Fatalf("pixel(0,0) = %v, want {10 20 30 255}", got)
	}
	if got := img.RGBAAt(1, 1); got != (color.RGBA{100, 110, 120, 255}) {
		t.Fatalf("pixel(1,1) = %v, want {100 110 120 255}", got)
	}
}

func TestBGRXStridedToRGBA_BottomUpNegativeStride(t *testing.T) {
	// 1x2 frame, stride=-4 => src row 0 is visual bottom (y=1), src row 1 is visual top (y=0)
	src := []byte{
		1, 2, 3, 0, // visual y=1 => R=3,G=2,B=1
		4, 5, 6, 0, // visual y=0 => R=6,G=5,B=4
	}
	img, err := bgrxStridedToRGBA(src, 1, 2, -4)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if got := img.RGBAAt(0, 0); got != (color.RGBA{6, 5, 4, 255}) {
		t.Fatalf("top pixel = %v, want {6 5 4 255}", got)
	}
	if got := img.RGBAAt(0, 1); got != (color.RGBA{3, 2, 1, 255}) {
		t.Fatalf("bottom pixel = %v, want {3 2 1 255}", got)
	}
}

func TestScanlineWindow(t *testing.T) {
	// top-down: height=3, absPitch=12, rowBytes=8 => offset=0, span=2*12+8=32
	if off, span := scanlineWindow(3, 12, 8, 12); off != 0 || span != 32 {
		t.Fatalf("top-down scanlineWindow = (%d, %d), want (0, 32)", off, span)
	}
	// bottom-up: height=3, absPitch=12, rowBytes=8 => offset=24, span=32
	if off, span := scanlineWindow(3, 12, 8, -12); off != 24 || span != 32 {
		t.Fatalf("bottom-up scanlineWindow = (%d, %d), want (24, 32)", off, span)
	}
}

func TestBGRXScanlineToRGBA_MatchesBottomUpStridedLayout(t *testing.T) {
	// 同一份 bottom-up 2x2 缓冲（含每行 4 字节 padding，absPitch=12）：
	// 内存低地址 [0..11] 存视觉底行 (y=1)，内存高地址 [12..23] 存视觉顶行 (y=0)。
	// - IMFMediaBuffer::Lock 返回 pData=&buf[0]，defaultStride=-12；
	// - IMF2DBuffer::Lock2D 返回 pbScanline0=&buf[12]（视觉顶行），pitch=-12。
	buf := make([]byte, 24)
	// visual y=1 (bottom row, offset 0): (0,1)=R=70,G=80,B=90; (1,1)=R=100,G=110,B=120
	buf[0], buf[1], buf[2], buf[3] = 90, 80, 70, 0
	buf[4], buf[5], buf[6], buf[7] = 120, 110, 100, 0
	// visual y=0 (top row, offset 12): (0,0)=R=10,G=20,B=30; (1,0)=R=40,G=50,B=60
	buf[12], buf[13], buf[14], buf[15] = 30, 20, 10, 0
	buf[16], buf[17], buf[18], buf[19] = 60, 50, 40, 0

	fromLock, err := bgrxStridedToRGBA(buf, 2, 2, -12)
	if err != nil {
		t.Fatalf("bgrxStridedToRGBA failed: %v", err)
	}
	fromLock2D, err := bgrxScanlineToRGBA(buf, 12, 2, 2, -12)
	if err != nil {
		t.Fatalf("bgrxScanlineToRGBA failed: %v", err)
	}
	if !bytes.Equal(fromLock.Pix, fromLock2D.Pix) {
		t.Fatalf("Lock and Lock2D bottom-up outputs differ:\nLock:   %v\nLock2D: %v", fromLock.Pix, fromLock2D.Pix)
	}
	if got := fromLock2D.RGBAAt(0, 0); got != (color.RGBA{10, 20, 30, 255}) {
		t.Fatalf("top-left pixel = %v, want {10 20 30 255}", got)
	}
	if got := fromLock2D.RGBAAt(1, 1); got != (color.RGBA{100, 110, 120, 255}) {
		t.Fatalf("bottom-right pixel = %v, want {100 110 120 255}", got)
	}
}

func TestBGRXStridedToRGBA_RejectsInvalidInputs(t *testing.T) {
	if _, err := bgrxStridedToRGBA(make([]byte, 16), 0, 2, 8); err == nil {
		t.Fatal("expected error for zero width")
	}
	if _, err := bgrxStridedToRGBA(make([]byte, 16), 2, 2, 4); err == nil {
		t.Fatal("expected error for stride smaller than width*4")
	}
	if _, err := bgrxStridedToRGBA(make([]byte, 8), 2, 2, 8); err == nil {
		t.Fatal("expected error for truncated buffer")
	}
	if _, err := bgrxScanlineToRGBA(make([]byte, 16), 4, 2, 2, -8); err == nil {
		t.Fatal("expected error for out-of-bounds negative pitch scanline")
	}
}

func TestRotateRGBA(t *testing.T) {
	// 2x1 image: (0,0)=Red, (1,0)=Blue
	src := image.NewRGBA(image.Rect(0, 0, 2, 1))
	red := color.RGBA{255, 0, 0, 255}
	blue := color.RGBA{0, 0, 255, 255}
	src.SetRGBA(0, 0, red)
	src.SetRGBA(1, 0, blue)

	r90 := rotateRGBA(src, 90)
	if r90.Bounds().Dx() != 1 || r90.Bounds().Dy() != 2 {
		t.Fatalf("90 deg bounds = %v, want 1x2", r90.Bounds())
	}
	if r90.RGBAAt(0, 0) != red || r90.RGBAAt(0, 1) != blue {
		t.Fatalf("90 deg pixels = (%v, %v)", r90.RGBAAt(0, 0), r90.RGBAAt(0, 1))
	}

	r180 := rotateRGBA(src, 180)
	if r180.RGBAAt(0, 0) != blue || r180.RGBAAt(1, 0) != red {
		t.Fatalf("180 deg pixels = (%v, %v)", r180.RGBAAt(0, 0), r180.RGBAAt(1, 0))
	}

	r270 := rotateRGBA(src, 270)
	if r270.Bounds().Dx() != 1 || r270.Bounds().Dy() != 2 {
		t.Fatalf("270 deg bounds = %v, want 1x2", r270.Bounds())
	}
	if r270.RGBAAt(0, 0) != blue || r270.RGBAAt(0, 1) != red {
		t.Fatalf("270 deg pixels = (%v, %v)", r270.RGBAAt(0, 0), r270.RGBAAt(0, 1))
	}
}

func TestFitPDFRenderSize(t *testing.T) {
	w, h, ok := fitPDFRenderSize(595, 842, 1280)
	if !ok || h != 1280 || w != 905 {
		t.Fatalf("A4 portrait = (%d,%d,%v), want (905,1280,true)", w, h, ok)
	}
	w, h, ok = fitPDFRenderSize(10000, 10, 1280)
	if !ok || w != 1280 || h != 1 {
		t.Fatalf("ultra-wide = (%d,%d,%v), want (1280,1,true)", w, h, ok)
	}
	if _, _, ok := fitPDFRenderSize(float32(math.NaN()), 100, 320); ok {
		t.Fatal("expected NaN page width to fail")
	}
	if _, _, ok := fitPDFRenderSize(0, 100, 320); ok {
		t.Fatal("expected zero page width to fail")
	}
}

func TestFitWICScaleSize(t *testing.T) {
	w, h, scaled, ok := fitWICScaleSize(200, 100, 320)
	if !ok || scaled || w != 200 || h != 100 {
		t.Fatalf("small image = (%d,%d,%v,%v)", w, h, scaled, ok)
	}
	w, h, scaled, ok = fitWICScaleSize(4000, 2000, 1280)
	if !ok || !scaled || w != 1280 || h != 640 {
		t.Fatalf("large image = (%d,%d,%v,%v)", w, h, scaled, ok)
	}
	if _, _, _, ok := fitWICScaleSize(10000, 10000, 1280); ok {
		t.Fatal("expected >64MP image to be rejected")
	}
}
