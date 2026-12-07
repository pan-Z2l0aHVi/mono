package core

import (
	"bytes"
	"context"
	"encoding/binary"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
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
	if err := lib.ReportSourceMediaMeta(ctx, sourceID, "", 10, 20, 3000); err != nil {
		t.Fatalf("report with empty location: %v", err)
	}
	after, _ := lib.GetResource(ctx, view.Resource.ID)
	if after.Sources[0].DurationMs != 0 {
		t.Fatalf("stale or empty location must be ignored, got %+v", after.Sources[0])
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

type stubArtworkSink struct {
	has    bool
	saveOK bool
	saves  [][]byte
}

func (s *stubArtworkSink) HasURLArtwork(string, string) bool { return s.has }

func (s *stubArtworkSink) SaveURLArtwork(_, _ string, raw []byte) bool {
	if !s.saveOK {
		return false
	}
	s.saves = append(s.saves, append([]byte(nil), raw...))
	return true
}

type scriptedMediaProber struct {
	probe MediaProbe
	ok    bool
}

func (p scriptedMediaProber) ProbeFileMediaMeta(context.Context, string, storage.ResourceKind) (MediaProbe, bool) {
	return p.probe, p.ok
}

func buildTestMP3WithCover(frames uint32) []byte {
	cover := []byte{0x89, 'P', 'N', 'G'}
	var apic bytes.Buffer
	apic.WriteByte(0)
	apic.WriteString("image/png")
	apic.WriteByte(0)
	apic.WriteByte(3)
	apic.WriteByte(0)
	apic.Write(cover)
	var frame bytes.Buffer
	frame.WriteString("APIC")
	_ = binary.Write(&frame, binary.BigEndian, uint32(apic.Len()))
	frame.Write([]byte{0, 0})
	frame.Write(apic.Bytes())

	var tag bytes.Buffer
	tag.WriteString("ID3")
	tag.Write([]byte{3, 0, 0})
	tag.Write([]byte{
		byte((frame.Len() >> 21) & 0x7f),
		byte((frame.Len() >> 14) & 0x7f),
		byte((frame.Len() >> 7) & 0x7f),
		byte(frame.Len() & 0x7f),
	})
	tag.Write(frame.Bytes())

	audio := make([]byte, 64)
	audio[0], audio[1], audio[2], audio[3] = 0xFF, 0xFB, 0x90, 0x00
	copy(audio[36:40], "Xing")
	binary.BigEndian.PutUint32(audio[40:44], 0x01)
	binary.BigEndian.PutUint32(audio[44:48], frames)
	return append(tag.Bytes(), audio...)
}

func serveAudio(t *testing.T, data []byte) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "audio/mpeg")
		http.ServeContent(w, r, "song.mp3", time.Unix(0, 0), bytes.NewReader(data))
	}))
	t.Cleanup(srv.Close)
	return srv
}

func TestURLAudioIngestStoresDurationAndArtwork(t *testing.T) {
	lib := NewLibrary(openTestDB(t), remote.NewFetcher())
	t.Cleanup(lib.StopHashBackfill)
	sink := &stubArtworkSink{saveOK: true}
	lib.SetURLArtworkSink(sink)

	srv := serveAudio(t, buildTestMP3WithCover(38))
	view, err := lib.CreateResource(context.Background(), CreateResourceInput{
		Kind:     storage.SourceTypeURL,
		Location: srv.URL + "/song.mp3",
	})
	if err != nil {
		t.Fatalf("create url audio: %v", err)
	}
	if view.Sources[0].DurationMs <= 0 {
		t.Fatalf("expected duration on ingest, got %+v", view.Sources[0])
	}
	if len(sink.saves) != 1 || !bytes.HasPrefix(sink.saves[0], []byte{0x89, 'P', 'N', 'G'}) {
		t.Fatalf("expected artwork saved once, got %d", len(sink.saves))
	}
}

func TestSaveURLArtworkSinkGuards(t *testing.T) {
	lib := NewLibrary(openTestDB(t), nil)
	src := storage.SourceModel{ID: "src", Location: "https://example.com/a.mp3"}
	raw := []byte{1, 2, 3}
	if lib.saveURLArtwork(src, raw) {
		t.Fatal("nil sink must skip")
	}
	sink := &stubArtworkSink{saveOK: true}
	lib.SetURLArtworkSink(sink)
	if lib.saveURLArtwork(src, nil) {
		t.Fatal("empty artwork must skip")
	}
	sink.has = true
	if lib.saveURLArtwork(src, raw) {
		t.Fatal("existing artwork must skip")
	}
	sink.has = false
	sink.saveOK = false
	if lib.saveURLArtwork(src, raw) {
		t.Fatal("failed save must report false")
	}
	sink.saveOK = true
	if !lib.saveURLArtwork(src, raw) {
		t.Fatal("successful save must report true")
	}
}

func TestBackfillURLArtworkOnlyPass(t *testing.T) {
	lib := NewLibrary(openTestDB(t), remote.NewFetcher())
	t.Cleanup(lib.StopHashBackfill)
	srv := serveAudio(t, buildTestMP3WithCover(38))
	view, err := lib.CreateResource(context.Background(), CreateResourceInput{
		Kind:     storage.SourceTypeURL,
		Location: srv.URL + "/song.mp3",
	})
	if err != nil {
		t.Fatalf("create url audio: %v", err)
	}
	if view.Sources[0].DurationMs <= 0 {
		t.Fatal("fixture must already have duration")
	}

	sink := &stubArtworkSink{saveOK: true}
	lib.SetURLArtworkSink(sink)
	lib.SetSafeFetcher(remote.NewFetcher())
	lib.BackfillMissingMediaMeta(context.Background())
	if len(sink.saves) != 1 {
		t.Fatalf("expected artwork-only backfill to save once, got %d", len(sink.saves))
	}
}

func TestRefreshSourceReplacesOrKeepsMediaMeta(t *testing.T) {
	db := openTestDB(t)
	lib := NewLibrary(db, nil)
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "song.mp3")
	if err := os.WriteFile(path, buildTestMP3WithCover(38), 0o600); err != nil {
		t.Fatal(err)
	}
	lib.SetMediaMetaProber(scriptedMediaProber{probe: MediaProbe{Meta: MediaMeta{DurationMs: 4000}}, ok: true})
	view, err := lib.CreateResource(ctx, CreateResourceInput{Kind: storage.SourceTypeFile, Location: path})
	if err != nil {
		t.Fatal(err)
	}
	sourceID := view.Sources[0].ID
	if view.Sources[0].DurationMs != 4000 {
		t.Fatalf("expected initial duration 4000, got %+v", view.Sources[0])
	}

	// 探测成功时 replace 覆盖旧值。
	if err := lib.sources.UpsertMediaMeta(ctx, db.SqlDB(), sourceID, 0, 0, 1000, 1); err != nil {
		t.Fatal(err)
	}
	if _, err := lib.RefreshSource(ctx, sourceID); err != nil {
		t.Fatalf("refresh success: %v", err)
	}
	after, _ := lib.GetResource(ctx, view.Resource.ID)
	if after.Sources[0].DurationMs != 4000 {
		t.Fatalf("expected refresh to replace with 4000, got %d", after.Sources[0].DurationMs)
	}

	// 探测失败时保留旧值。
	lib.SetMediaMetaProber(scriptedMediaProber{ok: false})
	if _, err := lib.RefreshSource(ctx, sourceID); err != nil {
		t.Fatalf("refresh failure: %v", err)
	}
	after, _ = lib.GetResource(ctx, view.Resource.ID)
	if after.Sources[0].DurationMs != 4000 {
		t.Fatalf("failed refresh must keep 4000, got %d", after.Sources[0].DurationMs)
	}
}

func TestSyncAudioIngestStoresDuration(t *testing.T) {
	lib := newTestLibrary(t)
	lib.SetMediaMetaProber(testMediaMetaProber{})
	ctx := context.Background()
	root := resolveFixtureRoot(t, t.TempDir())
	if err := os.WriteFile(filepath.Join(root, "song.mp3"), buildTestMP3WithCover(38), 0o600); err != nil {
		t.Fatal(err)
	}
	folder, err := lib.AddSyncFolder(ctx, AddSyncFolderInput{RootPath: root})
	if err != nil {
		t.Fatalf("AddSyncFolder: %v", err)
	}
	rec, err := lib.ReconcileSyncFolder(ctx, folder.ID, ReconcileOptions{IsInitialScan: true})
	if err != nil {
		t.Fatalf("ReconcileSyncFolder: %v", err)
	}
	views, err := lib.GetResourcesByIDs(ctx, rec.AddedIDs)
	if err != nil || len(views) != 1 {
		t.Fatalf("GetResourcesByIDs: %v views=%d", err, len(views))
	}
	if views[0].Sources[0].DurationMs <= 0 {
		t.Fatalf("expected synced audio duration, got %+v", views[0].Sources[0])
	}
}

func TestMediaProbeStateClearedPerSourceAndGlobally(t *testing.T) {
	lib := NewLibrary(nil, nil)
	lib.claimMediaMetaAttempt("s1")
	lib.markOnOpenProbeMiss("s1", time.Now())
	lib.claimURLArtworkAttempt("s1")
	lib.claimMediaMetaAttempt("s2")

	lib.clearMediaProbeState("s1")
	if !lib.claimMediaMetaAttempt("s1") {
		t.Fatal("media attempt state must be cleared for replaced source")
	}
	if !lib.claimURLArtworkAttempt("s1") {
		t.Fatal("artwork miss must be cleared for replaced source")
	}
	if lib.onOpenProbeSuppressed("s1", time.Now()) {
		t.Fatal("on-open miss must be cleared for replaced source")
	}
	if lib.claimMediaMetaAttempt("s2") {
		t.Fatal("unrelated source state must be preserved")
	}

	lib.resetMediaProbeState()
	if !lib.claimMediaMetaAttempt("s2") {
		t.Fatal("global reset must clear remaining sources")
	}
}
