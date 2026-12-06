package core

import (
	"context"
	"image"
	"image/png"
	"os"
	"path/filepath"
	"sync"
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/mediaprobe"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

type testMediaMetaProber struct{}

func (testMediaMetaProber) ProbeFileMediaMeta(_ context.Context, path string, isVideo bool) (MediaMeta, bool) {
	if isVideo {
		if vm, ok := mediaprobe.ProbeVideoFile(path); ok {
			return MediaMeta{Width: vm.Width, Height: vm.Height, DurationMs: vm.DurationMs}, true
		}
		return MediaMeta{}, false
	}
	if w, h, ok := mediaprobe.ProbeImageFile(path); ok {
		return MediaMeta{Width: w, Height: h}, true
	}
	return MediaMeta{}, false
}

func writeTestPNG(t *testing.T, path string, w, h int) {
	t.Helper()
	f, err := os.Create(path)
	if err != nil {
		t.Fatalf("create png: %v", err)
	}
	defer f.Close()
	if err := png.Encode(f, image.NewRGBA(image.Rect(0, 0, w, h))); err != nil {
		t.Fatalf("encode png: %v", err)
	}
}

func TestCreateResourceExtractsImageDimensionsImmediately(t *testing.T) {
	lib := newTestLibrary(t)
	lib.SetMediaMetaProber(testMediaMetaProber{})

	imgPath := filepath.Join(t.TempDir(), "photo.png")
	writeTestPNG(t, imgPath, 640, 360)

	view, err := lib.CreateResource(context.Background(), CreateResourceInput{
		Kind:     storage.SourceTypeFile,
		Location: imgPath,
	})
	if err != nil {
		t.Fatalf("CreateResource failed: %v", err)
	}
	if len(view.Sources) == 0 || view.Sources[0].Width != 640 || view.Sources[0].Height != 360 {
		t.Fatalf("expected 640x360 on Preferred, got %+v", view.Sources[0])
	}
}

func TestBackfillMissingMediaMetaUpdatesAndNotifies(t *testing.T) {
	lib := newTestLibrary(t)

	imgPath := filepath.Join(t.TempDir(), "legacy.png")
	writeTestPNG(t, imgPath, 480, 720)

	// Create before prober is attached -> simulates legacy missing metadata.
	created, err := lib.CreateResource(context.Background(), CreateResourceInput{
		Kind:     storage.SourceTypeFile,
		Location: imgPath,
	})
	if err != nil {
		t.Fatalf("CreateResource failed: %v", err)
	}
	if created.Sources[0].Width != 0 || created.Sources[0].Height != 0 {
		t.Fatalf("expected missing dimensions initially, got %+v", created.Sources[0])
	}

	var mu sync.Mutex
	var events []LibraryChangeEvent
	lib.SetLibraryChangedHandler(func(ev LibraryChangeEvent) {
		mu.Lock()
		events = append(events, ev)
		mu.Unlock()
	})
	lib.SetMediaMetaProber(testMediaMetaProber{})
	lib.BackfillMissingMediaMeta(context.Background())

	updated, err := lib.GetResource(context.Background(), created.Resource.ID)
	if err != nil {
		t.Fatalf("GetResource failed: %v", err)
	}
	if updated.Sources[0].Width != 480 || updated.Sources[0].Height != 720 {
		t.Fatalf("expected backfilled 480x720, got %+v", updated.Sources[0])
	}

	mu.Lock()
	defer mu.Unlock()
	if len(events) != 1 || events[0].Origin != MutationOriginSync || len(events[0].ResourceIDs) != 1 || events[0].ResourceIDs[0] != created.Resource.ID {
		t.Fatalf("unexpected library:changed events: %+v", events)
	}
}
