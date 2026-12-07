//go:build !darwin && !windows && !linux

package clipboard

import "context"

// HTML 剪贴板在 macOS、Windows 与 Linux 上实现。其余平台返回空内容而不是错误：
// HTML 是多链接提取的增强，缺失时前端仍可全文扫描纯文本。
func readClipboardHTML(context.Context) (string, string, error) {
	return "", "", nil
}
