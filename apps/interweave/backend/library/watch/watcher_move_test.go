package watch

import (
	"context"
	"sync"
	"testing"
	"time"

	"github.com/fsnotify/fsnotify"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
)

type stubMoveSink struct {
	mu          sync.Mutex
	locations   map[string]string // sourceID -> location
	unavailable []string
}

func (s *stubMoveSink) ApplyFileAvailability(_ context.Context, sourceID string, available bool) (*core.AvailabilityChange, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !available {
		s.unavailable = append(s.unavailable, sourceID)
	}
	return &core.AvailabilityChange{SourceID: sourceID, Available: available}, nil
}

func (s *stubMoveSink) ListFileSourceLocations(_ context.Context) ([]string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]string, 0, len(s.locations))
	for _, loc := range s.locations {
		out = append(out, loc)
	}
	return out, nil
}

func (s *stubMoveSink) FileSourceIDsByLocations(_ context.Context, locations []string) ([]core.SourceLocationRef, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	want := make(map[string]bool, len(locations))
	for _, l := range locations {
		want[l] = true
	}
	var refs []core.SourceLocationRef
	for id, loc := range s.locations {
		if want[loc] {
			refs = append(refs, core.SourceLocationRef{ID: id, Location: loc})
		}
	}
	return refs, nil
}

func (s *stubMoveSink) unavailableIDs() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]string(nil), s.unavailable...)
}

type stubMoveDetector struct {
	fn func(ctx context.Context, sourceID string, recentCreates []string) (*core.FileMovedCandidate, bool, error)
}

func (d stubMoveDetector) FindMovedFileCandidate(ctx context.Context, sourceID string, recentCreates []string) (*core.FileMovedCandidate, bool, error) {
	return d.fn(ctx, sourceID, recentCreates)
}

type noopFSEvents struct {
	events chan fsnotify.Event
	errs   chan error
}

func (n *noopFSEvents) Add(string) error                 { return nil }
func (n *noopFSEvents) Remove(string) error              { return nil }
func (n *noopFSEvents) WatchList() []string              { return nil }
func (n *noopFSEvents) EventChan() <-chan fsnotify.Event { return n.events }
func (n *noopFSEvents) ErrorChan() <-chan error          { return n.errs }
func (n *noopFSEvents) Close() error                     { return nil }

func TestWatcherMoveCheckIsAsyncAndFallsBackOnTimeout(t *testing.T) {
	origNewFS := newFSWatcher
	origProbe := probeFileServability
	origTimeout := moveConfirmTimeout
	t.Cleanup(func() {
		newFSWatcher = origNewFS
		probeFileServability = origProbe
		moveConfirmTimeout = origTimeout
	})

	newFSWatcher = func() (fsEvents, error) {
		return &noopFSEvents{events: make(chan fsnotify.Event), errs: make(chan error)}, nil
	}
	probeFileServability = func(string) (core.FileServability, *int64) {
		return core.FileDefinitelyUnavailable, nil
	}
	moveConfirmTimeout = 80 * time.Millisecond

	sink := &stubMoveSink{
		locations: map[string]string{
			"src-moved": "/tmp/old.mp3",
		},
	}
	gate := NewAvailabilityGate(sink)
	w, err := NewWatcher(gate)
	if err != nil {
		t.Fatalf("NewWatcher: %v", err)
	}

	blockDetect := make(chan struct{})
	var releaseOnce sync.Once
	releaseDetect := func() { releaseOnce.Do(func() { close(blockDetect) }) }
	t.Cleanup(releaseDetect)
	emitted := make(chan core.FileMovedCandidate, 1)
	w.SetMoveHandler(stubMoveDetector{
		fn: func(ctx context.Context, sourceID string, _ []string) (*core.FileMovedCandidate, bool, error) {
			select {
			case <-blockDetect:
			case <-ctx.Done():
				return nil, false, ctx.Err()
			}
			return &core.FileMovedCandidate{
				SourceID:      sourceID,
				ResourceID:    "res-1",
				ResourceTitle: "Demo",
				OldLocation:   "/tmp/old.mp3",
				NewLocation:   "/tmp/new.mp3",
			}, true, nil
		},
	}, func(c core.FileMovedCandidate) {
		emitted <- c
	})

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	if err := w.Start(ctx); err != nil {
		t.Fatalf("Start: %v", err)
	}
	defer w.Stop()

	// 两次确认触发不可用分支，applyBatch 不应被阻塞在慢检测器上。
	w.confirmUnavailable("/tmp/old.mp3")
	doneBatch := make(chan struct{})
	go func() {
		w.applyBatch(ctx, []string{"/tmp/old.mp3"})
		close(doneBatch)
	}()

	select {
	case <-doneBatch:
	case <-time.After(200 * time.Millisecond):
		t.Fatal("applyBatch blocked on slow MoveDetector")
	}

	// 放行检测器，验证事件发出且未立即置失效，随后超时自动兜底置失效。
	releaseDetect()
	select {
	case got := <-emitted:
		if got.SourceID != "src-moved" || got.NewLocation != "/tmp/new.mp3" {
			t.Fatalf("unexpected candidate: %+v", got)
		}
	case <-time.After(500 * time.Millisecond):
		t.Fatal("expected FileMovedCandidate to be emitted")
	}
	if ids := sink.unavailableIDs(); len(ids) != 0 {
		t.Fatalf("expected source to stay available before fallback timeout, got %v", ids)
	}

	deadline := time.Now().Add(500 * time.Millisecond)
	for time.Now().Before(deadline) {
		if ids := sink.unavailableIDs(); len(ids) == 1 && ids[0] == "src-moved" {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("expected server-side fallback to mark src-moved unavailable, got %v", sink.unavailableIDs())
}
