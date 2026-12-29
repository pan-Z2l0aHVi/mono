package settings

import (
	"math"
	"runtime"
	"strings"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/i18n"
)

// Appearance 是主题外观的闭集。system 由 web-ui-theme 自己按 prefers-color-scheme 解析，
// Go 侧不存派生值。
type Appearance string

const (
	AppearanceLight  Appearance = "light"
	AppearanceDark   Appearance = "dark"
	AppearanceSystem Appearance = "system"
)

// Locale 是用户在设置中选择的界面语言闭集。
type Locale string

const (
	LocaleSystem Locale = "system"
	LocaleZhCN   Locale = "zh-CN"
	LocaleEn     Locale = "en"
)

// ResolvedLocale 是 Go 侧按系统语言解析后的实际生效语种。
type ResolvedLocale string

const (
	ResolvedLocaleZhCN ResolvedLocale = "zh-CN"
	ResolvedLocaleEn   ResolvedLocale = "en"
)

func isLocale(value Locale) bool {
	switch value {
	case LocaleSystem, LocaleZhCN, LocaleEn:
		return true
	}
	return false
}

// ResolveLocale 将设置里的语言偏好解析为 Go 侧生效语种。
func ResolveLocale(pref Locale) i18n.Locale {
	return i18n.Resolve(i18n.Preference(pref))
}

// AccentPreset 是一个可选强调色。Value 是写进 --wui-color-accent 的字面量，也是持久化的值；
// OnAccent 是压在强调色上的前景色（白或黑），由对比度规则在 Go 侧算定，前端只渲染。
type AccentPreset struct {
	Value    string `json:"value"`
	Label    string `json:"label"`
	OnAccent string `json:"onAccent"`
}

type accentPresetDef struct {
	value    string
	labelKey i18n.Key
}

// accentPresets 是强调色白名单。值最终会进 CSS 变量，认不出的字面量一律回落默认色，
// 免得旧版本遗留或手改过的设置文件把任意外部字符串带进内联样式。
var accentPresets = []accentPresetDef{
	{value: "#0088fe", labelKey: i18n.KeySettingsAccentBlue},
	{value: "#a54ca4", labelKey: i18n.KeySettingsAccentPurple},
	{value: "#f54096", labelKey: i18n.KeySettingsAccentPink},
	{value: "#ff4b53", labelKey: i18n.KeySettingsAccentRed},
	{value: "#ff8616", labelKey: i18n.KeySettingsAccentOrange},
	{value: "#ffbe00", labelKey: i18n.KeySettingsAccentYellow},
	{value: "#61bf45", labelKey: i18n.KeySettingsAccentGreen},
	{value: "#8c8c8c", labelKey: i18n.KeySettingsAccentGray},
}

const (
	white = "#ffffff"
	black = "#000000"
	// 低于图标与大号标记的 3:1 对比度时，改用另一侧前景色。
	minAccentForForegroundContrast = 3
)

// defaultAccent 是白名单首项：缺省与非法值都回落到它。
var defaultAccent = accentPresets[0].value

// AccentPresets 返回默认中文标签的强调色白名单副本，保持兼容。
func AccentPresets() []AccentPreset {
	return AccentPresetsForLocale(i18n.ZhCN)
}

// AccentPresetsForLocale 返回按指定语种本地化后的强调色白名单副本。
func AccentPresetsForLocale(locale i18n.Locale) []AccentPreset {
	presets := make([]AccentPreset, len(accentPresets))
	for i, def := range accentPresets {
		presets[i] = AccentPreset{
			Value:    def.value,
			Label:    i18n.T(locale, def.labelKey),
			OnAccent: onAccentFor(def.value),
		}
	}
	return presets
}

// onAccentFor 按 Apple 的 prominent-action 模式取前景色：默认白色，白字对比度低于 3:1 时改黑。
// 未知值按默认预设处理，与白名单校验的口径一致。
func onAccentFor(accent string) string {
	color := defaultAccent
	for _, preset := range accentPresets {
		if preset.value == accent {
			color = preset.value
			break
		}
	}
	if contrastRatio(white, color) >= minAccentForForegroundContrast {
		return white
	}
	return black
}

func relativeLuminance(hex string) float64 {
	channel := func(offset int) float64 {
		raw := float64(parseHexByte(hex[offset:offset+2])) / 255
		if raw <= 0.04045 {
			return raw / 12.92
		}
		return math.Pow((raw+0.055)/1.055, 2.4)
	}
	return 0.2126*channel(1) + 0.7152*channel(3) + 0.0722*channel(5)
}

func contrastRatio(foreground string, background string) float64 {
	a := relativeLuminance(foreground)
	b := relativeLuminance(background)
	return (math.Max(a, b) + 0.05) / (math.Min(a, b) + 0.05)
}

// parseHexByte 只处理白名单里的 #rrggbb 字面量；无法解析时按 0 处理，不会 panic。
func parseHexByte(pair string) int {
	value := 0
	for _, char := range pair {
		value <<= 4
		switch {
		case char >= '0' && char <= '9':
			value |= int(char - '0')
		case char >= 'a' && char <= 'f':
			value |= int(char-'a') + 10
		case char >= 'A' && char <= 'F':
			value |= int(char-'A') + 10
		}
	}
	return value
}

func isAccentPreset(value string) bool {
	for _, preset := range accentPresets {
		if preset.value == value {
			return true
		}
	}
	return false
}

// ZoomPreset 是一个界面缩放档位。Value 是百分比，也是持久化的值；Label 是设置里的刻度文案。
// 切片顺序即菜单「放大 / 缩小」的步进方向与 slider 的刻度顺序。
type ZoomPreset struct {
	Value int    `json:"value"`
	Label string `json:"label"`
}

type zoomPresetDef struct {
	value    int
	labelKey i18n.Key
}

// zoomPresets 是 macOS / Linux 的缩放档位白名单（90% / 100% / 110% / 120%）。
var zoomPresets = []zoomPresetDef{
	{value: 90, labelKey: i18n.KeySettingsZoom90},
	{value: 100, labelKey: i18n.KeySettingsZoom100},
	{value: 110, labelKey: i18n.KeySettingsZoom110},
	{value: 120, labelKey: i18n.KeySettingsZoom120},
}

// windowsZoomPresets 是 Windows 端的缩放档位白名单（移除 90%，仅保留 100% / 110% / 120%）。
//
// 特殊逻辑说明：
//   - Interweave 在 Windows 端启用了 Frameless 窗口以渲染自定义一体化顶栏；
//   - Wails v3.1.0 在 pkg/application/zoom.go 中对 Frameless 窗口刻意将 zoom < 1.0 钳制回 1.0
//     （上游议题 wailsapp/wails#4590，WebView2 原生 PutZoomFactor(< 1.0) 会破坏 Win32 WM_NCHITTEST 边缘缩放热区）；
//   - 若前端改用根元素 CSS zoom 绕行，又会导致 @greypan/web-ui 的 select/tooltip 等浮层坐标二次缩放错位与 100dvh 底部留白。
//   - 因此产品决策在 Windows 端移除 90% 档位，仅提供原生完全支持的 100% / 110% / 120%；macOS 与 Linux 保持 4 档不变。
var windowsZoomPresets = []zoomPresetDef{
	{value: 100, labelKey: i18n.KeySettingsZoom100},
	{value: 110, labelKey: i18n.KeySettingsZoom110},
	{value: 120, labelKey: i18n.KeySettingsZoom120},
}

// defaultZoom 是标准档：缺省、非法值与「默认缩放」命令都落到它。
const defaultZoom = 100

// 界面字体大小与代码字体大小范围及默认值。
const (
	defaultUIFontSize   = 14
	minUIFontSize       = 12
	maxUIFontSize       = 18
	defaultCodeFontSize = 12
	minCodeFontSize     = 10
	maxCodeFontSize     = 20
)

func isValidUIFontSize(value int) bool {
	return value >= minUIFontSize && value <= maxUIFontSize
}

func isValidCodeFontSize(value int) bool {
	return value >= minCodeFontSize && value <= maxCodeFontSize
}

// ZoomBoundsForOS 返回指定平台缩放白名单的最小值、最大值与默认值，
// 供顶部菜单实时判定放大/缩小/默认缩放的禁用态。
func ZoomBoundsForOS(goos string) (minZoom, maxZoom, defZoom int) {
	list := zoomPresetsSliceForOS(goos)
	if len(list) == 0 {
		return defaultZoom, defaultZoom, defaultZoom
	}
	return list[0].value, list[len(list)-1].value, defaultZoom
}

func zoomPresetsSliceForOS(goos string) []zoomPresetDef {
	if goos == "windows" {
		return windowsZoomPresets
	}
	return zoomPresets
}

// ZoomPresets 返回默认中文标签的当前平台缩放档位副本，保持兼容。
func ZoomPresets() []ZoomPreset {
	return zoomPresetsForOS(runtime.GOOS)
}

// ZoomPresetsForLocale 返回按指定语种本地化后的当前平台缩放档位副本。
func ZoomPresetsForLocale(locale i18n.Locale) []ZoomPreset {
	return zoomPresetsForOSAndLocale(runtime.GOOS, locale)
}

func zoomPresetsForOS(goos string) []ZoomPreset {
	return zoomPresetsForOSAndLocale(goos, i18n.ZhCN)
}

func zoomPresetsForOSAndLocale(goos string, locale i18n.Locale) []ZoomPreset {
	src := zoomPresetsSliceForOS(goos)
	presets := make([]ZoomPreset, len(src))
	for i, def := range src {
		presets[i] = ZoomPreset{
			Value: def.value,
			Label: i18n.T(locale, def.labelKey),
		}
	}
	return presets
}

func isZoomPreset(value int) bool {
	return isZoomPresetForOS(value, runtime.GOOS)
}

func isZoomPresetForOS(value int, goos string) bool {
	for _, preset := range zoomPresetsSliceForOS(goos) {
		if preset.value == value {
			return true
		}
	}
	return false
}

// nextZoom 从当前档位走 delta 档。到端点时停在端点；current 不在白名单内时从默认档起算。
func nextZoom(current int, delta int) int {
	return nextZoomForOS(current, delta, runtime.GOOS)
}

func nextZoomForOS(current int, delta int, goos string) int {
	list := zoomPresetsSliceForOS(goos)
	index := zoomPresetIndexForOS(current, list)
	if index < 0 {
		index = zoomPresetIndexForOS(defaultZoom, list)
	}
	index += delta
	if index < 0 {
		index = 0
	}
	if index >= len(list) {
		index = len(list) - 1
	}
	return list[index].value
}

// zoomPresetIndexForOS 返回档位在给定白名单里的下标，不在白名单内时返回 -1。
func zoomPresetIndexForOS(value int, list []zoomPresetDef) int {
	for i, preset := range list {
		if preset.value == value {
			return i
		}
	}
	return -1
}

func isAppearance(value Appearance) bool {
	switch value {
	case AppearanceLight, AppearanceDark, AppearanceSystem:
		return true
	}
	return false
}

// Settings 是应用设置的持久化形态。字段名即设置文件的 key，改名等于换 schema。
type Settings struct {
	Locale        Locale     `json:"locale"`
	Appearance    Appearance `json:"appearance"`
	Accent        string     `json:"accent"`
	ReducedMotion bool       `json:"reducedMotion"`
	// VideoThumbnailRandomFrame 控制视频缩略图是否截取随机帧作为缓存，默认关闭（取片头安全帧）。
	VideoThumbnailRandomFrame bool `json:"videoThumbnailRandomFrame"`
	MinimizeToTrayOnClose     bool `json:"minimizeToTrayOnClose"`
	// AutoLaunch 控制是否在 macOS / Windows 开机登录后自动启动应用，默认关闭。
	AutoLaunch bool `json:"autoLaunch"`
	// AutoCheckUpdates 控制是否在每次启动应用时后台静默检查更新，发现新版本后弹出更新窗口，默认关闭。
	AutoCheckUpdates bool `json:"autoCheckUpdates"`
	// SkippedUpdateVersion 记录用户点击「跳过此版本」后的标准语义版本号（不带 v 前缀，如 "1.2.0"），空串表示未跳过。
	SkippedUpdateVersion string `json:"skippedUpdateVersion,omitempty"`
	// Zoom 是界面缩放的百分比，只能取 zoomPresets 里的值。
	Zoom int `json:"zoom"`
	// UIFontSize 是界面正文字号（px，12–18），默认 14。
	UIFontSize int `json:"uiFontSize"`
	// CodeFontSize 是代码与纯文本预览字号（px，10–20），默认 12。
	CodeFontSize int `json:"codeFontSize"`
	// MCPEnabled 控制是否启用本机内嵌 MCP Streamable HTTP 服务，默认关闭。
	MCPEnabled bool `json:"mcpEnabled"`
	// MCPPort 是本机 MCP 服务监听端口（1024–65535），dev 与 prod 默认端口错开。
	MCPPort int `json:"mcpPort"`
}

// Defaults 返回首次启动（或设置损坏）时的取值。
func Defaults() Settings {
	return Settings{
		Locale:           LocaleSystem,
		Appearance:       AppearanceSystem,
		Accent:           defaultAccent,
		AutoLaunch:       false,
		AutoCheckUpdates: false,
		Zoom:             defaultZoom,
		UIFontSize:       defaultUIFontSize,
		CodeFontSize:     defaultCodeFontSize,
		MCPEnabled:       false,
		MCPPort:          defaultMCPPort,
	}
}

// normalize 把任意来源的取值收敛进白名单，返回被修正的字段说明。
// 逐字段修正是有意的：一个字段被手改成非法值，不该连带清掉其他有效设置。
func (s Settings) normalize() (Settings, i18n.Locale, []string) {
	var warnings []string
	var invalidLocale string
	// 空字符串是旧版设置文件缺少 locale 键时的零值：静默补齐为 system，不报警告。
	if s.Locale == "" {
		s.Locale = LocaleSystem
	} else if !isLocale(s.Locale) {
		invalidLocale = string(s.Locale)
		s.Locale = LocaleSystem
	}
	resolved := ResolveLocale(s.Locale)
	if invalidLocale != "" {
		warnings = append(warnings, i18n.TData(resolved, i18n.KeySettingsWarnLocale, i18n.Data{"Value": invalidLocale, "Fallback": LocaleSystem}))
	}
	if !isAppearance(s.Appearance) {
		warnings = append(warnings, i18n.TData(resolved, i18n.KeySettingsWarnAppearance, i18n.Data{"Value": s.Appearance, "Fallback": AppearanceSystem}))
		s.Appearance = AppearanceSystem
	}
	if !isAccentPreset(s.Accent) {
		warnings = append(warnings, i18n.TData(resolved, i18n.KeySettingsWarnAccent, i18n.Data{"Value": s.Accent}))
		s.Accent = defaultAccent
	}
	// 0 是设置文件里没有 zoom 键时的零值：按缺省档补齐，不当成用户改坏的值报警告。
	if s.Zoom == 0 {
		s.Zoom = defaultZoom
	} else if !isZoomPreset(s.Zoom) {
		warnings = append(warnings, i18n.TData(resolved, i18n.KeySettingsWarnZoom, i18n.Data{"Value": s.Zoom, "Fallback": defaultZoom}))
		s.Zoom = defaultZoom
	}
	if s.UIFontSize == 0 {
		s.UIFontSize = defaultUIFontSize
	} else if !isValidUIFontSize(s.UIFontSize) {
		s.UIFontSize = defaultUIFontSize
	}
	if s.CodeFontSize == 0 {
		s.CodeFontSize = defaultCodeFontSize
	} else if !isValidCodeFontSize(s.CodeFontSize) {
		s.CodeFontSize = defaultCodeFontSize
	}
	// 0 是旧版设置文件缺少 mcpPort 键时的零值：静默补齐为当前构建默认端口，不报警告。
	if s.MCPPort == 0 {
		s.MCPPort = defaultMCPPort
	} else if !IsValidMCPPort(s.MCPPort) {
		warnings = append(warnings, i18n.TData(resolved, i18n.KeySettingsWarnMCPPort, i18n.Data{"Value": s.MCPPort, "Fallback": defaultMCPPort}))
		s.MCPPort = defaultMCPPort
	}
	s.SkippedUpdateVersion = normalizeSkippedUpdateVersion(s.SkippedUpdateVersion)
	return s, resolved, warnings
}

func normalizeSkippedUpdateVersion(raw string) string {
	trimmed := strings.TrimSpace(raw)
	trimmed = strings.TrimPrefix(trimmed, "v")
	trimmed = strings.TrimPrefix(trimmed, "V")
	if trimmed == "" {
		return ""
	}
	parts := strings.Split(trimmed, ".")
	if len(parts) != 3 {
		return ""
	}
	for _, part := range parts {
		if part == "" {
			return ""
		}
		for i := 0; i < len(part); i++ {
			if part[i] < '0' || part[i] > '9' {
				return ""
			}
		}
	}
	return trimmed
}
