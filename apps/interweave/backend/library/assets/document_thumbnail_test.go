package assets

import (
	"bytes"
	"context"
	"encoding/binary"
	"hash/crc32"
	"image"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

func TestDocumentThumbnailWhitelistAndUploadGate(t *testing.T) {
	dir := t.TempDir()
	epub := filepath.Join(dir, "book.epub")
	txt := filepath.Join(dir, "notes.txt")
	for _, path := range []string{epub, txt} {
		if err := os.WriteFile(path, []byte("fake"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	store, err := NewThumbnailStore(filepath.Join(dir, "thumbnails"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	h := NewHandler(stubSourceStore{sources: map[string]storage.SourceModel{
		"doc-epub": {ID: "doc-epub", Type: storage.SourceTypeFile, Location: epub, Available: true},
		"doc-txt":  {ID: "doc-txt", Type: storage.SourceTypeFile, Location: txt, Available: true},
	}}, nil, NewPendingPreviewRegistry(), store, nil)
	defer h.Close()

	stubNativeExtractor(t, func(_ context.Context, _ string, mode nativeThumbMode, _ int) ([]byte, error) {
		if mode != nativeThumbStill {
			t.Errorf("expected nativeThumbStill, got %v", mode)
		}
		return mustJPEG(t, gradientImage(80, 60)), nil
	})

	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+"doc-epub", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("expected whitelisted document thumbnail 200, got %d", rec.Code)
	}

	for _, id := range []string{"doc-txt", "doc-epub"} {
		rec = httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, ThumbnailPathPrefix+id, bytes.NewReader(mustJPEG(t, gradientImage(40, 30)))))
		if rec.Code != http.StatusNotFound {
			t.Fatalf("%s: document POST must be rejected, got %d", id, rec.Code)
		}
	}

	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, ThumbnailPathPrefix+"doc-txt", nil))
	if rec.Code != http.StatusNotFound {
		t.Fatalf("expected non-whitelisted document 404, got %d", rec.Code)
	}
}

func TestSaveURLArtworkAndPruneKeepsArtwork(t *testing.T) {
	store, err := NewThumbnailStore(filepath.Join(t.TempDir(), "thumbnails"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	var raw bytes.Buffer
	if err := png.Encode(&raw, gradientImage(48, 48)); err != nil {
		t.Fatal(err)
	}
	location := "https://example.com/song.mp3"
	if !store.SaveURLArtwork("src-audio", location, raw.Bytes()) {
		t.Fatal("save artwork")
	}
	if !store.HasURLArtwork("src-audio", location) {
		t.Fatal("expected artwork present")
	}
	asset, err := store.OpenURLThumbnail("src-audio", location)
	if err != nil {
		t.Fatalf("open artwork thumbnail: %v", err)
	}
	_ = asset.Close()

	store.Prune(context.Background(), func(context.Context) ([]storage.SourceModel, error) {
		return []storage.SourceModel{{ID: "src-audio", Type: storage.SourceTypeURL, Location: location}}, nil
	})
	if !store.HasURLArtwork("src-audio", location) {
		t.Fatal("prune must keep art- for the current URL")
	}

	store.Prune(context.Background(), func(context.Context) ([]storage.SourceModel, error) {
		return []storage.SourceModel{{ID: "src-audio", Type: storage.SourceTypeURL, Location: "https://example.com/other.mp3"}}, nil
	})
	if store.HasURLArtwork("src-audio", location) {
		t.Fatal("prune must remove artwork for a changed URL")
	}
}

func makeHugePNGHeader(width, height uint32) []byte {
	var buf bytes.Buffer
	buf.Write([]byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'})
	var ihdr [13]byte
	binary.BigEndian.PutUint32(ihdr[0:4], width)
	binary.BigEndian.PutUint32(ihdr[4:8], height)
	ihdr[8] = 8 // bit depth
	ihdr[9] = 2 // truecolor
	var length [4]byte
	binary.BigEndian.PutUint32(length[:], uint32(len(ihdr)))
	buf.Write(length[:])
	buf.WriteString("IHDR")
	buf.Write(ihdr[:])
	var crc [4]byte
	binary.BigEndian.PutUint32(crc[:], crc32.ChecksumIEEE(append([]byte("IHDR"), ihdr[:]...)))
	buf.Write(crc[:])
	buf.Write([]byte{0, 0, 0, 0, 'I', 'E', 'N', 'D', 0xAE, 0x42, 0x60, 0x82})
	return buf.Bytes()
}

func TestBuildThumbnailFromBytesRejectsPixelBomb(t *testing.T) {
	data := makeHugePNGHeader(8000, 8001)
	if _, _, err := image.DecodeConfig(bytes.NewReader(data)); err != nil {
		t.Fatalf("fixture must be decodable config: %v", err)
	}
	if _, err := buildThumbnailFromBytes(data); err == nil {
		t.Fatal("expected pixel bomb rejection")
	}
}

func TestThumbnailVersionSaltsVideoAndAudio(t *testing.T) {
	path := filepath.Join(t.TempDir(), "x.mp4")
	if err := os.WriteFile(path, []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	if got := thumbnailVersion(info, core.ResourceKindForFile(path)); got[:3] != "v2-" {
		t.Fatalf("expected v2 salt for video, got %q", got)
	}
	imagePath := filepath.Join(t.TempDir(), "x.png")
	if err := os.WriteFile(imagePath, []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	imageInfo, _ := os.Stat(imagePath)
	if got := thumbnailVersion(imageInfo, storage.ResourceKindImage); got[:3] == "v2-" {
		t.Fatalf("image version must stay unsalted, got %q", got)
	}
	docPath := filepath.Join(t.TempDir(), "x.pdf")
	if err := os.WriteFile(docPath, []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	docInfo, _ := os.Stat(docPath)
	if got := thumbnailVersion(docInfo, storage.ResourceKindDocument); got[:3] == "v2-" {
		t.Fatalf("document version must stay unsalted, got %q", got)
	}
}
