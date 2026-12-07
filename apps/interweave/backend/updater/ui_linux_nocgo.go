//go:build linux && !cgo

package updater

// NewPlatformUI 在 CGO 禁用（如 purego 构建）时返回安全的无操作调度器。
func NewPlatformUI() UIAdapter {
	return newLinuxUIScheduler(nil)
}
