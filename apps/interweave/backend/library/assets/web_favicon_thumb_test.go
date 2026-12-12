package assets

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"sync/atomic"
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

func makeTestDibIco(width, height int, fg color.RGBA) []byte {
	xorStride := width * 4
	andStride := ((width + 31) / 32) * 4
	dibSize := 40 + xorStride*height + andStride*height

	buf := new(bytes.Buffer)
	// ICONDIR
	_ = binary.Write(buf, binary.LittleEndian, uint16(0)) // reserved
	_ = binary.Write(buf, binary.LittleEndian, uint16(1)) // type = ICO
	_ = binary.Write(buf, binary.LittleEndian, uint16(1)) // count = 1
	// ICONDIRENTRY
	wByte := byte(width)
	if width == 256 {
		wByte = 0
	}
	hByte := byte(height)
	if height == 256 {
		hByte = 0
	}
	buf.Write([]byte{wByte, hByte, 0, 0})
	_ = binary.Write(buf, binary.LittleEndian, uint16(1))       // planes
	_ = binary.Write(buf, binary.LittleEndian, uint16(32))      // bitCount
	_ = binary.Write(buf, binary.LittleEndian, uint32(dibSize)) // bytesInRes
	_ = binary.Write(buf, binary.LittleEndian, uint32(6+16))    // imageOffset

	// BITMAPINFOHEADER (40 bytes)
	_ = binary.Write(buf, binary.LittleEndian, uint32(40))
	_ = binary.Write(buf, binary.LittleEndian, int32(width))
	_ = binary.Write(buf, binary.LittleEndian, int32(height*2)) // XOR + AND
	_ = binary.Write(buf, binary.LittleEndian, uint16(1))
	_ = binary.Write(buf, binary.LittleEndian, uint16(32))
	_ = binary.Write(buf, binary.LittleEndian, uint32(0)) // BI_RGB
	_ = binary.Write(buf, binary.LittleEndian, uint32(xorStride*height))
	_ = binary.Write(buf, binary.LittleEndian, int32(0))
	_ = binary.Write(buf, binary.LittleEndian, int32(0))
	_ = binary.Write(buf, binary.LittleEndian, uint32(0))
	_ = binary.Write(buf, binary.LittleEndian, uint32(0))

	// Bottom-up 32-bit BGRA: border transparent, center filled with fg.
	for row := height - 1; row >= 0; row-- {
		for col := 0; col < width; col++ {
			if row >= 8 && row < height-8 && col >= 8 && col < width-8 {
				buf.Write([]byte{fg.B, fg.G, fg.R, fg.A})
			} else {
				buf.Write([]byte{0, 0, 0, 0})
			}
		}
	}
	// AND mask (all 0s; 32-bit alpha takes precedence).
	buf.Write(make([]byte, andStride*height))
	return buf.Bytes()
}

func makeTestPNGIco(t *testing.T, size int, fg color.RGBA) []byte {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, size, size))
	for y := 8; y < size-8; y++ {
		for x := 8; x < size-8; x++ {
			img.SetNRGBA(x, y, color.NRGBA{R: fg.R, G: fg.G, B: fg.B, A: 255})
		}
	}
	var pngBuf bytes.Buffer
	if err := png.Encode(&pngBuf, img); err != nil {
		t.Fatalf("png.Encode: %v", err)
	}
	payload := pngBuf.Bytes()

	buf := new(bytes.Buffer)
	_ = binary.Write(buf, binary.LittleEndian, uint16(0))
	_ = binary.Write(buf, binary.LittleEndian, uint16(1))
	_ = binary.Write(buf, binary.LittleEndian, uint16(1))
	wByte := byte(size)
	if size == 256 {
		wByte = 0
	}
	buf.Write([]byte{wByte, wByte, 0, 0})
	_ = binary.Write(buf, binary.LittleEndian, uint16(1))
	_ = binary.Write(buf, binary.LittleEndian, uint16(32))
	_ = binary.Write(buf, binary.LittleEndian, uint32(len(payload)))
	_ = binary.Write(buf, binary.LittleEndian, uint32(6+16))
	buf.Write(payload)
	return buf.Bytes()
}

func TestBuildFaviconThumbnailCompositesTransparentICOOnWhite(t *testing.T) {
	for _, tc := range []struct {
		name string
		raw  []byte
	}{
		{"dib32-ico", makeTestDibIco(32, 32, color.RGBA{R: 20, G: 110, B: 230, A: 255})},
		{"png-ico", makeTestPNGIco(t, 32, color.RGBA{R: 20, G: 110, B: 230, A: 255})},
	} {
		t.Run(tc.name, func(t *testing.T) {
			jpegBytes, err := buildFaviconThumbnailFromBytes(tc.raw, 160)
			if err != nil {
				t.Fatalf("buildFaviconThumbnailFromBytes: %v", err)
			}
			decoded, err := jpeg.Decode(bytes.NewReader(jpegBytes))
			if err != nil {
				t.Fatalf("jpeg.Decode: %v", err)
			}
			// Corner (0,0) was transparent -> must be composited onto white, not black.
			r, g, b, _ := decoded.At(0, 0).RGBA()
			if r>>8 < 245 || g>>8 < 245 || b>>8 < 245 {
				t.Fatalf("corner pixel = (%d,%d,%d), want white >= 245", r>>8, g>>8, b>>8)
			}
			// Center (16,16) must preserve blue-ish foreground.
			cr, _, cb, _ := decoded.At(16, 16).RGBA()
			if cb>>8 < 180 || cr>>8 > 80 {
				t.Fatalf("center pixel = (R=%d,B=%d), want blue foreground", cr>>8, cb>>8)
			}
		})
	}
}

func TestDecodeICORejectsCorruptDataWithoutPanic(t *testing.T) {
	for _, raw := range [][]byte{
		nil,
		{0, 0, 1, 0, 1, 0},
		{0, 0, 1, 0, 1, 0, 16, 16, 0, 0, 1, 0, 32, 0, 0xff, 0xff, 0, 0, 22, 0, 0, 0},
		[]byte("not an ico file at all"),
	} {
		if _, err := decodeICO(raw); err == nil {
			t.Fatalf("expected error for corrupt ICO input len=%d", len(raw))
		}
	}
}

type stubWebFaviconFetcher struct {
	calls atomic.Int32
	data  []byte
	err   error
}

func (s *stubWebFaviconFetcher) GetStreamWithMeta(_ context.Context, _ string) (RemoteStreamResult, error) {
	return RemoteStreamResult{}, errors.New("not implemented")
}

func (s *stubWebFaviconFetcher) FetchWebFavicon(_ context.Context, _ string) ([]byte, string, error) {
	s.calls.Add(1)
	if s.err != nil {
		return nil, "", s.err
	}
	return s.data, "https://example.com/favicon.ico", nil
}

func TestThumbnailStoreWebFaviconCacheAndNegativeCache(t *testing.T) {
	store, err := NewThumbnailStore(t.TempDir())
	if err != nil {
		t.Fatalf("NewThumbnailStore: %v", err)
	}
	defer store.Close()

	icoBytes := makeTestDibIco(32, 32, color.RGBA{R: 30, G: 150, B: 90, A: 255})
	fetcher := &stubWebFaviconFetcher{data: icoBytes}
	store.SetRemoteFetcher(fetcher)

	// 1. First request fetches & caches on disk.
	asset, err := store.GetOrBuildURLThumbnail(context.Background(), "src-web-1", "https://example.com/article", storage.ResourceKindWeb, 160)
	if err != nil {
		t.Fatalf("GetOrBuildURLThumbnail web: %v", err)
	}
	_ = asset.Close()
	if fetcher.calls.Load() != 1 {
		t.Fatalf("calls = %d, want 1", fetcher.calls.Load())
	}

	// 2. Second request hits disk cache with zero network calls.
	asset2, err := store.GetOrBuildURLThumbnail(context.Background(), "src-web-1", "https://example.com/article", storage.ResourceKindWeb, 160)
	if err != nil {
		t.Fatalf("second GetOrBuildURLThumbnail web: %v", err)
	}
	_ = asset2.Close()
	if fetcher.calls.Load() != 1 {
		t.Fatalf("cached calls = %d, want 1", fetcher.calls.Load())
	}

	// 3. Deterministic missing favicon writes negative cache so repeated requests don't re-fetch.
	missFetcher := &stubWebFaviconFetcher{err: ErrUnsupportedThumbnail}
	store.SetRemoteFetcher(missFetcher)
	if _, err := store.GetOrBuildURLThumbnail(context.Background(), "src-web-miss", "https://example.com/no-icon", storage.ResourceKindWeb, 160); err == nil {
		t.Fatalf("expected error for missing favicon")
	}
	if _, err := store.GetOrBuildURLThumbnail(context.Background(), "src-web-miss", "https://example.com/no-icon", storage.ResourceKindWeb, 160); err == nil {
		t.Fatalf("expected error on cached negative hit")
	}
	if missFetcher.calls.Load() != 1 {
		t.Fatalf("negative cache calls = %d, want 1", missFetcher.calls.Load())
	}

	// 4. Undecodable favicon bytes write negative cache via ErrUnsupportedThumbnail.
	corruptFetcher := &stubWebFaviconFetcher{data: []byte("not-a-valid-image")}
	store.SetRemoteFetcher(corruptFetcher)
	if _, err := store.GetOrBuildURLThumbnail(context.Background(), "src-web-corrupt", "https://example.com/corrupt-icon", storage.ResourceKindWeb, 160); err == nil {
		t.Fatalf("expected error for corrupt favicon bytes")
	}
	if _, err := store.GetOrBuildURLThumbnail(context.Background(), "src-web-corrupt", "https://example.com/corrupt-icon", storage.ResourceKindWeb, 160); err == nil {
		t.Fatalf("expected cached error for corrupt favicon bytes")
	}
	if corruptFetcher.calls.Load() != 1 {
		t.Fatalf("corrupt favicon negative cache calls = %d, want 1", corruptFetcher.calls.Load())
	}

	// 5. Transient fetch error does NOT write persistent negative cache; retry succeeds after recovery.
	transientFetcher := &stubWebFaviconFetcher{err: errors.New("remote: transient favicon fetch error: 503")}
	store.SetRemoteFetcher(transientFetcher)
	if _, err := store.GetOrBuildURLThumbnail(context.Background(), "src-web-flaky", "https://example.com/flaky", storage.ResourceKindWeb, 160); err == nil {
		t.Fatalf("expected error on transient failure")
	}
	transientFetcher.err = nil
	transientFetcher.data = icoBytes
	assetRecovered, err := store.GetOrBuildURLThumbnail(context.Background(), "src-web-flaky", "https://example.com/flaky", storage.ResourceKindWeb, 160)
	if err != nil {
		t.Fatalf("expected recovery after transient failure, got %v", err)
	}
	_ = assetRecovered.Close()
	if transientFetcher.calls.Load() != 2 {
		t.Fatalf("transient recovery calls = %d, want 2", transientFetcher.calls.Load())
	}
}
