package service

import (
	"context"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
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
