// cspell:ignore nolint gosec

package assets

import (
	"context"
	"errors"
	"sync"
	"time"
)

var errFlightAllCanceled = errors.New("assets: all singleflight waiters canceled")

type flightCall[T any] struct {
	done        chan struct{}
	cancel      context.CancelFunc
	waiters     int
	finished    bool
	allCanceled bool
	disposed    bool
	val         T
	err         error
}

// flightGroup 统一提供带引用计数取消、零 TOCTOU 摘除与全取消重试的泛型 singleflight。
// Do 用于无外部资源记账的普通构建；DoManaged 用于需跟踪调用方释放时机（如共享内存缓冲配额）的受管载荷。
type flightGroup[T any] struct {
	mu        sync.Mutex
	closed    bool
	calls     map[string]*flightCall[T]
	baseCtx   context.Context
	closeCh   <-chan struct{}
	wg        *sync.WaitGroup
	closedErr error
}

func newFlightGroup[T any](baseCtx context.Context, closeCh <-chan struct{}, wg *sync.WaitGroup, closedErr error) *flightGroup[T] {
	return &flightGroup[T]{
		calls:     make(map[string]*flightCall[T]),
		baseCtx:   baseCtx,
		closeCh:   closeCh,
		wg:        wg,
		closedErr: closedErr,
	}
}

// Close 置关闭门控并取消全部在途 flight。
func (g *flightGroup[T]) Close() {
	if g == nil {
		return
	}
	g.mu.Lock()
	g.closed = true
	for _, call := range g.calls {
		call.cancel()
	}
	g.calls = make(map[string]*flightCall[T])
	g.mu.Unlock()
}

// Do 按 key 去重并发执行 fn；最后一个等待者取消时先在锁内摘除 key 再 cancel 上游上下文，
// 杜绝后续等待者挂载到已取消 flight 的 TOCTOU 竞态。
func (g *flightGroup[T]) Do(
	ctx context.Context,
	key string,
	timeout time.Duration,
	fn func(flightCtx context.Context) (T, error),
) (T, error) {
	val, release, err := g.DoManaged(ctx, key, timeout, fn, nil)
	if release != nil {
		release()
	}
	return val, err
}

// DoManaged 按 key 去重并发执行 fn，并在全部等待者都调用 release（或全部提前取消）时通过 onDispose 回收资源。
func (g *flightGroup[T]) DoManaged(
	ctx context.Context,
	key string,
	timeout time.Duration,
	fn func(flightCtx context.Context) (T, error),
	onDispose func(T),
) (T, func(), error) {
	var zero T
	for attempt := 0; attempt < 2; attempt++ {
		if err := ctx.Err(); err != nil {
			return zero, nil, err
		}

		g.mu.Lock()
		if g.closed {
			g.mu.Unlock()
			return zero, nil, g.closedErr
		}
		call, joined := g.calls[key]
		if joined {
			call.waiters++
		} else {
			var (
				flightCtx context.Context
				cancel    context.CancelFunc
			)
			if timeout > 0 {
				flightCtx, cancel = context.WithTimeout(g.baseCtx, timeout) //nolint:gosec // G118: cancel is stored on call.cancel and always called in runCall defer
			} else {
				flightCtx, cancel = context.WithCancel(g.baseCtx) //nolint:gosec // G118: cancel is stored on call.cancel and always called in runCall defer
			}
			call = &flightCall[T]{
				done:    make(chan struct{}),
				cancel:  cancel,
				waiters: 1,
			}
			g.calls[key] = call
			g.wg.Add(1)
			go g.runCall(flightCtx, key, call, fn, onDispose)
		}
		g.mu.Unlock()

		select {
		case <-call.done:
			g.mu.Lock()
			val := call.val
			err := call.err
			allCanceled := call.allCanceled
			g.mu.Unlock()

			if allCanceled {
				g.dropWaiter(key, call, false, onDispose)
				if ctx.Err() == nil && attempt == 0 {
					continue
				}
				return zero, nil, err
			}
			if err != nil {
				g.dropWaiter(key, call, false, onDispose)
				return zero, nil, err
			}
			var once sync.Once
			release := func() {
				once.Do(func() {
					g.dropWaiter(key, call, false, onDispose)
				})
			}
			return val, release, nil

		case <-ctx.Done():
			g.dropWaiter(key, call, true, onDispose)
			return zero, nil, ctx.Err()

		case <-g.closeCh:
			g.dropWaiter(key, call, true, onDispose)
			return zero, nil, g.closedErr
		}
	}
	return zero, nil, context.Canceled
}

func (g *flightGroup[T]) runCall(
	flightCtx context.Context,
	key string,
	call *flightCall[T],
	fn func(context.Context) (T, error),
	onDispose func(T),
) {
	defer g.wg.Done()
	defer call.cancel()

	val, err := fn(flightCtx)

	var (
		shouldDispose bool
		disposeVal    T
	)
	g.mu.Lock()
	if g.calls[key] == call {
		delete(g.calls, key)
	}
	call.finished = true
	if call.waiters <= 0 || call.allCanceled {
		if !call.disposed {
			disposeVal = val
			shouldDispose = true
			call.disposed = true
		}
		var zero T
		call.val = zero
		if !call.allCanceled {
			call.err = err
		}
	} else {
		call.val = val
		call.err = err
	}
	g.mu.Unlock()

	if shouldDispose && onDispose != nil {
		onDispose(disposeVal)
	}
	close(call.done)
}

func (g *flightGroup[T]) dropWaiter(key string, call *flightCall[T], cancelIfEmpty bool, onDispose func(T)) {
	var (
		toCancel      context.CancelFunc
		shouldDispose bool
		disposeVal    T
	)
	g.mu.Lock()
	call.waiters--
	if call.waiters <= 0 {
		if cancelIfEmpty && !call.finished {
			call.allCanceled = true
			call.err = errFlightAllCanceled
			toCancel = call.cancel
		}
		if g.calls[key] == call {
			delete(g.calls, key)
		}
		if call.finished && !call.disposed {
			disposeVal = call.val
			shouldDispose = true
			call.disposed = true
			var zero T
			call.val = zero
		}
	}
	g.mu.Unlock()

	if toCancel != nil {
		toCancel()
	}
	if shouldDispose && onDispose != nil {
		onDispose(disposeVal)
	}
}

func (g *flightGroup[T]) has(key string) bool {
	g.mu.Lock()
	defer g.mu.Unlock()
	return g.calls[key] != nil
}

func (g *flightGroup[T]) waiterCount(key string) int {
	g.mu.Lock()
	defer g.mu.Unlock()
	if call := g.calls[key]; call != nil {
		return call.waiters
	}
	return 0
}

func (g *flightGroup[T]) snapshotWaiters() map[string]int {
	g.mu.Lock()
	defer g.mu.Unlock()
	out := make(map[string]int, len(g.calls))
	for k, call := range g.calls {
		out[k] = call.waiters
	}
	return out
}
