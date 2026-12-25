package assets

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/jpeg"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

func makeValidTestJPEG(t *testing.T, w, h int, c color.RGBA) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.SetRGBA(x, y, c)
		}
	}
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: 80}); err != nil {
		t.Fatalf("encode jpeg: %v", err)
	}
	return buf.Bytes()
}

func stubNativeExtractor(t *testing.T, fn nativeThumbnailExtractor) {
	t.Helper()
	orig := extractNativeThumbnailFn
	extractNativeThumbnailFn = fn
	t.Cleanup(func() { extractNativeThumbnailFn = orig })
}

func TestVideoThumbnailNativeExtractionNegativeCacheAndPureHead(t *testing.T) {
	dir := t.TempDir()
	videoPath := filepath.Join(dir, "clip.mp4")
	if err := os.WriteFile(videoPath, []byte("fake mp4 bytes"), 0o600); err != nil {
		t.Fatal(err)
	}

	var calls atomic.Int32
	stubNativeExtractor(t, func(ctx context.Context, path string, mode nativeThumbMode, maxEdge int) ([]byte, error) {
		calls.Add(1)
		if mode != nativeThumbVideoFrame {
			t.Errorf("expected nativeThumbVideoFrame for .mp4")
		}
		return makeValidTestJPEG(t, 160, 90, color.RGBA{R: 30, G: 120, B: 200, A: 255}), nil
	})

	store, err := NewThumbnailStore(filepath.Join(dir, "thumbnails"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	src := storage.SourceModel{ID: "src-vid", Type: storage.SourceTypeFile, Location: videoPath, Available: true}
	h := NewHandler(stubSourceStore{sources: map[string]storage.SourceModel{src.ID: src}}, nil, NewPendingPreviewRegistry(), store, nil)
	defer h.Close()

	// 未缓存时 HEAD 必须返回 404 且绝不触发原生抽帧。
	headRec := httptest.NewRecorder()
	h.ServeHTTP(headRec, httptest.NewRequest(http.MethodHead, ThumbnailPathPrefix+src.ID, nil))
	if headRec.Code != http.StatusNotFound {
		t.Fatalf("expected 404 on uncached HEAD, got %d", headRec.Code)
	}
	if calls.Load() != 0 {
		t.Fatalf("HEAD must not trigger native extraction, got %d calls", calls.Load())
	}

	// GET 触发原生抽帧并落盘。
	getRec := httptest.NewRecorder()
	h.ServeHTTP(getRec, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+src.ID, nil))
	if getRec.Code != http.StatusOK || getRec.Header().Get("Content-Type") != "image/jpeg" {
		t.Fatalf("expected 200 image/jpeg, got %d %q", getRec.Code, getRec.Header().Get("Content-Type"))
	}
	if calls.Load() != 1 {
		t.Fatalf("expected 1 native call, got %d", calls.Load())
	}

	// 落盘后 HEAD 返回 200。
	headRec2 := httptest.NewRecorder()
	h.ServeHTTP(headRec2, httptest.NewRequest(http.MethodHead, ThumbnailPathPrefix+src.ID, nil))
	if headRec2.Code != http.StatusOK {
		t.Fatalf("expected 200 on cached HEAD, got %d", headRec2.Code)
	}
	if calls.Load() != 1 {
		t.Fatalf("cached HEAD must not re-extract, got %d calls", calls.Load())
	}
}

func TestVideoNativeFailureUsesNegativeCache(t *testing.T) {
	dir := t.TempDir()
	videoPath := filepath.Join(dir, "broken.mkv")
	if err := os.WriteFile(videoPath, []byte("corrupt"), 0o600); err != nil {
		t.Fatal(err)
	}

	var calls atomic.Int32
	stubNativeExtractor(t, func(ctx context.Context, path string, mode nativeThumbMode, maxEdge int) ([]byte, error) {
		calls.Add(1)
		return nil, ErrUnsupportedThumbnail
	})

	store, err := NewThumbnailStore(filepath.Join(dir, "thumbnails"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	src := storage.SourceModel{ID: "src-bad-vid", Type: storage.SourceTypeFile, Location: videoPath, Available: true}
	h := NewHandler(stubSourceStore{sources: map[string]storage.SourceModel{src.ID: src}}, nil, NewPendingPreviewRegistry(), store, nil)
	defer h.Close()

	for i := 0; i < 3; i++ {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+src.ID, nil))
		if rec.Code != http.StatusNotFound {
			t.Fatalf("attempt %d: expected 404, got %d", i, rec.Code)
		}
	}
	if calls.Load() != 1 {
		t.Fatalf("negative cache should suppress repeated native calls, got %d", calls.Load())
	}
}

func TestPendingThumbnailHandoffAndUnifiedSingleflight(t *testing.T) {
	dir := t.TempDir()
	videoPath := filepath.Join(dir, "import.mov")
	if err := os.WriteFile(videoPath, []byte("mov data"), 0o600); err != nil {
		t.Fatal(err)
	}
	txtPath := filepath.Join(dir, "note.txt")
	if err := os.WriteFile(txtPath, []byte("hello"), 0o600); err != nil {
		t.Fatal(err)
	}

	var calls atomic.Int32
	entered := make(chan struct{}, 2)
	release := make(chan struct{})
	stubNativeExtractor(t, func(ctx context.Context, path string, mode nativeThumbMode, maxEdge int) ([]byte, error) {
		calls.Add(1)
		entered <- struct{}{}
		<-release
		return makeValidTestJPEG(t, 120, 90, color.RGBA{R: 50, G: 200, B: 80, A: 255}), nil
	})

	store, err := NewThumbnailStore(filepath.Join(dir, "thumbnails"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	previews := NewPendingPreviewRegistry()
	vidTok, err := previews.Register(videoPath)
	if err != nil {
		t.Fatal(err)
	}
	txtTok, err := previews.Register(txtPath)
	if err != nil {
		t.Fatal(err)
	}

	src := storage.SourceModel{ID: "src-imported", Type: storage.SourceTypeFile, Location: videoPath, Available: true}
	h := NewHandler(stubSourceStore{sources: map[string]storage.SourceModel{src.ID: src}}, nil, previews, store, nil)
	defer h.Close()
	var releaseOnce sync.Once
	releaseGate := func() { releaseOnce.Do(func() { close(release) }) }
	// 注册在 defer h.Close() 之后（LIFO 先放行通道再关闭 handler，防止异常提前退出时 h.Close 死锁）。
	defer releaseGate()

	// 非媒体 pending token 必须返回 404。
	txtRec := httptest.NewRecorder()
	h.ServeHTTP(txtRec, httptest.NewRequest(http.MethodGet, PendingThumbnailPathPrefix+txtTok, nil))
	if txtRec.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for non-media pending thumbnail, got %d", txtRec.Code)
	}

	// 并发发起 pending 与正式缩略图请求，验证跨路由同文件指纹 singleflight 只抽帧一次。
	var wg sync.WaitGroup
	wg.Add(2)
	pendingRec := httptest.NewRecorder()
	formalRec := httptest.NewRecorder()
	go func() {
		defer wg.Done()
		h.ServeHTTP(pendingRec, httptest.NewRequest(http.MethodGet, PendingThumbnailPathPrefix+vidTok, nil))
	}()
	select {
	case <-entered:
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for pending thumbnail extraction to enter")
	}
	go func() {
		defer wg.Done()
		h.ServeHTTP(formalRec, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+src.ID, nil))
	}()
	waitForThumbWaiters(t, h.thumbs, 2, 2*time.Second)
	releaseGate()
	wg.Wait()

	if pendingRec.Code != http.StatusOK || formalRec.Code != http.StatusOK {
		t.Fatalf("expected both 200, got pending=%d formal=%d", pendingRec.Code, formalRec.Code)
	}
	if calls.Load() != 1 {
		t.Fatalf("expected unified singleflight 1 call, got %d", calls.Load())
	}

	// 第二个正式 Source 指向同一文件时应通过 pending handoff 直接复用，零二次抽帧。
	src2 := storage.SourceModel{ID: "src-imported-2", Type: storage.SourceTypeFile, Location: videoPath, Available: true}
	h2 := NewHandler(stubSourceStore{sources: map[string]storage.SourceModel{src2.ID: src2}}, nil, previews, store, nil)
	defer h2.Close()

	handoffRec := httptest.NewRecorder()
	h2.ServeHTTP(handoffRec, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+src2.ID, nil))
	if handoffRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on pending handoff, got %d", handoffRec.Code)
	}
	if calls.Load() != 1 {
		t.Fatalf("handoff must not re-extract, got %d calls", calls.Load())
	}
}

func TestURLThumbnailSaveHeadGetReplaceAndPrune(t *testing.T) {
	dir := t.TempDir()
	store, err := NewThumbnailStore(filepath.Join(dir, "thumbnails"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	urlSrc := storage.SourceModel{
		ID:        "src-url-vid",
		Type:      storage.SourceTypeURL,
		Location:  "https://example.com/v1/demo.mp4",
		Available: true,
	}
	webSrc := storage.SourceModel{
		ID:        "src-url-web",
		Type:      storage.SourceTypeURL,
		Location:  "https://example.com/article",
		Available: true,
	}
	srcMap := map[string]storage.SourceModel{urlSrc.ID: urlSrc, webSrc.ID: webSrc}
	h := NewHandler(stubSourceStore{sources: srcMap}, nil, NewPendingPreviewRegistry(), store, nil)
	defer h.Close()

	validJPG := makeValidTestJPEG(t, 160, 90, color.RGBA{R: 120, G: 60, B: 200, A: 255})

	// 普通网页 URL 不接受缩略图 POST。
	webPost := httptest.NewRecorder()
	h.ServeHTTP(webPost, httptest.NewRequest(http.MethodPost, ThumbnailPathPrefix+webSrc.ID, bytes.NewReader(validJPG)))
	if webPost.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for web url POST, got %d", webPost.Code)
	}

	// 截断损坏的 JPEG 被严格校验拒绝返回 415。
	badPost := httptest.NewRecorder()
	h.ServeHTTP(badPost, httptest.NewRequest(http.MethodPost, ThumbnailPathPrefix+urlSrc.ID, bytes.NewReader(validJPG[:len(validJPG)/2])))
	if badPost.Code != http.StatusUnsupportedMediaType {
		t.Fatalf("expected 415 for truncated jpeg, got %d", badPost.Code)
	}

	// 合法 JPEG 回填返回 204，随后 HEAD/GET 均命中 200。
	okPost := httptest.NewRecorder()
	h.ServeHTTP(okPost, httptest.NewRequest(http.MethodPost, ThumbnailPathPrefix+urlSrc.ID, bytes.NewReader(validJPG)))
	if okPost.Code != http.StatusNoContent {
		t.Fatalf("expected 204 on valid URL POST, got %d", okPost.Code)
	}

	headRec := httptest.NewRecorder()
	h.ServeHTTP(headRec, httptest.NewRequest(http.MethodHead, ThumbnailPathPrefix+urlSrc.ID, nil))
	if headRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on URL HEAD after save, got %d", headRec.Code)
	}

	getRec := httptest.NewRecorder()
	h.ServeHTTP(getRec, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+urlSrc.ID, nil))
	if getRec.Code != http.StatusOK || getRec.Body.Len() != len(validJPG) {
		t.Fatalf("expected 200 with saved jpeg, got %d len=%d", getRec.Code, getRec.Body.Len())
	}

	// 更换 URL location 后旧缓存不得错显，必须返回 404。
	urlSrcV2 := urlSrc
	urlSrcV2.Location = "https://example.com/v2/demo.mp4"
	srcMap[urlSrc.ID] = urlSrcV2

	missRec := httptest.NewRecorder()
	h.ServeHTTP(missRec, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+urlSrc.ID, nil))
	if missRec.Code != http.StatusNotFound {
		t.Fatalf("expected 404 after URL location changed, got %d", missRec.Code)
	}

	// 回填新 URL 后旧版本文件应被即时清理。
	okPost2 := httptest.NewRecorder()
	h.ServeHTTP(okPost2, httptest.NewRequest(http.MethodPost, ThumbnailPathPrefix+urlSrc.ID, bytes.NewReader(validJPG)))
	if okPost2.Code != http.StatusNoContent {
		t.Fatalf("expected 204 on v2 POST, got %d", okPost2.Code)
	}
	oldFile := store.urlPath(urlSrc.ID, urlSrc.Location)
	if _, err := os.Stat(oldFile); !os.IsNotExist(err) {
		t.Fatalf("expected stale v1 URL thumbnail to be removed, stat err=%v", err)
	}

	// Prune 保留当前活跃 URL 缩略图，删除已移除 Source 的孤儿缩略图。
	orphan := filepath.Join(store.dir, "deleted-url-src.url-0123456789abcdef.jpg")
	if err := os.WriteFile(orphan, validJPG, 0o600); err != nil {
		t.Fatal(err)
	}
	store.Prune(context.Background(), func(context.Context) ([]storage.SourceModel, error) {
		return []storage.SourceModel{urlSrcV2}, nil
	})
	if _, err := os.Stat(store.urlPath(urlSrcV2.ID, urlSrcV2.Location)); err != nil {
		t.Fatalf("expected active URL thumbnail to survive Prune, err=%v", err)
	}
	if _, err := os.Stat(orphan); !os.IsNotExist(err) {
		t.Fatalf("expected orphan URL thumbnail to be pruned, err=%v", err)
	}
}

type stubSourceStore struct {
	sources map[string]storage.SourceModel
}

func (s stubSourceStore) Get(_ context.Context, _ storage.Queryer, id string) (storage.SourceModel, error) {
	src, ok := s.sources[id]
	if !ok {
		return storage.SourceModel{}, storage.ErrSourceNotFound
	}
	return src, nil
}
