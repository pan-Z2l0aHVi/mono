package syncwatch

import (
	"context"
	"log"
	"os"
	"runtime"
	"sync"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

var (
	// 可在测试中缩短以加速验证，生产代码不改写。
	debounceWindow          = 300 * time.Millisecond
	degradedPollInterval    = 60 * time.Second
	rootMissingPollInterval = 5 * time.Second
	wakeHeartbeatInterval   = 30 * time.Second
	wakeJumpThreshold       = 30 * time.Second
)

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

// Manager 拥有全部同步文件夹的每目录串行协调器、跨平台递归监听器与时钟跳变唤醒检测。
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
				m.startWorker(f.ID, false, false)
			}
		}
	}

	m.wg.Add(2)
	go m.wakeLoop(ctx)
	go m.rootMissingLoop(ctx)
}

// Stop 取消并等待全部目录协调器、底层 OS 监听器与唤醒心跳退出；关停后所有外部通知安全降级为 no-op。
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

// OnFolderAdded 在新增同步目录落库后启动其首扫与实时监听。
func (m *Manager) OnFolderAdded(folderID string) {
	m.startWorker(folderID, true, false)
}

// OnFolderRemoved 在移除同步目录后立即停止并释放其监听与协调器。
func (m *Manager) OnFolderRemoved(folderID string) {
	m.stopWorker(folderID)
}

// OnFolderEnabledChanged 根据最新开关状态启动或停止对应目录的监听与对账。
func (m *Manager) OnFolderEnabledChanged(folderID string, enabled bool) {
	if enabled {
		m.startWorker(folderID, false, false)
	} else {
		m.stopWorker(folderID)
	}
}

// OnExclusionsChanged 在排除规则变更后通知对应目录：
// 若恢复了 deleted_file，立即触发单路径补扫；否则重建监听器以应用新的 dir 剪枝规则。
func (m *Manager) OnExclusionsChanged(folderID string, restoredDeletedRelPath string) {
	m.mu.Lock()
	if m.stopped {
		m.mu.Unlock()
		return
	}
	w := m.workers[folderID]
	m.mu.Unlock()
	if w == nil {
		return
	}
	if restoredDeletedRelPath != "" {
		w.enqueueNonBlocking(folderCmd{kind: cmdReconcileSinglePath, relPath: restoredDeletedRelPath})
		return
	}
	w.enqueueNonBlocking(folderCmd{kind: cmdReloadWatcher})
}

// TriggerReconcile 为指定同步目录非阻塞投递一次全量增量对账（用于清空或移除排除规则后的补扫）。
func (m *Manager) TriggerReconcile(folderID string) {
	m.mu.Lock()
	if m.stopped {
		m.mu.Unlock()
		return
	}
	w := m.workers[folderID]
	m.mu.Unlock()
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
	m.mu.Lock()
	if m.stopped {
		m.mu.Unlock()
		return
	}
	w := m.workers[folderID]
	m.mu.Unlock()
	if w == nil {
		return
	}
	w.triggerDebouncedRecheck()
}

// RetryFolder 重新检测 paused_root_missing 目录并在恢复后重启监听（先停旧 worker 避免竞态，成功后跳过重复首扫）。
func (m *Manager) RetryFolder(ctx context.Context, folderID string) (core.ReconcileResult, error) {
	m.stopWorker(folderID)
	res, err := m.lib.RetrySyncFolder(ctx, folderID)
	if err == nil && res.TrippedState == "" {
		m.startWorker(folderID, false, true)
	}
	return res, err
}

// ConfirmMassDelete 用户确认 paused_mass_delete 快照后放行对账并在成功后恢复监听（先停旧 worker 避免竞态，成功后跳过重复首扫）。
func (m *Manager) ConfirmMassDelete(ctx context.Context, folderID string, generation int64) (core.ReconcileResult, error) {
	m.stopWorker(folderID)
	res, err := m.lib.ConfirmSyncFolderMassDelete(ctx, folderID, generation)
	if err == nil && res.TrippedState == "" {
		m.startWorker(folderID, false, true)
	}
	return res, err
}

func (m *Manager) startWorker(folderID string, isInitial bool, skipInitialReconcile bool) {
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
		isInitial:            isInitial,
		skipInitialReconcile: skipInitialReconcile,
		ctx:                  wCtx,
		cancel:               wCancel,
		cmds:                 make(chan folderCmd, 32),
		recheckCh:            make(chan struct{}, 1),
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

func (m *Manager) stopWorker(folderID string) {
	m.mu.Lock()
	w := m.workers[folderID]
	delete(m.workers, folderID)
	m.mu.Unlock()
	if w != nil {
		w.stop()
	}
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

// rootMissingLoop 定期探测处于 paused_root_missing 的已启用目录；一旦原路径重新出现且为目录，立即自动恢复同步。
func (m *Manager) rootMissingLoop(ctx context.Context) {
	defer m.wg.Done()
	m.recoverAvailableMissingRoots(ctx)

	ticker := time.NewTicker(rootMissingPollInterval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			m.recoverAvailableMissingRoots(ctx)
		}
	}
}

func (m *Manager) recoverAvailableMissingRoots(ctx context.Context) {
	folders, err := m.lib.ListSyncFolders(ctx)
	if err != nil {
		return
	}
	for _, f := range folders {
		if ctx.Err() != nil {
			return
		}
		if !f.Enabled || f.Status != storage.SyncFolderStatusPausedRootMissing {
			continue
		}
		info, statErr := os.Stat(f.RootPath)
		if statErr != nil || !info.IsDir() {
			continue
		}
		_, _ = m.RetryFolder(ctx, f.ID)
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
	done                 chan struct{}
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
			})
			if recErr == nil && (res.TrippedState == storage.SyncFolderStatusPausedRootMissing || res.TrippedState == storage.SyncFolderStatusPausedMassDelete) {
				// 进入熔断态后立即挂起该目录的实时事件消费，等待用户显式恢复。
				return
			}

		case <-degradedC:
			res, recErr := w.lib.ReconcileSyncFolder(w.ctx, w.folderID, core.ReconcileOptions{
				IncludeManualHealth: true,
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
