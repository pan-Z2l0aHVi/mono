//go:build windows

package core

import (
	"os"
	"syscall"
)

// IsCloudPlaceholder 判断文件是否为 Windows 云盘未落盘占位文件（如 iCloud 照片、OneDrive 按需文件）。
// 仅读取 stat 元数据，不会触发云盘水合下载；后台扫描应跳过此类文件，避免静默下载或阻塞退出。
func IsCloudPlaceholder(info os.FileInfo) bool {
	if info == nil {
		return false
	}
	data, ok := info.Sys().(*syscall.Win32FileAttributeData)
	if !ok || data == nil {
		return false
	}
	return isWindowsCloudPlaceholderAttrs(data.FileAttributes)
}
