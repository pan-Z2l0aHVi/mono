package assets

import (
	"bytes"
	"context"
	"errors"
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

func TestHandlerServesExtensionlessPendingURLThumbnailViaProbedKindResolver(t *testing.T) {
	jpegBytes := makeSmallTestJPEG(t)
	store, err := NewThumbnailStore(t.TempDir())
	if err != nil {
		t.Fatalf("NewThumbnailStore: %v", err)
	}
	defer store.Close()

	store.SetRemoteFetcher(&stubImageStreamFetcher{data: jpegBytes})
	reg := NewPendingPreviewRegistry()
	extensionlessURL := "https://images.unsplash.com/photo-1700000000000-abcdef"
	token, err := reg.Register(extensionlessURL)
	if err != nil {
		t.Fatalf("Register extensionless URL failed: %v", err)
	}

	handler := NewHandler(storage.SourceStore{}, nil, reg, store, nil)

	// 未注入探测解析器时，无扩展名 URL 保持 404
	reqBefore := httptest.NewRequest(http.MethodGet, PendingThumbnailPathPrefix+token+"?size=256", nil)
	recBefore := httptest.NewRecorder()
	handler.ServeHTTP(recBefore, reqBefore)
	if recBefore.Code != http.StatusNotFound {
		t.Fatalf("without resolver status=%d, want 404", recBefore.Code)
	}

	// 注入探测缓存解析器命中 image 后，应正常返回后端缩略图
	handler.SetPendingURLKindResolver(func(location string) (storage.ResourceKind, bool) {
		if location == extensionlessURL {
			return storage.ResourceKindImage, true
		}
		return storage.ResourceKindWeb, false
	})
	reqAfter := httptest.NewRequest(http.MethodGet, PendingThumbnailPathPrefix+token+"?size=256", nil)
	recAfter := httptest.NewRecorder()
	handler.ServeHTTP(recAfter, reqAfter)
	if recAfter.Code != http.StatusOK {
		t.Fatalf("with resolver status=%d, want 200", recAfter.Code)
	}
	if ct := recAfter.Header().Get("Content-Type"); ct != "image/jpeg" {
		t.Fatalf("with resolver Content-Type=%q, want image/jpeg", ct)
	}
}

func TestGetOrBuildURLThumbnailAudioDecodeFailureRecordsNegativeCache(t *testing.T) {
	store, err := NewThumbnailStore(t.TempDir())
	if err != nil {
		t.Fatalf("NewThumbnailStore: %v", err)
	}
	defer store.Close()

	fetcher := &stubRemoteAudioFetcher{artwork: []byte("not-a-valid-image-payload")}
	store.SetRemoteFetcher(fetcher)

	// 首次请求解码失败，应返回 ErrUnsupportedThumbnail 并记录负缓存。
	asset, err := store.GetOrBuildURLThumbnail(context.Background(), "src-audio-bad", "https://cdn.example.com/corrupt.mp3", storage.ResourceKindAudio, 256)
	if !errors.Is(err, ErrUnsupportedThumbnail) {
		t.Fatalf("corrupt audio artwork err=%v, want ErrUnsupportedThumbnail", err)
	}
	if asset != nil {
		_ = asset.Close()
	}
	if fetcher.calls != 1 {
		t.Fatalf("FetchAudioArtwork calls=%d, want 1", fetcher.calls)
	}

	// 二次请求应命中负缓存，直接返回 ErrUnsupportedThumbnail 且不再重复拉取整段音频。
	asset2, err := store.GetOrBuildURLThumbnail(context.Background(), "src-audio-bad", "https://cdn.example.com/corrupt.mp3", storage.ResourceKindAudio, 256)
	if !errors.Is(err, ErrUnsupportedThumbnail) {
		t.Fatalf("second corrupt audio artwork err=%v, want ErrUnsupportedThumbnail", err)
	}
	if asset2 != nil {
		_ = asset2.Close()
	}
	if fetcher.calls != 1 {
		t.Fatalf("expected negative cache hit without re-fetching audio, calls=%d, want 1", fetcher.calls)
	}
}
