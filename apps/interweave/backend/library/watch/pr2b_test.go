package watch

import (
	"context"
	"fmt"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
)

type noopMoveFollower struct{}

func (noopMoveFollower) FollowMovedFile(context.Context, string, []string) (bool, error) {
	return false, nil
}

func TestWatcherRecentCreatesBoundedAndAmortized(t *testing.T) {
	w := &Watcher{
		recentCreates: make(map[string]time.Time),
	}

	// Pre-populate an expired entry to verify sweep removes it.
	w.recentCreates["/expired"] = time.Now().Add(-recentCreateTTL - time.Second)

	total := maxRecentCreates + 1500
	for i := 0; i < total; i++ {
		w.recordRecentCreate(fmt.Sprintf("/dir/file-%05d.png", i))
		w.pendMu.Lock()
		n := len(w.recentCreates)
		w.pendMu.Unlock()
		if n > maxRecentCreates {
			t.Fatalf("recentCreates exceeded cap at step %d: len=%d > %d", i, n, maxRecentCreates)
		}
	}

	w.pendMu.Lock()
	_, expiredStillPresent := w.recentCreates["/expired"]
	_, newestPresent := w.recentCreates[fmt.Sprintf("/dir/file-%05d.png", total-1)]
	w.pendMu.Unlock()

	if expiredStillPresent {
		t.Fatal("expired entry should have been swept")
	}
	if !newestPresent {
		t.Fatal("newest created file should remain in recentCreates")
	}
}

func TestWatcherMoveRetryConcurrentWithSetMoveFollower(t *testing.T) {
	sink := newFakeSink([]string{"/tmp/missing-a.jpg"})
	var emitted atomic.Int32
	gate := NewAvailabilityGate(sink)
	gate.SetEmitter(func(core.AvailabilityChange) {
		emitted.Add(1)
	})
	w := &Watcher{
		fs:            newFakeFS(),
		gate:          gate,
		dirRefs:       map[string]int{},
		dirPaths:      map[string]int{},
		dirLocations:  map[string][]string{},
		pending:       map[string]*time.Timer{},
		suspects:      map[string]bool{},
		recentCreates: map[string]time.Time{},
		moveRetries:   map[string]moveRetryState{},
		probeQ:        make(chan string, 4),
		moveQ:         make(chan moveCheckTask, 1),
		syncCh:        make(chan struct{}, 1),
		done:          make(chan struct{}),
	}
	// Fill moveQ so onMoveRetryTimer exercises the retry/fallback path without blocking.
	w.moveQ <- moveCheckTask{sourceID: "blocker", oldPath: "/tmp/blocker"}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	var wg sync.WaitGroup
	// Concurrently toggle MoveFollower while triggering onMoveRetryTimer:
	// must never deadlock (no pendMu -> moveMu nesting) or race.
	wg.Add(1)
	go func() {
		defer wg.Done()
		for i := 0; i < 200; i++ {
			if i%2 == 0 {
				w.SetMoveFollower(noopMoveFollower{})
			} else {
				w.SetMoveFollower(nil)
			}
		}
	}()

	wg.Add(1)
	go func() {
		defer wg.Done()
		for i := 0; i < 100; i++ {
			id := fmt.Sprintf("src-%d", i)
			w.pendMu.Lock()
			w.moveRetrySeq++
			gen := w.moveRetrySeq
			w.moveRetries[id] = moveRetryState{gen: gen, attempts: maxMoveRetries}
			w.pendMu.Unlock()
			w.onMoveRetryTimer(ctx, moveCheckTask{sourceID: id, oldPath: "/tmp/missing-a.jpg"}, gen)
		}
	}()

	wg.Wait()
	w.wg.Wait()

	// Verify fallback unavailability routed through AvailabilityGate cleanly when MoveFollower is nil.
	w.SetMoveFollower(nil)
	w.pendMu.Lock()
	w.moveRetrySeq++
	gen := w.moveRetrySeq
	w.moveRetries["source-a"] = moveRetryState{gen: gen, attempts: 1}
	w.pendMu.Unlock()
	w.onMoveRetryTimer(ctx, moveCheckTask{sourceID: "source-a", oldPath: "/tmp/missing-a.jpg"}, gen)
	w.wg.Wait()

	if emitted.Load() == 0 {
		t.Fatal("expected fallback unavailability to emit through AvailabilityGate")
	}
}
