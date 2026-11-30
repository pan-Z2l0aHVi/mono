package main

import (
	"context"
	"embed"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync/atomic"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
	"github.com/wailsapp/wails/v3/pkg/services/dock"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/i18n"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library"
	coreLibrary "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	libraryService "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service"
	interweaveMCP "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/mcp"
	menucontract "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/menu"
	nativeMenu "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/menu"
	nativeService "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/service"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/settings"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/updater"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/internal/shell"
)

// 将前端产物随桌面应用交付，避免运行时依赖外部开发服务器。

//go:embed all:frontend/dist
var assets embed.FS

// documentationURL 是 Help 菜单打开的文档地址。
const documentationURL = "https://github.com/pan-Z2l0aHVi/mono/tree/main/apps/interweave"

// releasesURL 是更新失败或手动查看发布说明时打开的 GitHub Releases 兜底地址。
const releasesURL = "https://github.com/pan-Z2l0aHVi/mono/releases"

const (
	defaultWindowWidth  = 1280
	defaultWindowHeight = 800
	minWindowWidth      = 400
	minWindowHeight     = 600
)

func mainWindowOptions() application.WebviewWindowOptions {
	return mainWindowOptionsFor(runtime.GOOS)
}

// mainWindowOptionsFor 按目标平台构造主窗口选项，便于在非 Windows 主机上直接单测 Windows 配置。
// Windows 端启用 Frameless + NonClientRegionSupport 并关闭原生菜单栏，由前端渲染一体化顶栏
// （左侧 top menu + 中间拖动区 + 右侧系统风格三键），同时保留 Win11 原生圆角、阴影与贴边分屏。
//
// Snap Layouts（悬停最大化键弹出的分屏面板）要求自定义按钮区域能返回「最大化」的非客户区命中码，而 Wails
// v3.1.0 只在 WebView2 composition hosting 就绪时才路由非客户区输入，因此这里一并开启它。
// composition hosting 仍是上游实验特性，用环境变量 INTERWEAVE_DISABLE_WINDOWS_SNAP 可关闭这条路由：
// 前端保留 `--wails-non-client-region: maximize` 标记，但该标记只被 composition 路由消费，
// 关闭后标记留在 DOM 里不再产生命中效果（Wails 的 routeNonClientInput 是唯一消费入口）。
func mainWindowOptionsFor(goos string) application.WebviewWindowOptions {
	isWindows := goos == "windows"
	return application.WebviewWindowOptions{
		Title:              "Interweave",
		Width:              defaultWindowWidth,
		Height:             defaultWindowHeight,
		MinWidth:           minWindowWidth,
		MinHeight:          minWindowHeight,
		EnableFileDrop:     true,
		Frameless:          isWindows,
		UseApplicationMenu: !isWindows,
		Mac: application.MacWindow{
			Backdrop: application.MacBackdropTranslucent,
			TitleBar: application.MacTitleBarHiddenInset,
			// macOS 默认关闭系统级「键盘导航」时，WKWebView 会把未显式声明 tabindex="0" 的
			// button 与链接排除在 Tab 序之外（例如侧栏导航按钮与 web-ui-button）。
			// 开启 TabFocusesLinks（对应 WKPreferences.tabFocusesLinks）让原生控件可直接经 Tab 聚焦。
			WebviewPreferences: application.MacWebviewPreferences{
				TabFocusesLinks: application.Enabled,
			},
		},
		Windows: application.WindowsWindow{
			NonClientRegionSupport:     isWindows,
			WebView2CompositionHosting: isWindows && !windowsSnapLayoutsDisabled(),
		},
		BackgroundColour: application.NewRGB(6, 7, 15),
		URL:              "/",
	}
}

// disableWindowsSnapEnv 是 Snap Layouts 的回退开关：composition hosting 在上游仍标注为
// 实验特性，真机出现渲染、文件拖放或输入异常时可用它整层关掉，退回普通 frameless 窗口。
// 未设置（或设为 0/false/no）时默认开启。
const disableWindowsSnapEnv = "INTERWEAVE_DISABLE_WINDOWS_SNAP"

func windowsSnapLayoutsDisabled() bool {
	switch strings.ToLower(strings.TrimSpace(os.Getenv(disableWindowsSnapEnv))) {
	case "1", "true", "yes":
		return true
	default:
		return false
	}
}

// appDescription 是原生关于面板里 Description 一栏。原生面板只显示 Name / Description / Icon，
// 版本号没有自己的字段，只能拼进 Description。
func appDescription(version string) string {
	return appDescriptionForLocale(version, i18n.ZhCN)
}

func appDescriptionForLocale(version string, locale i18n.Locale) string {
	return i18n.Tf(locale, i18n.KeyAppDescription, version)
}

// dataDir 返回应用数据目录，并在需要时创建。
//
// 路径统一走 Wails 的 PathDataHome，并由 production tag 决定 interweave 子目录：
// 它和 library.db、缩略图同处一个目录，
// 不再是 os.UserConfigDir 的旧位置。Windows 上两者不同（PathDataHome 落
// %LOCALAPPDATA%，UserConfigDir 落 %APPDATA%），因此旧库不会被读到——这被视为新库。
func dataDir() (string, error) {
	return dataDirAt(application.Path(application.PathDataHome))
}

// dataDirAt 用给定 dataHome 组装数据目录并创建；测试以 t.TempDir() 注入基路径，
// 走与 dataDir() 完全相同的组装与创建逻辑。
func dataDirAt(dataHome string) (string, error) {
	dir := filepath.Join(dataHome, appDataDirName)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", fmt.Errorf("create data directory %s: %w", dir, err)
	}
	return dir, nil
}

// webviewUserDataDir 让 WebView2 存储与应用数据同居。Windows 默认按可执行文件名
// 选择目录，而 production 与 development 的产物同名，因此必须显式按 build tag 分开。
func webviewUserDataDir(dir string) string {
	return filepath.Join(dir, "webview")
}

// macOptions 集中声明 macOS 应用级选项，供测试直接校验：
// ApplicationShouldTerminateAfterLastWindowClosed 必须为 false——设为 true 时，
// window.Hide() 触发的 orderOut: 会被 AppKit 视为最后一个窗口关闭而直接终止应用，
// 使「关闭时最小化到托盘」在 macOS 上失效。未开启托盘时的退出改由 WindowClosing 钩子显式驱动。
func macOptions() application.MacOptions {
	return application.MacOptions{
		ApplicationShouldTerminateAfterLastWindowClosed: false,
		// 启动时显式 Regular；隐藏到托盘后由 dock service 切到 Accessory，恢复时切回。
		ActivationPolicy: application.ActivationPolicyRegular,
	}
}

// windowsOptions 把传给 application.New 的 Windows 配置锚定到数据目录，
// 并禁止最后一个窗口销毁时自动退出——轻量模式只销毁 WebView，后端与托盘必须存活。
func windowsOptions(dir string) application.WindowsOptions {
	return application.WindowsOptions{
		DisableQuitOnLastWindowClosed: true,
		WebviewUserDataPath:           webviewUserDataDir(dir),
	}
}

// singleInstanceUniqueID 按 dev/prod 隔离单实例锁 ID，防止开发版与正式版互锁，
// 同时阻止 Windows 双击或托盘态重开时起多个进程争抢同一 WebviewUserDataPath 导致闪退。
func singleInstanceUniqueID() string {
	return "com.greypan." + appDataDirName
}

const maxLogFileBytes = 2 << 20 // 2 MiB

// setupFileLogging 把运行与崩溃日志落盘到数据目录（interweave.log），
// 解决 Windows -H windowsgui 无控制台时 WebView2 或启动异常无声闪退的问题。
func setupFileLogging(dir string) func() {
	logPath := filepath.Join(dir, "interweave.log")
	if info, err := os.Stat(logPath); err == nil && info.Size() > maxLogFileBytes {
		_ = os.Remove(logPath + ".old")
		_ = os.Rename(logPath, logPath+".old")
	}
	f, err := os.OpenFile(logPath, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o644)
	if err != nil {
		return func() {}
	}
	if isProductionBuild && runtime.GOOS == "windows" {
		log.SetOutput(f)
	} else {
		log.SetOutput(io.MultiWriter(os.Stderr, f))
	}
	return func() { _ = f.Close() }
}

// linuxOptions 同样禁止最后一个窗口销毁时自动退出，保证轻量模式只保留后端服务。
func linuxOptions() application.LinuxOptions {
	return application.LinuxOptions{DisableQuitOnLastWindowClosed: true}
}

type menuRoleActions struct {
	showAbout   func()
	quit        func()
	minimise    func()
	closeWindow func()
}

// dispatchMenuRole 将自定义顶栏上报的系统 role 映射到宿主应用/窗口动作，抽成纯路由便于单测。
func toSettingsMCPStatus(st interweaveMCP.Status) settings.MCPStatus {
	return settings.MCPStatus{
		State:       settings.MCPState(st.State),
		ListenAddr:  st.ListenAddr,
		DesiredPort: st.DesiredPort,
		LastError:   st.LastError,
		UpdatedAt:   st.UpdatedAt,
	}
}

func dispatchMenuRole(role string, actions menuRoleActions) bool {
	switch role {
	case menucontract.RoleAbout:
		if actions.showAbout != nil {
			actions.showAbout()
		}
		return true
	case menucontract.RoleQuit:
		if actions.quit != nil {
			actions.quit()
		}
		return true
	case menucontract.RoleMinimise:
		if actions.minimise != nil {
			actions.minimise()
		}
		return true
	case menucontract.RoleCloseWindow:
		if actions.closeWindow != nil {
			actions.closeWindow()
		}
		return true
	default:
		return false
	}
}

func main() {
	// 在初始化 Wails 应用与单实例锁之前优先分流更新器的内部自举/守望子命令。
	if handled, code := updater.HandleSubcommand(os.Args); handled {
		os.Exit(code)
	}
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func run() error {
	version := appVersion(configYAML)

	dir, err := dataDir()
	if err != nil {
		return fmt.Errorf("failed to prepare application data location: %w", err)
	}
	closeLog := setupFileLogging(dir)
	defer closeLog()

	settingsStore, err := settings.NewStore(filepath.Join(dir, "settings.json"))
	if err != nil {
		return fmt.Errorf("failed to prepare settings location: %w", err)
	}
	initialSettings, settingsWarnings := settingsStore.Load()
	for _, warning := range settingsWarnings {
		log.Printf("interweave: %s", warning)
	}
	// 在初始化原生应用与菜单前同步平台级语言覆盖，使 macOS AppKit 自动注入的顶栏菜单项与设置语种一致。
	i18n.SyncPlatformAppLocale(i18n.Preference(initialSettings.Locale))
	settingsService := settings.NewService(settingsStore, initialSettings, settingsWarnings)
	// 菜单可用性上报不属于设置：它不落盘、不跨会话，只描述菜单当下的呈现状态。
	menuService := menucontract.NewService()

	// 出站 HTTP 只经 backend/remote；系统代理读取属于 native，装配处把两者接起来。
	fetcher := remote.NewFetcher(remote.WithProxy(nativeService.SystemProxy))
	rt, err := library.NewRuntime(library.RuntimeOptions{
		DataDir:                dir,
		Fetcher:                fetcher,
		EnableLocalMediaServer: runtime.GOOS == "windows",
		IsProduction:           isProductionBuild,
	})
	if err != nil {
		return err
	}
	defer func() {
		if err := rt.Close(); err != nil {
			log.Printf("interweave: close library runtime failed: %v", err)
		}
	}()

	coreLib := rt.Core()
	// 批量进度的事件出口按「当前窗口」解析；窗口控制器在 app.Run 前才创建，用原子指针晚绑定。
	var windowController atomic.Pointer[mainWindowController]

	osService := nativeService.NewOSService(
		nativeService.WithStreamFetcher(fetcher.GetStream),
		nativeService.WithWallpaperCacheDir(filepath.Join(dir, "cache", "wallpapers")),
	)
	safeWallpaperFetcher := remote.NewSSRFSafeFetcher(20 * time.Second)

	// 内嵌本机 MCP 服务（ADR-0027）：不注册 Wails Service，仅通过窄闭包/接口暴露设置与受控 OS 能力。
	mcpServer, mcpErr := interweaveMCP.NewServer(interweaveMCP.Options{
		Version:        version,
		Library:        coreLib,
		Sync:           rt.SyncCoordinator(),
		DBMaxOpenConns: rt.DBMaxOpenConns(),
		ReadSettings: func() interweaveMCP.SettingsSnapshot {
			cur := settingsService.CurrentSettings()
			return toMCPSettingsSnapshot(cur)
		},
		UpdateSettings: func(ctx context.Context, patch interweaveMCP.SettingsPatchInput) (interweaveMCP.SettingsSnapshot, error) {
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
			snap, err := settingsService.UpdateSettingsStrict(ctx, sp)
			if err != nil {
				if errors.Is(err, settings.ErrInvalidSetting) {
					return interweaveMCP.SettingsSnapshot{}, fmt.Errorf("%w: %v", interweaveMCP.ErrInvalidSettingInput, err)
				}
				return interweaveMCP.SettingsSnapshot{}, err
			}
			return interweaveMCP.SettingsSnapshot{
				Locale:                string(snap.Locale),
				Appearance:            string(snap.Appearance),
				Accent:                snap.Accent,
				ReducedMotion:         snap.ReducedMotion,
				MinimizeToTrayOnClose: snap.MinimizeToTrayOnClose,
				Zoom:                  snap.Zoom,
			}, nil
		},
		OS: mcpOSAdapter{
			os:      osService,
			fetcher: safeWallpaperFetcher.GetStream,
		},
		OnStatusChange: func(st interweaveMCP.Status) {
			if controller := windowController.Load(); controller != nil {
				emitToCurrentWindow(controller, settings.MCPStatusChangedEventName, toSettingsMCPStatus(st))
			}
		},
	})
	if mcpErr != nil {
		log.Printf("interweave: failed to initialize mcp server: %v", mcpErr)
	} else {
		defer mcpServer.Close()
		settingsService.SetMCPStatusProvider(func() settings.MCPStatus {
			return toSettingsMCPStatus(mcpServer.Status())
		})
		settingsService.SetMCPRetry(mcpServer.Retry)
	}
	mediaURLs := libraryService.WithMediaURLBuilder(rt.MediaURLBuilder())
	resourceService := libraryService.NewResourceService(
		coreLib,
		libraryService.WithResourceMediaURLBuilder(rt.MediaURLBuilder()),
		libraryService.WithEventEmitter(
			func(name string, data any) {
				if controller := windowController.Load(); controller != nil {
					emitToCurrentWindow(controller, name, data)
				}
			},
		),
	)
	sourceService := libraryService.NewSourceService(coreLib, mediaURLs, libraryService.WithLocaleProvider(settingsService.ResolvedLocale))
	tagService := libraryService.NewTagService(coreLib, mediaURLs)
	mapService := libraryService.NewMapService(coreLib, mediaURLs)
	syncService := libraryService.NewSyncService(rt.SyncCoordinator(), libraryService.WithLocaleProvider(settingsService.ResolvedLocale))
	// macOS 上把 Dock 图标可见性与托盘状态绑定；其他平台这两个调用是 no-op。
	dockService := dock.New()
	dockPresence := newPlatformDockPresence(runtime.GOOS, dockService)

	// 仅暴露产品与受控原生能力，避免基础设施绕过后端边界。
	services := []application.Service{
		application.NewService(resourceService),
		application.NewService(sourceService),
		application.NewService(tagService),
		application.NewService(mapService),
		application.NewService(syncService),
		application.NewService(osService),
		application.NewService(settingsService),
		application.NewService(menuService),
	}
	// Dock service 只在 macOS 注册：Windows 的 ServiceStartup 会初始化 COM TaskbarList3，
	// 失败即中止应用，而图标显隐在 Windows/Linux 都是 no-op。
	if runtime.GOOS == "darwin" {
		services = append(services, application.NewService(dockService))
	}
	var onSecondInstance atomic.Pointer[func()]
	app := application.New(application.Options{
		Name: "Interweave",
		// 原生关于面板没有版本字段，版本拼进 Description。
		Description: appDescriptionForLocale(version, settingsService.ResolvedLocale()),
		Services:    services,
		Assets: application.AssetOptions{
			Handler:    application.AssetFileServerFS(assets),
			Middleware: rt.MediaHandler().Middleware,
		},
		SingleInstance: &application.SingleInstanceOptions{
			UniqueID: singleInstanceUniqueID(),
			OnSecondInstanceLaunch: func(application.SecondInstanceData) {
				if fn := onSecondInstance.Load(); fn != nil && *fn != nil {
					(*fn)()
				}
			},
		},
		ErrorHandler: func(err error) {
			log.Printf("interweave: wails error: %v", err)
		},
		Mac:     macOptions(),
		Windows: windowsOptions(dir),
		Linux:   linuxOptions(),
	})

	windows := newMainWindowController(app, mainWindowOptions())
	windowController.Store(windows)
	quitApp := func() { dockPresence.quitAfterDrain(app.Quit) }
	host := &wailsDesktopHost{app: app, windows: windows, osService: osService, locale: settingsService.ResolvedLocale, presence: dockPresence, quit: quitApp}

	updaterCacheDir, err := updater.DefaultCacheDir()
	if err != nil {
		log.Printf("interweave: resolve updater cache dir failed: %v", err)
		updaterCacheDir = filepath.Join(dir, "cache", "updater")
	}
	updaterCtrl := updater.NewController(updater.ControllerConfig{
		CurrentVersion: version,
		IsProduction:   isProductionBuild,
		ReleasesURL:    releasesURL,
		CacheDir:       updaterCacheDir,
		Fetcher: updater.NewReleaseClient(updater.ReleaseClientOptions{
			GOOS:     runtime.GOOS,
			GOARCH:   runtime.GOARCH,
			CacheDir: updaterCacheDir,
			Proxy:    nativeService.SystemProxy,
		}),
		UI:           updater.NewPlatformUI(),
		Installer:    updater.NewPlatformInstaller(),
		OpenExternal: osService.OpenExternal,
		QuitApp:      quitApp,
		Locale:       settingsService.ResolvedLocale,
	})
	go updaterCtrl.CleanupStaleCache()

	desktopShell := shell.NewDesktopShell(
		host,
		&wailsShellState{settings: settingsService, menu: menuService},
		shell.Config{
			MinSize:         shell.WindowSize{Width: minWindowWidth, Height: minWindowHeight},
			FallbackSize:    shell.WindowSize{Width: defaultWindowWidth, Height: defaultWindowHeight},
			ReleasesURL:     releasesURL,
			CheckForUpdates: updaterCtrl.TriggerCheck,
		},
	)
	presentExisting := desktopShell.PresentWindow
	onSecondInstance.Store(&presentExisting)

	// 轻量模式销毁 WebView 时绕过「最小化到托盘 / 退出」；其余关闭照旧交给 shell。
	// 用户关闭事件由 Wails 在 goroutine 里派发，设置读取必须与设置变更的补偿逻辑同在 main
	// queue：否则「读到开启托盘 → 设置关掉并销毁托盘 → 再隐藏窗口」会留下无窗口无入口状态。
	windows.onClosing = func(event *application.WindowEvent) {
		application.InvokeSync(func() { desktopShell.HandleWindowClosing(event.Cancel) })
	}
	windows.addStateListener(func(light bool) {
		if light {
			// 轻量模式同样没有窗口：缓冲无窗口期间到达的 Dock/URL 事件，并隐藏 Dock 图标，
			// 只保留菜单栏托盘作为恢复入口。此时不算「藏进托盘」，关掉托盘不会靠这里恢复。
			host.hiddenToTray.Store(false)
			desktopShell.MarkWindowUnready()
			dockPresence.hide()
			return
		}
		dockPresence.show()
	})
	windows.onCreated = func(window *application.WebviewWindow) {
		// 轻量模式快速往返时旧窗口的 ready 事件仍可能异步到达；只有当前窗口才有资格
		// 把缓冲的 Dock/URL 拖放冲刷到前端，否则会在新 WebView 监听前把事件丢掉。
		desktopShell.MarkWindowUnready()
		window.OnWindowEvent(events.Common.WindowFilesDropped, func(event *application.WindowEvent) {
			window.EmitEvent(libraryService.FileDropEventName, event.Context().DroppedFiles())
		})
		window.OnWindowEvent(events.Common.WindowShow, func(_ *application.WindowEvent) {
			window.SetMinSize(minWindowWidth, minWindowHeight)
		})
		if runtime.GOOS == "darwin" {
			// Wails v3.1.0 进入全屏前会把 NSWindow minSize 清零，退出全屏后未恢复；
			// 在退出全屏时显式补回最小窗口尺寸限制。
			window.OnWindowEvent(events.Mac.WindowDidExitFullScreen, func(_ *application.WindowEvent) {
				window.SetMinSize(minWindowWidth, minWindowHeight)
			})
		}
		window.OnWindowEvent(events.Common.WindowRuntimeReady, func(_ *application.WindowEvent) {
			if windows.Window() != window {
				return
			}
			window.SetMinSize(minWindowWidth, minWindowHeight)
			desktopShell.MarkRuntimeReady()
		})
		// 原生菜单条与 Windows 顶栏快照都挂在具体窗口上，重建后必须重新安装。
		desktopShell.ReinstallMenu()
	}
	windows.Create()

	// Wails v3.1.0 中 SystemTray.New/SetIcon/SetTooltip/SetMenu 内部均已走 runOrDeferToAppRun
	// 或 InvokeSync 跨线程安全执行；唯独 SystemTray.Destroy() 直接调 impl.destroy() 未包装
	// InvokeSync，因此销毁路径显式经 application.InvokeSync 切回主线程。
	// 运行期由 OnChange 经 application.InvokeAsync 派发到主线程串行执行 Sync，
	// 避免后台线程持有 trayController.mu 等待主线程而主线程反向等待同一把锁的死锁。
	trayController := newSystemTrayController(
		settingsService.MinimizeToTrayOnCloseEnabled,
		func() trayHandle {
			return setupSystemTray(
				app,
				windows,
				settingsService.ResolvedLocale,
				func() bool { return settingsService.CurrentSettings().MCPEnabled },
				func() {
					next := !settingsService.CurrentSettings().MCPEnabled
					if _, err := settingsService.UpdateSettings(context.Background(), settings.SettingsPatch{
						MCPEnabled: &next,
					}); err != nil {
						log.Printf("interweave: failed to toggle MCP from tray: %v", err)
					}
				},
				desktopShell.PresentWindow,
				quitApp,
			)
		},
		func(handle trayHandle) { application.InvokeSync(handle.Destroy) },
	)
	trayController.Sync()

	app.Event.OnApplicationEvent(events.Mac.ApplicationShouldHandleReopen, func(_ *application.ApplicationEvent) {
		desktopShell.PresentWindow()
	})
	// pending 预览的 LRU 驱逐只发生在后端，前端无从感知；被淘汰的 token 必须显式推给
	// 窗口，否则预览 404 与「文件消失」在前端不可区分。
	rt.SetPreviewEvictHandler(func(token string) {
		emitToCurrentWindow(windows, libraryService.PreviewRevokedEventName, []string{token})
	})

	menuService.SetTreeProvider(func() []menucontract.MenuItem {
		return nativeMenu.Snapshot(nativeMenu.State{
			Disabled: menuService.IsDisabled,
			Locale:   settingsService.ResolvedLocale(),
		}, runtime.GOOS)
	})
	menuService.SetInvokeHandler(func(command menucontract.Command, role string) {
		if command != "" {
			desktopShell.HandleMenuCommand(command)
			return
		}
		dispatchMenuRole(role, menuRoleActions{
			showAbout: app.Menu.ShowAbout,
			quit:      quitApp,
			minimise: func() {
				if window := windows.Window(); window != nil {
					window.Minimise()
				}
			},
			closeWindow: func() {
				if window := windows.Window(); window != nil {
					window.Close()
				}
			},
		})
	})

	desktopShell.SyncMenu()
	lastMenuLocale := settingsService.ResolvedLocale()
	lastLocalePref := initialSettings.Locale
	settingsService.OnChange(func(next settings.Settings) {
		if mcpServer != nil {
			mcpServer.Reconcile(next.MCPEnabled, next.MCPPort)
		}
		application.InvokeAsync(func() {
			trayController.Sync()
			trayController.SyncMCPChecked(settingsService.CurrentSettings().MCPEnabled)
			if next.Locale != lastLocalePref {
				lastLocalePref = next.Locale
				i18n.SyncPlatformAppLocale(i18n.Preference(next.Locale))
			}
			currentLocale := settingsService.ResolvedLocale()
			if currentLocale != lastMenuLocale {
				lastMenuLocale = currentLocale
				trayController.RefreshLocale(currentLocale)
				desktopShell.ReinstallMenu()
			}
			// 无窗口状态都靠托盘恢复；用户关掉托盘开关时不能再留一个无入口的空壳。
			if !settingsService.MinimizeToTrayOnCloseEnabled() {
				if windows.IsLightMode() {
					windows.LeaveLightMode()
				} else if host.hiddenByTray() {
					desktopShell.PresentWindow()
				}
			}
		})
	})
	menuService.SetChangeHandler(func() { desktopShell.SyncMenu() })
	settingsService.SetEmitter(func(snapshot settings.Snapshot) {
		emitToCurrentWindow(windows, settings.SettingsChangedEventName, snapshot)
	})

	app.Event.OnApplicationEvent(events.Common.ApplicationOpenedWithFile, func(event *application.ApplicationEvent) {
		files := event.Context().OpenedFiles()
		if len(files) == 0 {
			if filename := event.Context().Filename(); filename != "" {
				files = []string{filename}
			}
		}
		if len(files) > 0 && windows.IsLightMode() {
			// 轻量模式下先重建窗口，让 dock 事件有接收方；runtime 就绪后再冲刷缓冲。
			desktopShell.PresentWindow()
		}
		desktopShell.HandleOpenedFiles(files)
	})
	app.Event.OnApplicationEvent(events.Common.ApplicationLaunchedWithUrl, func(event *application.ApplicationEvent) {
		if windows.IsLightMode() {
			desktopShell.PresentWindow()
		}
		desktopShell.HandleLaunchedURL(event.Context().URL())
	})

	// 资源库后台管线不注册为 Wails Service（ADR-0008 §2 的暴露面 allowlist）：
	// 事件出口按当前窗口解析，轻量模式重建后无需重新装配；由 OnShutdown + defer rt.Close() 双兜底排空。
	rt.SetAvailabilityEmitter(func(change coreLibrary.AvailabilityChange) {
		emitToCurrentWindow(
			windows,
			libraryService.SourceAvailabilityEventName,
			libraryService.NewSourceAvailabilityEventDTO(change),
		)
	})
	rt.SetLibraryChangedHandler(func(ev coreLibrary.LibraryChangeEvent) {
		if controller := windowController.Load(); controller != nil {
			ids := ev.ResourceIDs
			if ids == nil {
				ids = []string{}
			}
			emitToCurrentWindow(controller, libraryService.LibraryChangedEventName, libraryService.LibraryChangedEventDTO{
				Scope:       string(ev.Scope),
				ResourceIDs: ids,
				Origin:      string(ev.Origin),
			})
		}
	})
	rt.SetSyncEventHandlers(
		func(ev coreLibrary.SyncBatchEvent) {
			emitToCurrentWindow(
				windows,
				libraryService.SyncBatchAppliedEventName,
				libraryService.NewSyncBatchEventDTO(ev),
			)
		},
		func(ev coreLibrary.SyncFolderEvent) {
			emitToCurrentWindow(
				windows,
				libraryService.SyncFolderChangedEventName,
				libraryService.NewSyncFolderEventDTO(ev),
			)
		},
	)
	// 异步启动目录对账与 fsnotify 监听，避免 Windows NTFS 初始全量扫描阻塞主窗口启动与首帧。
	go rt.Start(context.Background())
	if mcpServer != nil {
		mcpServer.Reconcile(initialSettings.MCPEnabled, initialSettings.MCPPort)
	}
	app.OnShutdown(func() {
		updaterCtrl.Shutdown()
		if mcpServer != nil {
			mcpServer.Close()
		}
		if err := rt.Close(); err != nil {
			log.Printf("interweave: close library runtime failed: %v", err)
		}
		dockPresence.shutdown()
	})

	return app.Run()
}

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

type mcpOSAdapter struct {
	os      *nativeService.OSService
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
