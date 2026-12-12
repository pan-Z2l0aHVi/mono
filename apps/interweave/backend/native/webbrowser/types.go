package webbrowser

import "time"

// DefaultMaxTabs 迷你浏览器单窗口允许的最大标签页数量。
const DefaultMaxTabs = 12

// DefaultTopInsetDIP Chrome 合并顶栏固定高度（逻辑像素：36px 窗口+Tab栏 + 34px 导航地址栏）。
const DefaultTopInsetDIP = 70

// TabStatus 描述单个子 WebView 标签页的加载状态。
type TabStatus string

const (
	TabStatusLoading TabStatus = "loading"
	TabStatusReady   TabStatus = "ready"
	TabStatusError   TabStatus = "error"
)

// TabError 描述子 WebView 加载失败或进程异常退出时的可恢复错误信息。
type TabError struct {
	Code        int    `json:"code"`
	Message     string `json:"message"`
	FailedURL   string `json:"failedUrl"`
	Recoverable bool   `json:"recoverable"`
}

// TabState 描述单个标签页向 Chrome 前端同步的状态。
type TabState struct {
	ID           string    `json:"id"`
	URL          string    `json:"url"`
	DisplayHost  string    `json:"displayHost"`
	Title        string    `json:"title"`
	Status       TabStatus `json:"status"`
	Progress     float64   `json:"progress"`
	CanGoBack    bool      `json:"canGoBack"`
	CanGoForward bool      `json:"canGoForward"`
	IsSecure     bool      `json:"isSecure"`
	Error        *TabError `json:"error,omitempty"`
}

// NoticeKind 区分顶栏轻量提示类型。
type NoticeKind string

const (
	NoticeKindDownloadBlocked NoticeKind = "download_blocked"
	NoticeKindTabEvicted      NoticeKind = "tab_evicted"
)

// Notice 描述需要向预览窗 Chrome 展示的一次性提示（例如下载拦截提示外部打开、标签达上限淘汰提示）。
type Notice struct {
	Kind      NoticeKind `json:"kind"`
	Message   string     `json:"message"`
	URL       string     `json:"url,omitempty"`
	Timestamp int64      `json:"timestamp"`
}

// NewNotice 创建一个带当前时间戳的提示对象。
func NewNotice(kind NoticeKind, message, targetURL string) *Notice {
	return &Notice{
		Kind:      kind,
		Message:   message,
		URL:       targetURL,
		Timestamp: time.Now().UnixMilli(),
	}
}

// BrowserSnapshot 是 Go 状态机推送给预览窗 Chrome 前端的完整只读快照。
type BrowserSnapshot struct {
	Visible          bool       `json:"visible"`
	Pinned           bool       `json:"pinned"`
	SourceResourceID string     `json:"sourceResourceId"`
	ActiveTabID      string     `json:"activeTabId"`
	Tabs             []TabState `json:"tabs"`
	MaxTabs          int        `json:"maxTabs"`
	Notice           *Notice    `json:"notice,omitempty"`
}

// WindowAction 标识预览窗顶栏自定义窗口控制按钮触发的窗口操作。
type WindowAction string

const (
	WindowActionMinimize       WindowAction = "minimize"
	WindowActionToggleMaximize WindowAction = "toggle_maximize"
	WindowActionClose          WindowAction = "close"
)

// ShortcutAction 标识三端原生宿主从子 WebView 截获的浏览器级快捷键动作。
type ShortcutAction string

const (
	ShortcutCloseTab    ShortcutAction = "close_tab"
	ShortcutReload      ShortcutAction = "reload"
	ShortcutGoBack      ShortcutAction = "go_back"
	ShortcutGoForward   ShortcutAction = "go_forward"
	ShortcutPrevTab     ShortcutAction = "prev_tab"
	ShortcutNextTab     ShortcutAction = "next_tab"
	ShortcutCopyURL     ShortcutAction = "copy_url"
	ShortcutZoomIn      ShortcutAction = "zoom_in"
	ShortcutZoomOut     ShortcutAction = "zoom_out"
	ShortcutZoomReset   ShortcutAction = "zoom_reset"
	ShortcutCloseWindow ShortcutAction = "close_window"
)

// Bounds 表示逻辑像素（DIP）下的矩形窗口几何。
type Bounds struct {
	X      int
	Y      int
	Width  int
	Height int
}
