package main

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"time"

	libraryService "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service"
	interweaveMCP "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/mcp"
	nativeService "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/service"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/settings"
)

const uiPendingCommandTTL = 5 * time.Second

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

// mcpSettingsAdapter 在保持 ADR-0009 §2 零互导约束的前提下，桥接 settings.Service 与 MCP 设置读写契约。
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

// mcpUIViewBridge 在组合根桥接桌面窗口前端易失视图筛选态与 backend/mcp.UIViewController。
// 使用 windowGeneration + pendingCommandSeq + 5s TTL 防止窗口重建或偶发丢事件导致的永久失步。
type mcpUIViewBridge struct {
	mu                  sync.RWMutex
	state               interweaveMCP.UIViewState
	stateSynced         bool
	windowGeneration    uint64
	nextCommandSeq      uint64
	lastAckedCommandSeq uint64
	pendingCommandSeq   uint64
	pendingDeadline     time.Time

	now           func() time.Time
	hasWindow     func() bool
	hasWebPreview func() bool
	emitCommand   func(libraryService.UIFilterCommandDTO) bool
}

func newMcpUIViewBridge(
	hasWindow func() bool,
	emitCommand func(libraryService.UIFilterCommandDTO) bool,
) *mcpUIViewBridge {
	return &mcpUIViewBridge{
		state: interweaveMCP.UIViewState{
			ActiveView: "other",
			Library: interweaveMCP.UILibraryFilterState{
				Tags:         []string{},
				TagMatchMode: "and",
				ExcludeTags:  []string{},
				Kinds:        []string{},
				Formats:      []string{},
				Origins:      []string{},
				SortBy:       "created_at",
				SortOrder:    "desc",
			},
			Gallery: interweaveMCP.UIGalleryFilterState{
				Tags:         []string{},
				TagMatchMode: "and",
				ExcludeTags:  []string{},
				Formats:      []string{},
				Origins:      []string{},
				SortBy:       "created_at",
				SortOrder:    "desc",
			},
			Settings: interweaveMCP.UISettingsState{
				Open:           false,
				Tab:            "general",
				LibrarySubPage: "root",
			},
			Drawer: interweaveMCP.UIDrawerState{
				Kind: "none",
			},
		},
		now:         time.Now,
		hasWindow:   hasWindow,
		emitCommand: emitCommand,
	}
}

// SetWebPreviewChecker 注入无阻塞的原生 WebPreview 窗口可见性查询函数（仅读内存锁）。
func (b *mcpUIViewBridge) SetWebPreviewChecker(fn func() bool) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.hasWebPreview = fn
}

// OnWindowCreated 在主窗口创建后推进窗口代际号并清空上一代窗口的同步态与命令序。
func (b *mcpUIViewBridge) OnWindowCreated() {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.windowGeneration++
	b.stateSynced = false
	b.nextCommandSeq = 0
	b.lastAckedCommandSeq = 0
	b.pendingCommandSeq = 0
	b.pendingDeadline = time.Time{}
}

// OnWindowDestroyed 在主窗口销毁或解绑后标记前端未就绪并解除未确认命令锁定。
func (b *mcpUIViewBridge) OnWindowDestroyed() {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.stateSynced = false
	b.pendingCommandSeq = 0
	b.pendingDeadline = time.Time{}
}

// UpdateFromFrontend 接收前端上报的视图与筛选态快照。
func (b *mcpUIViewBridge) UpdateFromFrontend(dto libraryService.UIViewStateDTO) {
	b.mu.Lock()
	defer b.mu.Unlock()

	if dto.WindowGeneration != 0 && dto.WindowGeneration < b.windowGeneration {
		return
	}

	if !b.stateSynced {
		b.stateSynced = true
		b.lastAckedCommandSeq = dto.CommandSeq
		if dto.CommandSeq > b.nextCommandSeq {
			b.nextCommandSeq = dto.CommandSeq
		}
		b.pendingCommandSeq = 0
		b.pendingDeadline = time.Time{}
		b.state = dtoToMcpUIViewState(dto)
		return
	}

	if dto.CommandSeq < b.lastAckedCommandSeq {
		// 丢弃乱序迟到的旧序号上报，防止覆盖已确认的新状态。
		return
	}

	if b.pendingCommandSeq > 0 {
		if dto.CommandSeq < b.pendingCommandSeq && b.now().Before(b.pendingDeadline) {
			return
		}
		// 命中确认序号或超过确认 TTL（偶发丢事件）：解除待确认锁定。
		b.pendingCommandSeq = 0
		b.pendingDeadline = time.Time{}
	}

	if dto.CommandSeq > b.lastAckedCommandSeq {
		b.lastAckedCommandSeq = dto.CommandSeq
	}
	b.state = dtoToMcpUIViewState(dto)
}

// GetViewState 返回当前 UI 视图状态快照（不持有桥接锁调用 windowSlot 与 webPreviewManager）。
func (b *mcpUIViewBridge) GetViewState() interweaveMCP.UIViewState {
	winAvail := b.hasWindow != nil && b.hasWindow()
	b.mu.RLock()
	checker := b.hasWebPreview
	st := cloneMcpUIViewState(b.state)
	st.WindowAvailable = winAvail
	st.StateSynced = winAvail && b.stateSynced
	b.mu.RUnlock()

	if st.Drawer.Kind == "web_preview" && checker != nil && !checker() {
		st.Drawer = interweaveMCP.UIDrawerState{Kind: "none"}
	}
	return st
}

// ApplyFilter 向当前已就绪窗口派发筛选应用指令，并在发射成功时乐观更新内存快照。
func (b *mcpUIViewBridge) ApplyFilter(targetView string, criteria interweaveMCP.UIFilterCriteria) bool {
	if b.hasWindow == nil || !b.hasWindow() || b.emitCommand == nil {
		return false
	}

	b.mu.Lock()
	if !b.stateSynced {
		b.mu.Unlock()
		return false
	}
	b.nextCommandSeq++
	seq := b.nextCommandSeq
	gen := b.windowGeneration
	b.mu.Unlock()

	cmd := libraryService.UIFilterCommandDTO{
		WindowGeneration: gen,
		CommandSeq:       seq,
		Action:           "apply",
		TargetView:       targetView,
		Criteria:         toServiceUIFilterCriteriaDTO(criteria),
		Source:           "mcp",
	}
	if !b.emitCommand(cmd) {
		return false
	}

	b.mu.Lock()
	defer b.mu.Unlock()
	if b.windowGeneration == gen && b.stateSynced && seq >= b.nextCommandSeq {
		b.pendingCommandSeq = seq
		b.pendingDeadline = b.now().Add(uiPendingCommandTTL)
		b.state.ActiveView = targetView
		normOrigin, normOrigins := interweaveMCP.NormalizeOriginsPair(criteria.Origin, criteria.Origins)
		switch targetView {
		case "library":
			normKind, normKinds := interweaveMCP.NormalizeKindsPair(criteria.Kind, criteria.Kinds)
			b.state.Library = interweaveMCP.UILibraryFilterState{
				Query:        criteria.Query,
				Tags:         cloneStrings(criteria.Tags),
				TagMatchMode: criteria.TagMatchMode,
				ExcludeTags:  cloneStrings(criteria.ExcludeTags),
				UntaggedOnly: criteria.UntaggedOnly,
				Kind:         normKind,
				Kinds:        normKinds,
				Formats:      cloneStrings(criteria.Formats),
				SourceType:   criteria.SourceType,
				Origin:       normOrigin,
				Origins:      normOrigins,
				Available:    cloneBoolPtr(criteria.Available),
				AIFilter:     cloneMcpAIFilter(criteria.AIFilter),
				UseAIOrder:   criteria.UseAIOrder,
				SortBy:       criteria.SortBy,
				SortOrder:    criteria.SortOrder,
			}
		case "gallery":
			b.state.Gallery = interweaveMCP.UIGalleryFilterState{
				Query:        criteria.Query,
				Tags:         cloneStrings(criteria.Tags),
				TagMatchMode: criteria.TagMatchMode,
				ExcludeTags:  cloneStrings(criteria.ExcludeTags),
				UntaggedOnly: criteria.UntaggedOnly,
				Kind:         criteria.Kind,
				Formats:      cloneStrings(criteria.Formats),
				SourceType:   criteria.SourceType,
				Origin:       normOrigin,
				Origins:      normOrigins,
				AIFilter:     cloneMcpAIFilter(criteria.AIFilter),
				UseAIOrder:   criteria.UseAIOrder,
				SortBy:       criteria.SortBy,
				SortOrder:    criteria.SortOrder,
			}
		}
	}
	return true
}

// ClearFilter 向当前已就绪窗口派发筛选清空指令，并在发射成功时乐观更新内存快照。
func (b *mcpUIViewBridge) ClearFilter(targetView string, resetKind bool) bool {
	if b.hasWindow == nil || !b.hasWindow() || b.emitCommand == nil {
		return false
	}

	b.mu.Lock()
	if !b.stateSynced {
		b.mu.Unlock()
		return false
	}
	b.nextCommandSeq++
	seq := b.nextCommandSeq
	gen := b.windowGeneration
	b.mu.Unlock()

	cmd := libraryService.UIFilterCommandDTO{
		WindowGeneration: gen,
		CommandSeq:       seq,
		Action:           "clear",
		TargetView:       targetView,
		ResetKind:        resetKind,
		Source:           "mcp",
	}
	if !b.emitCommand(cmd) {
		return false
	}

	b.mu.Lock()
	defer b.mu.Unlock()
	if b.windowGeneration == gen && b.stateSynced && seq >= b.nextCommandSeq {
		b.pendingCommandSeq = seq
		b.pendingDeadline = b.now().Add(uiPendingCommandTTL)
		if targetView == "library" || targetView == "all" {
			b.state.Library = interweaveMCP.UILibraryFilterState{
				Query:        "",
				Tags:         []string{},
				TagMatchMode: "and",
				ExcludeTags:  []string{},
				UntaggedOnly: false,
				Kind:         "",
				Kinds:        []string{},
				Formats:      []string{},
				SourceType:   "",
				Origin:       "",
				Origins:      []string{},
				Available:    nil,
				AIFilter:     nil,
				UseAIOrder:   false,
				SortBy:       b.state.Library.SortBy,
				SortOrder:    b.state.Library.SortOrder,
			}
		}
		if targetView == "gallery" || targetView == "all" {
			kind := b.state.Gallery.Kind
			if resetKind {
				kind = ""
			}
			b.state.Gallery = interweaveMCP.UIGalleryFilterState{
				Query:        "",
				Tags:         []string{},
				TagMatchMode: "and",
				ExcludeTags:  []string{},
				UntaggedOnly: false,
				Kind:         kind,
				Formats:      []string{},
				SourceType:   "",
				Origin:       "",
				Origins:      []string{},
				AIFilter:     nil,
				UseAIOrder:   false,
				SortBy:       b.state.Gallery.SortBy,
				SortOrder:    b.state.Gallery.SortOrder,
			}
		}
	}
	return true
}

// Navigate 向当前已就绪窗口派发页面切换或应用设置直达指令，并在发射成功时乐观更新内存快照。
func (b *mcpUIViewBridge) Navigate(view string, settingsTab string, settingsSubPage string) bool {
	if b.hasWindow == nil || !b.hasWindow() || b.emitCommand == nil {
		return false
	}

	b.mu.Lock()
	if !b.stateSynced {
		b.mu.Unlock()
		return false
	}
	b.nextCommandSeq++
	seq := b.nextCommandSeq
	gen := b.windowGeneration
	b.mu.Unlock()

	cmd := libraryService.UIFilterCommandDTO{
		WindowGeneration: gen,
		CommandSeq:       seq,
		Action:           "navigate",
		TargetView:       view,
		SettingsTab:      settingsTab,
		SettingsSubPage:  settingsSubPage,
		Source:           "mcp",
	}
	if !b.emitCommand(cmd) {
		return false
	}

	b.mu.Lock()
	defer b.mu.Unlock()
	if b.windowGeneration == gen && b.stateSynced && seq >= b.nextCommandSeq {
		b.pendingCommandSeq = seq
		b.pendingDeadline = b.now().Add(uiPendingCommandTTL)
		if view == "settings" {
			b.state.Settings = interweaveMCP.UISettingsState{
				Open:           true,
				Tab:            defaultString(settingsTab, "general"),
				LibrarySubPage: defaultString(settingsSubPage, "root"),
			}
		} else {
			b.state.ActiveView = view
			b.state.Settings.Open = false
		}
	}
	return true
}

// OpenDrawer 向当前已就绪窗口派发打开资源预览或详情抽屉指令，并在发射成功时乐观更新内存快照。
func (b *mcpUIViewBridge) OpenDrawer(drawer string, resourceID string, surface string) bool {
	if b.hasWindow == nil || !b.hasWindow() || b.emitCommand == nil {
		return false
	}

	b.mu.Lock()
	if !b.stateSynced {
		b.mu.Unlock()
		return false
	}
	b.nextCommandSeq++
	seq := b.nextCommandSeq
	gen := b.windowGeneration
	b.mu.Unlock()

	cmd := libraryService.UIFilterCommandDTO{
		WindowGeneration: gen,
		CommandSeq:       seq,
		Action:           "open_drawer",
		DrawerKind:       drawer,
		ResourceID:       resourceID,
		Source:           "mcp",
	}
	if !b.emitCommand(cmd) {
		return false
	}

	b.mu.Lock()
	defer b.mu.Unlock()
	if b.windowGeneration == gen && b.stateSynced && seq >= b.nextCommandSeq {
		b.pendingCommandSeq = seq
		b.pendingDeadline = b.now().Add(uiPendingCommandTTL)
		kind := drawer
		if surface == "web_preview" {
			kind = "web_preview"
		}
		b.state.Drawer = interweaveMCP.UIDrawerState{
			Kind:       kind,
			ResourceID: resourceID,
		}
	}
	return true
}

// CloseDrawer 向当前已就绪窗口派发关闭抽屉或设置弹窗指令，并在发射成功时乐观更新内存快照。
func (b *mcpUIViewBridge) CloseDrawer(drawer string) bool {
	if b.hasWindow == nil || !b.hasWindow() || b.emitCommand == nil {
		return false
	}

	b.mu.Lock()
	if !b.stateSynced {
		b.mu.Unlock()
		return false
	}
	b.nextCommandSeq++
	seq := b.nextCommandSeq
	gen := b.windowGeneration
	b.mu.Unlock()

	cmd := libraryService.UIFilterCommandDTO{
		WindowGeneration: gen,
		CommandSeq:       seq,
		Action:           "close_drawer",
		DrawerKind:       drawer,
		Source:           "mcp",
	}
	if !b.emitCommand(cmd) {
		return false
	}

	b.mu.Lock()
	defer b.mu.Unlock()
	if b.windowGeneration == gen && b.stateSynced && seq >= b.nextCommandSeq {
		b.pendingCommandSeq = seq
		b.pendingDeadline = b.now().Add(uiPendingCommandTTL)
		switch drawer {
		case "preview":
			if b.state.Drawer.Kind == "preview" || b.state.Drawer.Kind == "web_preview" {
				b.state.Drawer = interweaveMCP.UIDrawerState{Kind: "none"}
			}
		case "detail":
			if b.state.Drawer.Kind == "detail" {
				b.state.Drawer = interweaveMCP.UIDrawerState{Kind: "none"}
			}
		case "settings":
			b.state.Settings.Open = false
		case "all":
			b.state.Drawer = interweaveMCP.UIDrawerState{Kind: "none"}
			b.state.Settings.Open = false
		}
	}
	return true
}

func toServiceUIFilterCriteriaDTO(c interweaveMCP.UIFilterCriteria) *libraryService.UIFilterCriteriaDTO {
	normKind, normKinds := interweaveMCP.NormalizeKindsPair(c.Kind, c.Kinds)
	normOrigin, normOrigins := interweaveMCP.NormalizeOriginsPair(c.Origin, c.Origins)
	return &libraryService.UIFilterCriteriaDTO{
		Query:        c.Query,
		Tags:         cloneStrings(c.Tags),
		TagMatchMode: c.TagMatchMode,
		ExcludeTags:  cloneStrings(c.ExcludeTags),
		UntaggedOnly: c.UntaggedOnly,
		Kind:         normKind,
		Kinds:        normKinds,
		Formats:      cloneStrings(c.Formats),
		SourceType:   c.SourceType,
		Origin:       normOrigin,
		Origins:      cloneStrings(normOrigins),
		Available:    cloneBoolPtr(c.Available),
		AIFilter:     toServiceUIAIFilterDTO(c.AIFilter),
		UseAIOrder:   c.UseAIOrder,
		SortBy:       c.SortBy,
		SortOrder:    c.SortOrder,
	}
}

func dtoToMcpUIViewState(dto libraryService.UIViewStateDTO) interweaveMCP.UIViewState {
	active := dto.ActiveView
	if active == "" {
		active = "other"
	}
	libKind, libKinds := interweaveMCP.NormalizeKindsPair(dto.Library.Kind, dto.Library.Kinds)
	libOrigin, libOrigins := interweaveMCP.NormalizeOriginsPair(dto.Library.Origin, dto.Library.Origins)
	galOrigin, galOrigins := interweaveMCP.NormalizeOriginsPair(dto.Gallery.Origin, dto.Gallery.Origins)
	return interweaveMCP.UIViewState{
		ActiveView: active,
		Library: interweaveMCP.UILibraryFilterState{
			Query:        dto.Library.Query,
			Tags:         cloneStrings(dto.Library.Tags),
			TagMatchMode: defaultString(dto.Library.TagMatchMode, "and"),
			ExcludeTags:  cloneStrings(dto.Library.ExcludeTags),
			UntaggedOnly: dto.Library.UntaggedOnly,
			Kind:         libKind,
			Kinds:        libKinds,
			Formats:      cloneStrings(dto.Library.Formats),
			SourceType:   dto.Library.SourceType,
			Origin:       libOrigin,
			Origins:      libOrigins,
			Available:    cloneBoolPtr(dto.Library.Available),
			AIFilter:     dtoToMcpAIFilter(dto.Library.AIFilter),
			UseAIOrder:   dto.Library.UseAIOrder && dto.Library.AIFilter != nil && len(dto.Library.AIFilter.ResourceIDs) > 0,
			SortBy:       defaultString(dto.Library.SortBy, "created_at"),
			SortOrder:    defaultString(dto.Library.SortOrder, "desc"),
		},
		Gallery: interweaveMCP.UIGalleryFilterState{
			Query:        dto.Gallery.Query,
			Tags:         cloneStrings(dto.Gallery.Tags),
			TagMatchMode: defaultString(dto.Gallery.TagMatchMode, "and"),
			ExcludeTags:  cloneStrings(dto.Gallery.ExcludeTags),
			UntaggedOnly: dto.Gallery.UntaggedOnly,
			Kind:         dto.Gallery.Kind,
			Formats:      cloneStrings(dto.Gallery.Formats),
			SourceType:   dto.Gallery.SourceType,
			Origin:       galOrigin,
			Origins:      galOrigins,
			AIFilter:     dtoToMcpAIFilter(dto.Gallery.AIFilter),
			UseAIOrder:   dto.Gallery.UseAIOrder && dto.Gallery.AIFilter != nil && len(dto.Gallery.AIFilter.ResourceIDs) > 0,
			SortBy:       defaultString(dto.Gallery.SortBy, "created_at"),
			SortOrder:    defaultString(dto.Gallery.SortOrder, "desc"),
		},
		Settings: dtoToMcpUISettingsState(dto.Settings),
		Drawer:   dtoToMcpUIDrawerState(dto.Drawer),
	}
}

func dtoToMcpUISettingsState(dto *libraryService.UISettingsStateDTO) interweaveMCP.UISettingsState {
	if dto == nil {
		return interweaveMCP.UISettingsState{
			Open:           false,
			Tab:            "general",
			LibrarySubPage: "root",
		}
	}
	return interweaveMCP.UISettingsState{
		Open:           dto.Open,
		Tab:            defaultString(dto.Tab, "general"),
		LibrarySubPage: defaultString(dto.LibrarySubPage, "root"),
	}
}

func dtoToMcpUIDrawerState(dto *libraryService.UIDrawerStateDTO) interweaveMCP.UIDrawerState {
	if dto == nil || dto.Kind == "" || dto.Kind == "none" {
		return interweaveMCP.UIDrawerState{Kind: "none"}
	}
	return interweaveMCP.UIDrawerState{
		Kind:       dto.Kind,
		ResourceID: dto.ResourceID,
	}
}

func cloneMcpUIViewState(st interweaveMCP.UIViewState) interweaveMCP.UIViewState {
	out := st
	out.Library.Tags = cloneStrings(st.Library.Tags)
	out.Library.ExcludeTags = cloneStrings(st.Library.ExcludeTags)
	out.Library.Kinds = cloneStrings(st.Library.Kinds)
	out.Library.Formats = cloneStrings(st.Library.Formats)
	out.Library.Origins = cloneStrings(st.Library.Origins)
	out.Library.Available = cloneBoolPtr(st.Library.Available)
	out.Library.AIFilter = cloneMcpAIFilter(st.Library.AIFilter)
	out.Gallery.Tags = cloneStrings(st.Gallery.Tags)
	out.Gallery.ExcludeTags = cloneStrings(st.Gallery.ExcludeTags)
	out.Gallery.Formats = cloneStrings(st.Gallery.Formats)
	out.Gallery.Origins = cloneStrings(st.Gallery.Origins)
	out.Gallery.AIFilter = cloneMcpAIFilter(st.Gallery.AIFilter)
	return out
}

func toServiceUIAIFilterDTO(f *interweaveMCP.UIAIFilter) *libraryService.UIAIFilterDTO {
	if f == nil || len(f.ResourceIDs) == 0 {
		return nil
	}
	return &libraryService.UIAIFilterDTO{
		ResourceIDs: cloneStrings(f.ResourceIDs),
		Label:       f.Label,
		Description: f.Description,
	}
}

func dtoToMcpAIFilter(dto *libraryService.UIAIFilterDTO) *interweaveMCP.UIAIFilter {
	if dto == nil || len(dto.ResourceIDs) == 0 {
		return nil
	}
	return &interweaveMCP.UIAIFilter{
		ResourceIDs: cloneStrings(dto.ResourceIDs),
		Label:       dto.Label,
		Description: dto.Description,
	}
}

func cloneMcpAIFilter(f *interweaveMCP.UIAIFilter) *interweaveMCP.UIAIFilter {
	if f == nil || len(f.ResourceIDs) == 0 {
		return nil
	}
	return &interweaveMCP.UIAIFilter{
		ResourceIDs: cloneStrings(f.ResourceIDs),
		Label:       f.Label,
		Description: f.Description,
	}
}

func cloneStrings(src []string) []string {
	if len(src) == 0 {
		return []string{}
	}
	out := make([]string, len(src))
	copy(out, src)
	return out
}

func cloneBoolPtr(src *bool) *bool {
	if src == nil {
		return nil
	}
	v := *src
	return &v
}

func defaultString(val, fallback string) string {
	if val == "" {
		return fallback
	}
	return val
}
