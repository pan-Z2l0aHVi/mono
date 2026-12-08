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
