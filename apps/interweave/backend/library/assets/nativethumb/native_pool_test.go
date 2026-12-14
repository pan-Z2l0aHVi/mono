package nativethumb

import (
	"context"
	"errors"
	"sync/atomic"
	"testing"
	"time"
)

func TestNativeWorkerPoolBoundedConcurrencyAndCancel(t *testing.T) {
	pool := newNativeWorkerPool(2, nil)
	defer pool.Close(time.Second)

	got, err := pool.Submit(context.Background(), func() ([]byte, error) {
		time.Sleep(15 * time.Millisecond)
		return []byte("ok:a.mp4"), nil
	})
	if err != nil || string(got) != "ok:a.mp4" {
		t.Fatalf("expected ok:a.mp4, got %q err=%v", string(got), err)
	}

	cancelledCtx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := pool.Submit(cancelledCtx, func() ([]byte, error) {
		return []byte("should-not-run"), nil
	}); !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled, got %v", err)
	}
}

func TestNativeWorkerPoolCloseDrainsWithinBudgetAndRejectsNew(t *testing.T) {
	var started atomic.Int32
	block := make(chan struct{})
	pool := newNativeWorkerPool(1, nil)

	reqCtx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()
	_, err := pool.Submit(reqCtx, func() ([]byte, error) {
		started.Add(1)
		<-block
		return []byte("late"), nil
	})
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("expected deadline exceeded, got %v", err)
	}

	start := time.Now()
	pool.Close(80 * time.Millisecond)
	elapsed := time.Since(start)
	if elapsed > 500*time.Millisecond {
		t.Fatalf("Close exceeded bounded drain timeout: %v", elapsed)
	}

	if _, err := pool.Submit(context.Background(), func() ([]byte, error) {
		return []byte("after"), nil
	}); !errors.Is(err, ErrClosed) {
		t.Fatalf("expected ErrClosed after Close, got %v", err)
	}

	close(block)
	if started.Load() != 1 {
		t.Fatalf("expected 1 started worker job, got %d", started.Load())
	}
}

func TestNativeWorkerPoolCloseZeroTimeoutDoesNotBlock(t *testing.T) {
	if drained := newNativeWorkerPool(1, nil).Close(0); !drained {
		t.Fatal("expected Close(0) on idle pool with no active workers to return true")
	}

	block := make(chan struct{})
	pool := newNativeWorkerPool(1, nil)

	reqCtx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()
	_, err := pool.Submit(reqCtx, func() ([]byte, error) {
		<-block
		return []byte("late"), nil
	})
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("expected deadline exceeded, got %v", err)
	}

	start := time.Now()
	if drained := pool.Close(0); drained {
		t.Fatal("expected Close(0) to report not drained while worker is blocked")
	}
	if elapsed := time.Since(start); elapsed > 200*time.Millisecond {
		t.Fatalf("Close(0) blocked unexpectedly: %v", elapsed)
	}
	close(block)
}
