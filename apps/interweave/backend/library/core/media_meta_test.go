package core

import (
	"context"
	"encoding/binary"
	"os"
	"path/filepath"
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

func TestMetaPolicyFieldsAndCompleteness(t *testing.T) {
	if got := ExpectedMetaFields(storage.ResourceKindAudio); got != MetaDuration {
		t.Fatalf("audio fields = %v", got)
	}
	if got := ExpectedFileMetaFields(storage.ResourceKindVideo, "/a.flv"); got != MetaWidth|MetaHeight {
		t.Fatalf("flv fields = %v", got)
	}
	if got := ExpectedFileMetaFields(storage.ResourceKindAudio, "/a.ogg"); got != 0 {
		t.Fatalf("ogg fields = %v", got)
	}
	if MetaComplete(storage.ResourceKindVideo, MediaMeta{Width: 1920, Height: 1080}) {
		t.Fatal("video without duration must stay incomplete")
	}
	if !MetaComplete(storage.ResourceKindVideo, MediaMeta{DurationMs: 1000}) {
		t.Fatal("duration-only video is complete")
	}
	if !MetaComplete(storage.ResourceKindAudio, MediaMeta{DurationMs: 1}) {
		t.Fatal("audio with duration is complete")
	}
	if !MetaComplete(storage.ResourceKindDocument, MediaMeta{}) {
		t.Fatal("documents are always complete")
	}
	if MediaMetaBackfillEligible(storage.ResourceKindVideo, "/a.flv") {
		t.Fatal("flv is native-only")
	}
	if MediaMetaBackfillEligibleForSource(storage.ResourceKindAudio, "https://x/y", "audio/ogg") {
		t.Fatal("audio/ogg has no parser")
	}
	if !MediaMetaBackfillEligible(storage.ResourceKindAudio, "/a.mp3") {
		t.Fatal("mp3 is eligible")
	}
}

func TestThumbnailPolicy(t *testing.T) {
	if !ThumbnailAllowed(storage.ResourceKindDocument, "/a.epub") {
		t.Fatal("epub is whitelisted")
	}
	if ThumbnailAllowed(storage.ResourceKindDocument, "/a.txt") {
		t.Fatal("txt must not enter thumbnail pipeline")
	}
	if ThumbnailUploadAllowed(storage.ResourceKindDocument) {
		t.Fatal("documents cannot upload thumbnails")
	}
	if !ThumbnailAllowed(storage.ResourceKindAudio, "/a.mp3") {
		t.Fatal("audio allowed")
	}
}

func TestReportSourceMediaMetaFillsMissingAndChecksLocation(t *testing.T) {
	lib := newTestLibrary(t)
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "track.mp3")
	if err := os.WriteFile(path, []byte("not a real mp3"), 0o600); err != nil {
		t.Fatal(err)
	}
	view, err := lib.CreateResource(ctx, CreateResourceInput{Kind: storage.SourceTypeFile, Location: path})
	if err != nil {
		t.Fatalf("create: %v", err)
	}
	sourceID := view.Sources[0].ID
	location := view.Sources[0].Location

	if err := lib.ReportSourceMediaMeta(ctx, sourceID, "/stale/path.mp3", 10, 20, 3000); err != nil {
		t.Fatalf("report with stale location: %v", err)
	}
	after, _ := lib.GetResource(ctx, view.Resource.ID)
	if after.Sources[0].DurationMs != 0 {
		t.Fatalf("stale location must be ignored, got %+v", after.Sources[0])
	}

	if err := lib.ReportSourceMediaMeta(ctx, sourceID, location, 0, 0, 3000); err != nil {
		t.Fatalf("report duration: %v", err)
	}
	if err := lib.ReportSourceMediaMeta(ctx, sourceID, location, 0, 0, 9000); err != nil {
		t.Fatalf("report second duration: %v", err)
	}
	after, _ = lib.GetResource(ctx, view.Resource.ID)
	if after.Sources[0].DurationMs != 3000 {
		t.Fatalf("report must fill only missing values, got %+v", after.Sources[0])
	}
}

func buildTestMP3Xing(frames uint32) []byte {
	frame := make([]byte, 64)
	frame[0], frame[1], frame[2], frame[3] = 0xFF, 0xFB, 0x90, 0x00
	copy(frame[36:40], "Xing")
	binary.BigEndian.PutUint32(frame[40:44], 0x01)
	binary.BigEndian.PutUint32(frame[44:48], frames)
	return frame
}

func TestBackfillAudioDurationFromHeader(t *testing.T) {
	lib := newTestLibrary(t)
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "song.mp3")
	if err := os.WriteFile(path, buildTestMP3Xing(38), 0o600); err != nil {
		t.Fatal(err)
	}
	created, err := lib.CreateResource(ctx, CreateResourceInput{Kind: storage.SourceTypeFile, Location: path})
	if err != nil {
		t.Fatalf("create: %v", err)
	}
	if created.Sources[0].DurationMs != 0 {
		t.Fatalf("expected missing duration before prober attach")
	}

	lib.SetMediaMetaProber(testMediaMetaProber{})
	var events []LibraryChangeEvent
	lib.SetLibraryChangedHandler(func(ev LibraryChangeEvent) { events = append(events, ev) })
	lib.BackfillMissingMediaMeta(ctx)

	updated, err := lib.GetResource(ctx, created.Resource.ID)
	if err != nil {
		t.Fatalf("get: %v", err)
	}
	if updated.Sources[0].DurationMs <= 0 {
		t.Fatalf("expected audio duration, got %+v", updated.Sources[0])
	}
	if len(events) != 1 || len(events[0].ResourceIDs) != 1 {
		t.Fatalf("expected one backfill event, got %+v", events)
	}

	// 同一进程内第二次回填不再探测、不再发事件。
	lib.BackfillMissingMediaMeta(ctx)
	if len(events) != 1 {
		t.Fatalf("expected no repeated event, got %+v", events)
	}
}

func TestFillMediaMetaMissingKeepsExistingValues(t *testing.T) {
	db := openTestDB(t)
	lib := NewLibrary(db, nil)
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "song.wav")
	if err := os.WriteFile(path, []byte("wav"), 0o600); err != nil {
		t.Fatal(err)
	}
	view, err := lib.CreateResource(ctx, CreateResourceInput{Kind: storage.SourceTypeFile, Location: path})
	if err != nil {
		t.Fatal(err)
	}
	sourceID := view.Sources[0].ID
	if err := lib.sources.UpsertMediaMeta(ctx, db.SqlDB(), sourceID, 0, 0, 5000, 1); err != nil {
		t.Fatal(err)
	}
	if err := lib.sources.FillMediaMetaMissing(ctx, db.SqlDB(), sourceID, 0, 0, 9000, 2); err != nil {
		t.Fatal(err)
	}
	after, err := lib.sources.Get(ctx, db.SqlDB(), sourceID)
	if err != nil {
		t.Fatal(err)
	}
	if after.DurationMs != 5000 {
		t.Fatalf("fill must not overwrite existing duration, got %d", after.DurationMs)
	}
}
