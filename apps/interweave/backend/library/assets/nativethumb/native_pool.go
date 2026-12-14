package nativethumb

import (
	"context"
	"sync"
	"sync/atomic"
	"time"
)

// nativeWorkerPool 是平台无关的有界常驻 worker 调度器（供 Windows COM STA 池复用并在 Linux CI 跑 -race 单测）。
//
// 关键不变量：
//  1. 每个 worker 槽位由固定 goroutine 持有（Windows 侧绑定 OS 线程 + STA），按需懒启动直至上限 maxWorkers。
//  2. 排队等待空闲 worker 时严格响应 ctx.Done() 立即返回。
//  3. 任务一旦被 worker 接手，即使调用方 ctx 超时或取消，调用方立即返回而不阻塞；worker 使用带缓冲
//     result channel（cap=1）回传结果，绝不因调用方离开而死锁，且仅在任务真实结束并释放全部原生句柄后才归还槽位。
//  4. Close(drainTimeout) 拒绝新任务、关闭队列并带上限超时等待在途 worker 退出，防止不可中断同步 COM 调用挂死进程退出。
type nativeWorkerPool struct {
	maxWorkers int
	onInit     func() func() // 可选：worker 启动时调用（如 LockOSThread + CoInitializeEx），返回退出清理回调

	mu      sync.Mutex
	started int
	closed  bool
	jobs    chan nativeWorkerJob
	wg      sync.WaitGroup
	active  atomic.Int32
}

type nativeWorkerJob struct {
	ctx  context.Context
	fn   func() ([]byte, error)
	done chan nativeWorkerResult
}

type nativeWorkerResult struct {
	data []byte
	err  error
}

func newNativeWorkerPool(maxWorkers int, onInit func() func()) *nativeWorkerPool {
	if maxWorkers < 1 {
		maxWorkers = 1
	}
	return &nativeWorkerPool{
		maxWorkers: maxWorkers,
		onInit:     onInit,
		jobs:       make(chan nativeWorkerJob),
	}
}

func (p *nativeWorkerPool) ensureWorker() {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed || p.started >= p.maxWorkers {
		return
	}
	p.started++
	p.active.Add(1)
	p.wg.Add(1)
	go p.runWorker()
}

func (p *nativeWorkerPool) runWorker() {
	defer p.wg.Done()
	defer p.active.Add(-1)
	if p.onInit != nil {
		if cleanup := p.onInit(); cleanup != nil {
			defer cleanup()
		}
	}
	for job := range p.jobs {
		if job.ctx.Err() != nil {
			job.done <- nativeWorkerResult{err: job.ctx.Err()}
			continue
		}
		data, err := job.fn()
		// cap=1 保证即使调用方已超时离开，worker 也绝不阻塞。
		job.done <- nativeWorkerResult{data: data, err: err}
	}
}

// Submit 提交一个同步任务到有界池中执行。
// 若调用方在排队或执行期间取消，立即返回 ctx.Err()；已进入执行的任务会由 worker 安全跑完并释放资源。
func (p *nativeWorkerPool) Submit(ctx context.Context, fn func() ([]byte, error)) ([]byte, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}

	p.mu.Lock()
	if p.closed {
		p.mu.Unlock()
		return nil, ErrClosed
	}
	jobs := p.jobs
	p.mu.Unlock()

	p.ensureWorker()

	job := nativeWorkerJob{
		ctx:  ctx,
		fn:   fn,
		done: make(chan nativeWorkerResult, 1),
	}

	// 投递阶段：非阻塞尝试立即交给空闲 worker，否则等待空闲或取消。
	// 若 Close 并发关闭 jobs，通过 recover 兜底转成 ErrClosed。
	submitted, closedErr := p.enqueue(ctx, jobs, job)
	if closedErr != nil {
		return nil, closedErr
	}
	if !submitted {
		return nil, ctx.Err()
	}

	select {
	case res := <-job.done:
		return res.data, res.err
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

func (p *nativeWorkerPool) enqueue(ctx context.Context, jobs chan nativeWorkerJob, job nativeWorkerJob) (submitted bool, err error) {
	defer func() {
		if recover() != nil {
			submitted = false
			err = ErrClosed
		}
	}()
	select {
	case jobs <- job:
		return true, nil
	case <-ctx.Done():
		return false, nil
	}
}

// Close 停止接收新任务并在 drainTimeout 内等待已启动 worker 退出。
// drainTimeout <= 0 表示关闭预算已耗尽，仅做非阻塞检查并立即返回，避免反向退化为无限等待。
func (p *nativeWorkerPool) Close(drainTimeout time.Duration) bool {
	p.mu.Lock()
	if p.closed {
		p.mu.Unlock()
		return true
	}
	p.closed = true
	close(p.jobs)
	p.mu.Unlock()

	if p.active.Load() == 0 {
		return true
	}
	if drainTimeout <= 0 {
		return false
	}

	drained := make(chan struct{})
	go func() {
		p.wg.Wait()
		close(drained)
	}()
	timer := time.NewTimer(drainTimeout)
	defer timer.Stop()
	select {
	case <-drained:
		return true
	case <-timer.C:
		return false
	}
}
