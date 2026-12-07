package urlkind

import (
	"net/url"
	"strings"
)

// IsHTTPURL 判断 target 是否为带 host 的 http/https 链接。
// 原生能力用它区分「网页链接」与「本地文件路径」，不发起网络请求。
func IsHTTPURL(raw string) bool {
	parsed, err := url.Parse(raw)
	if err != nil || parsed.Host == "" {
		return false
	}
	switch strings.ToLower(parsed.Scheme) {
	case "http", "https":
		return true
	default:
		return false
	}
}
