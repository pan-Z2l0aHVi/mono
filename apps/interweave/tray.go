package main

import (
	_ "embed"
	"runtime"

	"github.com/wailsapp/wails/v3/pkg/application"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/i18n"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/internal/shell"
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

// trayInstance 抽象 Wails SystemTray 的菜单挂载与销毁能力，便于在单测中验证适配器生命周期幂等性。
type trayInstance interface {
	SetMenu(menu *application.Menu)
	Destroy()
}

type wailsSystemTray struct {
	tray *application.SystemTray
}

func (t wailsSystemTray) SetMenu(menu *application.Menu) { t.tray.SetMenu(menu) }
func (t wailsSystemTray) Destroy()                       { t.tray.Destroy() }

// wailsTrayAdapter 是系统托盘在 Wails 宿主的纯物化适配器。
// 托盘是否应该存在、何时去重以及反孤儿恢复全部由 internal/shell.DesktopShell 决策；
// 本适配器假定 Sync 在启动主协程（app.Run 前）或 Wails main queue 调用，内部不嵌套 InvokeSync。
type wailsTrayAdapter struct {
	createTray  func(onClick func()) trayInstance
	onToggleMCP func()

	tray          trayInstance
	menu          *application.Menu
	lightModeItem *application.MenuItem
	mcpItem       *application.MenuItem
	locale        string
}

func newWailsTrayAdapter(app *application.App, onToggleMCP func()) *wailsTrayAdapter {
	var create func(onClick func()) trayInstance
	if app != nil {
		create = func(onClick func()) trayInstance {
			tray := app.SystemTray.New()
			applyTrayIcons(tray, runtime.GOOS)
			tray.SetTooltip("Interweave")
			tray.OnClick(onClick)
			return wailsSystemTray{tray: tray}
		}
	}
	return &wailsTrayAdapter{
		createTray:  create,
		onToggleMCP: onToggleMCP,
	}
}

// Sync 按 DesktopShell 下发的权威状态幂等创建、销毁或原地刷新托盘菜单。
// 当托盘已存在且 Locale 未变时不做二次去重，始终执行 SetChecked + menu.Update()，
// 确保 OS 自动翻转的 Checkbox 在操作被拒或持久化失败时能够立即纠回真实态。
func (a *wailsTrayAdapter) Sync(state shell.TrayState, actions shell.TrayActions) {
	if a == nil {
		return
	}
	if !state.Enabled {
		if a.tray != nil {
			a.tray.Destroy()
			a.tray = nil
			a.menu = nil
			a.lightModeItem = nil
			a.mcpItem = nil
			a.locale = ""
		}
		return
	}

	if a.tray == nil {
		if a.createTray == nil {
			return
		}
		a.tray = a.createTray(func() {
			if actions.OnShow != nil {
				application.InvokeAsync(actions.OnShow)
			}
		})
		if a.tray == nil {
			return
		}
		a.installMenu(state, actions)
		return
	}

	if a.locale != state.Locale {
		a.installMenu(state, actions)
		return
	}

	if a.lightModeItem != nil {
		a.lightModeItem.SetChecked(state.LightMode)
	}
	if a.mcpItem != nil {
		a.mcpItem.SetChecked(state.MCPEnabled)
	}
	if a.menu != nil {
		a.menu.Update()
	}
}

func (a *wailsTrayAdapter) installMenu(state shell.TrayState, actions shell.TrayActions) {
	items := buildTrayMenu(
		i18n.Locale(state.Locale),
		state.LightMode,
		state.MCPEnabled,
		func() {
			if actions.OnShow != nil {
				application.InvokeAsync(actions.OnShow)
			}
		},
		func() {
			if actions.OnToggleLightMode != nil {
				application.InvokeAsync(actions.OnToggleLightMode)
			}
		},
		func() {
			// MCP 开关涉及配置落盘与 HTTP 服务启停，必须在后台 goroutine 执行，
			// 完成后再异步切回 main queue 强制纠偏 Checkbox 勾选态。
			go func() {
				if a.onToggleMCP != nil {
					a.onToggleMCP()
				}
				if actions.OnSyncTrayForce != nil {
					application.InvokeAsync(actions.OnSyncTrayForce)
				}
			}()
		},
		func() {
			if actions.OnQuit != nil {
				application.InvokeAsync(actions.OnQuit)
			}
		},
	)
	a.menu = items.menu
	a.lightModeItem = items.lightModeItem
	a.mcpItem = items.mcpItem
	a.locale = state.Locale
	a.tray.SetMenu(items.menu)
}
