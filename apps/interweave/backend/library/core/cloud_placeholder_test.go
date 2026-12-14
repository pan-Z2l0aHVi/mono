package core

import (
	"context"
	"testing"
	"time"
)

func TestIsWindowsCloudPlaceholderAttrs(t *testing.T) {
	cases := []struct {
		name  string
		attrs uint32
		want  bool
	}{
		{name: "normal archive file", attrs: 0x00000020, want: false},
		{name: "readonly hidden", attrs: 0x00000001 | 0x00000002, want: false},
		{name: "offline", attrs: winAttrOffline, want: true},
		{name: "recall on open", attrs: winAttrRecallOnOpen, want: true},
		{name: "recall on data access", attrs: winAttrRecallOnDataAccess, want: true},
		{name: "archive plus recall on data access", attrs: 0x00000020 | winAttrRecallOnDataAccess, want: true},
	}
	for _, tc := range cases {
		if got := isWindowsCloudPlaceholderAttrs(tc.attrs); got != tc.want {
			t.Fatalf("%s: isWindowsCloudPlaceholderAttrs(0x%x) = %v, want %v", tc.name, tc.attrs, got, tc.want)
		}
	}
}

func TestHashBackfillRunnerStopDoesNotHangOnBlockedRun(t *testing.T) {
	started := make(chan struct{})
	release := make(chan struct{})
	defer close(release)

	runner := NewHashBackfillRunner(func(_ context.Context) {
		close(started)
		<-release
	})
	runner.stopTimeout = 50 * time.Millisecond
	runner.Start()
	runner.Trigger()
	<-started

	start := time.Now()
	runner.Stop()
	if elapsed := time.Since(start); elapsed > 300*time.Millisecond {
		t.Fatalf("HashBackfillRunner.Stop() blocked unexpectedly: %v", elapsed)
	}
}

func TestFingerprintRecorderStopDoesNotHangOnBlockedJob(t *testing.T) {
	done := make(chan struct{})
	rec := &FingerprintRecorder{
		jobs:        make(map[string]pendingHashJob),
		running:     true,
		done:        done,
		stopTimeout: 50 * time.Millisecond,
	}

	start := time.Now()
	rec.Stop()
	if elapsed := time.Since(start); elapsed > 300*time.Millisecond {
		t.Fatalf("FingerprintRecorder.Stop() blocked unexpectedly: %v", elapsed)
	}
	close(done)
}
