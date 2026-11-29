package main

import (
	_ "embed"
	"runtime"
	"sync"

	"github.com/wailsapp/wails/v3/pkg/application"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/i18n"
)

// 图标按平台语义分别嵌入：
//   - macOS 用 template 图（黑+透明），由系统按浅/深色菜单栏自动反色；Wails 只能收一份字节，
//     因此把 22/44/66 三档源图按 72/144/216 DPI 合成多表示 TIFF，让 NSImage 按屏幕倍率选图。
//   - Windows 直接复用多档高清圆角彩色应用图标（16/20/24/32/40/48/64/128/256px，带极细描边，
//     浅/深色任务栏均清晰可读），且仅调用 SetIcon 绕开 Wails v3.1.0 SetIcon/SetDarkModeIcon 对称覆写缺陷。
//   - Linux 用 PNG（Wails 的 Linux 托盘只解码 PNG）。
//
//go:embed build/tray/macos/trayTemplate.tiff
var trayTemplateIcon []byte

// Wails v3.1.0 的 Linux 托盘只走 PNG 解码（systemtray_linux.go: iconToPX → pngToImage），
// ICO 在那里会解码失败并导致图标缺失，因此 Linux 复用现有 PNG 应用图标。
//
//go:embed build/appicon.png
var trayIconForLinux []byte

//go:embed build/windows/icon.ico
var trayIconForWindows []byte

// presentMainWindow 将主窗口从最小化或隐藏状态恢复并置前聚焦。
// macOS 的 Show 只做 makeKeyAndOrderFront，最小化的窗口要先显式恢复。
func presentMainWindow(window *application.WebviewWindow) {
	if window == nil {
		return
	}
	window.UnMinimise()
	window.Show()
	window.Focus()
}

// trayIconsFor 按平台返回 Wails 托盘需要的图标字节，便于纯单测校验映射语义。
func trayIconsFor(goos string) (icon, template []byte) {
	if goos == "darwin" {
		return nil, trayTemplateIcon
	}
	if goos == "linux" {
		return trayIconForLinux, nil
	}
	return trayIconForWindows, nil
}

func applyTrayIcons(tray *application.SystemTray, goos string) {
	icon, template := trayIconsFor(goos)
	if len(template) > 0 {
		tray.SetTemplateIcon(template)
		return
	}
	if len(icon) > 0 {
		tray.SetIcon(icon)
	}
}

// trayMenuItems 持有托盘菜单及其可原地更新勾选态的菜单项，避免状态变化时重建整棵菜单导致闪烁。
type trayMenuItems struct {
	menu          *application.Menu
	lightModeItem *application.MenuItem
	mcpItem       *application.MenuItem
}

// buildTrayMenu 构建系统托盘菜单：主界面、轻量模式勾选、启用 MCP 服务勾选与退出。
func buildTrayMenu(
	locale i18n.Locale,
	lightMode bool,
	mcpEnabled bool,
	onShow func(),
	onToggleLight func(),
	onToggleMCP func(),
	onQuit func(),
) trayMenuItems {
	trayMenu := application.NewMenu()
	trayMenu.Add(i18n.T(locale, i18n.KeyTrayMainWindow)).OnClick(func(*application.Context) {
		if onShow != nil {
			onShow()
		}
	})
	trayMenu.AddSeparator()
	lightModeItem := trayMenu.AddCheckbox(i18n.T(locale, i18n.KeyTrayLightMode), lightMode).OnClick(func(*application.Context) {
		if onToggleLight != nil {
			onToggleLight()
		}
	})
	mcpItem := trayMenu.AddCheckbox(i18n.T(locale, i18n.KeyTrayEnableMCP), mcpEnabled).OnClick(func(*application.Context) {
		if onToggleMCP != nil {
			onToggleMCP()
		}
	})
	trayMenu.AddSeparator()
	trayMenu.Add(i18n.T(locale, i18n.KeyTrayQuit)).OnClick(func(*application.Context) {
		if onQuit != nil {
			onQuit()
		}
	})
	return trayMenuItems{
		menu:          trayMenu,
		lightModeItem: lightModeItem,
		mcpItem:       mcpItem,
	}
}

// trayHandle 抽象系统托盘的销毁、语言热更新与 MCP 勾选同步能力，便于在单测中验证开关切换与重建时序。
type trayHandle interface {
	Destroy()
	RefreshLocale(locale i18n.Locale)
	SyncMCPChecked(enabled bool)
}

// managedSystemTray 在托盘销毁时一并注销轻量模式监听，并支持在语言切换或 MCP 状态变更时原地同步菜单。
type managedSystemTray struct {
	tray           *application.SystemTray
	dispose        func()
	refreshLocale  func(locale i18n.Locale)
	syncMCPChecked func(enabled bool)
}

func (t *managedSystemTray) Destroy() {
	if t.dispose != nil {
		dispose := t.dispose
		t.dispose = nil
		dispose()
	}
	t.tray.Destroy()
}

func (t *managedSystemTray) RefreshLocale(locale i18n.Locale) {
	if t.refreshLocale != nil {
		t.refreshLocale(locale)
	}
}

func (t *managedSystemTray) SyncMCPChecked(enabled bool) {
	if t.syncMCPChecked != nil {
		t.syncMCPChecked(enabled)
	}
}

// systemTrayController 保证系统托盘的展示状态与「关闭时最小化到托盘」设置严格同步：
// 每次 Sync 在锁内读取当前已提交的开关真值（避免并发保存时旧快照覆盖新状态）：
// 开启且尚未创建时按需创建，关闭且已存在时立即移除，重复同步保持幂等。
type systemTrayController struct {
	mu      sync.Mutex
	enabled func() bool
	create  func() trayHandle
	destroy func(trayHandle)
	current trayHandle
}

func newSystemTrayController(enabled func() bool, create func() trayHandle, destroy func(trayHandle)) *systemTrayController {
	return &systemTrayController{
		enabled: enabled,
		create:  create,
		destroy: destroy,
	}
}

func (c *systemTrayController) Sync() {
	c.mu.Lock()
	defer c.mu.Unlock()

	if c.enabled != nil && c.enabled() {
		if c.current != nil || c.create == nil {
			return
		}
		c.current = c.create()
		return
	}

	if c.current == nil {
		return
	}
	handle := c.current
	c.current = nil
	if c.destroy != nil {
		c.destroy(handle)
	} else {
		handle.Destroy()
	}
}

func (c *systemTrayController) RefreshLocale(locale i18n.Locale) {
	c.mu.Lock()
	handle := c.current
	c.mu.Unlock()
	if handle != nil {
		handle.RefreshLocale(locale)
	}
}

func (c *systemTrayController) SyncMCPChecked(enabled bool) {
	c.mu.Lock()
	handle := c.current
	c.mu.Unlock()
	if handle != nil {
		handle.SyncMCPChecked(enabled)
	}
}

// setupSystemTray 创建并配置系统托盘图标、菜单与点击交互。
// present 由宿主提供，确保从托盘恢复窗口时也同步 Dock 可见性；quit 负责排空 Dock 后退出。
func setupSystemTray(
	app *application.App,
	windows *mainWindowController,
	localeProvider func() i18n.Locale,
	mcpEnabledProvider func() bool,
	onToggleMCP func(),
	present func(),
	quit func(),
) trayHandle {
	if present == nil {
		present = windows.Present
	}
	if quit == nil {
		quit = app.Quit
	}
	currentLocale := func() i18n.Locale {
		if localeProvider != nil {
			return localeProvider()
		}
		return i18n.ZhCN
	}
	currentMCPEnabled := func() bool {
		if mcpEnabledProvider != nil {
			return mcpEnabledProvider()
		}
		return false
	}
	tray := app.SystemTray.New()
	applyTrayIcons(tray, runtime.GOOS)
	tray.SetTooltip("Interweave")

	var (
		mu            sync.Mutex
		menu          *application.Menu
		lightModeItem *application.MenuItem
		mcpItem       *application.MenuItem
	)
	syncLightModeChecked := func() {
		application.InvokeSync(func() {
			mu.Lock()
			item := lightModeItem
			m := menu
			mu.Unlock()
			if item != nil {
				item.SetChecked(windows.IsLightMode())
			}
			if m != nil {
				m.Update()
			}
		})
	}
	syncMCPChecked := func(enabled bool) {
		application.InvokeSync(func() {
			mu.Lock()
			item := mcpItem
			m := menu
			mu.Unlock()
			if item != nil {
				item.SetChecked(enabled)
			}
			if m != nil {
				m.Update()
			}
		})
	}
	installMenu := func(locale i18n.Locale) {
		items := buildTrayMenu(
			locale,
			windows.IsLightMode(),
			currentMCPEnabled(),
			present,
			func() {
				// Checkbox 会在回调前自动翻转，最终状态仍以 controller 为准。
				windows.ToggleLightMode()
				syncLightModeChecked()
			},
			func() {
				// Checkbox 会在回调前自动翻转，最终状态仍以持久化设置为准。
				if onToggleMCP != nil {
					onToggleMCP()
				}
				syncMCPChecked(currentMCPEnabled())
			},
			quit,
		)
		mu.Lock()
		menu = items.menu
		lightModeItem = items.lightModeItem
		mcpItem = items.mcpItem
		mu.Unlock()
		tray.SetMenu(items.menu)
	}

	installMenu(currentLocale())
	disposeState := windows.addStateListener(func(bool) { syncLightModeChecked() })
	tray.OnClick(present)
	return &managedSystemTray{
		tray: tray,
		dispose: func() {
			if disposeState != nil {
				disposeState()
			}
		},
		refreshLocale: func(locale i18n.Locale) {
			application.InvokeSync(func() {
				installMenu(locale)
			})
		},
		syncMCPChecked: syncMCPChecked,
	}
}
