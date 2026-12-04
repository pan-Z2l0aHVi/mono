package library

import (
	"context"
	"os"
	"sync"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/syncwatch"
)

const syncRollbackTimeout = 3 * time.Second

// rootMissingPollInterval 可在测试中缩短以加速验证，生产代码不改写。
var rootMissingPollInterval = 5 * time.Second

// SyncCoordinator 在零 Wails 依赖的 library 层统一编排 core.Library 与 syncwatch.Manager，
// 供 MCP、外观服务与后台缺失根目录自动恢复共用，保证「先取消并排空目录监听批次，再落库」的无死锁顺序，
// 并通过生命周期互斥锁串行化 GUI、MCP 与后台轮询对同一目录的并发启停/移除/重试操作。
type SyncCoordinator struct {
	core        *core.Library
	manager     *syncwatch.Manager
	lifecycleMu sync.Mutex

	runMu   sync.Mutex
	started bool
	stopped bool
	cancel  context.CancelFunc
	wg      sync.WaitGroup
}

// NewSyncCoordinator 构造零 Wails 依赖的同步目录编排器；manager 可为 nil（纯单元测试）。
func NewSyncCoordinator(c *core.Library, manager *syncwatch.Manager) *SyncCoordinator {
	return &SyncCoordinator{core: c, manager: manager}
}

// SyncCoordinator 返回当前 Runtime 持有的单例同步编排器。
func (r *Runtime) SyncCoordinator() *SyncCoordinator {
	return r.syncCoordinator
}

// Start 幂等启动底层 syncwatch worker 引擎与缺失根目录自动恢复轮询。
func (c *SyncCoordinator) Start(parentCtx context.Context) {
	c.runMu.Lock()
	if c.started || c.stopped {
		c.runMu.Unlock()
		return
	}
	c.started = true
	if parentCtx == nil {
		parentCtx = context.Background()
	}
	ctx, cancel := context.WithCancel(parentCtx)
	c.cancel = cancel
	c.wg.Add(1)
	c.runMu.Unlock()

	if c.manager != nil {
		c.manager.Start(ctx)
	}
	go c.rootMissingLoop(ctx)
}

// Stop 幂等取消并按序排空：先停止缺失根目录轮询（避免继续竞争 lifecycleMu），再停 syncwatch worker 引擎。
func (c *SyncCoordinator) Stop() {
	c.runMu.Lock()
	if c.stopped {
		c.runMu.Unlock()
		return
	}
	c.stopped = true
	cancel := c.cancel
	c.runMu.Unlock()

	if cancel != nil {
		cancel()
	}
	c.wg.Wait()
	if c.manager != nil {
		c.manager.Stop()
	}
}

// NotifyFileUnavailable 供媒体 404 路由器非阻塞投递快速复核请求。
func (c *SyncCoordinator) NotifyFileUnavailable(folderID string) {
	if c.manager != nil {
		c.manager.NotifyFileUnavailable(folderID)
	}
}

func (c *SyncCoordinator) ListSyncFolders(ctx context.Context) ([]core.SyncFolderView, error) {
	return c.core.ListSyncFolders(ctx)
}

func (c *SyncCoordinator) GetSyncFolder(ctx context.Context, folderID string) (core.SyncFolderView, error) {
	return c.core.GetSyncFolder(ctx, folderID)
}

func (c *SyncCoordinator) PrescanSyncFolder(
	ctx context.Context,
	rawPath string,
	exclusions []storage.SyncExclusionModel,
) (core.SyncPrescanResult, error) {
	return c.core.PrescanSyncFolder(ctx, rawPath, exclusions)
}

func (c *SyncCoordinator) AddSyncFolder(ctx context.Context, input core.AddSyncFolderInput) (core.SyncFolderView, error) {
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()

	view, err := c.core.AddSyncFolder(ctx, input)
	if err != nil {
		return core.SyncFolderView{}, err
	}
	if c.manager != nil {
		c.manager.StartWorker(view.ID, syncwatch.WorkerStartOptions{IsInitial: true})
	}
	return view, nil
}

func (c *SyncCoordinator) RemoveSyncFolder(ctx context.Context, folderID string, removeUnedited bool) ([]string, error) {
	removedIDs, _, err := c.RemoveSyncFolderDetailed(ctx, folderID, removeUnedited)
	return removedIDs, err
}

func (c *SyncCoordinator) RemoveSyncFolderDetailed(ctx context.Context, folderID string, removeUnedited bool) ([]string, []string, error) {
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()

	// 先停用并排空该目录的在途监听批次，再执行 DB 删除与可选未编辑资源清理，防止在途扫描回写。
	if c.manager != nil {
		c.manager.StopWorker(folderID)
	}
	removedIDs, keptIDs, err := c.core.RemoveSyncFolderDetailed(ctx, folderID, removeUnedited)
	if err != nil {
		// 使用独立短超时上下文检查目录是否仍存在且处于启用态，避免调用方 ctx 已取消导致监听永久假死。
		c.restoreWatcherIfEnabled(folderID)
		return nil, nil, err
	}
	return removedIDs, keptIDs, nil
}

func (c *SyncCoordinator) SetSyncFolderEnabled(ctx context.Context, folderID string, enabled bool) (core.SyncFolderView, error) {
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()

	if !enabled && c.manager != nil {
		// 停用前先取消并排空在途批次。
		c.manager.StopWorker(folderID)
	}
	view, err := c.core.SetSyncFolderEnabled(ctx, folderID, enabled)
	if err != nil {
		if !enabled {
			c.restoreWatcherIfEnabled(folderID)
		}
		return core.SyncFolderView{}, err
	}
	if enabled && c.manager != nil {
		c.manager.StartWorker(folderID, syncwatch.WorkerStartOptions{})
	}
	return view, nil
}

func (c *SyncCoordinator) restoreWatcherIfEnabled(folderID string) {
	if c.manager == nil {
		return
	}
	rbCtx, cancel := context.WithTimeout(context.Background(), syncRollbackTimeout)
	defer cancel()
	if cur, gErr := c.core.GetSyncFolder(rbCtx, folderID); gErr == nil && cur.Enabled {
		c.manager.StartWorker(folderID, syncwatch.WorkerStartOptions{})
	}
}

func (c *SyncCoordinator) AddSyncExclusion(
	ctx context.Context,
	folderID string,
	kind storage.SyncExclusionKind,
	rawPattern string,
) (core.SyncFolderView, error) {
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()

	view, err := c.core.AddSyncExclusion(ctx, folderID, kind, rawPattern)
	if err != nil {
		return core.SyncFolderView{}, err
	}
	if c.manager != nil {
		c.manager.ReloadWatcher(folderID)
	}
	return view, nil
}

func (c *SyncCoordinator) AddSyncExclusionPaths(
	ctx context.Context,
	folderID string,
	rawPaths []string,
) (core.AddSyncExclusionPathsResult, error) {
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()

	res, err := c.core.AddSyncExclusionPaths(ctx, folderID, rawPaths)
	if err != nil {
		return core.AddSyncExclusionPathsResult{}, err
	}
	if res.AddedCount > 0 && c.manager != nil {
		c.manager.ReloadWatcher(folderID)
	}
	return res, nil
}

func (c *SyncCoordinator) RemoveSyncExclusion(ctx context.Context, exclusionID string) (core.SyncFolderView, error) {
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()

	removed, err := c.core.RemoveSyncExclusion(ctx, exclusionID)
	if err != nil {
		return core.SyncFolderView{}, err
	}
	if c.manager != nil {
		if removed.Kind == storage.SyncExclusionKindDeletedFile {
			c.manager.ReconcileSinglePath(removed.FolderID, removed.Pattern)
		} else {
			c.manager.ReloadWatcher(removed.FolderID)
			c.manager.TriggerReconcile(removed.FolderID)
		}
	}
	return c.core.GetSyncFolder(ctx, removed.FolderID)
}

func (c *SyncCoordinator) ClearDeletedFileExclusions(ctx context.Context, folderID string) (core.SyncFolderView, error) {
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()

	view, err := c.core.ClearDeletedFileExclusions(ctx, folderID)
	if err != nil {
		return core.SyncFolderView{}, err
	}
	if c.manager != nil {
		c.manager.TriggerReconcile(folderID)
	}
	return view, nil
}

// RetrySyncFolder 重新检测 paused_root_missing 目录并在恢复后重启监听（先停旧 worker 避免竞态，成功后跳过重复首扫）。
func (c *SyncCoordinator) RetrySyncFolder(ctx context.Context, folderID string) (core.ReconcileResult, error) {
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()
	if err := ctx.Err(); err != nil {
		return core.ReconcileResult{}, err
	}

	if c.manager != nil {
		c.manager.StopWorker(folderID)
	}
	res, err := c.core.RetrySyncFolder(ctx, folderID)
	if err == nil && res.TrippedState == "" && c.manager != nil {
		c.manager.StartWorker(folderID, syncwatch.WorkerStartOptions{SkipInitialReconcile: true})
	}
	return res, err
}

// ConfirmSyncFolderMassDelete 确认 paused_mass_delete 快照后放行对账并在成功后恢复监听（先停旧 worker 避免竞态，成功后跳过重复首扫）。
func (c *SyncCoordinator) ConfirmSyncFolderMassDelete(
	ctx context.Context,
	folderID string,
	generation int64,
) (core.ReconcileResult, error) {
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()
	if err := ctx.Err(); err != nil {
		return core.ReconcileResult{}, err
	}

	if c.manager != nil {
		c.manager.StopWorker(folderID)
	}
	res, err := c.core.ConfirmSyncFolderMassDelete(ctx, folderID, generation)
	if err == nil && res.TrippedState == "" && c.manager != nil {
		c.manager.StartWorker(folderID, syncwatch.WorkerStartOptions{SkipInitialReconcile: true})
	}
	return res, err
}

// rootMissingLoop 定期探测处于 paused_root_missing 的已启用目录；一旦原路径重新出现且为目录，经 RetrySyncFolder 串行自动恢复同步。
func (c *SyncCoordinator) rootMissingLoop(ctx context.Context) {
	defer c.wg.Done()
	c.recoverAvailableMissingRoots(ctx)

	ticker := time.NewTicker(rootMissingPollInterval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			c.recoverAvailableMissingRoots(ctx)
		}
	}
}

func (c *SyncCoordinator) recoverAvailableMissingRoots(ctx context.Context) {
	folders, err := c.core.ListSyncFolders(ctx)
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
		_, _ = c.RetrySyncFolder(ctx, f.ID)
	}
}
