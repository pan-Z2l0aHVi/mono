package assets

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/assets/nativethumb"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

func TestThumbnailVersionSaltForRandomFrame(t *testing.T) {
	tmp := filepath.Join(t.TempDir(), "sample.mp4")
	if err := os.WriteFile(tmp, []byte("video"), 0o600); err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(tmp)
	if err != nil {
		t.Fatal(err)
	}

	// 仅视频在 randomFrame=true 时使用 v2-rnd- 盐；音频与图片不受影响。
	vFirst := thumbnailVersionFor(info, storage.ResourceKindVideo, false)
	vRnd := thumbnailVersionFor(info, storage.ResourceKindVideo, true)
	if !strings.HasPrefix(vFirst, "v2-") || strings.HasPrefix(vFirst, "v2-rnd-") {
		t.Fatalf("unexpected first-frame video version: %q", vFirst)
	}
	if !strings.HasPrefix(vRnd, "v2-rnd-") {
		t.Fatalf("unexpected random-frame video version: %q", vRnd)
	}
	if thumbnailVersionFor(info, storage.ResourceKindAudio, true) != thumbnailVersionFor(info, storage.ResourceKindAudio, false) {
		t.Fatal("audio thumbnail version must not vary by randomFrame")
	}
	if thumbnailVersionFor(info, storage.ResourceKindImage, true) != thumbnailVersionFor(info, storage.ResourceKindImage, false) {
		t.Fatal("image thumbnail version must not vary by randomFrame")
	}

	loc := "https://example.com/movie.mp4"
	uFirst := urlThumbnailVersionFor(loc, storage.ResourceKindVideo, false)
	uRnd := urlThumbnailVersionFor(loc, storage.ResourceKindVideo, true)
	if !strings.HasPrefix(uFirst, "url-") || strings.HasPrefix(uFirst, "url-rnd-") {
		t.Fatalf("unexpected first-frame url version: %q", uFirst)
	}
	if !strings.HasPrefix(uRnd, "url-rnd-") {
		t.Fatalf("unexpected random-frame url version: %q", uRnd)
	}
	if urlThumbnailVersionFor(loc, storage.ResourceKindImage, true) != uFirst {
		t.Fatal("image url thumbnail version must not vary by randomFrame")
	}

	if lh, isRnd, ok := parseURLBaseVersion(uRnd); !ok || !isRnd || lh != locationHash(loc) {
		t.Fatalf("parseURLBaseVersion(%q) = (%q, %v, %v), want (%q, true, true)", uRnd, lh, isRnd, ok, locationHash(loc))
	}
	if lh, isRnd, ok := parseURLBaseVersion(uFirst); !ok || isRnd || lh != locationHash(loc) {
		t.Fatalf("parseURLBaseVersion(%q) = (%q, %v, %v), want (%q, false, true)", uFirst, lh, isRnd, ok, locationHash(loc))
	}
}

func TestLocalVideoRandomFrameIsolationAndNegCacheReset(t *testing.T) {
	store, err := NewThumbnailStore(filepath.Join(t.TempDir(), "thumbs"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(store.Close)

	videoPath := filepath.Join(t.TempDir(), "clip.mp4")
	if err := os.WriteFile(videoPath, []byte("fake mp4 content"), 0o600); err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(videoPath)
	if err != nil {
		t.Fatal(err)
	}

	firstJPEG := mustJPEG(t, gradientImage(160, 90))
	rndJPEG := mustJPEG(t, gradientImage(180, 100))

	origThumbFn := extractNativeThumbnailFn
	origInputFn := extractNativeInputFn
	t.Cleanup(func() {
		extractNativeThumbnailFn = origThumbFn
		extractNativeInputFn = origInputFn
	})

	firstCalls := 0
	rndCalls := 0
	var gotRandomFlag bool
	extractNativeThumbnailFn = func(_ context.Context, _ string, _ nativeThumbMode, _ int) ([]byte, error) {
		firstCalls++
		return firstJPEG, nil
	}
	extractNativeInputFn = func(_ context.Context, in nativethumb.Input, _ nativethumb.Mode, _ int) ([]byte, error) {
		rndCalls++
		gotRandomFlag = in.RandomFrame
		return rndJPEG, nil
	}

	// 1. 默认首帧模式
	asset1, err := store.GetOrBuildThumbnailWithSize(context.Background(), "src-v1", videoPath, info, storage.ResourceKindVideo, 320)
	if err != nil {
		t.Fatalf("first-frame build: %v", err)
	}
	_ = asset1.Close()
	if firstCalls != 1 || rndCalls != 0 {
		t.Fatalf("expected firstCalls=1 rndCalls=0, got %d/%d", firstCalls, rndCalls)
	}
	if strings.Contains(asset1.ETag, "v2-rnd-") {
		t.Fatalf("expected first-frame ETag without v2-rnd-, got %q", asset1.ETag)
	}

	// 写入一个负缓存条目，验证切换随机帧模式后会清空内存 negCache。
	negKey := fileFingerprintKey(videoPath, info, storage.ResourceKindVideo)
	store.recordNegativeCache(negKey)
	if !store.isNegativeCached(negKey) {
		t.Fatal("expected negCache entry before toggle")
	}

	// 2. 切换为随机帧模式：独立缓存键、触发 extractNativeInputFn(RandomFrame=true)、且清空 negCache。
	store.SetVideoThumbnailRandomFrame(true)
	if store.isNegativeCached(negKey) {
		t.Fatal("expected negCache to be cleared on mode toggle")
	}

	asset2, err := store.GetOrBuildThumbnailWithSize(context.Background(), "src-v1", videoPath, info, storage.ResourceKindVideo, 320)
	if err != nil {
		t.Fatalf("random-frame build: %v", err)
	}
	_ = asset2.Close()
	if rndCalls != 1 || !gotRandomFlag {
		t.Fatalf("expected rndCalls=1 with RandomFrame=true, got calls=%d flag=%v", rndCalls, gotRandomFlag)
	}
	if !strings.Contains(asset2.ETag, "v2-rnd-") {
		t.Fatalf("expected random-frame ETag with v2-rnd-, got %q", asset2.ETag)
	}
	if asset1.ETag == asset2.ETag {
		t.Fatalf("expected distinct ETags between modes, both %q", asset1.ETag)
	}
}

func TestSaveURLForKindAndPrunePreservesActiveRandomMode(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "thumbs")
	store, err := NewThumbnailStore(dir)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(store.Close)

	loc := "https://example.com/remote-video.mp4"
	jpg := mustJPEG(t, gradientImage(120, 80))

	// 先在默认模式下落盘 url- 缓存
	if !store.SaveURLForKind("src-url", loc, storage.ResourceKindVideo, jpg) {
		t.Fatal("expected SaveURLForKind(first) to succeed")
	}
	stdPath := store.urlPathWithTierFor("src-url", loc, storage.ResourceKindVideo, defaultThumbnailSize, false)
	if _, err := os.Stat(stdPath); err != nil {
		t.Fatalf("expected std url thumb at %s: %v", stdPath, err)
	}

	// 切到随机帧模式并落盘 url-rnd-，不应删除旧模式文件，且 OpenURLThumbnailForKindWithSize 命中 url-rnd-
	store.SetVideoThumbnailRandomFrame(true)
	if !store.SaveURLForKind("src-url", loc, storage.ResourceKindVideo, jpg) {
		t.Fatal("expected SaveURLForKind(random) to succeed")
	}
	rndPath := store.urlPathWithTierFor("src-url", loc, storage.ResourceKindVideo, defaultThumbnailSize, true)
	if _, err := os.Stat(rndPath); err != nil {
		t.Fatalf("expected random url thumb at %s: %v", rndPath, err)
	}
	if _, err := os.Stat(stdPath); err != nil {
		t.Fatalf("expected SaveURLForKind(random) not to remove std mode thumb: %v", err)
	}

	asset, err := store.OpenURLThumbnailForKindWithSize("src-url", loc, storage.ResourceKindVideo, defaultThumbnailSize)
	if err != nil {
		t.Fatalf("OpenURLThumbnailForKindWithSize failed: %v", err)
	}
	_ = asset.Close()
	if !strings.Contains(asset.ETag, "url-rnd-") {
		t.Fatalf("expected url-rnd- ETag, got %q", asset.ETag)
	}

	// 启动期 Prune（随机帧开启）应保留 url-rnd- 并清理失效的 url- 旧模式缓存
	store.Prune(context.Background(), func(context.Context) ([]storage.SourceModel, error) {
		return []storage.SourceModel{{
			ID:       "src-url",
			Type:     storage.SourceTypeURL,
			Location: loc,
		}}, nil
	})
	if _, err := os.Stat(rndPath); err != nil {
		t.Fatalf("expected Prune to keep active random thumb %s: %v", rndPath, err)
	}
	if _, err := os.Stat(stdPath); !os.IsNotExist(err) {
		t.Fatalf("expected Prune to remove inactive first-frame thumb %s, stat err=%v", stdPath, err)
	}
}

func TestSetVideoThumbnailRandomFrameClearsRemoteNegCaches(t *testing.T) {
	dir := t.TempDir()
	store, err := NewThumbnailStore(dir)
	if err != nil {
		t.Fatalf("NewThumbnailStore: %v", err)
	}
	defer store.Close()

	const rawURL = "https://example.com/media/broken-then-random.mp4"
	locHash := strings.TrimPrefix(urlThumbnailVersion(rawURL), "url-")

	// 写入内存远程负缓存与 cache.db 持久化负缓存
	store.recordRemoteNegCache(locHash)
	if store.cacheIdx == nil {
		t.Fatal("expected cacheIdx to be initialized")
	}
	if err := store.cacheIdx.RecordRemoteNeg(context.Background(), locHash, time.Now().Add(time.Hour), "unsupported"); err != nil {
		t.Fatalf("RecordRemoteNeg: %v", err)
	}
	if !store.isRemoteNegCached(locHash) {
		t.Fatal("expected locHash to be remote neg cached before mode toggle")
	}

	// 同模式调用不应清空
	store.SetVideoThumbnailRandomFrame(false)
	if !store.isRemoteNegCached(locHash) {
		t.Fatal("no-op mode toggle should not clear remote neg cache")
	}

	// 模式切换应同时清空内存与持久化远程负缓存
	store.SetVideoThumbnailRandomFrame(true)
	if store.isRemoteNegCached(locHash) {
		t.Fatal("mode toggle should clear both memory and persisted remote neg cache")
	}
	if st, exists := store.cacheIdx.GetURLRemoteState(locHash); exists && (st.NegUntil != 0 || st.FailReason != "") {
		t.Fatalf("expected persisted neg_until and fail_reason cleared, got %+v", st)
	}
}
