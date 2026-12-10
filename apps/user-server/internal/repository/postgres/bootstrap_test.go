package postgres

import (
	"context"
	"io"
	"log/slog"
	"testing"
	"time"
)

func TestOpenRejectsInvalidDatabaseURL(t *testing.T) {
	t.Parallel()

	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))
	_, err := Open(context.Background(), OpenConfig{
		DatabaseURL:    "://not-a-valid-url",
		ConnectTimeout: 100 * time.Millisecond,
	}, logger)
	if err == nil {
		t.Fatal("expected Open to reject invalid database URL")
	}
}

func TestRunCleanupLoopExitsOnCancel(t *testing.T) {
	t.Parallel()

	ctx, cancel := context.WithCancel(context.Background())
	cancel()

	done := make(chan struct{})
	go func() {
		defer close(done)
		var s *Store
		s.RunCleanupLoop(ctx, time.Hour, slog.New(slog.NewJSONHandler(io.Discard, nil)))
	}()

	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("RunCleanupLoop did not exit promptly after context cancellation")
	}
}
