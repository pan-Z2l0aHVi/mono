package settings

import (
	"context"
	"errors"
	"fmt"
	"log"
	"strings"
	"sync"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/i18n"
)

// ErrInvalidSetting 表示严格校验写入接口收到不在白名单内的设置值。
var ErrInvalidSetting = errors.New("invalid setting value")

// SettingsChangedEventName 是设置变更的推送事件。载荷是变更后的全量快照：
// 前端 store 只做覆盖，不自行合并，也不持有真值。
const SettingsChangedEventName = "settings:changed"

// SettingsPatch 是 UpdateSettings 的入参：只有非 nil 字段参与合并。
//
// 用指针而不是零值判据，是因为 setReducedMotion(false) 与「没提这个字段」必须区分开——
// 布尔零值与不传值无法用值本身表达。
type SettingsPatch struct {
	Locale                    *Locale     `json:"locale"`
	Appearance                *Appearance `json:"appearance"`
	Accent                    *string     `json:"accent"`
	ReducedMotion             *bool       `json:"reducedMotion"`
	VideoThumbnailRandomFrame *bool       `json:"videoThumbnailRandomFrame"`
	MinimizeToTrayOnClose     *bool       `json:"minimizeToTrayOnClose"`
	AutoLaunch                *bool       `json:"autoLaunch"`
	AutoCheckUpdates          *bool       `json:"autoCheckUpdates"`
	Zoom                      *int        `json:"zoom"`
	UIFontSize                *int        `json:"uiFontSize"`
	CodeFontSize              *int        `json:"codeFontSize"`
	MCPEnabled                *bool       `json:"mcpEnabled"`
	MCPPort                   *int        `json:"mcpPort"`
}

// Snapshot 是发给前端的全量设置视图：用户选项加上渲染所需的派生事实。
// AccentPresets 与 ZoomPresets 一并下发，前端只渲染不校验；新增色板或档位不必改前端。
type Snapshot struct {
	Locale                    Locale         `json:"locale"`
	ResolvedLocale            ResolvedLocale `json:"resolvedLocale"`
	Appearance                Appearance     `json:"appearance"`
	Accent                    string         `json:"accent"`
	ReducedMotion             bool           `json:"reducedMotion"`
	VideoThumbnailRandomFrame bool           `json:"videoThumbnailRandomFrame"`
	MinimizeToTrayOnClose     bool           `json:"minimizeToTrayOnClose"`
	AutoLaunch                bool           `json:"autoLaunch"`
	AutoCheckUpdates          bool           `json:"autoCheckUpdates"`
	// Zoom 是界面缩放百分比，取值来自 ZoomPresets。
	Zoom int `json:"zoom"`
	// UIFontSize 是界面正文字号（px，12–18），默认 14。
	UIFontSize int `json:"uiFontSize"`
	// CodeFontSize 是代码与纯文本预览字号（px，12–18），默认 12。
	CodeFontSize int `json:"codeFontSize"`
	// MCPEnabled 与 MCPPort 是 MCP 服务的持久化配置（运行态由 GetMCPStatus 独立暴露）。
	MCPEnabled bool `json:"mcpEnabled"`
	MCPPort    int  `json:"mcpPort"`
	// Warnings 是启动期累积、尚未送达界面的一次性提示（设置文件损坏、字段被修正等）。
	// 首帧之后产生的警告走 SettingsChanged 事件，不在这里重复。
	Warnings    []string       `json:"warnings"`
	Presets     []AccentPreset `json:"presets"`
	Appearances []Appearance   `json:"appearances"`
	Locales     []Locale       `json:"locales"`
	// ZoomPresets 是缩放的档位白名单，顺序即 slider 刻度顺序。
	ZoomPresets []ZoomPreset `json:"zoomPresets"`
}

// ChangeListener 在设置变更保存成功后收到最新状态。菜单构建器据此决定是否重建：
// 只有影响菜单可见项的设置才值得重建整棵菜单树。
type ChangeListener func(Settings)

// AutoLaunchApplier 将开机自启开关同步到操作系统登录项（macOS SMAppService/LaunchAgent、Windows Run 注册表、Linux XDG autostart）。
// 同步失败时 UpdateSettings 会中止持久化并返回错误，保证磁盘设置与系统状态不漂移。
type AutoLaunchApplier func(enabled bool) error

// Service 是设置的 Wails 外观：读快照、合并写入、成功后推送快照。
// 它是 settings 模块里唯一注册为 Wails Service 的类型。
type Service struct {
	// writeMu 串行化写入路径（计算 patch + 应用 OS 自启副作用 + 落盘），
	// 使 IO 不占用 s.mu，避免主线程只读接口（如 MinimizeToTrayOnCloseEnabled）被阻塞。
	// 锁序严格为单向 DAG：writeMu -> mu；broadcastMu 在两者之外独立获取。
	writeMu        sync.Mutex
	mu             sync.Mutex
	broadcastMu    sync.Mutex
	seq            uint64
	broadcastSeq   uint64
	settings       Settings
	resolvedLocale i18n.Locale
	pending        []string
	store          *Store
	listeners      map[uint]ChangeListener
	nextID         uint
	// emit 是事件出口，晚绑定：main.go 在 window 就绪后接线。
	emit func(Snapshot)
	// mcpStatusProvider 与 mcpRetry 由 main.go 注入，用于在 ADR-0007 allowlist 内
	// 只读查询 MCP 运行态与触发端口冲突重试，不反向导入 backend/mcp。
	mcpStatusProvider MCPStatusProvider
	mcpRetry          MCPRetryFunc
	autoLaunchApplier AutoLaunchApplier
}

// NewService 用已加载的设置组装外观。pending 是启动期累积的一次性警告。
func NewService(store *Store, initial Settings, pending []string) *Service {
	if initial.Locale == "" || !isLocale(initial.Locale) {
		initial.Locale = LocaleSystem
	}
	return &Service{
		settings:       initial,
		resolvedLocale: ResolveLocale(initial.Locale),
		pending:        pending,
		store:          store,
		listeners:      make(map[uint]ChangeListener),
	}
}

// SetEmitter 晚绑定事件出口。必须在任何一次 UpdateSettings 之前调用，
// 否则变更只落库不推送。
//
//wails:ignore
func (s *Service) SetEmitter(emit func(Snapshot)) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.emit = emit
}

// SetMCPStatusProvider 注入 MCP 运行态只读查询闭包，由 main.go 装配。
//
//wails:ignore
func (s *Service) SetMCPStatusProvider(provider MCPStatusProvider) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.mcpStatusProvider = provider
}

// SetMCPRetry 注入 MCP 端口冲突后的显式重试闭包，由 main.go 装配。
//
//wails:ignore
func (s *Service) SetMCPRetry(retry MCPRetryFunc) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.mcpRetry = retry
}

// SetAutoLaunchApplier 注入操作系统级开机自启同步闭包，由 main.go 装配。
//
//wails:ignore
func (s *Service) SetAutoLaunchApplier(applier AutoLaunchApplier) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.autoLaunchApplier = applier
}

// ReconcileAutoLaunch 按当前内存设置同步一次操作系统自启项，供启动对账使用。
// 与 UpdateSettings 共用 writeMu 串行化，避免启动对账 goroutine 与用户切换开关竞态。
//
//wails:ignore
func (s *Service) ReconcileAutoLaunch() error {
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	s.mu.Lock()
	enabled := s.settings.AutoLaunch
	applier := s.autoLaunchApplier
	s.mu.Unlock()
	if applier == nil {
		return nil
	}
	return applier(enabled)
}

// GetMCPStatus 返回本机 MCP 服务的实时运行态快照（不混入持久化 Snapshot）。
func (s *Service) GetMCPStatus(ctx context.Context) MCPStatus {
	s.mu.Lock()
	provider := s.mcpStatusProvider
	desiredPort := s.settings.MCPPort
	s.mu.Unlock()
	if provider == nil {
		return DefaultMCPStatus(desiredPort)
	}
	status := provider()
	if status.State == "" {
		status.State = MCPStateStopped
	}
	return status
}

// RetryMCP 在用户释放冲突端口后显式触发一次 MCP 协调重试。
func (s *Service) RetryMCP(ctx context.Context) {
	s.mu.Lock()
	retry := s.mcpRetry
	s.mu.Unlock()
	if retry != nil {
		retry()
	}
}

// OnChange 登记变更监听；返回注销函数。监听在保存成功后同步调用，
// 因此调用方不要在监听里再调 UpdateSettings。
//
//wails:ignore
func (s *Service) OnChange(listener ChangeListener) func() {
	s.mu.Lock()
	id := s.nextID
	s.nextID++
	s.listeners[id] = listener
	s.mu.Unlock()
	return func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		delete(s.listeners, id)
	}
}

// GetSettings 返回当前设置快照。启动期累积的一次性警告在这个出口送达一次后清空。
func (s *Service) GetSettings(ctx context.Context) Snapshot {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.snapshotLocked(true)
}

// UpdateSettings 按 patch 合并当前设置，校验后落盘；保存成功才算生效。
// 保存失败时内存状态回滚到保存前的值，并把原因返回给调用方。
func (s *Service) UpdateSettings(ctx context.Context, patch SettingsPatch) (Snapshot, error) {
	// API 层严格校验端口范围：非法值（含 0 与特权端口）直接拒绝，不落盘、不静默回退。
	if patch.MCPPort != nil && !IsValidMCPPort(*patch.MCPPort) {
		s.mu.Lock()
		resolved := s.resolvedLocale
		snapshot := s.snapshotLocked(false)
		s.mu.Unlock()
		return snapshot, i18n.ErrorData(resolved, i18n.KeySettingsErrInvalidMCPPort, i18n.Data{"Port": *patch.MCPPort})
	}
	return s.update(func(current Settings) Settings {
		if patch.Locale != nil {
			current.Locale = *patch.Locale
		}
		if patch.Appearance != nil {
			current.Appearance = *patch.Appearance
		}
		if patch.Accent != nil {
			current.Accent = *patch.Accent
		}
		if patch.ReducedMotion != nil {
			current.ReducedMotion = *patch.ReducedMotion
		}
		if patch.VideoThumbnailRandomFrame != nil {
			current.VideoThumbnailRandomFrame = *patch.VideoThumbnailRandomFrame
		}
		if patch.MinimizeToTrayOnClose != nil {
			current.MinimizeToTrayOnClose = *patch.MinimizeToTrayOnClose
		}
		if patch.AutoLaunch != nil {
			current.AutoLaunch = *patch.AutoLaunch
		}
		if patch.AutoCheckUpdates != nil {
			current.AutoCheckUpdates = *patch.AutoCheckUpdates
		}
		if patch.Zoom != nil {
			current.Zoom = *patch.Zoom
		}
		if patch.UIFontSize != nil {
			current.UIFontSize = *patch.UIFontSize
		}
		if patch.CodeFontSize != nil {
			current.CodeFontSize = *patch.CodeFontSize
		}
		if patch.MCPEnabled != nil {
			current.MCPEnabled = *patch.MCPEnabled
		}
		if patch.MCPPort != nil {
			current.MCPPort = *patch.MCPPort
		}
		return current
	})
}

// ResetSettings 把指定分区恢复为默认值，并复用 UpdateSettings 的校验、OS 自启同步、
// 持久化、失败回滚与保序广播逻辑；支持一次传多个分区，重复分区自动去重。
//
// 分区取值：general（语言、托盘、自启、更新检查、MCP 配置）与 appearance
// （主题、强调色、减少动画、缩略图随机截帧、缩放、界面/代码字号）。
// sections 为空（nil 或空切片）时等价于同时传入 general 与 appearance，恢复全部用户可配置设置；
// 内部的「跳过此版本」记录（SkippedUpdateVersion）不属于这两个分区，重置时保留不变。
// 只要包含未知分区就整体报错，不做部分重置，也不改动内存/磁盘/广播。
func (s *Service) ResetSettings(ctx context.Context, sections []string) (Snapshot, error) {
	selected := make(map[string]struct{}, len(sections))
	if len(sections) == 0 {
		selected["general"] = struct{}{}
		selected["appearance"] = struct{}{}
	}
	for _, raw := range sections {
		section := strings.TrimSpace(raw)
		switch section {
		case "general", "appearance":
			selected[section] = struct{}{}
		default:
			s.mu.Lock()
			resolved := s.resolvedLocale
			snapshot := s.snapshotLocked(false)
			s.mu.Unlock()
			return snapshot, i18n.ErrorData(resolved, i18n.KeySettingsErrInvalidSection, i18n.Data{"Section": raw})
		}
	}
	defaults := Defaults()
	return s.update(func(current Settings) Settings {
		if _, ok := selected["general"]; ok {
			current.Locale = defaults.Locale
			current.MinimizeToTrayOnClose = defaults.MinimizeToTrayOnClose
			current.AutoLaunch = defaults.AutoLaunch
			current.AutoCheckUpdates = defaults.AutoCheckUpdates
			current.MCPEnabled = defaults.MCPEnabled
			current.MCPPort = defaults.MCPPort
		}
		if _, ok := selected["appearance"]; ok {
			current.Appearance = defaults.Appearance
			current.Accent = defaults.Accent
			current.ReducedMotion = defaults.ReducedMotion
			current.VideoThumbnailRandomFrame = defaults.VideoThumbnailRandomFrame
			current.Zoom = defaults.Zoom
			current.UIFontSize = defaults.UIFontSize
			current.CodeFontSize = defaults.CodeFontSize
		}
		return current
	})
}

// update 通过 writeMu 串行化写入：在 s.mu 外执行 OS 自启同步与磁盘落盘，
// 仅在短持 s.mu 时读取基线与提交内存状态，保证并发步进不丢失且不阻塞主线程只读路径。
func (s *Service) update(apply func(Settings) Settings) (Snapshot, error) {
	return s.updateWithBroadcast(apply, true)
}

func (s *Service) updateWithBroadcast(apply func(Settings) Settings, broadcast bool) (Snapshot, error) {
	s.writeMu.Lock()

	s.mu.Lock()
	prev := s.settings
	prevResolved := s.resolvedLocale
	applier := s.autoLaunchApplier
	s.mu.Unlock()

	next := apply(prev)

	normalized, nextResolved, warnings := next.normalize()
	for _, warning := range warnings {
		log.Printf("interweave: settings rejected part of an update: %s", warning)
	}
	autoLaunchChanged := normalized.AutoLaunch != prev.AutoLaunch
	if autoLaunchChanged && applier != nil {
		if err := applier(normalized.AutoLaunch); err != nil {
			// applier 可能已部分修改系统状态，失败时 best-effort 恢复到旧值，避免磁盘设置与系统状态漂移。
			if rbErr := applier(prev.AutoLaunch); rbErr != nil {
				log.Printf("interweave: failed to roll back auto-launch after applier error: %v", rbErr)
			}
			s.mu.Lock()
			resolved := s.resolvedLocale
			snapshot := s.snapshotLocked(false)
			s.mu.Unlock()
			s.writeMu.Unlock()
			return snapshot, i18n.WrapError(resolved, i18n.KeySettingsErrAutoLaunchFailed, err)
		}
	}
	if err := s.store.Save(normalized); err != nil {
		if autoLaunchChanged && applier != nil {
			if rbErr := applier(prev.AutoLaunch); rbErr != nil {
				log.Printf("interweave: failed to roll back auto-launch after save error: %v", rbErr)
			}
		}
		s.mu.Lock()
		resolved := s.resolvedLocale
		snapshot := s.snapshotLocked(false)
		s.mu.Unlock()
		s.writeMu.Unlock()
		return snapshot, i18n.WrapError(resolved, i18n.KeySettingsErrSaveFailed, err)
	}

	s.mu.Lock()
	changed := normalized != prev || nextResolved != prevResolved
	s.settings = normalized
	s.resolvedLocale = nextResolved
	if !changed || !broadcast {
		snapshot := s.snapshotLocked(false)
		s.mu.Unlock()
		s.writeMu.Unlock()
		return snapshot, nil
	}

	s.seq++
	mySeq := s.seq
	snapshot := s.snapshotLocked(false)
	listeners := make([]ChangeListener, 0, len(s.listeners))
	for _, listener := range s.listeners {
		listeners = append(listeners, listener)
	}
	emit := s.emit
	// 监听器与事件出口必须在 s.mu 与 writeMu 锁外调用防自死锁；通过独立 broadcastMu + 单调序号保序广播，
	// 避免 GUI 与 MCP 并发修改设置时旧快照后发覆盖新快照。
	s.mu.Unlock()
	s.writeMu.Unlock()

	s.broadcastMu.Lock()
	if mySeq >= s.broadcastSeq {
		s.broadcastSeq = mySeq
		for _, listener := range listeners {
			listener(normalized)
		}
		if emit != nil {
			emit(snapshot)
		}
	}
	s.broadcastMu.Unlock()
	return snapshot, nil
}

// MinimizeToTrayOnCloseEnabled 供窗口关闭钩子读取，避免它拿到整份设置的写权限。
//
//wails:ignore
func (s *Service) MinimizeToTrayOnCloseEnabled() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.settings.MinimizeToTrayOnClose
}

// CurrentSettings 返回当前持久化设置副本而不消费启动期一次性警告，供后端只读消费者使用。
//
//wails:ignore
func (s *Service) CurrentSettings() Settings {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.settings
}

// ResolvedLocale 返回当前生效语种，供原生菜单、托盘、更新器与后端错误边界读取。
//
//wails:ignore
func (s *Service) ResolvedLocale() i18n.Locale {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.resolvedLocale
}

// SkippedUpdateVersion 返回用户已跳过的目标更新版本号（空串表示未跳过），仅供后端更新器使用。
//
//wails:ignore
func (s *Service) SkippedUpdateVersion() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.settings.SkippedUpdateVersion
}

// SetSkippedUpdateVersion 持久化或清空已跳过的更新版本号，复用 writeMu 串行落盘且不触发面向前端的设置广播。
//
//wails:ignore
func (s *Service) SetSkippedUpdateVersion(version string) error {
	_, err := s.updateWithBroadcast(func(current Settings) Settings {
		current.SkippedUpdateVersion = version
		return current
	}, false)
	return err
}

// ZoomIn 把界面缩放调大一档并落盘；已在最大档时不变。
//
//wails:ignore
func (s *Service) ZoomIn(ctx context.Context) (Snapshot, error) {
	return s.stepZoom(1)
}

// ZoomOut 把界面缩放调小一档并落盘；已在最小档时不变。
//
//wails:ignore
func (s *Service) ZoomOut(ctx context.Context) (Snapshot, error) {
	return s.stepZoom(-1)
}

// ZoomReset 把界面缩放恢复到标准档（100%）。
//
//wails:ignore
func (s *Service) ZoomReset(ctx context.Context) (Snapshot, error) {
	zoom := defaultZoom
	return s.UpdateSettings(ctx, SettingsPatch{Zoom: &zoom})
}

func (s *Service) stepZoom(delta int) (Snapshot, error) {
	return s.update(func(current Settings) Settings {
		current.Zoom = nextZoom(current.Zoom, delta)
		return current
	})
}

func (s *Service) snapshotLocked(consumeWarnings bool) Snapshot {
	warnings := s.pending
	if consumeWarnings {
		s.pending = nil
	}
	if warnings == nil {
		warnings = []string{}
	}
	resolved := s.resolvedLocale
	return Snapshot{
		Locale:                    s.settings.Locale,
		ResolvedLocale:            ResolvedLocale(resolved),
		Appearance:                s.settings.Appearance,
		Accent:                    s.settings.Accent,
		ReducedMotion:             s.settings.ReducedMotion,
		VideoThumbnailRandomFrame: s.settings.VideoThumbnailRandomFrame,
		MinimizeToTrayOnClose:     s.settings.MinimizeToTrayOnClose,
		AutoLaunch:                s.settings.AutoLaunch,
		AutoCheckUpdates:          s.settings.AutoCheckUpdates,
		Zoom:                      s.settings.Zoom,
		UIFontSize:                s.settings.UIFontSize,
		CodeFontSize:              s.settings.CodeFontSize,
		MCPEnabled:                s.settings.MCPEnabled,
		MCPPort:                   s.settings.MCPPort,
		Warnings:                  warnings,
		Presets:                   AccentPresetsForLocale(resolved),
		Appearances:               []Appearance{AppearanceLight, AppearanceDark, AppearanceSystem},
		Locales:                   []Locale{LocaleSystem, LocaleZhCN, LocaleEn},
		ZoomPresets:               ZoomPresetsForLocale(resolved),
	}
}

// UpdateSettingsStrict 对非 nil 字段执行严格白名单校验（不静默回退），校验通过后复用 UpdateSettings 落盘与保序广播。
// 供 MCP settings_update 等需要显式报错而非静默规范化的后端调用方使用。
//
//wails:ignore
func (s *Service) UpdateSettingsStrict(ctx context.Context, patch SettingsPatch) (Snapshot, error) {
	if patch.Locale != nil && !isLocale(*patch.Locale) {
		return Snapshot{}, fmt.Errorf("%w: unsupported locale %q", ErrInvalidSetting, *patch.Locale)
	}
	if patch.Appearance != nil && !isAppearance(*patch.Appearance) {
		return Snapshot{}, fmt.Errorf("%w: unsupported appearance %q", ErrInvalidSetting, *patch.Appearance)
	}
	if patch.Accent != nil && !isAccentPreset(*patch.Accent) {
		return Snapshot{}, fmt.Errorf("%w: unsupported accent %q", ErrInvalidSetting, *patch.Accent)
	}
	if patch.Zoom != nil && !isZoomPreset(*patch.Zoom) {
		return Snapshot{}, fmt.Errorf("%w: unsupported zoom %d", ErrInvalidSetting, *patch.Zoom)
	}
	if patch.UIFontSize != nil && !isValidUIFontSize(*patch.UIFontSize) {
		return Snapshot{}, fmt.Errorf("%w: unsupported uiFontSize %d", ErrInvalidSetting, *patch.UIFontSize)
	}
	if patch.CodeFontSize != nil && !isValidCodeFontSize(*patch.CodeFontSize) {
		return Snapshot{}, fmt.Errorf("%w: unsupported codeFontSize %d", ErrInvalidSetting, *patch.CodeFontSize)
	}
	if patch.MCPPort != nil && !IsValidMCPPort(*patch.MCPPort) {
		return Snapshot{}, fmt.Errorf("%w: invalid mcpPort %d", ErrInvalidSetting, *patch.MCPPort)
	}
	return s.UpdateSettings(ctx, patch)
}
