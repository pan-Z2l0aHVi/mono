package watch

import (
	"context"
	"os"
	"sync"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	"github.com/fsnotify/fsnotify"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
)

type stubMoveSink struct {
	mu           sync.Mutex
	locations    map[string]string // sourceID -> location
	initialAvail map[string]bool   // 可选：sourceID -> 初始 available（缺省视为 true）
	unavailable  []string
	available    []string
}

func (s *stubMoveSink) ApplyFileAvailability(_ context.Context, sourceID string, available bool) (*core.AvailabilityChange, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !available {
		s.unavailable = append(s.unavailable, sourceID)
	} else {
		s.available = append(s.available, sourceID)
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
			avail := true
			if s.initialAvail != nil {
				if v, ok := s.initialAvail[id]; ok {
					avail = v
				}
			}
			refs = append(refs, core.SourceLocationRef{ID: id, Location: loc, Available: avail})
		}
	}
	return refs, nil
}

func (s *stubMoveSink) unavailableIDs() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]string(nil), s.unavailable...)
}

type stubMoveFollower struct {
	fn func(ctx context.Context, sourceID string, recentCreates []string) (bool, error)
}

func (f stubMoveFollower) FollowMovedFile(ctx context.Context, sourceID string, recentCreates []string) (bool, error) {
	return f.fn(ctx, sourceID, recentCreates)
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

func TestWatcherSilentFollowIsAsyncAndMarksUnavailableWhenNotFound(t *testing.T) {
	origNewFS := newFSWatcher
	origProbe := probeFileServability
	t.Cleanup(func() {
		newFSWatcher = origNewFS
		probeFileServability = origProbe
	})

	newFSWatcher = func() (fsEvents, error) {
		return &noopFSEvents{events: make(chan fsnotify.Event), errs: make(chan error)}, nil
	}
	probeFileServability = func(string) (core.FileServability, *int64) {
		return core.FileDefinitelyUnavailable, nil
	}

	sink := &stubMoveSink{
		locations: map[string]string{
			"src-moved":   "/tmp/old.mp3",
			"src-missing": "/tmp/gone.mp3",
		},
	}
	gate := NewAvailabilityGate(sink)
	w, err := NewWatcher(gate)
	if err != nil {
		t.Fatalf("NewWatcher: %v", err)
	}

	blockFollow := make(chan struct{})
	var releaseOnce sync.Once
	releaseFollow := func() { releaseOnce.Do(func() { close(blockFollow) }) }
	t.Cleanup(releaseFollow)

	followedDone := make(chan string, 2)
	w.SetMoveFollower(stubMoveFollower{
		fn: func(ctx context.Context, sourceID string, _ []string) (bool, error) {
			select {
			case <-blockFollow:
			case <-ctx.Done():
				return false, ctx.Err()
			}
			defer func() { followedDone <- sourceID }()
			return sourceID == "src-moved", nil
		},
	})

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	if err := w.Start(ctx); err != nil {
		t.Fatalf("Start: %v", err)
	}
	defer w.Stop()

	// 两次确认触发不可用分支，applyBatch 不应被阻塞在慢跟随器上。
	w.confirmUnavailable("/tmp/old.mp3")
	w.confirmUnavailable("/tmp/gone.mp3")
	doneBatch := make(chan struct{})
	go func() {
		w.applyBatch(ctx, []string{"/tmp/old.mp3", "/tmp/gone.mp3"})
		close(doneBatch)
	}()

	select {
	case <-doneBatch:
	case <-time.After(200 * time.Millisecond):
		t.Fatal("applyBatch blocked on slow MoveFollower")
	}

	releaseFollow()
	for range 2 {
		select {
		case <-followedDone:
		case <-time.After(500 * time.Millisecond):
			t.Fatal("expected MoveFollower to process both sources")
		}
	}

	// 静默跟随成功的 src-moved 保持可用；找不到的 src-missing 立即置为已失效。
	deadline := time.Now().Add(500 * time.Millisecond)
	for time.Now().Before(deadline) {
		ids := sink.unavailableIDs()
		if len(ids) == 1 && ids[0] == "src-missing" {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("expected only src-missing to be marked unavailable, got %v", sink.unavailableIDs())
}

func TestGateReconcileAvailabilityOnceMarksMissingAndSkipsUnchanged(t *testing.T) {
	origProbe := probeFileServability
	t.Cleanup(func() {
		probeFileServability = origProbe
	})

	probeFileServability = func(path string) (core.FileServability, *int64) {
		if path == "/tmp/missing-offline.txt" {
			return core.FileDefinitelyUnavailable, nil
		}
		return core.FileServable, nil
	}

	sink := &stubMoveSink{
		locations: map[string]string{
			"src-offline-missing": "/tmp/missing-offline.txt",
			"src-already-present": "/tmp/present.txt",
			"src-restored":        "/tmp/restored.txt",
		},
		initialAvail: map[string]bool{
			"src-offline-missing": true,
			"src-already-present": true,
			"src-restored":        false,
		},
	}
	gate := NewAvailabilityGate(sink)
	gate.ReconcileAvailabilityOnce(context.Background())

	ids := sink.unavailableIDs()
	if len(ids) != 1 || ids[0] != "src-offline-missing" {
		t.Fatalf("expected src-offline-missing marked unavailable on startup, got %v", ids)
	}
	sink.mu.Lock()
	availCalls := append([]string(nil), sink.available...)
	sink.mu.Unlock()
	if len(availCalls) != 1 || availCalls[0] != "src-restored" {
		t.Fatalf("expected only src-restored to flip true (skipping already-available), got %v", availCalls)
	}
}

func TestWatcherWatchedDirRenameSchedulesProbesForContainedSources(t *testing.T) {
	origNewFS := newFSWatcher
	origProbe := probeFileServability
	origDebounce := probeDebounce
	t.Cleanup(func() {
		newFSWatcher = origNewFS
		probeFileServability = origProbe
		probeDebounce = origDebounce
	})

	fakeFS := &noopFSEvents{events: make(chan fsnotify.Event, 4), errs: make(chan error)}
	newFSWatcher = func() (fsEvents, error) { return fakeFS, nil }
	probeDebounce = 10 * time.Millisecond
	probeFileServability = func(string) (core.FileServability, *int64) {
		return core.FileDefinitelyUnavailable, nil
	}

	sink := &stubMoveSink{
		locations: map[string]string{
			"src-in-dir": "/tmp/watched-parent/photo.png",
		},
	}
	gate := NewAvailabilityGate(sink)
	w, err := NewWatcher(gate)
	if err != nil {
		t.Fatalf("NewWatcher: %v", err)
	}
	w.SetMoveFollower(stubMoveFollower{
		fn: func(context.Context, string, []string) (bool, error) {
			return false, nil
		},
	})

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	if err := w.Start(ctx); err != nil {
		t.Fatalf("Start: %v", err)
	}
	defer w.Stop()

	// 被监听父目录自身被改名，目录下已追踪文件应被排入探测并最终标记失效。
	fakeFS.events <- fsnotify.Event{Name: "/tmp/watched-parent", Op: fsnotify.Rename}

	deadline := time.Now().Add(800 * time.Millisecond)
	for time.Now().Before(deadline) {
		ids := sink.unavailableIDs()
		if len(ids) == 1 && ids[0] == "src-in-dir" {
			return
		}
		time.Sleep(15 * time.Millisecond)
	}
	t.Fatalf("expected src-in-dir marked unavailable after parent dir rename, got %v", sink.unavailableIDs())
}

type missingDirFSEvents struct {
	noopFSEvents
}

func (m *missingDirFSEvents) Add(string) error { return os.ErrNotExist }

func TestWatcherStartWithMissingDirDoesNotTriggerMoveFollow(t *testing.T) {
	origNewFS := newFSWatcher
	origProbe := probeFileServability
	origDebounce := probeDebounce
	t.Cleanup(func() {
		newFSWatcher = origNewFS
		probeFileServability = origProbe
		probeDebounce = origDebounce
	})

	fakeFS := &missingDirFSEvents{noopFSEvents{events: make(chan fsnotify.Event), errs: make(chan error)}}
	newFSWatcher = func() (fsEvents, error) { return fakeFS, nil }
	probeDebounce = 10 * time.Millisecond
	var probeCalls atomic.Int32
	probeFileServability = func(string) (core.FileServability, *int64) {
		probeCalls.Add(1)
		return core.FileDefinitelyUnavailable, nil
	}

	sink := &stubMoveSink{
		locations: map[string]string{
			"src-offline-dir": "/tmp/offline-removed-dir/doc.pdf",
		},
	}
	gate := NewAvailabilityGate(sink)
	w, err := NewWatcher(gate)
	if err != nil {
		t.Fatalf("NewWatcher: %v", err)
	}

	followCh := make(chan string, 1)
	w.SetMoveFollower(stubMoveFollower{
		fn: func(_ context.Context, sourceID string, _ []string) (bool, error) {
			followCh <- sourceID
			return true, nil
		},
	})

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	if err := w.Start(ctx); err != nil {
		t.Fatalf("Start: %v", err)
	}
	defer w.Stop()

	// 启动期目录已不存在时，不应排入任何探测（probeCalls == 0）或调用 MoveFollower（交由 ReconcileAvailabilityOnce 直接标失效）。
	select {
	case id := <-followCh:
		t.Fatalf("unexpected MoveFollower call during startup for %s", id)
	case <-time.After(80 * time.Millisecond):
	}
	if got := probeCalls.Load(); got != 0 {
		t.Fatalf("expected 0 probeFileServability calls during startup for missing dir, got %d", got)
	}
}

func TestWatcherApplyBatchSkipsAlreadyUnavailableSources(t *testing.T) {
	origNewFS := newFSWatcher
	origProbe := probeFileServability
	t.Cleanup(func() {
		newFSWatcher = origNewFS
		probeFileServability = origProbe
	})

	newFSWatcher = func() (fsEvents, error) {
		return &noopFSEvents{events: make(chan fsnotify.Event), errs: make(chan error)}, nil
	}
	probeFileServability = func(string) (core.FileServability, *int64) {
		return core.FileDefinitelyUnavailable, nil
	}

	sink := &stubMoveSink{
		locations: map[string]string{
			"src-already-gone": "/tmp/missing-dir/old.txt",
		},
		initialAvail: map[string]bool{
			"src-already-gone": false,
		},
	}
	gate := NewAvailabilityGate(sink)
	w, err := NewWatcher(gate)
	if err != nil {
		t.Fatalf("NewWatcher: %v", err)
	}

	var followCalls atomic.Int32
	w.SetMoveFollower(stubMoveFollower{
		fn: func(context.Context, string, []string) (bool, error) {
			followCalls.Add(1)
			return false, nil
		},
	})

	// 即便被触发两次探测，已不可用的 source 不应进入 confirmUnavailable 或 MoveFollower。
	w.applyBatch(context.Background(), []string{"/tmp/missing-dir/old.txt"})
	w.applyBatch(context.Background(), []string{"/tmp/missing-dir/old.txt"})

	if followCalls.Load() != 0 {
		t.Fatalf("expected 0 MoveFollower calls for already-unavailable source, got %d", followCalls.Load())
	}
	if ids := sink.unavailableIDs(); len(ids) != 0 {
		t.Fatalf("expected no redundant unavailable writes, got %v", ids)
	}
}

func TestWatcherMoveQueueFullBoundedRetryFallsBackToUnavailable(t *testing.T) {
	origNewFS := newFSWatcher
	origProbe := probeFileServability
	origMoveCap := moveQueueCapacity
	origRetryDelay := moveRetryBaseDelay
	origMaxRetries := maxMoveRetries
	t.Cleanup(func() {
		newFSWatcher = origNewFS
		probeFileServability = origProbe
		moveQueueCapacity = origMoveCap
		moveRetryBaseDelay = origRetryDelay
		maxMoveRetries = origMaxRetries
	})

	newFSWatcher = func() (fsEvents, error) {
		return &noopFSEvents{events: make(chan fsnotify.Event), errs: make(chan error)}, nil
	}
	probeFileServability = func(string) (core.FileServability, *int64) {
		return core.FileDefinitelyUnavailable, nil
	}
	moveQueueCapacity = 1
	moveRetryBaseDelay = 10 * time.Millisecond
	maxMoveRetries = 2

	sink := &stubMoveSink{
		locations: map[string]string{
			"src-overflow": "/tmp/overflow.txt",
		},
	}
	gate := NewAvailabilityGate(sink)
	w, err := NewWatcher(gate)
	if err != nil {
		t.Fatalf("NewWatcher: %v", err)
	}
	w.SetMoveFollower(stubMoveFollower{
		fn: func(context.Context, string, []string) (bool, error) {
			return false, nil
		},
	})
	defer w.Stop()

	// 预先填满 moveQ（不启动 runMoveChecks 消费），模拟队列持续满载。
	w.moveQ <- moveCheckTask{sourceID: "blocker", oldPath: "/tmp/blocker.txt"}
	w.confirmUnavailable("/tmp/overflow.txt")
	w.applyBatch(context.Background(), []string{"/tmp/overflow.txt"})

	// 确认没有回退到 scheduleProbe 引发探测风暴。
	w.pendMu.Lock()
	pendingCount := len(w.pending)
	w.pendMu.Unlock()
	if pendingCount != 0 {
		t.Fatalf("expected moveQ overflow to use bounded retry instead of scheduleProbe, got pending=%d", pendingCount)
	}

	deadline := time.Now().Add(500 * time.Millisecond)
	for time.Now().Before(deadline) {
		ids := sink.unavailableIDs()
		if len(ids) == 1 && ids[0] == "src-overflow" {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("expected src-overflow to fall back to unavailable after bounded retries, got %v", sink.unavailableIDs())
}

type errNotExistAddFS struct {
	noopFSEvents
}

func (e *errNotExistAddFS) Add(string) error { return os.ErrNotExist }

func TestWatcherDeferMissingProbesSuppressesStartupRace(t *testing.T) {
	origNewFS := newFSWatcher
	t.Cleanup(func() {
		newFSWatcher = origNewFS
	})

	newFSWatcher = func() (fsEvents, error) {
		return &errNotExistAddFS{noopFSEvents{events: make(chan fsnotify.Event), errs: make(chan error)}}, nil
	}

	sink := &stubMoveSink{
		locations: map[string]string{
			"src-missing-parent": "/tmp/nonexistent-dir/file.txt",
		},
	}
	gate := NewAvailabilityGate(sink)
	w, err := NewWatcher(gate)
	if err != nil {
		t.Fatalf("NewWatcher: %v", err)
	}
	w.SetDeferMissingProbes(true)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	if err := w.Start(ctx); err != nil {
		t.Fatalf("Start: %v", err)
	}
	defer w.Stop()

	if err := w.SyncSources(ctx); err != nil {
		t.Fatalf("SyncSources: %v", err)
	}
	w.pendMu.Lock()
	pendingWhileDeferred := len(w.pending)
	w.pendMu.Unlock()
	if pendingWhileDeferred != 0 {
		t.Fatalf("expected no missing-dir probes while deferred, got %d", pendingWhileDeferred)
	}

	w.SetDeferMissingProbes(false)
	if err := w.SyncSources(ctx); err != nil {
		t.Fatalf("SyncSources after clearing defer: %v", err)
	}
	w.pendMu.Lock()
	pendingAfterClear := len(w.pending)
	w.pendMu.Unlock()
	if pendingAfterClear == 0 {
		t.Fatalf("expected missing-dir probe to be scheduled once defer is cleared")
	}
}

func TestWatcherMoveRetryStaleCallbackIgnoredAfterClear(t *testing.T) {
	origNewFS := newFSWatcher
	origMoveCap := moveQueueCapacity
	origRetryDelay := moveRetryBaseDelay
	origMaxRetries := maxMoveRetries
	t.Cleanup(func() {
		newFSWatcher = origNewFS
		moveQueueCapacity = origMoveCap
		moveRetryBaseDelay = origRetryDelay
		maxMoveRetries = origMaxRetries
	})

	newFSWatcher = func() (fsEvents, error) {
		return &noopFSEvents{events: make(chan fsnotify.Event), errs: make(chan error)}, nil
	}
	moveQueueCapacity = 1
	moveRetryBaseDelay = 20 * time.Millisecond
	maxMoveRetries = 1

	synctest.Test(t, func(t *testing.T) {
		sink := &stubMoveSink{
			locations: map[string]string{
				"src-recover": "/tmp/recover.txt",
			},
		}
		gate := NewAvailabilityGate(sink)
		w, err := NewWatcher(gate)
		if err != nil {
			t.Fatalf("NewWatcher: %v", err)
		}
		w.SetMoveFollower(stubMoveFollower{
			fn: func(context.Context, string, []string) (bool, error) {
				return false, nil
			},
		})
		defer w.Stop()

		// 预先填满 moveQ，确保若旧回调未被 cur.gen != gen 拦截则会直接命中 maxMoveRetries 并触发降级标失效。
		w.moveQ <- moveCheckTask{sourceID: "blocker", oldPath: "/tmp/blocker.txt"}

		// 持锁构造「旧 timer 正在等待 pendMu，此时同 sourceID 已被新一代重试条目替换」的并发窗口。
		w.scheduleMoveRetry(context.Background(), moveCheckTask{sourceID: "src-recover", oldPath: "/tmp/recover.txt"})
		w.pendMu.Lock()
		// 推进虚拟时钟触发旧 timer（持锁期间不调 synctest.Wait，避免 Mutex.Lock 非 durable 阻塞导致死锁）。
		time.Sleep(moveRetryBaseDelay)
		cur := w.moveRetries["src-recover"]
		cur.gen++
		cur.timer = nil
		w.moveRetries["src-recover"] = cur
		w.pendMu.Unlock()

		// 等待陈旧回调完成退出后断言：既不会标失效，也不会破坏新一代条目。
		synctest.Wait()
		if ids := sink.unavailableIDs(); len(ids) != 0 {
			t.Fatalf("expected stale move retry callback to be ignored on gen mismatch, got unavailable=%v", ids)
		}
		w.pendMu.Lock()
		got, ok := w.moveRetries["src-recover"]
		w.pendMu.Unlock()
		if !ok || got.gen != cur.gen {
			t.Fatalf("expected newer generation entry (gen=%d) to remain intact, got ok=%v gen=%d", cur.gen, ok, got.gen)
		}
	})
}
