package main

import (
	"context"
	"errors"
	"fmt"

	interweaveMCP "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/mcp"
	nativeService "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/service"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/settings"
)

// mcpSettingsBackend 收口 MCP 设置读写所需的最小 settings.Service 能力，便于在组合根单测中隔离磁盘存储。
type mcpSettingsBackend interface {
	CurrentSettings() settings.Settings
	UpdateSettingsStrict(ctx context.Context, patch settings.SettingsPatch) (settings.Snapshot, error)
}

// mcpOSBackend 收口 MCP 受控 OS 动作所需的最小 nativeService.OSService 能力。
type mcpOSBackend interface {
	OpenExternal(ctx context.Context, target string) error
	ShowInFileManager(ctx context.Context, filePath string) error
	SetWallpaperWithFetcher(ctx context.Context, location string, isRemote bool, fetcher nativeService.StreamFetcher) error
	DefaultOpenWith(ctx context.Context, target string) (string, error)
}

// toSettingsMCPStatus 将 backend/mcp 内部运行态转换为前端与事件共用的 settings.MCPStatus 契约。
func toSettingsMCPStatus(st interweaveMCP.Status) settings.MCPStatus {
	return settings.MCPStatus{
		State:       settings.MCPState(st.State),
		ListenAddr:  st.ListenAddr,
		DesiredPort: st.DesiredPort,
		LastError:   st.LastError,
		UpdatedAt:   st.UpdatedAt,
	}
}

// toMCPSettingsSnapshot 将持久化 settings.Settings 投影为 MCP 白名单只读快照（过滤 mcpEnabled/mcpPort）。
func toMCPSettingsSnapshot(cur settings.Settings) interweaveMCP.SettingsSnapshot {
	return interweaveMCP.SettingsSnapshot{
		Locale:                string(cur.Locale),
		Appearance:            string(cur.Appearance),
		Accent:                cur.Accent,
		ReducedMotion:         cur.ReducedMotion,
		MinimizeToTrayOnClose: cur.MinimizeToTrayOnClose,
		Zoom:                  cur.Zoom,
	}
}

// snapshotToMCPSettingsSnapshot 将 settings.UpdateSettingsStrict 返回的全量 Snapshot 投影为 MCP 白名单快照。
func snapshotToMCPSettingsSnapshot(snap settings.Snapshot) interweaveMCP.SettingsSnapshot {
	return interweaveMCP.SettingsSnapshot{
		Locale:                string(snap.Locale),
		Appearance:            string(snap.Appearance),
		Accent:                snap.Accent,
		ReducedMotion:         snap.ReducedMotion,
		MinimizeToTrayOnClose: snap.MinimizeToTrayOnClose,
		Zoom:                  snap.Zoom,
	}
}

// toSettingsPatch 将 MCP 白名单补丁转换为 settings.SettingsPatch，仅透传 6 个非敏感 UI 偏好字段。
func toSettingsPatch(patch interweaveMCP.SettingsPatchInput) settings.SettingsPatch {
	sp := settings.SettingsPatch{
		Accent:                patch.Accent,
		ReducedMotion:         patch.ReducedMotion,
		MinimizeToTrayOnClose: patch.MinimizeToTrayOnClose,
		Zoom:                  patch.Zoom,
	}
	if patch.Locale != nil {
		l := settings.Locale(*patch.Locale)
		sp.Locale = &l
	}
	if patch.Appearance != nil {
		a := settings.Appearance(*patch.Appearance)
		sp.Appearance = &a
	}
	return sp
}

// mcpSettingsAdapter 在保持 ADR-0027 §2 零互导约束的前提下，桥接 settings.Service 与 MCP 设置读写契约。
type mcpSettingsAdapter struct {
	service mcpSettingsBackend
}

func (a mcpSettingsAdapter) Read() interweaveMCP.SettingsSnapshot {
	return toMCPSettingsSnapshot(a.service.CurrentSettings())
}

func (a mcpSettingsAdapter) Update(ctx context.Context, patch interweaveMCP.SettingsPatchInput) (interweaveMCP.SettingsSnapshot, error) {
	snap, err := a.service.UpdateSettingsStrict(ctx, toSettingsPatch(patch))
	if err != nil {
		if errors.Is(err, settings.ErrInvalidSetting) {
			return interweaveMCP.SettingsSnapshot{}, fmt.Errorf("%w: %v", interweaveMCP.ErrInvalidSettingInput, err)
		}
		return interweaveMCP.SettingsSnapshot{}, err
	}
	return snapshotToMCPSettingsSnapshot(snap), nil
}

// mcpOSAdapter 将 nativeService.OSService 适配为 backend/mcp.OSExecutor，
// 注入 SSRF 安全的壁纸下载器并将壁纸约束错误翻译为 mcp.ErrOSActionConstraint。
type mcpOSAdapter struct {
	os      mcpOSBackend
	fetcher nativeService.StreamFetcher
}

func (a mcpOSAdapter) OpenExternal(ctx context.Context, target string) error {
	return a.os.OpenExternal(ctx, target)
}

func (a mcpOSAdapter) ShowInFileManager(ctx context.Context, filePath string) error {
	return a.os.ShowInFileManager(ctx, filePath)
}

func (a mcpOSAdapter) SetWallpaper(ctx context.Context, location string, isRemote bool) error {
	err := a.os.SetWallpaperWithFetcher(ctx, location, isRemote, a.fetcher)
	if err != nil {
		if errors.Is(err, nativeService.ErrWallpaperTooLarge) ||
			errors.Is(err, nativeService.ErrWallpaperInvalidImage) ||
			errors.Is(err, nativeService.ErrWallpaperPixelLimit) {
			return fmt.Errorf("%w: %v", interweaveMCP.ErrOSActionConstraint, err)
		}
	}
	return err
}

func (a mcpOSAdapter) DefaultOpenWith(ctx context.Context, target string) (string, error) {
	return a.os.DefaultOpenWith(ctx, target)
}
