//go:build !darwin && !windows && !linux

package clipboard

import "context"

// 文本剪贴板在 macOS、Windows 与 Linux 上实现。其余平台显式报不支持，不静默返回空串——
// 静默成功会让「粘贴为纯文本」看起来工作但什么也没贴。
func readClipboardText(context.Context) (string, error) {
	return "", unsupportedClipboardTextError()
}

func writeClipboardText(context.Context, string) error {
	return unsupportedClipboardTextError()
}
