package opener

import "context"

// OpenExternal 把目标交给操作系统默认应用打开，Interweave 不接管外部内容。
func OpenExternal(ctx context.Context, target string) error {
	return openExternalPlatform(ctx, target)
}

// ShowInFileManager 在系统文件管理器中定位文件，不修改文件系统内容。
func ShowInFileManager(ctx context.Context, filePath string) error {
	return showInFileManagerPlatform(ctx, filePath)
}
