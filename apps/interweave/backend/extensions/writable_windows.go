//go:build windows

package extensions

import "os"

// isLocalFileWritable 检查 Windows 文件的 FILE_ATTRIBUTE_READONLY 映射位，
// 不打开文件句柄以避免触发共享锁误判；NTFS ACL 拒绝写入由 WriteResourceText 捕获 os.ErrPermission 兜底。
func isLocalFileWritable(_ string, info os.FileInfo) bool {
	return info.Mode().Perm()&0o200 != 0
}
