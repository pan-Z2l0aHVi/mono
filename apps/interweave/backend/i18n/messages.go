package i18n

import "fmt"

// Key 是 Go 侧双语文案的强类型键。
type Key string

const (
	// App
	KeyAppDescription Key = "app.description"

	// Tray
	KeyTrayMainWindow Key = "tray.mainWindow"
	KeyTrayLightMode  Key = "tray.lightMode"
	KeyTrayEnableMCP  Key = "tray.enableMCP"
	KeyTrayQuit       Key = "tray.quit"

	// Menu
	KeyMenuAbout            Key = "menu.about"
	KeyMenuCheckForUpdates  Key = "menu.checkForUpdates"
	KeyMenuServices         Key = "menu.services"
	KeyMenuSettings         Key = "menu.settings"
	KeyMenuHideApp          Key = "menu.hideApp"
	KeyMenuHideOthers       Key = "menu.hideOthers"
	KeyMenuShowAll          Key = "menu.showAll"
	KeyMenuQuit             Key = "menu.quit"
	KeyMenuFile             Key = "menu.file"
	KeyMenuImportResource   Key = "menu.importResource"
	KeyMenuImportFrom       Key = "menu.importFrom"
	KeyMenuClipboard        Key = "menu.clipboard"
	KeyMenuLink             Key = "menu.link"
	KeyMenuExport           Key = "menu.export"
	KeyMenuEdit             Key = "menu.edit"
	KeyMenuUndo             Key = "menu.undo"
	KeyMenuRedo             Key = "menu.redo"
	KeyMenuCut              Key = "menu.cut"
	KeyMenuCopy             Key = "menu.copy"
	KeyMenuCopyAsPlainText  Key = "menu.copyAsPlainText"
	KeyMenuPaste            Key = "menu.paste"
	KeyMenuPasteAsPlainText Key = "menu.pasteAsPlainText"
	KeyMenuDelete           Key = "menu.delete"
	KeyMenuSelectAll        Key = "menu.selectAll"
	KeyMenuView             Key = "menu.view"
	KeyMenuReload           Key = "menu.reload"
	KeyMenuZoomIn           Key = "menu.zoomIn"
	KeyMenuZoomOut          Key = "menu.zoomOut"
	KeyMenuZoomReset        Key = "menu.zoomReset"
	KeyMenuToggleSidebar    Key = "menu.toggleSidebar"
	KeyMenuToggleFilterBar  Key = "menu.toggleFilterBar"
	KeyMenuSearch           Key = "menu.search"
	KeyMenuBack             Key = "menu.back"
	KeyMenuForward          Key = "menu.forward"
	KeyMenuWindow           Key = "menu.window"
	KeyMenuToggleWindowMode Key = "menu.toggleWindowMode"
	KeyMenuMinimise         Key = "menu.minimise"
	KeyMenuMaximise         Key = "menu.maximise"
	KeyMenuCloseWindow      Key = "menu.closeWindow"
	KeyMenuZoomWindow       Key = "menu.zoomWindow"
	KeyMenuFullscreen       Key = "menu.fullscreen"
	KeyMenuBringAllToFront  Key = "menu.bringAllToFront"
	KeyMenuHelp             Key = "menu.help"
	KeyMenuDocumentation    Key = "menu.documentation"

	// Settings presets & warnings
	KeySettingsAccentBlue   Key = "settings.accent.blue"
	KeySettingsAccentPurple Key = "settings.accent.purple"
	KeySettingsAccentPink   Key = "settings.accent.pink"
	KeySettingsAccentRed    Key = "settings.accent.red"
	KeySettingsAccentOrange Key = "settings.accent.orange"
	KeySettingsAccentYellow Key = "settings.accent.yellow"
	KeySettingsAccentGreen  Key = "settings.accent.green"
	KeySettingsAccentGray   Key = "settings.accent.gray"

	KeySettingsZoom90  Key = "settings.zoom.90"
	KeySettingsZoom100 Key = "settings.zoom.100"
	KeySettingsZoom110 Key = "settings.zoom.110"
	KeySettingsZoom120 Key = "settings.zoom.120"

	KeySettingsWarnAppearance      Key = "settings.warn.appearance"
	KeySettingsWarnAccent          Key = "settings.warn.accent"
	KeySettingsWarnZoom            Key = "settings.warn.zoom"
	KeySettingsWarnLocale          Key = "settings.warn.locale"
	KeySettingsWarnMCPPort         Key = "settings.warn.mcpPort"
	KeySettingsWarnReadFailed      Key = "settings.warn.readFailed"
	KeySettingsWarnParseError      Key = "settings.warn.parseError"
	KeySettingsErrSaveFailed       Key = "settings.err.saveFailed"
	KeySettingsErrInvalidMCPPort   Key = "settings.err.invalidMCPPort"
	KeySettingsErrAutoLaunchFailed Key = "settings.err.autoLaunchFailed"

	// Library errors
	KeyLibraryErrURLProbeInconclusive Key = "library.err.urlProbeInconclusive"

	// Updater UI & state machine
	KeyUpdaterWindowTitle                 Key = "updater.windowTitle"
	KeyUpdaterBtnCancel                   Key = "updater.btn.cancel"
	KeyUpdaterBtnOK                       Key = "updater.btn.ok"
	KeyUpdaterBtnInstallUpdate            Key = "updater.btn.installUpdate"
	KeyUpdaterBtnLater                    Key = "updater.btn.later"
	KeyUpdaterBtnRestartAndInstall        Key = "updater.btn.restartAndInstall"
	KeyUpdaterBtnOpenPackage              Key = "updater.btn.openPackage"
	KeyUpdaterBtnOpenDownloads            Key = "updater.btn.openDownloads"
	KeyUpdaterBtnClose                    Key = "updater.btn.close"
	KeyUpdaterLinkFullNotes               Key = "updater.link.fullNotes"
	KeyUpdaterCheckingTitle               Key = "updater.checking.title"
	KeyUpdaterCheckingMessage             Key = "updater.checking.message"
	KeyUpdaterUpToDateTitle               Key = "updater.upToDate.title"
	KeyUpdaterUpToDateMessage             Key = "updater.upToDate.message"
	KeyUpdaterDefaultNotes                Key = "updater.defaultNotes"
	KeyUpdaterAvailableTitle              Key = "updater.available.title"
	KeyUpdaterAvailableMessage            Key = "updater.available.message"
	KeyUpdaterDownloadingTitle            Key = "updater.downloading.title"
	KeyUpdaterDownloadProgressUnknown     Key = "updater.downloading.progressUnknown"
	KeyUpdaterDownloadProgressKnown       Key = "updater.downloading.progressKnown"
	KeyUpdaterInstallingTitle             Key = "updater.installing.title"
	KeyUpdaterInstallingMessage           Key = "updater.installing.message"
	KeyUpdaterReadyTitle                  Key = "updater.ready.title"
	KeyUpdaterReadyMessage                Key = "updater.ready.message"
	KeyUpdaterReadyExternalMessage        Key = "updater.ready.externalMessage"
	KeyUpdaterExternalOpenedTitle         Key = "updater.externalOpened.title"
	KeyUpdaterExternalOpenedMessage       Key = "updater.externalOpened.message"
	KeyUpdaterErrorTitle                  Key = "updater.error.title"
	KeyUpdaterErrNotInitialized           Key = "updater.err.notInitialized"
	KeyUpdaterErrDevBuild                 Key = "updater.err.devBuild"
	KeyUpdaterErrVerifyFailed             Key = "updater.err.verifyFailed"
	KeyUpdaterErrUnsupportedPlatform      Key = "updater.err.unsupportedPlatform"
	KeyUpdaterErrCheckPermFailed          Key = "updater.err.checkPermFailed"
	KeyUpdaterErrReadOnlyTarget           Key = "updater.err.readOnlyTarget"
	KeyUpdaterErrInstallFailed            Key = "updater.err.installFailed"
	KeyUpdaterErrRateLimited              Key = "updater.err.rateLimited"
	KeyUpdaterErrNoReleaseFound           Key = "updater.err.noReleaseFound"
	KeyUpdaterErrIncompleteRelease        Key = "updater.err.incompleteRelease"
	KeyUpdaterErrPlatformAssetUnavailable Key = "updater.err.platformAssetUnavailable"
	KeyUpdaterErrInsufficientDisk         Key = "updater.err.insufficientDisk"
	KeyUpdaterErrAuthCanceled             Key = "updater.err.authCanceled"
)

type entry struct {
	zhCN string
	en   string
}

var catalog = map[Key]entry{
	// App
	KeyAppDescription: {
		zhCN: "Interweave %s 桌面应用",
		en:   "Interweave %s Desktop App",
	},

	// Tray
	KeyTrayMainWindow: {zhCN: "主界面", en: "Main Window"},
	KeyTrayLightMode:  {zhCN: "轻量模式", en: "Light Mode"},
	KeyTrayEnableMCP:  {zhCN: "启用 MCP 服务", en: "Enable MCP Server"},
	KeyTrayQuit:       {zhCN: "退出 Interweave", en: "Quit Interweave"},

	// Menu
	KeyMenuAbout:            {zhCN: "关于 Interweave", en: "About Interweave"},
	KeyMenuCheckForUpdates:  {zhCN: "检查更新", en: "Check for Updates…"},
	KeyMenuServices:         {zhCN: "服务", en: "Services"},
	KeyMenuSettings:         {zhCN: "设置…", en: "Settings…"},
	KeyMenuHideApp:          {zhCN: "隐藏 Interweave", en: "Hide Interweave"},
	KeyMenuHideOthers:       {zhCN: "隐藏其他", en: "Hide Others"},
	KeyMenuShowAll:          {zhCN: "全部显示", en: "Show All"},
	KeyMenuQuit:             {zhCN: "退出 Interweave", en: "Quit Interweave"},
	KeyMenuFile:             {zhCN: "文件", en: "File"},
	KeyMenuImportResource:   {zhCN: "导入资源", en: "Import Resource"},
	KeyMenuImportFrom:       {zhCN: "导入来自…", en: "Import From"},
	KeyMenuClipboard:        {zhCN: "剪切板", en: "Clipboard"},
	KeyMenuLink:             {zhCN: "链接", en: "Link"},
	KeyMenuExport:           {zhCN: "导出…", en: "Export…"},
	KeyMenuEdit:             {zhCN: "编辑", en: "Edit"},
	KeyMenuUndo:             {zhCN: "撤销", en: "Undo"},
	KeyMenuRedo:             {zhCN: "重做", en: "Redo"},
	KeyMenuCut:              {zhCN: "剪切", en: "Cut"},
	KeyMenuCopy:             {zhCN: "复制", en: "Copy"},
	KeyMenuCopyAsPlainText:  {zhCN: "复制为纯文本", en: "Copy as Plain Text"},
	KeyMenuPaste:            {zhCN: "粘贴", en: "Paste"},
	KeyMenuPasteAsPlainText: {zhCN: "粘贴为纯文本", en: "Paste as Plain Text"},
	KeyMenuDelete:           {zhCN: "删除", en: "Delete"},
	KeyMenuSelectAll:        {zhCN: "全选", en: "Select All"},
	KeyMenuView:             {zhCN: "显示", en: "View"},
	KeyMenuReload:           {zhCN: "刷新", en: "Reload"},
	KeyMenuZoomIn:           {zhCN: "放大", en: "Zoom In"},
	KeyMenuZoomOut:          {zhCN: "缩小", en: "Zoom Out"},
	KeyMenuZoomReset:        {zhCN: "默认缩放", en: "Actual Size"},
	KeyMenuToggleSidebar:    {zhCN: "切换侧边栏", en: "Toggle Sidebar"},
	KeyMenuToggleFilterBar:  {zhCN: "切换筛选栏", en: "Toggle Filter Bar"},
	KeyMenuSearch:           {zhCN: "搜索", en: "Search"},
	KeyMenuBack:             {zhCN: "后退", en: "Back"},
	KeyMenuForward:          {zhCN: "前进", en: "Forward"},
	KeyMenuWindow:           {zhCN: "窗口", en: "Window"},
	KeyMenuToggleWindowMode: {zhCN: "切换窗口模式", en: "Toggle Window Mode"},
	KeyMenuMinimise:         {zhCN: "最小化", en: "Minimize"},
	KeyMenuMaximise:         {zhCN: "最大化", en: "Maximize"},
	KeyMenuCloseWindow:      {zhCN: "关闭窗口", en: "Close Window"},
	KeyMenuZoomWindow:       {zhCN: "缩放", en: "Zoom"},
	KeyMenuFullscreen:       {zhCN: "全屏", en: "Enter Full Screen"},
	KeyMenuBringAllToFront:  {zhCN: "前置全部窗口", en: "Bring All to Front"},
	KeyMenuHelp:             {zhCN: "帮助", en: "Help"},
	KeyMenuDocumentation:    {zhCN: "Interweave 文档", en: "Interweave Documentation"},

	// Settings presets & warnings
	KeySettingsAccentBlue:   {zhCN: "蓝", en: "Blue"},
	KeySettingsAccentPurple: {zhCN: "紫", en: "Purple"},
	KeySettingsAccentPink:   {zhCN: "粉", en: "Pink"},
	KeySettingsAccentRed:    {zhCN: "红", en: "Red"},
	KeySettingsAccentOrange: {zhCN: "橙", en: "Orange"},
	KeySettingsAccentYellow: {zhCN: "黄", en: "Yellow"},
	KeySettingsAccentGreen:  {zhCN: "绿", en: "Green"},
	KeySettingsAccentGray:   {zhCN: "灰", en: "Gray"},

	KeySettingsZoom90:  {zhCN: "高效", en: "Compact"},
	KeySettingsZoom100: {zhCN: "标准", en: "Standard"},
	KeySettingsZoom110: {zhCN: "舒适", en: "Comfortable"},
	KeySettingsZoom120: {zhCN: "关怀", en: "Large"},

	KeySettingsWarnAppearance: {
		zhCN: "外观设置 %q 不在允许范围内，已回落到 %s",
		en:   "Appearance setting %q is invalid and has been reset to %s",
	},
	KeySettingsWarnAccent: {
		zhCN: "强调色 %q 不在色板内，已回落到默认色",
		en:   "Accent color %q is not in the palette and has been reset to the default",
	},
	KeySettingsWarnZoom: {
		zhCN: "界面缩放 %d%% 不在档位内，已回落到 %d%%",
		en:   "Interface zoom %d%% is invalid and has been reset to %d%%",
	},
	KeySettingsWarnLocale: {
		zhCN: "界面语言 %q 不在允许范围内，已回落到 %s",
		en:   "Interface language %q is invalid and has been reset to %s",
	},
	KeySettingsWarnReadFailed: {
		zhCN: "读取设置失败，已回落到默认设置：%v",
		en:   "Failed to read settings, reverted to defaults: %v",
	},
	KeySettingsWarnParseError: {
		zhCN: "设置内容无法解析，已回落到默认设置：%v",
		en:   "Failed to parse settings, reverted to defaults: %v",
	},
	KeySettingsWarnMCPPort: {
		zhCN: "MCP 端口 %d 不在允许范围内（1024–65535），已回落到默认端口 %d",
		en:   "MCP port %d is out of range (1024-65535) and has been reset to %d",
	},
	KeySettingsErrSaveFailed: {
		zhCN: "保存设置失败：%w",
		en:   "Failed to save settings: %w",
	},
	KeySettingsErrInvalidMCPPort: {
		zhCN: "MCP 端口必须在 1024 到 65535 之间（收到 %d）",
		en:   "MCP port must be between 1024 and 65535 (got %d)",
	},
	KeySettingsErrAutoLaunchFailed: {
		zhCN: "更新开机自启设置失败：%w",
		en:   "Failed to update launch at startup setting: %w",
	},

	// Library errors
	KeyLibraryErrURLProbeInconclusive: {
		zhCN: "暂时无法检测（网络不可达），已保留原状态",
		en:   "Unable to check right now (network unreachable); previous status kept",
	},

	// Updater UI & state machine
	KeyUpdaterWindowTitle:          {zhCN: "软件更新", en: "Software Update"},
	KeyUpdaterBtnCancel:            {zhCN: "取消", en: "Cancel"},
	KeyUpdaterBtnOK:                {zhCN: "好", en: "OK"},
	KeyUpdaterBtnInstallUpdate:     {zhCN: "安装更新", en: "Install Update"},
	KeyUpdaterBtnLater:             {zhCN: "稍后", en: "Later"},
	KeyUpdaterBtnRestartAndInstall: {zhCN: "安装并重启", en: "Install & Restart"},
	KeyUpdaterBtnOpenPackage:       {zhCN: "打开安装包", en: "Open Package"},
	KeyUpdaterBtnOpenDownloads:     {zhCN: "打开下载页", en: "Open Downloads"},
	KeyUpdaterBtnClose:             {zhCN: "关闭", en: "Close"},
	KeyUpdaterLinkFullNotes:        {zhCN: "查看完整更新日志", en: "View Full Release Notes"},
	KeyUpdaterCheckingTitle:        {zhCN: "正在检查更新…", en: "Checking for Updates…"},
	KeyUpdaterCheckingMessage:      {zhCN: "当前版本 v%s", en: "Current version v%s"},
	KeyUpdaterUpToDateTitle:        {zhCN: "Interweave 已是最新版本", en: "Interweave is Up to Date"},
	KeyUpdaterUpToDateMessage:      {zhCN: "当前版本 v%s 已是最新正式版。", en: "Version v%s is the latest release."},
	KeyUpdaterDefaultNotes:         {zhCN: "本次更新包含稳定性改进与问题修复。", en: "This update includes stability improvements and bug fixes."},
	KeyUpdaterAvailableTitle:       {zhCN: "发现新版本 Interweave v%s", en: "Interweave v%s is Available"},
	KeyUpdaterAvailableMessage:     {zhCN: "当前版本 v%s，新版本 v%s 已可供安装。", en: "Version v%s is available (you have v%s)."},
	KeyUpdaterDownloadingTitle:     {zhCN: "正在下载 Interweave v%s…", en: "Downloading Interweave v%s…"},
	KeyUpdaterDownloadProgressUnknown: {
		zhCN: "已下载 %s…",
		en:   "Downloaded %s…",
	},
	KeyUpdaterDownloadProgressKnown: {
		zhCN: "已下载 %s / %s（%d%%）",
		en:   "Downloaded %s / %s (%d%%)",
	},
	KeyUpdaterInstallingTitle: {
		zhCN: "正在准备安装更新…",
		en:   "Preparing to Install Update…",
	},
	KeyUpdaterInstallingMessage: {
		zhCN: "请稍候，如弹出系统管理员授权框请确认以完成替换。",
		en:   "Please wait. Confirm any administrator prompt to complete the installation.",
	},
	KeyUpdaterReadyTitle: {
		zhCN: "Interweave v%s 已准备就绪",
		en:   "Interweave v%s is Ready to Install",
	},
	KeyUpdaterReadyMessage: {
		zhCN: "安装包已通过完整性校验，重启后即可使用新版本。",
		en:   "The update package passed verification. Restart to use the new version.",
	},
	KeyUpdaterReadyExternalMessage: {
		zhCN: "安装包已通过完整性校验，点击「打开安装包」交由系统安装器安装。",
		en:   "The update package passed verification. Click Open Package to launch your system installer.",
	},
	KeyUpdaterExternalOpenedTitle: {
		zhCN: "已打开安装包",
		en:   "Installer Package Opened",
	},
	KeyUpdaterExternalOpenedMessage: {
		zhCN: "安装包已保存至 %s，请按系统安装器提示完成更新。",
		en:   "The package has been saved to %s. Follow your system installer to finish updating.",
	},
	KeyUpdaterErrorTitle: {
		zhCN: "更新失败",
		en:   "Update Failed",
	},
	KeyUpdaterErrNotInitialized: {
		zhCN: "更新服务未初始化",
		en:   "Update service is not initialized",
	},
	KeyUpdaterErrDevBuild: {
		zhCN: "当前为开发态构建，不支持原地替换更新，请通过源码重新构建。",
		en:   "In-place updates are not supported in development builds. Please rebuild from source.",
	},
	KeyUpdaterErrVerifyFailed: {
		zhCN: "校验安装包内容失败: %v",
		en:   "Failed to verify update package: %v",
	},
	KeyUpdaterErrUnsupportedPlatform: {
		zhCN: "当前平台不支持原地自动安装，请前往发布页手动下载。",
		en:   "Automatic in-place installation is not supported on this platform. Please download manually from the releases page.",
	},
	KeyUpdaterErrCheckPermFailed: {
		zhCN: "检查安装目录权限失败: %v",
		en:   "Failed to check installation directory permissions: %v",
	},
	KeyUpdaterErrReadOnlyTarget: {
		zhCN: "当前从只读卷或隔离路径运行，无法原地替换。已为您打开下载好的安装包，请手动完成安装。",
		en:   "Running from a read-only volume or translocated path, so in-place update is unavailable. The downloaded installer has been opened for manual installation.",
	},
	KeyUpdaterErrInstallFailed: {
		zhCN: "安装更新失败: %v",
		en:   "Failed to install update: %v",
	},
	KeyUpdaterErrRateLimited: {
		zhCN: "GitHub API 请求频率超限，请稍后重试或直接打开发布页下载",
		en:   "GitHub API rate limit exceeded. Please try again later or download from the releases page.",
	},
	KeyUpdaterErrNoReleaseFound: {
		zhCN: "未在最近发布记录中找到 Interweave 正式版，请打开发布页确认",
		en:   "No recent Interweave release found. Please check the releases page.",
	},
	KeyUpdaterErrIncompleteRelease: {
		zhCN: "最新版本发布文件尚未上传完整，请稍后重试",
		en:   "The latest release assets are still being uploaded. Please try again later.",
	},
	KeyUpdaterErrPlatformAssetUnavailable: {
		zhCN: "最新版本暂未提供当前平台的安装包，请前往发布页查看。",
		en:   "The latest release does not include an installer for this platform yet. Please check the releases page.",
	},
	KeyUpdaterErrInsufficientDisk: {
		zhCN: "磁盘可用空间不足，请清理空间后重试",
		en:   "Insufficient disk space. Please free up space and try again.",
	},
	KeyUpdaterErrAuthCanceled: {
		zhCN: "用户已取消管理员授权",
		en:   "Administrator authorization was canceled.",
	},
}

// T 返回指定语种下 key 对应的文案。未知语种按 zh-CN 处理，未知 key 返回 key 本身。
func T(locale Locale, key Key) string {
	item, ok := catalog[key]
	if !ok {
		return string(key)
	}
	if locale == En {
		return item.en
	}
	return item.zhCN
}

// Tf 返回指定语种下格式化后的文案。
func Tf(locale Locale, key Key, args ...any) string {
	return fmt.Sprintf(T(locale, key), args...)
}

// Errorf 返回指定语种下带 %w 包装能力的格式化错误。
func Errorf(locale Locale, key Key, args ...any) error {
	return fmt.Errorf(T(locale, key), args...)
}
