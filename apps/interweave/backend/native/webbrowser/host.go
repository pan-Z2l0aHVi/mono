package webbrowser

import (
	"errors"
	"unsafe"
)

// ErrUnsupportedHost 表示当前平台或构建标签未启用原生多子 WebView 宿主。
var ErrUnsupportedHost = errors.New("native web browser host is unavailable on this platform/build")

// HostCallbacks 定义原生子 WebView 向 Go 编排层回报的异步事件回调。
// 所有回调必须由平台宿主在独立 goroutine 或非 UI 锁路径上投递，严禁在原生回调栈同步重入 Host。
type HostCallbacks struct {
	OnNavigationChanged func(tabID, url string, isSecure, canGoBack, canGoForward bool)
	OnTitleChanged      func(tabID, title string)
	OnProgressChanged   func(tabID string, progress float64, loading bool)
	OnLoadError         func(tabID string, tabErr TabError)
	OnNewTabRequested   func(sourceTabID, targetURL string, attachNative func(newTabID string))
	OnDownloadBlocked   func(tabID, targetURL, filename string)
	OnShortcut          func(action ShortcutAction)
}

// HostConfig 初始化平台原生多子 WebView 宿主所需的配置。
type HostConfig struct {
	PreviewNativeWindow unsafe.Pointer
	MainNativeWindow    unsafe.Pointer
	StorageDir          string
	StorageScopeID      string
	TopInsetDIP         int
	DarkAppearance      bool
	DevToolsEnabled     bool
	BlockedOrigins      []string
	Callbacks           HostCallbacks
}

// Host 抽象三端原生子 WebView 容器宿主；所有方法由上层统一在各平台 UI 主线程调用。
type Host interface {
	SyncBoundsToParent(mainNativeWindow unsafe.Pointer, insetDIP, minW, minH int) (applied bool, err error)
	SetPinned(pinned bool, mainNativeWindow unsafe.Pointer) error
	SetTopInset(topInsetDIP int) error
	SetDarkAppearance(dark bool) error
	SetContentVisible(visible bool) error

	CreateTab(tabID, initialURL string) error
	ActivateTab(tabID string) error
	CloseTab(tabID string) error
	CloseAllTabs() error

	Navigate(tabID, targetURL string) error
	GoBack(tabID string) error
	GoForward(tabID string) error
	Reload(tabID string) error
	Stop(tabID string) error
	AdjustZoom(tabID string, delta int) error

	Destroy() error
}

// NewHost 创建当前平台对应的原生多子 WebView 宿主实例。
func NewHost(cfg HostConfig) (Host, error) {
	if cfg.TopInsetDIP <= 0 {
		cfg.TopInsetDIP = DefaultTopInsetDIP
	}
	return newPlatformHost(cfg)
}
