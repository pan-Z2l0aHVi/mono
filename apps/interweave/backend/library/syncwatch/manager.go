package syncwatch

import (
	"context"
	"log"
	"runtime"
	"sync"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

var (
	// 可在测试中缩短以加速验证，生产代码不改写。
	debounceWindow        = 300 * time.Millisecond
	degradedPollInterval  = 60 * time.Second
	wakeHeartbeatInterval = 30 * time.Second
	wakeJumpThreshold     = 30 * time.Second
)

// WorkerStartOptions 控制单个目录 worker 启动时的首扫策略。
type WorkerStartOptions struct {
	IsInitial            bool
	SkipInitialReconcile bool
}

type folderCmdKind int

const (
	cmdReconcileFull folderCmdKind = iota
	cmdReconcileSinglePath
	cmdReloadWatcher
)

type folderCmd struct {
	kind    folderCmdKind
	relPath string
	opts    core.ReconcileOptions
	done    chan folderCmdResult
}

type folderCmdResult struct {
	res core.ReconcileResult
	err error
}

// Manager 是纯 worker 引擎：拥有全部同步文件夹的每目录串行 worker、跨平台递归监听器与时钟跳变唤醒检测。
// 业务生命周期编排（增删/启停/熔断重试/批量删除确认/缺失根目录自动恢复）统一由上层 SyncCoordinator 拥有。
type Manager struct {
	lib *core.Library

	mu      sync.Mutex
	started bool
	stopped bool
	ctx     context.Context
	cancel  context.CancelFunc
	workers map[string]*folderWorker
	wg      sync.WaitGroup
}

func NewManager(lib *core.Library) *Manager {
	return &Manager{
		lib:     lib,
		workers: make(map[string]*folderWorker),
	}
}

// Start 幂等启动全部已启用同步目录的监听与启动期增量对账，并启动时钟跳变唤醒心跳。
func (m *Manager) Start(parentCtx context.Context) {
	m.mu.Lock()
	if m.started || m.stopped {
		m.mu.Unlock()
		return
	}
	m.started = true
	if parentCtx == nil {
		parentCtx = context.Background()
	}
	m.ctx, m.cancel = context.WithCancel(parentCtx)
	ctx := m.ctx
	m.mu.Unlock()

	folders, err := m.lib.ListSyncFolders(ctx)
	if err != nil {
		log.Printf("interweave: syncwatch list folders failed: %v", err)
	} else {
		for _, f := range folders {
			if f.Enabled {
				m.StartWorker(f.ID, WorkerStartOptions{})
			}
		}
	}

	m.wg.Add(1)
	go m.wakeLoop(ctx)
}

// Stop 取消并等待全部目录 worker、底层 OS 监听器与唤醒心跳退出；关停后所有外部通知安全降级为 no-op。
func (m *Manager) Stop() {
	m.mu.Lock()
	if m.stopped {
		m.mu.Unlock()
		return
	}
	m.stopped = true
	cancel := m.cancel
	workers := make([]*folderWorker, 0, len(m.workers))
	for _, w := range m.workers {
		workers = append(workers, w)
	}
	m.workers = make(map[string]*folderWorker)
	m.mu.Unlock()

	if cancel != nil {
		cancel()
	}
	for _, w := range workers {
		w.stop()
	}
	m.wg.Wait()
}

// StartWorker 幂等启动指定目录的监听 worker；若已存在或管理器未启动/已关停则为 no-op。
func (m *Manager) StartWorker(folderID string, opts WorkerStartOptions) {
	m.mu.Lock()
	if m.stopped || !m.started {
		m.mu.Unlock()
		return
	}
	if _, exists := m.workers[folderID]; exists {
		m.mu.Unlock()
		return
	}
	wCtx, wCancel := context.WithCancel(m.ctx)
	w := &folderWorker{
		lib:                  m.lib,
		folderID:             folderID,
		isInitial:            opts.IsInitial,
		skipInitialReconcile: opts.SkipInitialReconcile,
		ctx:                  wCtx,
		cancel:               wCancel,
		cmds:                 make(chan folderCmd, 32),
		recheckCh:            make(chan struct{}, 1),
		ready:                make(chan struct{}),
		done:                 make(chan struct{}),
	}
	m.workers[folderID] = w
	m.wg.Add(1)
	m.mu.Unlock()

	go func() {
		defer m.wg.Done()
		w.run()
	}()
}

// StopWorker 取消并同步排空指定目录的监听 worker；未运行或已关停时为 no-op。
func (m *Manager) StopWorker(folderID string) {
	m.mu.Lock()
	w := m.workers[folderID]
	delete(m.workers, folderID)
	m.mu.Unlock()
	if w != nil {
		w.stop()
	}
}

// ReloadWatcher 非阻塞请求重建指定目录的底层监听器（应用最新的排除目录剪枝规则）。
func (m *Manager) ReloadWatcher(folderID string) {
	w := m.activeWorker(folderID)
	if w == nil {
		return
	}
	w.enqueueNonBlocking(folderCmd{kind: cmdReloadWatcher})
}

// ReconcileSinglePath 非阻塞投递单路径补扫（如恢复 deleted_file 排除项后的定点同步）。
func (m *Manager) ReconcileSinglePath(folderID, relPath string) {
	w := m.activeWorker(folderID)
	if w == nil {
		return
	}
	w.enqueueNonBlocking(folderCmd{kind: cmdReconcileSinglePath, relPath: relPath})
}

// TriggerReconcile 为指定同步目录非阻塞投递一次全量增量对账（用于清空或移除排除规则后的补扫）。
func (m *Manager) TriggerReconcile(folderID string) {
	w := m.activeWorker(folderID)
	if w == nil {
		return
	}
	w.enqueueNonBlocking(folderCmd{
		kind: cmdReconcileFull,
		opts: core.ReconcileOptions{IncludeManualHealth: true},
	})
}

// NotifyFileUnavailable 供媒体 404 协调器非阻塞投递快速复核请求；关停或熔断态安全忽略。
func (m *Manager) NotifyFileUnavailable(folderID string) {
	w := m.activeWorker(folderID)
	if w == nil {
		return
	}
	w.triggerDebouncedRecheck()
}

func (m *Manager) activeWorker(folderID string) *folderWorker {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.stopped {
		return nil
	}
	return m.workers[folderID]
}

// wakeLoop 通过 30s 心跳对比墙钟与单调时钟跳变（>30s）检测休眠唤醒，零平台原生电源依赖。
func (m *Manager) wakeLoop(ctx context.Context) {
	defer m.wg.Done()
	ticker := time.NewTicker(wakeHeartbeatInterval)
	defer ticker.Stop()

	lastWall := time.Now().Round(0) // 剥离单调读数，保留墙钟
	lastMono := time.Now()

	for {
		select {
		case <-ctx.Done():
			return
		case now := <-ticker.C:
			wallDelta := now.Round(0).Sub(lastWall)
			monoDelta := now.Sub(lastMono)
			lastWall = now.Round(0)
			lastMono = now
			// 休眠期间部分平台单调时钟暂停而墙钟前进，或单次 tick 间隔远超心跳周期。
			if wallDelta-monoDelta > wakeJumpThreshold || wallDelta > wakeHeartbeatInterval+wakeJumpThreshold {
				m.triggerAllActiveReconcile()
			}
		}
	}
}

func (m *Manager) triggerAllActiveReconcile() {
	m.mu.Lock()
	if m.stopped {
		m.mu.Unlock()
		return
	}
	workers := make([]*folderWorker, 0, len(m.workers))
	for _, w := range m.workers {
		workers = append(workers, w)
	}
	m.mu.Unlock()

	for _, w := range workers {
		w.enqueueNonBlocking(folderCmd{
			kind: cmdReconcileFull,
			opts: core.ReconcileOptions{IncludeManualHealth: true},
		})
	}
}

// folderWorker 是单个同步文件夹的串行协调器：所有首扫、实时防抖对账与配置重载均在同一协程顺序执行。
type folderWorker struct {
	lib                  *core.Library
	folderID             string
	isInitial            bool
	skipInitialReconcile bool
	ctx                  context.Context
	cancel               context.CancelFunc
	cmds                 chan folderCmd
	recheckCh            chan struct{}
	readyOnce            sync.Once
	// ready 仅在首扫与监听注册成功、即将进入事件循环时关闭一次；早退或出错分支不会关闭 ready，等待方须同时 select done。
	ready chan struct{}
	done  chan struct{}
}

// markReady 标记 worker 已完成首扫与监听注册并即将进入事件循环；早退路径不调用此方法。
func (w *folderWorker) markReady() {
	w.readyOnce.Do(func() { close(w.ready) })
}

func (w *folderWorker) stop() {
	w.cancel()
	<-w.done
}

func (w *folderWorker) enqueueNonBlocking(cmd folderCmd) {
	select {
	case w.cmds <- cmd:
	default:
	}
}

func (w *folderWorker) triggerDebouncedRecheck() {
	select {
	case w.recheckCh <- struct{}{}:
	default:
	}
}

func (w *folderWorker) run() {
	defer close(w.done)

	folder, err := w.lib.GetSyncFolder(w.ctx, w.folderID)
	if err != nil || !folder.Enabled {
		return
	}
	if folder.Status == storage.SyncFolderStatusPausedRootMissing || folder.Status == storage.SyncFolderStatusPausedMassDelete {
		return
	}

	var tw TreeWatcher
	defer func() {
		if tw != nil {
			_ = tw.Close()
		}
	}()

	buildSkipDirFn := func(exclusions []storage.SyncExclusionModel) func(string) bool {
		snap := append([]storage.SyncExclusionModel(nil), exclusions...)
		return func(rel string) bool {
			return core.MatchDirOrGlobExclusions(snap, rel, true)
		}
	}
	skipDirFn := buildSkipDirFn(folder.Exclusions)

	// 首扫窗口无缝衔接：
	// macOS 先取 FSEventsGetCurrentEventId() 再首扫，首扫后以此 sinceWhen 启动 FSEventStream；
	// Windows / Linux 先注册监听并缓冲事件，首扫后检查是否有积压或溢出。
	if w.skipInitialReconcile {
		tw, err = newTreeWatcher(folder.RootPath, skipDirFn, 0)
		if err != nil {
			_ = w.lib.SetSyncFolderStatus(w.ctx, w.folderID, storage.SyncFolderStatusDegraded, err.Error())
		}
	} else if runtime.GOOS == "darwin" {
		sinceID := currentPlatformEventID()
		res, recErr := w.lib.ReconcileSyncFolder(w.ctx, w.folderID, core.ReconcileOptions{
			IsInitialScan:       w.isInitial,
			IncludeManualHealth: true,
		})
		if recErr != nil || res.TrippedState != "" || w.ctx.Err() != nil {
			return
		}
		tw, err = newTreeWatcher(folder.RootPath, skipDirFn, sinceID)
		if err != nil {
			_ = w.lib.SetSyncFolderStatus(w.ctx, w.folderID, storage.SyncFolderStatusDegraded, err.Error())
		}
	} else {
		tw, err = newTreeWatcher(folder.RootPath, skipDirFn, 0)
		if err != nil {
			_ = w.lib.SetSyncFolderStatus(w.ctx, w.folderID, storage.SyncFolderStatusDegraded, err.Error())
		}
		res, recErr := w.lib.ReconcileSyncFolder(w.ctx, w.folderID, core.ReconcileOptions{
			IsInitialScan:       w.isInitial,
			IncludeManualHealth: true,
		})
		if recErr != nil || res.TrippedState != "" || w.ctx.Err() != nil {
			return
		}
	}

	w.markReady()

	var debounceTimer *time.Timer
	var debounceC <-chan time.Time
	stopDebounce := func() {
		if debounceTimer != nil {
			if !debounceTimer.Stop() {
				select {
				case <-debounceTimer.C:
				default:
				}
			}
			debounceC = nil
		}
	}
	defer stopDebounce()

	armDebounce := func() {
		if debounceTimer == nil {
			debounceTimer = time.NewTimer(debounceWindow)
		} else {
			if !debounceTimer.Stop() {
				select {
				case <-debounceTimer.C:
				default:
				}
			}
			debounceTimer.Reset(debounceWindow)
		}
		debounceC = debounceTimer.C
	}

	degraded := tw == nil
	var degradedTicker *time.Ticker
	var degradedC <-chan time.Time
	startDegradedPolling := func() {
		if degradedTicker == nil {
			degradedTicker = time.NewTicker(degradedPollInterval)
			degradedC = degradedTicker.C
		}
	}
	if degraded {
		startDegradedPolling()
	}
	defer func() {
		if degradedTicker != nil {
			degradedTicker.Stop()
		}
	}()

	var watcherCh <-chan RawEvent
	if tw != nil {
		watcherCh = tw.Events()
	}

	for {
		select {
		case <-w.ctx.Done():
			return

		case ev, ok := <-watcherCh:
			if !ok {
				watcherCh = nil
				continue
			}
			switch ev.Kind {
			case EventRootChanged:
				errMsg := ""
				if ev.Err != nil {
					errMsg = ev.Err.Error()
				}
				_ = w.lib.SetSyncFolderStatus(w.ctx, w.folderID, storage.SyncFolderStatusPausedRootMissing, errMsg)
				return
			case EventDegraded:
				errMsg := ""
				if ev.Err != nil {
					errMsg = ev.Err.Error()
				}
				_ = w.lib.SetSyncFolderStatus(w.ctx, w.folderID, storage.SyncFolderStatusDegraded, errMsg)
				if tw != nil {
					_ = tw.Close()
					tw = nil
					watcherCh = nil
				}
				startDegradedPolling()
			case EventOverflow, EventChange:
				armDebounce()
			}

		case <-w.recheckCh:
			armDebounce()

		case <-debounceC:
			debounceC = nil
			res, recErr := w.lib.ReconcileSyncFolder(w.ctx, w.folderID, core.ReconcileOptions{
				IncludeManualHealth: false,
				FollowManualMoves:   true,
			})
			if recErr == nil && (res.TrippedState == storage.SyncFolderStatusPausedRootMissing || res.TrippedState == storage.SyncFolderStatusPausedMassDelete) {
				// 进入熔断态后立即挂起该目录的实时事件消费，等待用户显式恢复。
				return
			}

		case <-degradedC:
			res, recErr := w.lib.ReconcileSyncFolder(w.ctx, w.folderID, core.ReconcileOptions{
				IncludeManualHealth: true,
				FollowManualMoves:   true,
			})
			if recErr == nil && (res.TrippedState == storage.SyncFolderStatusPausedRootMissing || res.TrippedState == storage.SyncFolderStatusPausedMassDelete) {
				return
			}

		case cmd := <-w.cmds:
			switch cmd.kind {
			case cmdReconcileFull:
				res, recErr := w.lib.ReconcileSyncFolder(w.ctx, w.folderID, cmd.opts)
				if cmd.done != nil {
					cmd.done <- folderCmdResult{res: res, err: recErr}
				}
				if recErr == nil && (res.TrippedState == storage.SyncFolderStatusPausedRootMissing || res.TrippedState == storage.SyncFolderStatusPausedMassDelete) {
					return
				}
			case cmdReconcileSinglePath:
				_, _ = w.lib.ReconcileSinglePath(w.ctx, w.folderID, cmd.relPath)
			case cmdReloadWatcher:
				if tw != nil {
					_ = tw.Close()
					tw = nil
					watcherCh = nil
				}
				fView, fErr := w.lib.GetSyncFolder(w.ctx, w.folderID)
				if fErr != nil || !fView.Enabled {
					return
				}
				newTw, nErr := newTreeWatcher(fView.RootPath, buildSkipDirFn(fView.Exclusions), 0)
				if nErr != nil {
					_ = w.lib.SetSyncFolderStatus(w.ctx, w.folderID, storage.SyncFolderStatusDegraded, nErr.Error())
					startDegradedPolling()
				} else {
					tw = newTw
					watcherCh = tw.Events()
				}
			}
		}
	}
}
