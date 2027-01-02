package main

import (
	"context"
	"embed"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
	"github.com/wailsapp/wails/v3/pkg/services/dock"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/extensions"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/i18n"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library"
	coreLibrary "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	libraryService "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service"
	interweaveMCP "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/mcp"
	menucontract "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/menu"
	nativeDownload "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/download"
	nativeService "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/service"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/settings"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/updater"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/internal/shell"
)

// 将前端产物随桌面应用交付，避免运行时依赖外部开发服务器。

//go:embed all:frontend/dist
var assets embed.FS

// officialWebsiteURL 是产品官网地址（用于 Help 菜单入口与升级后首次启动引导）。
const officialWebsiteURL = "https://greypan.com/mono/official-website/interweave"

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

// shouldOpenWebsiteAfterUpgrade 判断本次启动是否应在系统浏览器打开产品官网。
// 遵循「宁愿不触发也不要多触发」原则：仅在正式版、非开机自启轻量模式、存在已记录旧版本，
// 且旧版本与当前版本均为合法稳定 SemVer 并严格递增时返回 true；全新安装、同版本重启、降级或开发版均不触发。
func shouldOpenWebsiteAfterUpgrade(isProd, startInLightMode, versionChanged bool, prevVersion, currentVersion string) bool {
	if !isProd || startInLightMode || !versionChanged {
		return false
	}
	prev := strings.TrimSpace(prevVersion)
	cur := strings.TrimSpace(currentVersion)
	if prev == "" || cur == "" || prev == cur {
		return false
	}
	prevSem, prevErr := updater.ParseStableSemVer(prev)
	curSem, curErr := updater.ParseStableSemVer(cur)
	if prevErr != nil || curErr != nil {
		return false
	}
	return curSem.Compare(prevSem) > 0
}

// appDescription 是原生关于面板里 Description 一栏。原生面板只显示 Name / Description / Icon，
// 版本号没有自己的字段，只能拼进 Description。
func appDescription(version string) string {
	return appDescriptionForLocale(version, i18n.ZhCN)
}

func appDescriptionForLocale(version string, locale i18n.Locale) string {
	return i18n.TData(locale, i18n.KeyAppDescription, i18n.Data{"Version": version})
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
	return macOptionsFor(false)
}

func macOptionsFor(startInLightMode bool) application.MacOptions {
	policy := application.ActivationPolicyRegular
	if startInLightMode {
		policy = application.ActivationPolicyAccessory
	}
	return application.MacOptions{
		ApplicationShouldTerminateAfterLastWindowClosed: false,
		// 正常启动显式 Regular；开机自启直接进轻量模式时以 Accessory 启动避免 Dock 闪烁。
		ActivationPolicy: policy,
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

func autoLaunchDisplayName() string {
	if isProductionBuild {
		return "Interweave"
	}
	return "InterweaveDev"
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

// linuxOptions 禁止最后一个窗口销毁时自动退出（保证轻量模式只保留后端服务），
// 并按 dev/prod 隔离设置 ApplicationID；省略 ProgramName 让 Wails v3.1.0 自动将 Wayland app_id
// 继承为 ApplicationID，与 com.greypan.interweave.desktop 对齐。
func linuxOptions() application.LinuxOptions {
	return application.LinuxOptions{
		DisableQuitOnLastWindowClosed: true,
		ApplicationID:                 singleInstanceUniqueID(),
	}
}

func init() {
	application.RegisterEvent[extensions.ExtensionCustomEvent](extensions.CustomEventName)
}

func main() {
	// 在初始化 Wails 应用与单实例锁之前优先分流更新器的内部自举/守望子命令；
	// 先挂载文件日志，避免 Windows -H windowsgui 无控制台时丢失自举错误。
	if updater.IsSubcommand(os.Args) {
		var closeLog func()
		if dir, err := dataDir(); err == nil {
			closeLog = setupFileLogging(dir)
		}
		_, code := updater.HandleSubcommand(os.Args)
		if closeLog != nil {
			closeLog()
		}
		os.Exit(code)
	}
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

type shutdownStage struct {
	name string
	fn   func()
}

func runShutdownStage(stage string, fn func()) {
	if fn == nil {
		return
	}
	start := time.Now()
	watchdog := time.AfterFunc(2*time.Second, func() {
		log.Printf("interweave: shutdown stage %q still running after 2s", stage)
	})
	defer watchdog.Stop()
	fn()
	if elapsed := time.Since(start); elapsed >= 500*time.Millisecond {
		log.Printf("interweave: shutdown stage %q finished in %s", stage, elapsed.Round(time.Millisecond))
	}
}

// runParallelShutdownStages 并发执行互无依赖的收尾阶段，降低退出总等待时长。
func runParallelShutdownStages(stages ...shutdownStage) {
	var wg sync.WaitGroup
	for _, st := range stages {
		if st.fn == nil {
			continue
		}
		wg.Add(1)
		go func(s shutdownStage) {
			defer wg.Done()
			runShutdownStage(s.name, s.fn)
		}(st)
	}
	wg.Wait()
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
	autoLaunchCfg := nativeService.AutoLaunchConfig{
		Label:       singleInstanceUniqueID(),
		DisplayName: autoLaunchDisplayName(),
	}
	settingsService.SetAutoLaunchApplier(func(enabled bool) error {
		return nativeService.SyncAutoLaunch(autoLaunchCfg, enabled)
	})
	if initialSettings.AutoLaunch {
		// 启动时尽力对账系统自启项，防止应用移动到新目录后旧路径失效。
		// 通过 settings.Service 串行队列执行，避免与用户在启动后立即切换开关竞态。
		go func() {
			if err := settingsService.ReconcileAutoLaunch(); err != nil {
				log.Printf("interweave: failed to reconcile auto-launch entry: %v", err)
			}
		}()
	}
	minimizeToTrayOnClose := initialSettings.MinimizeToTrayOnClose
	explicitAutostart := nativeService.HasAutostartArg(os.Args)
	// macOS 13+ 的 SMAppService 登录项不带 --autostart，且 launch AppleEvent 只能在
	// NSApplication DidFinishLaunching 主线程回调中读取；因此仅在该场景把桌面壳 Init
	// 延迟到 DidFinishLaunching 事件回调中再决定是否进入轻量模式。
	deferLightModeDecision := runtime.GOOS == "darwin" &&
		!explicitAutostart && initialSettings.AutoLaunch && minimizeToTrayOnClose
	if deferLightModeDecision {
		nativeService.InstallLaunchEventObserver()
	}
	startInLightMode := explicitAutostart && minimizeToTrayOnClose
	// 菜单门面不落盘、不持有重复状态，待 DesktopShell 就绪后直接 Bind。
	menuService := menucontract.NewService()

	extUserDir := extensionsDir()

	// 出站 HTTP 只经 backend/remote；系统代理读取属于 native，装配处把两者接起来。
	fetcher := remote.NewFetcher(remote.WithProxy(nativeService.SystemProxy))
	rt, err := library.NewRuntime(library.RuntimeOptions{
		DataDir:                dir,
		Fetcher:                fetcher,
		ExtraProtectedDirs:     []string{extUserDir},
		EnableLocalMediaServer: runtime.GOOS == "windows" || runtime.GOOS == "linux",
		IsProduction:           isProductionBuild,
		AppVersion:             version,
	})
	if err != nil {
		return err
	}
	defer func() {
		if err := rt.Close(); err != nil {
			log.Printf("interweave: close library runtime failed: %v", err)
		}
	}()
	rt.SetVideoThumbnailRandomFrame(initialSettings.VideoThumbnailRandomFrame)

	coreLib := rt.Core()
	// 批量进度的事件出口按「当前窗口」解析；窗口控制器与 app 在 New 后才就绪，用原子指针晚绑定。
	var windowController atomic.Pointer[windowSlot]
	var appController atomic.Pointer[application.App]

	webPreviews := newWebPreviewManager(
		&appController,
		&windowController,
		settingsService.ResolvedLocale,
	)
	osService := nativeService.NewOSService(
		nativeService.WithStreamFetcher(fetcher.GetDownloadStream),
		nativeService.WithDownloadFetcher(fetcher.GetDownloadStream),
		nativeService.WithDownloadMetaFetcher(func(ctx context.Context, rawURL string) (io.ReadCloser, nativeDownload.Meta, error) {
			res, err := fetcher.GetDownloadStreamWithMeta(ctx, rawURL)
			if err != nil {
				return nil, nativeDownload.Meta{}, err
			}
			return res.Body, nativeDownload.Meta{
				ContentType:        res.ContentType,
				ContentDisposition: res.ContentDisposition,
				ContentLength:      res.ContentLength,
			}, nil
		}),
		nativeService.WithDownloadEventEmitter(func(name string, data any) {
			if controller := windowController.Load(); controller != nil {
				emitToCurrentWindow(controller, name, data)
			}
		}),
		nativeService.WithWallpaperCacheDir(filepath.Join(dir, "cache", "wallpapers")),
		nativeService.WithWebPreviewController(webPreviews),
	)
	safeWallpaperFetcher := remote.NewSSRFSafeFetcher(20 * time.Second)

	// 内嵌本机 MCP 服务（ADR-0009）：不注册 Wails Service，仅通过窄适配器暴露设置、受控 OS 与 UI 筛选同步能力。
	mcpSettingsBridge := mcpSettingsAdapter{service: settingsService}
	mcpUIBridge := newMcpUIViewBridge(
		func() bool {
			controller := windowController.Load()
			return controller != nil && controller.Window() != nil
		},
		func(cmd libraryService.UIFilterCommandDTO) bool {
			controller := windowController.Load()
			if controller == nil {
				return false
			}
			return tryEmitToCurrentWindow(controller, libraryService.UIFilterCommandEventName, cmd)
		},
	)
	var mcpServerPtr atomic.Pointer[interweaveMCP.Server]
	var extensionsServicePtr atomic.Pointer[extensions.Service]
	mcpUIBridge.SetWebPreviewChecker(webPreviews.IsVisible)
	mcpServer, mcpErr := interweaveMCP.NewServer(interweaveMCP.Options{
		Version:        version,
		Library:        coreLib,
		Sync:           rt.SyncCoordinator(),
		RSS:            rt.RSSCoordinator(),
		DBMaxOpenConns: rt.DBMaxOpenConns(),
		ReadSettings:   mcpSettingsBridge.Read,
		UpdateSettings: mcpSettingsBridge.Update,
		OS: mcpOSAdapter{
			os:      osService,
			fetcher: safeWallpaperFetcher.GetStream,
		},
		UI: mcpUIBridge,
		OnStatusChange: func(st interweaveMCP.Status) {
			if controller := windowController.Load(); controller != nil {
				emitToCurrentWindow(controller, settings.MCPStatusChangedEventName, toSettingsMCPStatus(st))
			}
		},
	})
	if mcpErr != nil {
		log.Printf("interweave: failed to initialize mcp server: %v", mcpErr)
	} else {
		mcpServerPtr.Store(mcpServer)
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
		libraryService.WithUIViewStateReporter(mcpUIBridge.UpdateFromFrontend),
	)
	sourceService := libraryService.NewSourceService(
		coreLib,
		mediaURLs,
		libraryService.WithLocaleProvider(settingsService.ResolvedLocale),
	)
	tagService := libraryService.NewTagService(coreLib, mediaURLs, libraryService.WithLocaleProvider(settingsService.ResolvedLocale))
	mapService := libraryService.NewMapService(coreLib, mediaURLs)
	syncService := libraryService.NewSyncService(
		rt.SyncCoordinator(),
		libraryService.WithLocaleProvider(settingsService.ResolvedLocale),
		libraryService.WithExclusionPathPicker(newSyncExclusionPicker(&appController, &windowController)),
	)
	rssService := libraryService.NewRSSService(
		rt.RSSCoordinator(),
		libraryService.WithLocaleProvider(settingsService.ResolvedLocale),
	)
	// macOS 上把 Dock 图标可见性与托盘状态绑定；其他平台这两个调用是 no-op。
	dockService := dock.New()
	dockPresence := newPlatformDockPresence(runtime.GOOS, dockService)

	extOpts := extensions.ServiceOptions{
		BuiltinManifestFS: builtinManifestSubFS(),
		BuiltinAssetsFS:   builtinExtensionAssetsSubFS(),
		UserDir:           extUserDir,
		DataDir:           dir,
		Proxy:             nativeService.SystemProxy,
		HostLibrary:       coreExtensionLibraryAdapter{lib: coreLib},
		HostNet:           remoteExtensionNetAdapter{fetcher: remote.NewExtensionFetcher(nativeService.SystemProxy)},
		EventEmitter: func(name string, data any) {
			if controller := windowController.Load(); controller != nil {
				emitToCurrentWindow(controller, name, data)
			}
		},
		OnMCPToolsChanged: func(extID string, tools []extensions.ExtensionMCPTool) {
			srv := mcpServerPtr.Load()
			if srv == nil {
				return
			}
			if len(tools) == 0 {
				srv.UnregisterExtensionTools(extID)
				return
			}
			isBuiltin := false
			if extSvc := extensionsServicePtr.Load(); extSvc != nil {
				for _, st := range extSvc.List() {
					if st.Manifest.ID == extID {
						isBuiltin = st.Source == extensions.SourceBuiltin
						break
					}
				}
			}
			specs := make([]interweaveMCP.ExtensionToolSpec, 0, len(tools))
			for _, t := range tools {
				specs = append(specs, interweaveMCP.ExtensionToolSpec{
					Name:        t.Name,
					Description: t.Description,
					InputSchema: t.InputSchema,
				})
			}
			srv.RegisterExtensionTools(extID, isBuiltin, specs, func(ctx context.Context, toolName string, argsJSON string) (string, error) {
				extSvc := extensionsServicePtr.Load()
				if extSvc == nil {
					return "", fmt.Errorf("extensions service is not initialized")
				}
				return extSvc.CallExtensionMCPTool(ctx, extID, toolName, argsJSON)
			})
		},
	}
	if !isProductionBuild {
		if devAPI := strings.TrimSpace(os.Getenv("INTERWEAVE_DEV_EXTENSIONS_API_URL")); devAPI != "" {
			extOpts.ReleasesAPIBaseURL = devAPI
			extOpts.AllowCustomHost = true
		}
	}
	extensionsService := extensions.NewService(extOpts)
	extensionsServicePtr.Store(extensionsService)
	defer func() {
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
		defer cancel()
		extensionsService.Shutdown(shutdownCtx)
	}()
	unregisterLifecycleHooks := coreLib.RegisterLifecycleHooks(coreLibrary.LifecycleHooks{
		OnResourceDeleted: func(ctx context.Context, ev coreLibrary.ResourceDeletedHookEvent) {
			for extID, scopeIDs := range groupScopesByExtension(ev.Scopes) {
				if err := extensionsService.DispatchHostEvent(ctx, extID, "resource.deleted", map[string]any{
					"resourceId": ev.ResourceID,
					"sourceIds":  ev.SourceIDs,
					"scopeIds":   scopeIDs,
				}); err != nil {
					log.Printf("interweave: dispatch resource.deleted to extension %s failed: %v", extID, err)
				}
			}
		},
		OnSourceChanged: func(ctx context.Context, ev coreLibrary.SourceChangedHookEvent) {
			for extID, scopeIDs := range groupScopesByExtension(ev.Scopes) {
				if err := extensionsService.DispatchHostEvent(ctx, extID, "source.changed", map[string]any{
					"action":     ev.Action,
					"resourceId": ev.ResourceID,
					"sourceId":   ev.SourceID,
					"scopeIds":   scopeIDs,
				}); err != nil {
					log.Printf("interweave: dispatch source.changed to extension %s failed: %v", extID, err)
				}
			}
		},
	})
	defer unregisterLifecycleHooks()
	extensionsHostService := extensions.NewHostService(libraryResourceFileResolver{lib: coreLib})

	// 仅暴露产品与受控原生能力，避免基础设施绕过后端边界。
	services := []application.Service{
		application.NewService(resourceService),
		application.NewService(sourceService),
		application.NewService(tagService),
		application.NewService(mapService),
		application.NewService(syncService),
		application.NewService(rssService),
		application.NewService(osService),
		application.NewService(settingsService),
		application.NewService(menuService),
		application.NewService(extensionsService),
		application.NewService(extensionsHostService),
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
			Handler: application.AssetFileServerFS(assets),
			Middleware: func(next http.Handler) http.Handler {
				extAssets := extensions.NewAssetMiddleware(extensionsService, builtinExtensionAssetsSubFS(), extUserDir)
				return extAssets(rt.MediaHandler().Middleware(next))
			},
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
		Mac:     macOptionsFor(startInLightMode || deferLightModeDecision),
		Windows: windowsOptions(dir),
		Linux:   linuxOptions(),
	})

	appController.Store(app)

	windows := newWindowSlot(app, mainWindowOptions())
	windows.SetLifecycleHooks(mcpUIBridge.OnWindowCreated, mcpUIBridge.OnWindowDestroyed)
	windowController.Store(windows)
	drainAndQuit := func() {
		webPreviews.ShutdownOnUI()
		dockPresence.quitAfterDrain(app.Quit)
	}
	tray := newWailsTrayAdapter(app, func() {
		next := !settingsService.CurrentSettings().MCPEnabled
		if _, err := settingsService.UpdateSettings(context.Background(), settings.SettingsPatch{
			MCPEnabled: &next,
		}); err != nil {
			log.Printf("interweave: failed to toggle MCP from tray: %v", err)
		}
	})
	host := &wailsDesktopHost{
		app:         app,
		windows:     windows,
		tray:        tray,
		osService:   osService,
		webPreviews: webPreviews,
		presence:    dockPresence,
		quit:        drainAndQuit,
	}

	// 所有应用级退出入口统一路由到 desktopShell.Quit()，保证退出排空期进入严格吸收态，
	// 避免退出流程被最小化到托盘拦截或在排空窗口期内复活新窗口。
	var requestQuit atomic.Pointer[func()]
	requestAppQuit := func() {
		if fn := requestQuit.Load(); fn != nil && *fn != nil {
			(*fn)()
			return
		}
		drainAndQuit()
	}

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
		UI:             updater.NewPlatformUI(),
		Installer:      updater.NewPlatformInstaller(),
		OpenExternal:   osService.OpenExternal,
		QuitApp:        requestAppQuit,
		Locale:         settingsService.ResolvedLocale,
		SkippedVersion: settingsService.SkippedUpdateVersion,
		OnSkipVersion:  settingsService.SetSkippedUpdateVersion,
	})
	go updater.CleanupStaleBackup()
	if rt.AppVersionChanged() {
		go updaterCtrl.CleanupAllStaleCache()
		if settingsService.SkippedUpdateVersion() != "" {
			_ = settingsService.SetSkippedUpdateVersion("")
		}
	} else {
		go updaterCtrl.CleanupStaleCache()
		if skippedRaw := settingsService.SkippedUpdateVersion(); skippedRaw != "" {
			curVer, curErr := updater.ParseStableSemVer(version)
			skippedVer, skipErr := updater.ParseStableSemVer(skippedRaw)
			if curErr == nil && skipErr == nil && curVer.Compare(skippedVer) >= 0 {
				_ = settingsService.SetSkippedUpdateVersion("")
			}
		}
	}

	desktopShell := shell.NewDesktopShell(
		host,
		&wailsShellState{settings: settingsService},
		shell.Config{
			MinSize:                   shell.WindowSize{Width: minWindowWidth, Height: minWindowHeight},
			FallbackSize:              shell.WindowSize{Width: defaultWindowWidth, Height: defaultWindowHeight},
			WebsiteURL:                officialWebsiteURL,
			ReleasesURL:               releasesURL,
			CheckForUpdates:           updaterCtrl.TriggerCheck,
			IsCheckForUpdatesDisabled: updaterCtrl.IsCheckDisabled,
			ZoomBounds: func() (int, int, int) {
				return settings.ZoomBoundsForOS(runtime.GOOS)
			},
			StartInLightMode:   startInLightMode,
			StartInLightModeFn: func() bool { return startInLightMode },
			DispatchMain:       application.InvokeAsync,
		},
	)
	quitViaShell := func() { application.InvokeAsync(desktopShell.Quit) }
	requestQuit.Store(&quitViaShell)
	presentExisting := func() { application.InvokeAsync(desktopShell.PresentWindow) }
	onSecondInstance.Store(&presentExisting)

	updaterCtrl.SetStateChangeHook(desktopShell.SyncMenu)
	menuService.Bind(desktopShell)
	if !deferLightModeDecision {
		desktopShell.Init()
	}

	app.Event.OnApplicationEvent(events.Mac.ApplicationShouldHandleReopen, func(_ *application.ApplicationEvent) {
		application.InvokeAsync(desktopShell.PresentWindow)
	})
	var openWebsiteOnce sync.Once
	openWebsiteAfterUpgrade := func(lightMode bool) {
		if !shouldOpenWebsiteAfterUpgrade(isProductionBuild, lightMode, rt.AppVersionChanged(), rt.PreviousAppVersion(), version) {
			return
		}
		openWebsiteOnce.Do(func() {
			go func() {
				if err := osService.OpenExternal(context.Background(), officialWebsiteURL); err != nil {
					log.Printf("interweave: failed to open official website after upgrade: %v", err)
				}
			}()
		})
	}
	if deferLightModeDecision {
		app.Event.OnApplicationEvent(events.Mac.ApplicationDidFinishLaunching, func(_ *application.ApplicationEvent) {
			startInLightMode = nativeService.LaunchedAtLogin(os.Args) && minimizeToTrayOnClose
			desktopShell.Init()
			if !startInLightMode {
				// 延迟判定路径以 Accessory 策略启动（避免登录自启时 Dock 闪现），
				// 手动启动时恢复正常 Dock 图标并主动聚焦主窗口。
				host.SetDockVisible(true)
				if window := windows.Window(); window != nil {
					window.Focus()
				}
			}
			openWebsiteAfterUpgrade(startInLightMode)
		})
	} else if shouldOpenWebsiteAfterUpgrade(isProductionBuild, startInLightMode, rt.AppVersionChanged(), rt.PreviousAppVersion(), version) {
		app.Event.OnApplicationEvent(events.Common.ApplicationStarted, func(_ *application.ApplicationEvent) {
			openWebsiteAfterUpgrade(startInLightMode)
		})
	}
	if initialSettings.AutoCheckUpdates {
		var startupCheckOnce sync.Once
		app.Event.OnApplicationEvent(events.Common.ApplicationStarted, func(_ *application.ApplicationEvent) {
			startupCheckOnce.Do(func() {
				updaterCtrl.TriggerSilentCheck()
			})
		})
	}
	// pending 预览的 LRU 驱逐只发生在后端，前端无从感知；被淘汰的 token 必须显式推给
	// 窗口，否则预览 404 与「文件消失」在前端不可区分。
	rt.SetPreviewEvictHandler(func(token string) {
		emitToCurrentWindow(windows, libraryService.PreviewRevokedEventName, []string{token})
	})

	lastLocalePref := initialSettings.Locale
	settingsService.OnChange(func(next settings.Settings) {
		rt.SetVideoThumbnailRandomFrame(next.VideoThumbnailRandomFrame)
		if mcpServer != nil {
			mcpServer.Reconcile(next.MCPEnabled, next.MCPPort)
		}
		application.InvokeAsync(func() {
			if next.Locale != lastLocalePref {
				lastLocalePref = next.Locale
				i18n.SyncPlatformAppLocale(i18n.Preference(next.Locale))
				webPreviews.RefreshLocaleOnUI()
			}
			desktopShell.SyncSettings()
		})
	})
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
		parsedFiles, parsedURLs := shell.ParseOpenedPaths(files)
		if len(parsedFiles) == 0 && len(parsedURLs) == 0 {
			return
		}
		application.InvokeAsync(func() {
			desktopShell.DeliverOpenedItems(parsedFiles, parsedURLs)
		})
	})
	app.Event.OnApplicationEvent(events.Common.ApplicationLaunchedWithUrl, func(event *application.ApplicationEvent) {
		if parsed, ok := shell.NormalizeHTTPURL(event.Context().URL()); ok {
			application.InvokeAsync(func() {
				desktopShell.DeliverOpenedItems(nil, []string{parsed})
			})
		}
	})

	// 资源库后台管线不注册为 Wails Service（ADR-0007 §2 的暴露面 allowlist）：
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
	rt.SetRSSEventHandler(func(ev coreLibrary.RSSFeedEvent) {
		emitToCurrentWindow(
			windows,
			libraryService.RSSFeedChangedEventName,
			libraryService.NewRSSFeedEventDTO(ev),
		)
	})
	// 异步启动目录对账与 fsnotify 监听，避免 Windows NTFS 初始全量扫描阻塞主窗口启动与首帧。
	go rt.Start(context.Background())
	var startExtensionsOnce sync.Once
	app.Event.OnApplicationEvent(events.Common.ApplicationStarted, func(_ *application.ApplicationEvent) {
		startExtensionsOnce.Do(func() {
			go extensionsService.StartAllEnabled(context.Background())
		})
	})
	if mcpServer != nil {
		mcpServer.Reconcile(initialSettings.MCPEnabled, initialSettings.MCPPort)
	}
	app.OnShutdown(func() {
		runShutdownStage("webPreviews.Shutdown", webPreviews.ShutdownOnUI)
		runShutdownStage("lifecycleHooks.Unregister", unregisterLifecycleHooks)
		runShutdownStage("extensionsService.Shutdown", func() {
			shutdownCtx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
			defer cancel()
			extensionsService.Shutdown(shutdownCtx)
		})
		// updater 与 MCP 彼此独立且均需在关闭库运行时前排空，并发收尾以缩短退出延迟。
		parallelStages := []shutdownStage{
			{name: "updaterCtrl.Shutdown", fn: updaterCtrl.Shutdown},
		}
		if mcpServer != nil {
			parallelStages = append(parallelStages, shutdownStage{
				name: "mcpServer.Close",
				fn:   mcpServer.Close,
			})
		}
		runParallelShutdownStages(parallelStages...)
		runShutdownStage("rt.Close", func() {
			if err := rt.Close(); err != nil {
				log.Printf("interweave: close library runtime failed: %v", err)
			}
		})
		runShutdownStage("dockPresence.shutdown", func() { _ = dockPresence.shutdown() })
	})

	return app.Run()
}
