package assets

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/jpeg"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

type stubRemoteAudioFetcher struct {
	artwork []byte
	calls   int
}

func (s *stubRemoteAudioFetcher) GetStreamWithMeta(ctx context.Context, targetURL string) (RemoteStreamResult, error) {
	return RemoteStreamResult{}, ErrUnsupportedThumbnail
}

func (s *stubRemoteAudioFetcher) FetchAudioArtwork(ctx context.Context, targetURL string) ([]byte, error) {
	s.calls++
	return s.artwork, nil
}

func makeSmallTestJPEG(t *testing.T) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 64, 64))
	for y := range 64 {
		for x := range 64 {
			img.Set(x, y, color.RGBA{R: 120, G: 180, B: 240, A: 255})
		}
	}
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: 85}); err != nil {
		t.Fatalf("encode test jpeg: %v", err)
	}
	return buf.Bytes()
}

func TestThumbnailStoreURLAudioArtworkOnDemand(t *testing.T) {
	store, err := NewThumbnailStore(t.TempDir())
	if err != nil {
		t.Fatalf("NewThumbnailStore: %v", err)
	}
	defer store.Close()

	fetcher := &stubRemoteAudioFetcher{artwork: makeSmallTestJPEG(t)}
	store.SetRemoteFetcher(fetcher)

	asset, err := store.GetOrBuildURLThumbnail(context.Background(), "src-audio-1", "https://cdn.example.com/song.mp3", storage.ResourceKindAudio, 256)
	if err != nil {
		t.Fatalf("GetOrBuildURLThumbnail audio error: %v", err)
	}
	_ = asset.Close()
	if fetcher.calls != 1 {
		t.Fatalf("FetchAudioArtwork calls=%d, want 1", fetcher.calls)
	}

	// 二次请求命中磁盘缓存，不再回源。
	asset2, err := store.GetOrBuildURLThumbnail(context.Background(), "src-audio-1", "https://cdn.example.com/song.mp3", storage.ResourceKindAudio, 256)
	if err != nil {
		t.Fatalf("second GetOrBuildURLThumbnail audio error: %v", err)
	}
	_ = asset2.Close()
	if fetcher.calls != 1 {
		t.Fatalf("second call should hit cache, calls=%d, want 1", fetcher.calls)
	}
}

func TestPendingPreviewRegistryAndHandlerServePendingURLThumbnail(t *testing.T) {
	jpegBytes := makeSmallTestJPEG(t)
	store, err := NewThumbnailStore(t.TempDir())
	if err != nil {
		t.Fatalf("NewThumbnailStore: %v", err)
	}
	defer store.Close()

	store.SetRemoteFetcher(&stubImageStreamFetcher{data: jpegBytes})
	reg := NewPendingPreviewRegistry()
	token, err := reg.Register("https://cdn.example.com/wallpaper.jpg")
	if err != nil {
		t.Fatalf("Register URL failed: %v", err)
	}

	handler := NewHandler(storage.SourceStore{}, nil, reg, store, nil)

	// 缩略图路由应成功返回 JPEG
	req := httptest.NewRequest(http.MethodGet, PendingThumbnailPathPrefix+token+"?size=256", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("pending URL thumbnail status=%d, want 200", rec.Code)
	}
	if ct := rec.Header().Get("Content-Type"); ct != "image/jpeg" {
		t.Fatalf("pending URL thumbnail Content-Type=%q, want image/jpeg", ct)
	}

	// 原文媒体路由应拒绝 URL token
	mediaReq := httptest.NewRequest(http.MethodGet, PendingPathPrefix+token, nil)
	mediaRec := httptest.NewRecorder()
	handler.ServeHTTP(mediaRec, mediaReq)
	if mediaRec.Code != http.StatusNotFound {
		t.Fatalf("pending URL media route status=%d, want 404", mediaRec.Code)
	}
}

type stubImageStreamFetcher struct {
	data []byte
}

func (s *stubImageStreamFetcher) GetStreamWithMeta(ctx context.Context, targetURL string) (RemoteStreamResult, error) {
	return RemoteStreamResult{
		Body:          ioNopCloser{bytes.NewReader(s.data)},
		ContentType:   "image/jpeg",
		ContentLength: int64(len(s.data)),
		StatusCode:    http.StatusOK,
	}, nil
}

type ioNopCloser struct{ *bytes.Reader }

func (ioNopCloser) Close() error { return nil }
