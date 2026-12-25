// Package watch 维护「库内已登记 file source 所在目录」的监听集合，把内核文件系统
// 事件收敛为实际发生的可用性翻转。
//
// 依赖方向 watch → core → storage，与 ADR-0007 的单向依赖一致：它是 core 之上的编排层，
// 与 service 平级但不是 Wails Service，只由 main.go 装配、由 app.OnShutdown 收尾。
//
// 监听「目录」而不是「文件」是刻意的：文件被删后它自身的 watch 会被 fsnotify 丢弃，
// 只有父目录仍在监听，文件重建才能由目录 diff 合成出事件，自愈才成立。
package watch

import (
	"context"
	"errors"
	"log"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"syscall"
	"time"

	"github.com/fsnotify/fsnotify"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
)

// Emitter 把一次实际发生的可用性翻转交给装配层推送；watch 不感知 Wails 与 DTO。
type Emitter func(change core.AvailabilityChange)

// MoveFollower 由 core.Library 实现：运行期检测到手动文件原路径消失时，通过双层指纹定位唯一新路径并静默跟随更新。
type MoveFollower interface {
	FollowMovedFile(ctx context.Context, sourceID string, recentCreates []string) (bool, error)
}

const (
	recentCreateTTL           = 2 * time.Second
	recentCreateSweepInterval = 500 * time.Millisecond
	maxRecentCreates          = 4096
)

// AvailabilitySink 是监听侧依赖 core 的窄接缝，由 core.Library 实现。
type AvailabilitySink interface {
	// ApplyFileAvailability 写入口；返回 nil 表示可用性没有翻转。
	ApplyFileAvailability(ctx context.Context, sourceID string, available bool) (*core.AvailabilityChange, error)
	// ListFileSourceLocations 返回库内全部文件入口位置，监听集合以此为权威真相全量重建。
	ListFileSourceLocations(ctx context.Context) ([]string, error)
	// FileSourceIDsByLocations 按位置反查文件入口，把事件路径解析为受影响 Source。
	FileSourceIDsByLocations(ctx context.Context, locations []string) ([]core.SourceLocationRef, error)
}

// fsEvents 是 fsnotify.Watcher 的最小表面：只暴露本包真正用到的操作，
// 使单测能替换内核事件源而不依赖真实文件系统通知时序。
type fsEvents interface {
	Add(name string) error
	Remove(name string) error
	WatchList() []string
	EventChan() <-chan fsnotify.Event
	ErrorChan() <-chan error
	Close() error
}

// realFSEvents 把 fsnotify.Watcher 的 channel 字段包装成方法，
// 使 fsEvents 保持为接口而不是依赖具体实现。
type realFSEvents struct{ *fsnotify.Watcher }

func (r realFSEvents) EventChan() <-chan fsnotify.Event { return r.Events }
func (r realFSEvents) ErrorChan() <-chan error          { return r.Errors }

// var 仅为测试注入（缩短预算、替换探测判定、塞入假 watcher 验证内核无关的语义）；
// 生产代码不得在运行期改写。
var (
	newFSWatcher         = func() (fsEvents, error) { return newRealFSWatcher() }
	probeFileServability = core.ProbeFileServability
	probeDebounce        = 300 * time.Millisecond
	reconcileInterval    = 60 * time.Second
	maxWatchedDirs       = 512
	maxWatchedPaths      = 4096
	probeQueueCapacity   = 256
	maxProbeBatch        = 64
	moveQueueCapacity    = 64
	moveRetryBaseDelay   = 1 * time.Second
	maxMoveRetries       = 3
)

type moveCheckTask struct {
	sourceID      string
	oldPath       string
	recentCreates []string
}

type moveRetryState struct {
	timer    *time.Timer
	attempts int
	gen      uint64
}

func newRealFSWatcher() (fsEvents, error) {
	fs, err := fsnotify.NewWatcher()
	if err != nil {
		return nil, err
	}
	return realFSEvents{fs}, nil
}

// Watcher 自身状态只有目录引用计数与 fd 成本估算；路径到 Source 的解析一律回查 DB，
// 不维护易失的内存索引——重复 Source 不去重，内存索引要与 DB 双写才不出错。
// 可用性写入与事件发射全部委托 gate；watcher 只负责把内核事件收敛成探测批次。
type Watcher struct {
	fs   fsEvents
	gate *AvailabilityGate

	moveMu       sync.RWMutex
	moveFollower MoveFollower

	mu                 sync.Mutex
	dirRefs            map[string]int      // 目录 → 引用它的 file source 数
	dirPaths           map[string]int      // 目录 → 估算占用的 fd 数（1 + 条目数）
	dirLocations       map[string][]string // 目录 → 归属该目录的 file source 路径列表
	deferMissingProbes bool                // 启动冷对账期间暂缓缺失目录异步探测，避免与 ReconcileAvailabilityOnce 竞态
	degraded           bool
	warnOnce           sync.Once

	// runCancel 与 stopped 由 mu 保护：Start 在锁内原子完成「未停止检查 + 上下文派生 +
	// wg 计量」，Stop 在锁内置位后取走 cancel——未 Start 即 Stop 绝不调用 nil cancel。
	runCancel context.CancelFunc
	stopped   bool

	pendMu                sync.Mutex
	pending               map[string]*time.Timer    // 路径 → trailing debounce 定时器；Stop 置 nil 表示已停
	suspects              map[string]bool           // 路径 → 已失败一次，等待第二个窗口确认
	recentCreates         map[string]time.Time      // 最近收到的 Create 路径 → 时间戳，用于实时层移动配对
	lastRecentCreateSweep time.Time                 // 上次清理过期 recentCreates 的时间，摊薄 O(N) 扫描成本
	moveRetries           map[string]moveRetryState // sourceID → moveQ 满载时的有界退避重试状态；Stop 置 nil
	moveRetrySeq          uint64                    // 单调递增代数，防旧 AfterFunc 回调误删新 timer 或在恢复后复活
	probeQ                chan string
	moveQ                 chan moveCheckTask
	// syncCh 是缓冲为 1 的对账请求通道：RequestSync 非阻塞投递，多次未消费的请求
	// 合并为一次，由 runReconcile（绝不放 runEvents）在自己的协程上消费。
	syncCh   chan struct{}
	done     chan struct{}
	stopOnce sync.Once
	wg       sync.WaitGroup
}

func NewWatcher(gate *AvailabilityGate) (*Watcher, error) {
	fs, err := newFSWatcher()
	if err != nil {
		return nil, err
	}
	return &Watcher{
		fs:            fs,
		gate:          gate,
		dirRefs:       map[string]int{},
		dirPaths:      map[string]int{},
		dirLocations:  map[string][]string{},
		pending:       map[string]*time.Timer{},
		suspects:      map[string]bool{},
		recentCreates: map[string]time.Time{},
		moveRetries:   map[string]moveRetryState{},
		probeQ:        make(chan string, probeQueueCapacity),
		moveQ:         make(chan moveCheckTask, moveQueueCapacity),
		syncCh:        make(chan struct{}, 1),
		done:          make(chan struct{}),
	}, nil
}

// errWatcherNotRunnable 表示 Start 在已停止（含从未启动就 Stop）或已在运行的
// Watcher 上不可执行：与其静默启动一套立即被关闭的协程，不如把状态如实上报。
var errWatcherNotRunnable = errors.New("watch: watcher is already started or stopped")

// SetMoveFollower 晚绑定运行期文件移动静默跟随器，供装配层注入。
func (w *Watcher) SetMoveFollower(follower MoveFollower) {
	w.moveMu.Lock()
	defer w.moveMu.Unlock()
	w.moveFollower = follower
}

// SetDeferMissingProbes 控制是否在 SyncSources 发现父目录不存在时暂缓调度异步探测。
// 启动阶段在 ReconcileAvailabilityOnce 完成前开启，避免冷启动已离线文件误入实时移动跟随。
func (w *Watcher) SetDeferMissingProbes(deferProbes bool) {
	w.mu.Lock()
	w.deferMissingProbes = deferProbes
	w.mu.Unlock()
}

// Start 先全量对账再启动事件循环、探测 worker 与定期对账。
// 「未停止检查、runCtx 派生与 wg 计量」在 mu 锁内原子完成：初始对账失败时撤销
// 计量并同步清理，Stop 与初始对账竞速时也不会漏掉或多算这 3 个协程。
func (w *Watcher) Start(ctx context.Context) error {
	w.mu.Lock()
	if w.stopped || w.runCancel != nil {
		w.mu.Unlock()
		return errWatcherNotRunnable
	}
	runCtx, cancel := context.WithCancel(ctx)
	w.runCancel = cancel
	w.wg.Add(4)
	w.mu.Unlock()

	// 启动初始对账不排入缺失目录探测，避免与 ReconcileAvailabilityOnce 竞态触发离线移动跟随。
	if err := w.syncSources(runCtx, false); err != nil {
		w.mu.Lock()
		w.runCancel = nil
		w.mu.Unlock()
		cancel()
		w.wg.Add(-4)
		return err
	}

	w.mu.Lock()
	stopped := w.stopped
	if stopped {
		w.runCancel = nil
	}
	w.mu.Unlock()
	if stopped {
		// 初始对账期间 Stop 已到达：协程尚未启动，撤销计量并同步清理。
		cancel()
		w.wg.Add(-4)
		return errWatcherNotRunnable
	}

	go w.runEvents(runCtx)
	go w.runProbes(runCtx)
	go w.runReconcile(runCtx)
	go w.runMoveChecks(runCtx)
	return nil
}

// SyncSources 以库内已登记的 file source 为权威真相全量对账监听集合：
// 从 DB 读出全部文件入口位置，算出目标目录集，与当前监听列表求差，只对差集增删。
// 幂等，可重复调用。
func (w *Watcher) SyncSources(ctx context.Context) error {
	return w.syncSources(ctx, true)
}

func (w *Watcher) syncSources(ctx context.Context, scheduleMissingProbes bool) error {
	locations, err := w.gate.ListFileSourceLocations(ctx)
	if err != nil {
		return err
	}

	wanted := make(map[string]int, len(locations))
	wantedLocs := make(map[string][]string, len(locations))
	for _, location := range locations {
		dir := filepath.Dir(location)
		wanted[dir]++
		wantedLocs[dir] = append(wantedLocs[dir], location)
	}

	var missingDirLocations []string
	w.mu.Lock()
	w.dirLocations = wantedLocs

	// 以 fsnotify 的实际监听列表为准，而不是以 dirRefs 为准：fsnotify 在路径收到
	// Remove/Rename 时会丢弃该路径的 watch，只看自己的记账会永远以为还在监听。
	watching := make(map[string]bool, len(w.dirRefs))
	for _, dir := range w.fs.WatchList() {
		watching[dir] = true
	}

	for dir, refs := range wanted {
		if watching[dir] {
			w.dirRefs[dir] = refs
			continue
		}
		cost := dirWatchCost(dir)
		if !w.canAfford(cost) {
			w.markDegraded()
			continue
		}
		if err := w.fs.Add(dir); err != nil {
			w.logAddFailure(dir, err)
			if errors.Is(err, os.ErrNotExist) {
				missingDirLocations = append(missingDirLocations, wantedLocs[dir]...)
			}
			continue
		}
		w.dirRefs[dir] = refs
		w.dirPaths[dir] = cost
	}

	for dir := range w.dirRefs {
		if wanted[dir] > 0 {
			continue
		}
		delete(w.dirRefs, dir)
		delete(w.dirPaths, dir)
		if !watching[dir] {
			continue
		}
		if err := w.fs.Remove(dir); err != nil {
			log.Printf("interweave: remove file watch %s failed: %v", dir, err)
		}
	}
	started := w.runCancel != nil
	deferMissing := w.deferMissingProbes
	w.mu.Unlock()

	if scheduleMissingProbes && started && !deferMissing {
		for _, loc := range missingDirLocations {
			w.scheduleProbe(loc)
		}
	}
	return nil
}

// Stop 由 main.go 的 app.OnShutdown 与 defer 双保险调用，可重复调用；
// 从未 Start 的 Watcher 上调用同样安全：没有可取消的 runCancel 就只关闭完成信号。
func (w *Watcher) Stop() {
	w.stopOnce.Do(func() {
		w.mu.Lock()
		w.stopped = true
		cancel := w.runCancel
		w.runCancel = nil
		w.mu.Unlock()
		if cancel != nil {
			cancel()
		}
		close(w.done)

		w.pendMu.Lock()
		pending := w.pending
		w.pending = nil
		w.suspects = nil
		moveRetries := w.moveRetries
		w.moveRetries = nil
		w.pendMu.Unlock()
		for _, timer := range pending {
			timer.Stop()
		}
		for _, state := range moveRetries {
			if state.timer != nil {
				state.timer.Stop()
			}
		}

		w.wg.Wait()
		if err := w.fs.Close(); err != nil {
			log.Printf("interweave: close file watch failed: %v", err)
		}
	})
}

// 编译期钉住 core 侧接缝的形状：*Watcher 直接满足 core.SourceIndexSync。
var _ core.SourceIndexSync = (*Watcher)(nil)

// RequestSync 非阻塞地请求一次全量对账：缓冲未满时投递，已满（尚有未消费的请求）
// 直接丢弃，多次请求因此合并为一次。供 core 写路径经 SourceIndexSync 直接调用，入口
// 增删改绝不等待目录扫描；对账由 runReconcile 在自己的协程上执行。未启动时请求
// 留在缓冲里待 Start 后消费，已停止后是没有消费者的无害投递。
func (w *Watcher) RequestSync() {
	select {
	case w.syncCh <- struct{}{}:
	default:
	}
}

// canAfford 按 fd 预算判断能否承担一个新目录的监听。
// macOS 上 fsnotify 没有 FSEvents 后端，走 kqueue：Add(dir) 会给该目录当前每个文件各开一个
// fd，成本是 1 + 条目数而不是 1，从大目录添加文件会打爆预算，因此预算与降级是必需项。
func (w *Watcher) canAfford(cost int) bool {
	if len(w.dirRefs) >= maxWatchedDirs {
		return false
	}
	total := 0
	for _, watched := range w.dirPaths {
		total += watched
	}
	return total+cost <= maxWatchedPaths
}

// dirWatchCost 估算一个目录的监听成本；读目录失败按最小成本计，
// 避免一次探测失败就放弃监听（目录可能正在被创建）。
func dirWatchCost(dir string) int {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return 1
	}
	return 1 + len(entries)
}

// markDegraded 记录降级并只告警一次：降级时功能表现为部分目录不再自动同步、
// 可用性靠手动刷新与媒体 404 兜底，不静默失败也不影响启动。
func (w *Watcher) markDegraded() {
	w.degraded = true
	w.warnOnce.Do(func() {
		log.Printf("interweave: file watch degraded; over-budget directories rely on manual refresh and media fallback")
	})
}

// logAddFailure 把单个目录的监听失败按降级处理：macOS TCC 拒绝、fd 耗尽或目录已消失
// 都是环境问题，绝不能让应用起不来，也不影响已建立的监听。
func (w *Watcher) logAddFailure(dir string, err error) {
	if isWatchResourceExhausted(err) {
		w.markDegraded()
		return
	}
	w.warnOnce.Do(func() {
		log.Printf("interweave: file watch degraded, directory %s is not watched: %v", dir, err)
	})
}

func isWatchResourceExhausted(err error) bool {
	var errno syscall.Errno
	if !errors.As(err, &errno) {
		return false
	}
	return errno == syscall.EMFILE || errno == syscall.ENOSPC
}

func (w *Watcher) runEvents(ctx context.Context) {
	defer w.wg.Done()
	for {
		select {
		case <-ctx.Done():
			return
		case <-w.done:
			return
		case event, ok := <-w.fs.EventChan():
			if !ok {
				return
			}
			w.handleEvent(event)
		case err, ok := <-w.fs.ErrorChan():
			if !ok {
				return
			}
			w.handleError(err)
		}
	}
}

// handleEvent 把内核事件收敛成「这些路径需要重探」。
//
// 只关心 Create/Write/Remove/Rename：Chmod 来自 NOTE_ATTRIB 或真实 chmod/utimes，
// 与可用性无关，跨平台一致地忽略它。
func (w *Watcher) handleEvent(event fsnotify.Event) {
	if !event.Has(fsnotify.Create) && !event.Has(fsnotify.Write) &&
		!event.Has(fsnotify.Remove) && !event.Has(fsnotify.Rename) {
		return
	}
	// 被监听目录自身消失或改名时，对其下已追踪的全部来源排入探测（走静默跟随或转失效）并触发监听重建。
	if locs, ok := w.watchedDirLocations(event.Name); ok {
		if event.Has(fsnotify.Remove) || event.Has(fsnotify.Rename) {
			for _, loc := range locs {
				w.scheduleProbe(loc)
			}
			w.RequestSync()
		}
		return
	}
	if event.Has(fsnotify.Create) {
		w.recordRecentCreate(event.Name)
	}
	w.scheduleProbe(event.Name)
}

func (w *Watcher) watchedDirLocations(path string) ([]string, bool) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.dirRefs[path] <= 0 {
		return nil, false
	}
	locs := append([]string(nil), w.dirLocations[path]...)
	return locs, true
}

func (w *Watcher) handleError(err error) {
	if isWatchResourceExhausted(err) {
		w.markDegraded()
		return
	}
	// 目录已消失与内核队列溢出都由定期对账兜住，这里不重复告警。
	w.warnOnce.Do(func() {
		log.Printf("interweave: file watch error: %v", err)
	})
}

// scheduleProbe 是 per-path trailing debounce：已有定时器就重新计时，
// 只有静默一个窗口后才把路径交给探测批次，一次复制产生的 Create 加若干 Write
// 因此收敛成一次探测。
func (w *Watcher) scheduleProbe(path string) {
	w.pendMu.Lock()
	defer w.pendMu.Unlock()
	if w.pending == nil {
		return
	}
	if timer, ok := w.pending[path]; ok {
		timer.Reset(probeDebounce)
		return
	}
	w.pending[path] = time.AfterFunc(probeDebounce, func() { w.enqueueProbe(path) })
}

func (w *Watcher) enqueueProbe(path string) {
	w.pendMu.Lock()
	timer, ok := w.pending[path]
	if !ok {
		w.pendMu.Unlock()
		return
	}
	// 定时器一触发就从表里删除，churn 目录不会把 pending 撑大。
	delete(w.pending, path)
	stopped := w.pending == nil
	w.pendMu.Unlock()
	timer.Stop()

	if stopped {
		return
	}
	select {
	case w.probeQ <- path:
	case <-w.done:
	}
}

// runProbes 合并同一时刻到期的路径后按批处理：风暴期的事务数由 debounce 窗口决定，
// 而不是由事件数决定。
func (w *Watcher) runProbes(ctx context.Context) {
	defer w.wg.Done()
	for {
		path, ok := w.nextProbe()
		if !ok {
			return
		}
		batch, closed := w.drainBatch(path)
		w.applyBatch(ctx, batch)
		if closed {
			return
		}
	}
}

func (w *Watcher) nextProbe() (string, bool) {
	select {
	case <-w.done:
		return "", false
	case path := <-w.probeQ:
		return path, true
	}
}

func (w *Watcher) drainBatch(first string) ([]string, bool) {
	batch := make([]string, 0, maxProbeBatch)
	batch = append(batch, first)
	for len(batch) < maxProbeBatch {
		select {
		case next, ok := <-w.probeQ:
			if !ok {
				return batch, true
			}
			batch = append(batch, next)
		default:
			return batch, false
		}
	}
	return batch, false
}

// applyBatch 探测一批路径并把「实际发生的翻转」写库后交给发射器。
func (w *Watcher) applyBatch(ctx context.Context, paths []string) {
	refs, err := w.gate.FileSourceIDsByLocations(ctx, paths)
	if err != nil {
		// 解析失败是 DB 读错误，不是关于文件的结论，因此丢弃本批而不是猜可用性。
		// 有意不重新排期：无界重试会在 DB 持续故障时按 debounce 窗口反复打库并刷日志，
		// 把一次瞬时错误放大成热循环。丢批的代价可控——路径仍在监听中，同目录的下一次
		// 文件事件会重新探测它，60s 巡检也会持续校验监听集合；DB 坏到这个程度时，
		// 手动刷新与 media 404 兜底同样写不进去，整应用已经处于降级状态。
		log.Printf("interweave: resolve watched sources failed: %v", err)
		return
	}
	sourceRefsByLocation := make(map[string][]core.SourceLocationRef, len(paths))
	for _, ref := range refs {
		sourceRefsByLocation[ref.Location] = append(sourceRefsByLocation[ref.Location], ref)
	}

	for _, path := range paths {
		locRefs := sourceRefsByLocation[path]
		if len(locRefs) == 0 {
			// 与库内已登记入口无关的目录变动：同一个目录里还有别的文件是正常的。
			continue
		}
		verdict, _ := probeFileServability(path)
		if verdict == core.FileInconclusive {
			// 权限/I/O 错误不是关于文件的结论：不翻转可用性，也不累计失效嫌疑。
			continue
		}
		servable := verdict == core.FileServable
		if servable {
			w.clearSuspect(path)
			for _, ref := range locRefs {
				w.clearMoveRetry(ref.ID)
				w.applyAvailability(ctx, ref.ID, true)
			}
			continue
		}

		// 已经标记为不可用的来源不再重复触发二次探测或移动跟随（例如每 60s 定期对账扫到的永久缺失目录）。
		activeRefs := make([]core.SourceLocationRef, 0, len(locRefs))
		for _, ref := range locRefs {
			if ref.Available {
				activeRefs = append(activeRefs, ref)
			}
		}
		if len(activeRefs) == 0 {
			w.clearSuspect(path)
			continue
		}

		if !w.confirmUnavailable(path) {
			// 第一次失败只标记嫌疑并等下一个窗口复探：单次失败可能是 iCloud 重新物化、
			// 「先删后写」的保存方式或临时文件改名造成的瞬态。
			w.scheduleProbe(path)
			continue
		}
		recentCreates := w.snapshotRecentCreates()
		for _, ref := range activeRefs {
			w.dispatchMoveCheck(ctx, moveCheckTask{
				sourceID:      ref.ID,
				oldPath:       path,
				recentCreates: recentCreates,
			})
		}
	}
}

// confirmUnavailable 实现「两次确认」：只有第二次仍失败才落库。
// 不可用方向需要确认，可用方向不需要——文件确实在那儿。
func (w *Watcher) confirmUnavailable(path string) bool {
	w.pendMu.Lock()
	defer w.pendMu.Unlock()
	if w.suspects == nil {
		return true
	}
	if w.suspects[path] {
		delete(w.suspects, path)
		return true
	}
	w.suspects[path] = true
	return false
}

func (w *Watcher) clearSuspect(path string) {
	w.pendMu.Lock()
	defer w.pendMu.Unlock()
	delete(w.suspects, path)
}

func (w *Watcher) recordRecentCreate(path string) {
	now := time.Now()
	w.pendMu.Lock()
	defer w.pendMu.Unlock()
	if w.recentCreates == nil {
		return
	}
	if w.lastRecentCreateSweep.IsZero() || now.Sub(w.lastRecentCreateSweep) >= recentCreateSweepInterval || len(w.recentCreates) >= maxRecentCreates {
		for k, ts := range w.recentCreates {
			if now.Sub(ts) > recentCreateTTL {
				delete(w.recentCreates, k)
			}
		}
		w.lastRecentCreateSweep = now
	}
	if _, exists := w.recentCreates[path]; !exists && len(w.recentCreates) >= maxRecentCreates {
		// 过期清理后仍满载：批量淘汰最旧的 20%，保证高频创建风暴下均摊 O(1) 且有界。
		target := maxRecentCreates - maxRecentCreates/5
		type createEntry struct {
			k  string
			ts time.Time
		}
		entries := make([]createEntry, 0, len(w.recentCreates))
		for k, ts := range w.recentCreates {
			entries = append(entries, createEntry{k: k, ts: ts})
		}
		slices.SortFunc(entries, func(a, b createEntry) int {
			return a.ts.Compare(b.ts)
		})
		for i := 0; i < len(entries)-target; i++ {
			delete(w.recentCreates, entries[i].k)
		}
	}
	w.recentCreates[path] = now
}

func (w *Watcher) snapshotRecentCreates() []string {
	now := time.Now()
	w.pendMu.Lock()
	defer w.pendMu.Unlock()
	if len(w.recentCreates) == 0 {
		return nil
	}
	out := make([]string, 0, len(w.recentCreates))
	for k, ts := range w.recentCreates {
		if now.Sub(ts) > recentCreateTTL {
			delete(w.recentCreates, k)
			continue
		}
		out = append(out, k)
	}
	return out
}

func (w *Watcher) hasMoveFollower() bool {
	w.moveMu.RLock()
	hasHandler := w.moveFollower != nil
	w.moveMu.RUnlock()
	return hasHandler
}

func (w *Watcher) tryEnqueueMoveCheck(task moveCheckTask) bool {
	task.recentCreates = append([]string(nil), task.recentCreates...)
	select {
	case w.moveQ <- task:
		return true
	default:
		return false
	}
}

func (w *Watcher) enqueueMoveCheck(task moveCheckTask) (enqueued bool, hasHandler bool) {
	if !w.hasMoveFollower() {
		return false, false
	}
	return w.tryEnqueueMoveCheck(task), true
}

func (w *Watcher) runMoveChecks(ctx context.Context) {
	defer w.wg.Done()
	for {
		select {
		case <-ctx.Done():
			return
		case <-w.done:
			return
		case task := <-w.moveQ:
			w.handleMoveCheck(ctx, task)
		}
	}
}

func (w *Watcher) dispatchMoveCheck(ctx context.Context, task moveCheckTask) {
	enqueued, hasHandler := w.enqueueMoveCheck(task)
	if enqueued {
		w.clearMoveRetry(task.sourceID)
		return
	}
	if hasHandler {
		// 移动检测队列已满（例如包含大量手动来源的目录被重命名或批量删除）：
		// 使用有界指数退避重试入队，超过上限后降级置失效，避免 300ms 无限探测风暴。
		w.scheduleMoveRetry(ctx, task)
		return
	}
	w.clearMoveRetry(task.sourceID)
	w.applyAvailability(ctx, task.sourceID, false)
}

func (w *Watcher) clearMoveRetry(sourceID string) {
	w.pendMu.Lock()
	var timer *time.Timer
	if w.moveRetries != nil {
		if state, ok := w.moveRetries[sourceID]; ok {
			timer = state.timer
			delete(w.moveRetries, sourceID)
		}
	}
	w.pendMu.Unlock()
	if timer != nil {
		timer.Stop()
	}
}

func (w *Watcher) scheduleMoveRetry(ctx context.Context, task moveCheckTask) {
	w.pendMu.Lock()
	fallback := w.scheduleMoveRetryLocked(ctx, task)
	w.pendMu.Unlock()
	if fallback {
		defer w.wg.Done()
		w.applyAvailability(ctx, task.sourceID, false)
	}
}

// scheduleMoveRetryLocked 在持有 pendMu 时推进单次有界重试状态机。
// 返回 true 表示已超过重试上限（或已无 MoveFollower）且已对 w.wg.Add(1)，调用方必须在解锁后
// 执行 applyAvailability 并在完成后调用 w.wg.Done()，确保 Stop() 不会在落库期间提前返回。
func (w *Watcher) scheduleMoveRetryLocked(ctx context.Context, task moveCheckTask) (fallbackUnavailable bool) {
	if w.moveRetries == nil {
		return false
	}
	state := w.moveRetries[task.sourceID]
	if state.timer != nil {
		state.timer.Stop()
	}
	if state.attempts >= maxMoveRetries {
		delete(w.moveRetries, task.sourceID)
		w.wg.Add(1)
		return true
	}
	copiedTask := moveCheckTask{
		sourceID:      task.sourceID,
		oldPath:       task.oldPath,
		recentCreates: append([]string(nil), task.recentCreates...),
	}
	delay := moveRetryBaseDelay << state.attempts
	w.moveRetrySeq++
	gen := w.moveRetrySeq
	state.attempts++
	state.gen = gen
	state.timer = time.AfterFunc(delay, func() {
		w.onMoveRetryTimer(ctx, copiedTask, gen)
	})
	w.moveRetries[task.sourceID] = state
	return false
}

// onMoveRetryTimer 先读取 MoveFollower 存在性（避免 pendMu → moveMu 嵌套），再在 pendMu 锁内
// 原子完成代数校验、非阻塞入队与下一次退避排期，消除解锁到派发之间的 TOCTOU 窗口；
// 若入队后 MoveFollower 并发被清空，handleMoveCheck 会再次检查并经 AvailabilityGate 降级置失效；
// 若加锁前读到 nil 且并发刚注入 MoveFollower，解锁降级前再复核一次并改走 dispatchMoveCheck。
func (w *Watcher) onMoveRetryTimer(ctx context.Context, task moveCheckTask, gen uint64) {
	hasHandler := w.hasMoveFollower()
	w.pendMu.Lock()
	if w.moveRetries == nil {
		w.pendMu.Unlock()
		return
	}
	cur, ok := w.moveRetries[task.sourceID]
	if !ok || cur.gen != gen {
		// 该 sourceID 已被恢复、超限清理或被更新一代定时器替代，直接丢弃陈旧回调。
		w.pendMu.Unlock()
		return
	}
	if ctx.Err() != nil {
		delete(w.moveRetries, task.sourceID)
		w.pendMu.Unlock()
		return
	}
	cur.timer = nil
	w.moveRetries[task.sourceID] = cur

	if !hasHandler {
		delete(w.moveRetries, task.sourceID)
		w.wg.Add(1)
		w.pendMu.Unlock()
		defer w.wg.Done()
		if w.hasMoveFollower() {
			w.dispatchMoveCheck(ctx, task)
			return
		}
		w.applyAvailability(ctx, task.sourceID, false)
		return
	}
	if w.tryEnqueueMoveCheck(task) {
		delete(w.moveRetries, task.sourceID)
		w.pendMu.Unlock()
		return
	}
	fallback := w.scheduleMoveRetryLocked(ctx, task)
	w.pendMu.Unlock()
	if fallback {
		defer w.wg.Done()
		w.applyAvailability(ctx, task.sourceID, false)
	}
}

func (w *Watcher) handleMoveCheck(ctx context.Context, task moveCheckTask) {
	w.moveMu.RLock()
	follower := w.moveFollower
	w.moveMu.RUnlock()
	if follower == nil {
		w.applyAvailability(ctx, task.sourceID, false)
		return
	}
	followed, err := follower.FollowMovedFile(ctx, task.sourceID, task.recentCreates)
	if err != nil && ctx.Err() != nil {
		return
	}
	if err != nil || !followed {
		w.applyAvailability(ctx, task.sourceID, false)
	}
}

// applyAvailability 经 gate 落库并发事件；「先落库、后发事件、只在真翻转时发」
// 由 gate 保证，这里不关心是否翻转。
func (w *Watcher) applyAvailability(ctx context.Context, sourceID string, available bool) {
	_, _ = w.gate.Report(ctx, sourceID, available)
}

// runReconcile 定期全量对账，覆盖 fsnotify 静默丢失的 watch：
// 目录被改名、移走或删除后重建会让监听永久消失，只能靠重新对账找回。
// core 写路径的对账请求（RequestSync）也在这里消费：绝不放进 runEvents——
// 事件消费必须保持非阻塞，对账的目录扫描只在这个专属协程上发生。
// 对账进行中到达的新请求留在缓冲里，本次结束后恰好再补一次，请求不丢。
func (w *Watcher) runReconcile(ctx context.Context) {
	defer w.wg.Done()
	ticker := time.NewTicker(reconcileInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-w.done:
			return
		case <-ticker.C:
		case <-w.syncCh:
		}
		// select 在多个就绪 case 间随机选择：关停竞速时可能先拿到 ticker/syncCh，
		// 进入对账前再做一次非阻塞检查，绝不在关停后还打 DB。
		select {
		case <-ctx.Done():
			return
		case <-w.done:
			return
		default:
		}
		if err := w.SyncSources(ctx); err != nil {
			log.Printf("interweave: reconcile file watch failed: %v", err)
		}
	}
}
