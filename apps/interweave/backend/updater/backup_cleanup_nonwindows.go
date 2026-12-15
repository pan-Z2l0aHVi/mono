//go:build !windows

package updater

// CleanupStaleBackup 在非 Windows 平台为空操作（macOS 在同一提权事务内立即删除 .bak）。
func CleanupStaleBackup() {}

func runCleanupBackup(args CleanupBackupArgs) error {
	return nil
}
