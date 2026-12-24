package service

import (
	"context"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/download"
)

func TestOSService_DownloadURLToPath_DelegatesAndFallsBackToStreamFetcher(t *testing.T) {
	dir := t.TempDir()
	dest := filepath.Join(dir, "delegated.txt")

	svc := NewOSService(WithStreamFetcher(func(context.Context, string) (io.ReadCloser, error) {
		return io.NopCloser(strings.NewReader("from-stream-fetcher")), nil
	}))
	savedPath, err := svc.DownloadURLToPath(context.Background(), "https://example.com/a.txt", dest)
	if err != nil {
		t.Fatalf("expected fallback to streamFetcher to succeed: %v", err)
	}
	if savedPath != dest {
		t.Fatalf("expected savedPath %q, got %q", dest, savedPath)
	}
	got, err := os.ReadFile(dest)
	if err != nil || string(got) != "from-stream-fetcher" {
		t.Fatalf("unexpected content: %q, err=%v", string(got), err)
	}

	svcWithDedicated := NewOSService(
		WithStreamFetcher(func(context.Context, string) (io.ReadCloser, error) {
			return io.NopCloser(strings.NewReader("wrong")), nil
		}),
		WithDownloadFetcher(func(context.Context, string) (io.ReadCloser, error) {
			return io.NopCloser(strings.NewReader("dedicated")), nil
		}),
	)
	savedPath2, err := svcWithDedicated.DownloadURLToPath(context.Background(), "https://example.com/b.txt", dest)
	if err != nil {
		t.Fatalf("expected dedicated downloadFetcher to succeed: %v", err)
	}
	if savedPath2 != dest {
		t.Fatalf("expected savedPath %q, got %q", dest, savedPath2)
	}
	got2, err := os.ReadFile(dest)
	if err != nil || string(got2) != "dedicated" {
		t.Fatalf("unexpected dedicated content: %q, err=%v", string(got2), err)
	}
}

func TestOSService_DownloadResourceURLToPath_EmitsProgressEvents(t *testing.T) {
	dir := t.TempDir()
	dest := filepath.Join(dir, "video.mp4")

	payload := append([]byte{0x00, 0x00, 0x00, 0x18, 'f', 't', 'y', 'p', 'i', 's', 'o', 'm'}, make([]byte, 4096)...)
	var events []DownloadProgressEvent
	svc := NewOSService(
		WithDownloadMetaFetcher(func(context.Context, string) (io.ReadCloser, download.Meta, error) {
			return io.NopCloser(strings.NewReader(string(payload))), download.Meta{
				ContentType:   "video/mp4",
				ContentLength: int64(len(payload)),
			}, nil
		}),
		WithDownloadEventEmitter(func(name string, data any) {
			if name != DownloadProgressEventName {
				t.Fatalf("unexpected event name: %s", name)
			}
			evt, ok := data.(DownloadProgressEvent)
			if !ok {
				t.Fatalf("unexpected event payload type: %T", data)
			}
			events = append(events, evt)
		}),
	)

	savedPath, err := svc.DownloadResourceURLToPath(context.Background(), "res-123", "https://example.com/video.mp4", dest)
	if err != nil {
		t.Fatalf("DownloadResourceURLToPath failed: %v", err)
	}
	if savedPath != dest {
		t.Fatalf("expected savedPath %q, got %q", dest, savedPath)
	}
	if len(events) < 2 {
		t.Fatalf("expected at least 2 progress events, got %d", len(events))
	}
	if events[0].ResourceID != "res-123" || events[0].Status != "downloading" {
		t.Fatalf("unexpected first event: %+v", events[0])
	}
	last := events[len(events)-1]
	if last.Status != "completed" || last.BytesWritten != int64(len(payload)) || last.TotalBytes != int64(len(payload)) || last.Percent != 100 {
		t.Fatalf("unexpected final event: %+v", last)
	}
}

func TestOSService_DownloadResourceURLToPath_ReturnsResolvedExtensionPath(t *testing.T) {
	dir := t.TempDir()
	dest := filepath.Join(dir, "photo")
	pngPayload := []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n', 0, 0, 0, 0}

	svc := NewOSService(
		WithDownloadMetaFetcher(func(context.Context, string) (io.ReadCloser, download.Meta, error) {
			return io.NopCloser(strings.NewReader(string(pngPayload))), download.Meta{
				ContentType:   "image/png",
				ContentLength: int64(len(pngPayload)),
			}, nil
		}),
	)

	savedPath, err := svc.DownloadResourceURLToPath(context.Background(), "res-img", "https://example.com/media/1", dest)
	if err != nil {
		t.Fatalf("DownloadResourceURLToPath failed: %v", err)
	}
	want := dest + ".png"
	if savedPath != want {
		t.Fatalf("expected resolved savedPath %q, got %q", want, savedPath)
	}
	if _, statErr := os.Stat(want); statErr != nil {
		t.Fatalf("expected file at %q: %v", want, statErr)
	}
}
