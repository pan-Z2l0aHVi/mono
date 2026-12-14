//go:build !windows

package core

import "os"

// IsCloudPlaceholder 在非 Windows 平台默认返回 false。
func IsCloudPlaceholder(info os.FileInfo) bool {
	return false
}
