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
	if err := svc.DownloadURLToPath(context.Background(), "https://example.com/a.txt", dest); err != nil {
		t.Fatalf("expected fallback to streamFetcher to succeed: %v", err)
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
	if err := svcWithDedicated.DownloadURLToPath(context.Background(), "https://example.com/b.txt", dest); err != nil {
		t.Fatalf("expected dedicated downloadFetcher to succeed: %v", err)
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

	if err := svc.DownloadResourceURLToPath(context.Background(), "res-123", "https://example.com/video.mp4", dest); err != nil {
		t.Fatalf("DownloadResourceURLToPath failed: %v", err)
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
