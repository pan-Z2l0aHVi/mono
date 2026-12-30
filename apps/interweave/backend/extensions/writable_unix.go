//go:build !windows

package extensions

import (
	"os"
	"path/filepath"

	"golang.org/x/sys/unix"
)

// isLocalFileWritable 使用 unix.Access 以零副作用（不打开文件描述符、不触发 IN_CLOSE_WRITE）
// 检查目标文件及父目录是否可写，匹配 atomicfile.WriteFile 的实际落盘前提。
func isLocalFileWritable(localPath string, info os.FileInfo) bool {
	if os.Geteuid() == 0 && info.Mode().Perm()&0o222 == 0 {
		return false
	}
	if err := unix.Access(localPath, unix.W_OK); err != nil {
		return false
	}
	if err := unix.Access(filepath.Dir(localPath), unix.W_OK|unix.X_OK); err != nil {
		return false
	}
	return true
}
