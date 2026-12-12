package webbrowser

import (
	"errors"
	"fmt"
	"net/url"
	"strings"
)

// ValidateExternalURL 校验外部网页预览入口 URL：仅允许 http/https 且必须包含合法 host，
// 并拦截 Interweave 本地 AssetServer Origin。
func ValidateExternalURL(raw string, blockedOrigins ...string) (normalized string, host string, isSecure bool, err error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", "", false, errors.New("web preview URL cannot be empty")
	}
	parsed, parseErr := url.Parse(trimmed)
	if parseErr != nil {
		return "", "", false, fmt.Errorf("invalid web preview URL: %w", parseErr)
	}
	scheme := strings.ToLower(strings.TrimSpace(parsed.Scheme))
	if scheme != "http" && scheme != "https" {
		return "", "", false, fmt.Errorf("unsupported web preview URL scheme %q", parsed.Scheme)
	}
	hostname := strings.TrimSpace(parsed.Hostname())
	if hostname == "" {
		return "", "", false, errors.New("web preview URL must contain a valid host")
	}
	if isBlockedOrigin(parsed, blockedOrigins) {
		return "", "", false, fmt.Errorf("blocked web preview origin %q", parsed.Host)
	}
	return trimmed, hostname, scheme == "https", nil
}

// IsAllowedNavigationURL 校验子 WebView 主框架跳转目标是否符合安全白名单。
func IsAllowedNavigationURL(raw string, allowAboutBlank bool, blockedOrigins ...string) bool {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return false
	}
	if allowAboutBlank && strings.EqualFold(trimmed, "about:blank") {
		return true
	}
	_, _, _, err := ValidateExternalURL(trimmed, blockedOrigins...)
	return err == nil
}

// SanitizeURLForLog 剥离 URL 的 query、fragment 与 userinfo，防止 token 等敏感参数泄露到日志。
func SanitizeURLForLog(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	parsed, err := url.Parse(trimmed)
	if err != nil {
		return "<invalid-url>"
	}
	parsed.User = nil
	parsed.RawQuery = ""
	parsed.ForceQuery = false
	parsed.Fragment = ""
	parsed.RawFragment = ""
	return parsed.String()
}

// ExtractDisplayHost 提取用于地址栏高亮展示的主机名（去掉 www. 前缀的冗余展示留给前端，这里返回规范化 hostname）。
func ExtractDisplayHost(raw string) string {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return ""
	}
	return strings.TrimSpace(parsed.Hostname())
}

func isBlockedOrigin(parsed *url.URL, blockedOrigins []string) bool {
	if parsed == nil {
		return true
	}
	hostname := strings.ToLower(strings.TrimSpace(parsed.Hostname()))
	if hostname == "wails.localhost" || strings.HasSuffix(hostname, ".wails.localhost") {
		return true
	}
	origin := strings.ToLower(parsed.Scheme + "://" + parsed.Host)
	for _, blocked := range blockedOrigins {
		b := strings.ToLower(strings.TrimRight(strings.TrimSpace(blocked), "/"))
		if b != "" && origin == b {
			return true
		}
	}
	return false
}
