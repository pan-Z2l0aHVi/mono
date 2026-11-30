package library

import (
	"context"
	"sync"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/syncwatch"
)

const syncRollbackTimeout = 3 * time.Second

// SyncCoordinator 在零 Wails 依赖的 library 层统一编排 core.Library 与 syncwatch.Manager，
// 供 MCP 与外观服务共用，保证「先取消并排空目录监听批次，再落库」的无死锁顺序，
// 并通过生命周期互斥锁串行化 GUI 与 MCP 对同一目录的并发启停/移除/重试操作。
type SyncCoordinator struct {
	core        *core.Library
	manager     *syncwatch.Manager
	lifecycleMu sync.Mutex
}

// NewSyncCoordinator 构造零 Wails 依赖的同步目录编排器；manager 可为 nil（纯单元测试）。
func NewSyncCoordinator(c *core.Library, manager *syncwatch.Manager) *SyncCoordinator {
	return &SyncCoordinator{core: c, manager: manager}
}

// SyncCoordinator 返回当前 Runtime 持有的单例同步编排器。
func (r *Runtime) SyncCoordinator() *SyncCoordinator {
	return r.syncCoordinator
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
		c.manager.OnFolderAdded(view.ID)
	}
	return view, nil
}

func (c *SyncCoordinator) RemoveSyncFolder(ctx context.Context, folderID string, removeUnedited bool) ([]string, error) {
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()

	// 先停用并排空该目录的在途监听批次，再执行 DB 删除与可选未编辑资源清理，防止在途扫描回写。
	if c.manager != nil {
		c.manager.OnFolderRemoved(folderID)
	}
	removedIDs, err := c.core.RemoveSyncFolder(ctx, folderID, removeUnedited)
	if err != nil {
		// 使用独立短超时上下文检查目录是否仍存在且处于启用态，避免调用方 ctx 已取消导致监听永久假死。
		c.restoreWatcherIfEnabled(folderID)
		return nil, err
	}
	return removedIDs, nil
}

func (c *SyncCoordinator) SetSyncFolderEnabled(ctx context.Context, folderID string, enabled bool) (core.SyncFolderView, error) {
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()

	if !enabled && c.manager != nil {
		// 停用前先取消并排空在途批次。
		c.manager.OnFolderEnabledChanged(folderID, false)
	}
	view, err := c.core.SetSyncFolderEnabled(ctx, folderID, enabled)
	if err != nil {
		if !enabled {
			c.restoreWatcherIfEnabled(folderID)
		}
		return core.SyncFolderView{}, err
	}
	if enabled && c.manager != nil {
		c.manager.OnFolderEnabledChanged(folderID, true)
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
		c.manager.OnFolderEnabledChanged(folderID, true)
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
		c.manager.OnExclusionsChanged(folderID, "")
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
		c.manager.OnExclusionsChanged(folderID, "")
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
			c.manager.OnExclusionsChanged(removed.FolderID, removed.Pattern)
		} else {
			c.manager.OnExclusionsChanged(removed.FolderID, "")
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

// RetrySyncFolderReconcile 重新检测 paused_root_missing 目录并在恢复后重启监听，返回对账结果。
func (c *SyncCoordinator) RetrySyncFolderReconcile(ctx context.Context, folderID string) (core.ReconcileResult, error) {
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()

	if c.manager != nil {
		return c.manager.RetryFolder(ctx, folderID)
	}
	return c.core.RetrySyncFolder(ctx, folderID)
}

// RetrySyncFolder 重新检测目录（含 paused_root_missing 熔断恢复与 worker 重启），返回最新目录状态。
func (c *SyncCoordinator) RetrySyncFolder(ctx context.Context, folderID string) (core.SyncFolderView, error) {
	if _, err := c.RetrySyncFolderReconcile(ctx, folderID); err != nil {
		return core.SyncFolderView{}, err
	}
	return c.core.GetSyncFolder(ctx, folderID)
}

func (c *SyncCoordinator) ConfirmSyncFolderMassDelete(
	ctx context.Context,
	folderID string,
	generation int64,
) (core.ReconcileResult, error) {
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()

	if c.manager != nil {
		return c.manager.ConfirmMassDelete(ctx, folderID, generation)
	}
	return c.core.ConfirmSyncFolderMassDelete(ctx, folderID, generation)
}
