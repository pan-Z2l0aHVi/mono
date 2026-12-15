package service

import (
	"context"
	"errors"
	"net/url"
	"strings"
)

// WebPreviewController 定义单窗口原生网页预览的控制契约，由 main.go 注入 Wails 多窗口实现。
type WebPreviewController interface {
	Open(ctx context.Context, targetURL, title string) error
	Close(ctx context.Context) error
}

// WithWebPreviewController 注入单窗口网页预览控制器。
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

// validateWebPreviewURL 仅允许格式合法的 HTTP(S) 外部网页地址。
func validateWebPreviewURL(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", errors.New("web preview url is empty")
	}
	parsed, err := url.Parse(trimmed)
	if err != nil {
		return "", errors.New("web preview url is invalid")
	}
	scheme := strings.ToLower(strings.TrimSpace(parsed.Scheme))
	if scheme != "http" && scheme != "https" {
		return "", errors.New("web preview url must use http or https")
	}
	if strings.TrimSpace(parsed.Host) == "" {
		return "", errors.New("web preview url host is empty")
	}
	return parsed.String(), nil
}

// OpenWebPreview 在单个复用的 Wails 原生窗口中打开外部 HTTP(S) 页面。
func (s *OSService) OpenWebPreview(ctx context.Context, targetURL string, title string) error {
	normalized, err := validateWebPreviewURL(targetURL)
	if err != nil {
		return err
	}
	ctrl, err := s.requireWebPreview()
	if err != nil {
		return err
	}
	resolvedTitle := strings.TrimSpace(title)
	if resolvedTitle == "" {
		resolvedTitle = normalized
	}
	return ctrl.Open(ctx, normalized, resolvedTitle)
}

// CloseWebPreview 收起当前网页预览（宿主可隐藏复用并按空闲策略延迟回收）。
func (s *OSService) CloseWebPreview(ctx context.Context) error {
	ctrl, err := s.requireWebPreview()
	if err != nil {
		return nil
	}
	return ctrl.Close(ctx)
}
