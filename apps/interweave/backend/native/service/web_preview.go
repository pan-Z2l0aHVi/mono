package service

import (
	"context"
	"errors"
	"strings"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/webbrowser"
)

// WebPreviewController 定义应用内迷你浏览器预览窗口的完整控制契约，由 main.go 注入 Wails 宿主编排实现。
type WebPreviewController interface {
	Open(ctx context.Context, targetURL, title, resourceID string) error
	GetState(ctx context.Context) (webbrowser.BrowserSnapshot, error)
	NotifyFocusedResource(ctx context.Context, resourceID string) error
	CloseIfUnpinned(ctx context.Context) error
	Close(ctx context.Context) error
	SetPinned(ctx context.Context, pinned bool) (webbrowser.BrowserSnapshot, error)
	ActivateTab(ctx context.Context, tabID string) (webbrowser.BrowserSnapshot, error)
	CloseTab(ctx context.Context, tabID string) (webbrowser.BrowserSnapshot, error)
	CloseOtherTabs(ctx context.Context, tabID string) (webbrowser.BrowserSnapshot, error)
	GoBack(ctx context.Context, tabID string) error
	GoForward(ctx context.Context, tabID string) error
	Reload(ctx context.Context, tabID string) error
	Stop(ctx context.Context, tabID string) error
	RetryTab(ctx context.Context, tabID string) error
	OpenTabExternal(ctx context.Context, tabID string) error
	DismissNotice(ctx context.Context) (webbrowser.BrowserSnapshot, error)
	SetTheme(ctx context.Context, dark bool) error
	WindowAction(ctx context.Context, action webbrowser.WindowAction) error
}

// WithWebPreviewController 注入应用内迷你浏览器预览窗口控制器。
func WithWebPreviewController(ctrl WebPreviewController) OSServiceOption {
	return func(s *OSService) {
		s.webPreview = ctrl
	}
}

func (s *OSService) requireWebPreview() (WebPreviewController, error) {
	if s.webPreview == nil {
		return nil, errors.New("web preview window is unavailable")
	}
	return s.webPreview, nil
}

// OpenWebPreview 在独立迷你浏览器窗口中预览外部 HTTP(S) 页面，避免 iframe 受 X-Frame-Options / CSP 限制。
func (s *OSService) OpenWebPreview(ctx context.Context, targetURL string, title string, resourceID string) error {
	normalized, host, _, err := webbrowser.ValidateExternalURL(targetURL)
	if err != nil {
		return err
	}
	ctrl, err := s.requireWebPreview()
	if err != nil {
		return err
	}
	resolvedTitle := strings.TrimSpace(title)
	if resolvedTitle == "" {
		resolvedTitle = host
	}
	return ctrl.Open(ctx, normalized, resolvedTitle, strings.TrimSpace(resourceID))
}

// GetWebPreviewState 返回当前迷你浏览器会话快照，供预览窗 Chrome 首次挂载拉取。
func (s *OSService) GetWebPreviewState(ctx context.Context) (webbrowser.BrowserSnapshot, error) {
	ctrl, err := s.requireWebPreview()
	if err != nil {
		return webbrowser.BrowserSnapshot{Tabs: []webbrowser.TabState{}}, err
	}
	return ctrl.GetState(ctx)
}

// NotifyWebPreviewFocusedResource 通知后端主窗口当前聚焦资源变更；未 Pin 且目标不同时自动隐藏预览窗。
func (s *OSService) NotifyWebPreviewFocusedResource(ctx context.Context, resourceID string) error {
	ctrl, err := s.requireWebPreview()
	if err != nil {
		return nil
	}
	return ctrl.NotifyFocusedResource(ctx, strings.TrimSpace(resourceID))
}

// CloseWebPreviewIfUnpinned 在主窗口打开抽屉、进入多选或切换路由时自动隐藏未 Pin 的预览窗。
func (s *OSService) CloseWebPreviewIfUnpinned(ctx context.Context) error {
	ctrl, err := s.requireWebPreview()
	if err != nil {
		return nil
	}
	return ctrl.CloseIfUnpinned(ctx)
}

// CloseWebPreview 立即隐藏预览窗并销毁所有子标签页。
func (s *OSService) CloseWebPreview(ctx context.Context) error {
	ctrl, err := s.requireWebPreview()
	if err != nil {
		return nil
	}
	return ctrl.Close(ctx)
}

// SetWebPreviewPinned 切换预览窗 Pin（固定）状态；Pin 仅豁免自动关闭、不强制置顶。
func (s *OSService) SetWebPreviewPinned(ctx context.Context, pinned bool) (webbrowser.BrowserSnapshot, error) {
	ctrl, err := s.requireWebPreview()
	if err != nil {
		return webbrowser.BrowserSnapshot{Tabs: []webbrowser.TabState{}}, err
	}
	return ctrl.SetPinned(ctx, pinned)
}

// ActivateWebPreviewTab 切换激活指定标签页。
func (s *OSService) ActivateWebPreviewTab(ctx context.Context, tabID string) (webbrowser.BrowserSnapshot, error) {
	ctrl, err := s.requireWebPreview()
	if err != nil {
		return webbrowser.BrowserSnapshot{Tabs: []webbrowser.TabState{}}, err
	}
	return ctrl.ActivateTab(ctx, tabID)
}

// CloseWebPreviewTab 关闭指定标签页（若为末标签页则同时隐藏窗口）。
func (s *OSService) CloseWebPreviewTab(ctx context.Context, tabID string) (webbrowser.BrowserSnapshot, error) {
	ctrl, err := s.requireWebPreview()
	if err != nil {
		return webbrowser.BrowserSnapshot{Tabs: []webbrowser.TabState{}}, err
	}
	return ctrl.CloseTab(ctx, tabID)
}

// CloseOtherWebPreviewTabs 关闭除指定标签页外的其余全部标签页。
func (s *OSService) CloseOtherWebPreviewTabs(ctx context.Context, tabID string) (webbrowser.BrowserSnapshot, error) {
	ctrl, err := s.requireWebPreview()
	if err != nil {
		return webbrowser.BrowserSnapshot{Tabs: []webbrowser.TabState{}}, err
	}
	return ctrl.CloseOtherTabs(ctx, tabID)
}

func (s *OSService) WebPreviewGoBack(ctx context.Context, tabID string) error {
	ctrl, err := s.requireWebPreview()
	if err != nil {
		return err
	}
	return ctrl.GoBack(ctx, tabID)
}

func (s *OSService) WebPreviewGoForward(ctx context.Context, tabID string) error {
	ctrl, err := s.requireWebPreview()
	if err != nil {
		return err
	}
	return ctrl.GoForward(ctx, tabID)
}

func (s *OSService) WebPreviewReload(ctx context.Context, tabID string) error {
	ctrl, err := s.requireWebPreview()
	if err != nil {
		return err
	}
	return ctrl.Reload(ctx, tabID)
}

func (s *OSService) WebPreviewStop(ctx context.Context, tabID string) error {
	ctrl, err := s.requireWebPreview()
	if err != nil {
		return err
	}
	return ctrl.Stop(ctx, tabID)
}

func (s *OSService) WebPreviewRetryTab(ctx context.Context, tabID string) error {
	ctrl, err := s.requireWebPreview()
	if err != nil {
		return err
	}
	return ctrl.RetryTab(ctx, tabID)
}

func (s *OSService) OpenWebPreviewTabExternal(ctx context.Context, tabID string) error {
	ctrl, err := s.requireWebPreview()
	if err != nil {
		return err
	}
	return ctrl.OpenTabExternal(ctx, tabID)
}

func (s *OSService) DismissWebPreviewNotice(ctx context.Context) (webbrowser.BrowserSnapshot, error) {
	ctrl, err := s.requireWebPreview()
	if err != nil {
		return webbrowser.BrowserSnapshot{Tabs: []webbrowser.TabState{}}, err
	}
	return ctrl.DismissNotice(ctx)
}

func (s *OSService) SetWebPreviewTheme(ctx context.Context, dark bool) error {
	ctrl, err := s.requireWebPreview()
	if err != nil {
		return nil
	}
	return ctrl.SetTheme(ctx, dark)
}

func (s *OSService) WebPreviewWindowAction(ctx context.Context, action webbrowser.WindowAction) error {
	ctrl, err := s.requireWebPreview()
	if err != nil {
		return err
	}
	return ctrl.WindowAction(ctx, action)
}
