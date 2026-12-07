package core

import (
	"context"
	"image"
	"image/png"
	"os"
	"path/filepath"
	"sync"
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/formatprobe"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

type testMediaMetaProber struct{}

func (testMediaMetaProber) ProbeFileMediaMeta(_ context.Context, path string, kind storage.ResourceKind) (MediaProbe, bool) {
	if kind != storage.ResourceKindImage && kind != storage.ResourceKindVideo && kind != storage.ResourceKindAudio {
		return MediaProbe{}, false
	}
	f, err := os.Open(path)
	if err != nil {
		return MediaProbe{}, false
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return MediaProbe{}, false
	}
	desc, ok := formatprobe.Probe(f, info.Size())
	if !ok {
		return MediaProbe{}, false
	}
	return MediaProbe{
		Meta:       MediaMeta{Width: desc.Width, Height: desc.Height, DurationMs: desc.DurationMs},
		VideoTrack: desc.VideoTrack,
	}, true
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
