package assets

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"net/http"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestFlightGroupDedupCancelAndRetry(t *testing.T) {
	baseCtx, baseCancel := context.WithCancel(context.Background())
	closeCh := make(chan struct{})
	var fgWG sync.WaitGroup
	fg := newFlightGroup[string](baseCtx, closeCh, &fgWG, errors.New("closed"))
	defer func() {
		close(closeCh)
		baseCancel()
		fgWG.Wait()
	}()

	var runs atomic.Int32
	started := make(chan struct{})
	release := make(chan struct{})

	var wg sync.WaitGroup
	results := make([]string, 3)
	errs := make([]error, 3)

	// Two callers share a single flight; a third cancels early without aborting the flight.
	for i := 0; i < 2; i++ {
		idx := i
		wg.Add(1)
		go func() {
			defer wg.Done()
			results[idx], errs[idx] = fg.Do(context.Background(), "k1", 5*time.Second, func(ctx context.Context) (string, error) {
				if runs.Add(1) == 1 {
					close(started)
				}
				select {
				case <-release:
					return "ok-1", nil
				case <-ctx.Done():
					return "", ctx.Err()
				}
			})
		}()
	}

	<-started

	cancelCtx, cancel := context.WithCancel(context.Background())
	cancelWaiterDone := make(chan struct{})
	wg.Add(1)
	go func() {
		defer wg.Done()
		defer close(cancelWaiterDone)
		results[2], errs[2] = fg.Do(cancelCtx, "k1", 5*time.Second, func(ctx context.Context) (string, error) {
			runs.Add(1)
			return "unexpected", nil
		})
	}()

	deadline := time.Now().Add(2 * time.Second)
	for fg.waiterCount("k1") < 3 && time.Now().Before(deadline) {
		time.Sleep(time.Millisecond)
	}
	cancel()
	// Wait for the canceled waiter to observe ctx.Done() before releasing the flight,
	// avoiding a select race between ctx.Done() and call.done.
	select {
	case <-cancelWaiterDone:
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for canceled waiter to exit")
	}

	close(release)
	wg.Wait()

	if runs.Load() != 1 {
		t.Fatalf("expected 1 deduplicated run, got %d", runs.Load())
	}
	if errs[0] != nil || results[0] != "ok-1" || errs[1] != nil || results[1] != "ok-1" {
		t.Fatalf("unexpected shared results: %v %v", results[:2], errs[:2])
	}
	if !errors.Is(errs[2], context.Canceled) {
		t.Fatalf("expected canceled waiter error, got %v", errs[2])
	}
}

func TestFlightGroupDoManagedDisposal(t *testing.T) {
	baseCtx, baseCancel := context.WithCancel(context.Background())
	closeCh := make(chan struct{})
	var fgWG sync.WaitGroup
	fg := newFlightGroup[int](baseCtx, closeCh, &fgWG, errors.New("closed"))
	defer func() {
		close(closeCh)
		baseCancel()
		fgWG.Wait()
	}()

	var disposed atomic.Int32
	onDispose := func(v int) {
		if v != 42 {
			t.Errorf("unexpected disposed value: %d", v)
		}
		disposed.Add(1)
	}

	started := make(chan struct{})
	release := make(chan struct{})

	var wg sync.WaitGroup
	releases := make([]func(), 2)
	for i := 0; i < 2; i++ {
		idx := i
		wg.Add(1)
		go func() {
			defer wg.Done()
			val, rel, err := fg.DoManaged(context.Background(), "m1", 5*time.Second, func(ctx context.Context) (int, error) {
				select {
				case <-started:
				default:
					close(started)
				}
				<-release
				return 42, nil
			}, onDispose)
			if err != nil {
				t.Errorf("caller %d err: %v", idx, err)
				return
			}
			if val != 42 {
				t.Errorf("caller %d val=%d, want 42", idx, val)
			}
			releases[idx] = rel
		}()
	}

	<-started
	deadline := time.Now().Add(2 * time.Second)
	for fg.waiterCount("m1") < 2 && time.Now().Before(deadline) {
		time.Sleep(time.Millisecond)
	}
	close(release)
	wg.Wait()

	if disposed.Load() != 0 {
		t.Fatalf("disposed too early: %d", disposed.Load())
	}
	releases[0]()
	if disposed.Load() != 0 {
		t.Fatalf("disposed while second caller still holds resource")
	}
	releases[1]()
	// Idempotent double release must not double-dispose.
	releases[1]()
	if disposed.Load() != 1 {
		t.Fatalf("expected exactly 1 disposal, got %d", disposed.Load())
	}
}

func TestHotLRU20PercentEviction(t *testing.T) {
	cache := newHotLRU[string, int](100)
	for i := 0; i < 100; i++ {
		cache.Set(fmt.Sprintf("k-%03d", i), i)
	}
	// Touch the first 10 keys so they become most-recently used.
	for i := 0; i < 10; i++ {
		if v, ok := cache.Get(fmt.Sprintf("k-%03d", i)); !ok || v != i {
			t.Fatalf("expected hit for k-%03d", i)
		}
	}
	// Inserting 101st key should evict oldest 20% (20 entries), leaving 81 entries.
	cache.Set("k-100", 100)
	if got := cache.Len(); got != 81 {
		t.Fatalf("Len() = %d, want 81 after 20%% eviction", got)
	}
	// Touched hot keys must remain.
	for i := 0; i < 10; i++ {
		if _, ok := cache.Get(fmt.Sprintf("k-%03d", i)); !ok {
			t.Fatalf("hot key k-%03d was unexpectedly evicted", i)
		}
	}
	// Coldest untouched keys (k-010..k-029) must have been evicted.
	for i := 10; i < 30; i++ {
		if _, ok := cache.Get(fmt.Sprintf("k-%03d", i)); ok {
			t.Fatalf("cold key k-%03d should have been evicted", i)
		}
	}
}

func TestRemoteRangeProxyO1SessionLookup(t *testing.T) {
	p := &RemoteRangeProxy{
		sessions: make(map[[sha256.Size]byte]*rangeProxySessionState),
	}
	for i := 0; i < 128; i++ {
		tok := fmt.Sprintf("%0*x", rangeProxyTokenBytes*2, i+1)
		p.sessions[sha256.Sum256([]byte(tok))] = &rangeProxySessionState{
			token: tok,
		}
	}

	missingTok := fmt.Sprintf("%0*x", rangeProxyTokenBytes*2, 99999)
	var wg sync.WaitGroup
	for g := 0; g < 8; g++ {
		wg.Add(1)
		go func(id int) {
			defer wg.Done()
			for i := 0; i < 128; i++ {
				tok := fmt.Sprintf("%0*x", rangeProxyTokenBytes*2, i+1)
				st := p.lookupSessionConstantTime(tok)
				if st == nil || st.token != tok {
					t.Errorf("goroutine %d failed lookup for %s", id, tok)
					return
				}
				if p.lookupSessionConstantTime(missingTok) != nil {
					t.Errorf("goroutine %d matched missing token", id)
					return
				}
				if p.lookupSessionConstantTime("short-token") != nil {
					t.Errorf("goroutine %d matched wrong-length token", id)
					return
				}
				if p.lookupSessionConstantTime("") != nil {
					t.Errorf("goroutine %d matched empty token", id)
					return
				}
			}
		}(g)
	}
	wg.Wait()
}

func TestLoopbackServerGracefulDrain(t *testing.T) {
	entered := make(chan struct{})
	release := make(chan struct{})
	srv, err := startLoopbackServer(loopbackServerConfig{
		Name:            "test-loopback",
		ShutdownTimeout: 300 * time.Millisecond,
		DrainTimeout:    time.Second,
	}, func(*loopbackServer) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			close(entered)
			<-release
			w.WriteHeader(http.StatusOK)
		})
	})
	if err != nil {
		t.Fatalf("startLoopbackServer: %v", err)
	}

	reqDone := make(chan error, 1)
	go func() {
		resp, err := http.Get("http:" + "//" + srv.Addr() + "/ping")
		if err != nil {
			reqDone <- err
			return
		}
		_ = resp.Body.Close()
		reqDone <- nil
	}()

	<-entered
	closeDone := make(chan struct{})
	go func() {
		srv.Close(nil)
		close(closeDone)
	}()

	close(release)
	select {
	case err := <-reqDone:
		if err != nil {
			t.Fatalf("in-flight request failed: %v", err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for in-flight request")
	}
	select {
	case <-closeDone:
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for loopbackServer.Close")
	}
	if srv.RunWhileOpen(func() {}) {
		t.Fatal("RunWhileOpen should return false after Close")
	}
}

func TestSourceLockStripesConcurrency(t *testing.T) {
	store, err := NewThumbnailStore(t.TempDir())
	if err != nil {
		t.Fatalf("NewThumbnailStore: %v", err)
	}
	defer store.Close()

	var wg sync.WaitGroup
	var active atomic.Int32
	var maxActive atomic.Int32
	for i := 0; i < 16; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			store.withSourceLock("same-source-id", func() {
				cur := active.Add(1)
				for {
					prev := maxActive.Load()
					if cur <= prev || maxActive.CompareAndSwap(prev, cur) {
						break
					}
				}
				time.Sleep(time.Millisecond)
				active.Add(-1)
			})
		}()
	}
	wg.Wait()
	if maxActive.Load() != 1 {
		t.Fatalf("same-source lock violated mutual exclusion: maxActive=%d", maxActive.Load())
	}
}
