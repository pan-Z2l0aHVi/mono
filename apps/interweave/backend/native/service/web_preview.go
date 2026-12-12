package service

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"strings"
)

// WebPreviewOpener 在应用内新建独立原生浏览器窗口加载外部网页；由 main.go 注入 Wails 窗口宿主实现。
type WebPreviewOpener func(ctx context.Context, targetURL string, title string) error

// WithWebPreviewOpener 注入应用内网页预览窗口打开器。
func WithWebPreviewOpener(opener WebPreviewOpener) OSServiceOption {
	return func(s *OSService) {
		s.webPreviewOpener = opener
	}
}

// OpenWebPreview 打开一个独立原生网页窗口预览外部 HTTP(S) 页面，避免 iframe 受 X-Frame-Options / CSP 限制。
func (s *OSService) OpenWebPreview(ctx context.Context, targetURL string, title string) error {
	trimmed := strings.TrimSpace(targetURL)
	if trimmed == "" {
		return errors.New("web preview URL cannot be empty")
	}
	parsed, err := url.Parse(trimmed)
	if err != nil {
		return fmt.Errorf("invalid web preview URL: %w", err)
	}
	scheme := strings.ToLower(strings.TrimSpace(parsed.Scheme))
	if scheme != "http" && scheme != "https" {
		return fmt.Errorf("unsupported web preview URL scheme %q", parsed.Scheme)
	}
	if strings.TrimSpace(parsed.Hostname()) == "" {
		return errors.New("web preview URL must contain a valid host")
	}
	if s.webPreviewOpener == nil {
		return errors.New("web preview window is unavailable")
	}
	resolvedTitle := strings.TrimSpace(title)
	if resolvedTitle == "" {
		resolvedTitle = parsed.Hostname()
	}
	return s.webPreviewOpener(ctx, trimmed, resolvedTitle)
}
