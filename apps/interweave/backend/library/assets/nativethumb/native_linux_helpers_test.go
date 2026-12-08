// cspell:ignore Strided pixbuf rowstride

package nativethumb

import (
	"image/color"
	"strings"
	"testing"
)

func TestFilePathToURI_EscapesSpecialChars(t *testing.T) {
	uri, err := filePathToURI("/tmp/video #1 \"quoted\" ! bang.mp4")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !strings.HasPrefix(uri, "file:///") {
		t.Fatalf("uri = %q, want file:/// prefix", uri)
	}
	if strings.ContainsAny(uri, " \"#") {
		t.Fatalf("uri must percent-encode spaces, quotes, and #: %q", uri)
	}
}

func TestRGB24StridedToRGBA(t *testing.T) {
	// 1x2 image => minRow=3, default 4-byte aligned stride=4
	src := []byte{
		10, 20, 30, 0x99, // row 0 + 1 byte padding
		40, 50, 60, 0xAA, // row 1 + 1 byte padding
	}
	img, err := rgb24StridedToRGBA(src, 1, 2, 0)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if got := img.RGBAAt(0, 0); got != (color.RGBA{10, 20, 30, 255}) {
		t.Fatalf("pixel(0,0) = %v", got)
	}
	if got := img.RGBAAt(0, 1); got != (color.RGBA{40, 50, 60, 255}) {
		t.Fatalf("pixel(0,1) = %v", got)
	}
}

func TestGdkPixbufToRGBA_RGBAndAlphaComposite(t *testing.T) {
	// 2x1 RGBA: (0,0)=transparent black -> white; (1,0)=50% red -> pink-ish over white
	pixels := []byte{
		0, 0, 0, 0,
		255, 0, 0, 128,
	}
	img, err := gdkPixbufToRGBA(pixels, 2, 1, 8, 4)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if got := img.RGBAAt(0, 0); got != (color.RGBA{255, 255, 255, 255}) {
		t.Fatalf("transparent pixel = %v, want white", got)
	}
	p1 := img.RGBAAt(1, 0)
	if p1.R != 255 || p1.G < 120 || p1.G > 135 || p1.B < 120 || p1.B > 135 || p1.A != 255 {
		t.Fatalf("semi-transparent red over white = %v", p1)
	}

	// Reject unsupported channel counts
	if _, err := gdkPixbufToRGBA(pixels, 2, 1, 8, 2); err == nil {
		t.Fatal("expected error for 2-channel pixbuf")
	}
}

func TestRGB24StridedToRGBA_NonMultipleOf4ExplicitStride(t *testing.T) {
	// 5x3 RGB24 with tightly packed stride=15 (not 4-byte aligned)
	tight := make([]byte, 15*3)
	// row 1, col 0 => R=11,G=22,B=33
	tight[15+0], tight[15+1], tight[15+2] = 11, 22, 33
	// row 2, col 4 => R=44,G=55,B=66
	tight[30+12], tight[30+13], tight[30+14] = 44, 55, 66
	imgTight, err := rgb24StridedToRGBA(tight, 5, 3, 15)
	if err != nil {
		t.Fatalf("tight stride=15 failed: %v", err)
	}
	if got := imgTight.RGBAAt(0, 1); got != (color.RGBA{11, 22, 33, 255}) {
		t.Fatalf("tight row 1 col 0 = %v", got)
	}
	if got := imgTight.RGBAAt(4, 2); got != (color.RGBA{44, 55, 66, 255}) {
		t.Fatalf("tight row 2 col 4 = %v", got)
	}

	// 5x3 RGB24 with 64-byte aligned stride
	aligned := make([]byte, 64*3)
	aligned[64+0], aligned[64+1], aligned[64+2] = 77, 88, 99
	imgAligned, err := rgb24StridedToRGBA(aligned, 5, 3, 64)
	if err != nil {
		t.Fatalf("aligned stride=64 failed: %v", err)
	}
	if got := imgAligned.RGBAAt(0, 1); got != (color.RGBA{77, 88, 99, 255}) {
		t.Fatalf("aligned row 1 col 0 = %v", got)
	}
}
