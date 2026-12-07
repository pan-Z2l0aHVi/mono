//go:build darwin

package service

import (
	"unsafe"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/scopedpicker"
)

// StartScopedOpenPanelSheet 在 macOS 上弹出限定根目录的异步文件选择面板。
func StartScopedOpenPanelSheet(parentWindow unsafe.Pointer, opts ScopedPickerOptions) (<-chan ScopedPickerResult, error) {
	return scopedpicker.StartScopedOpenPanelSheet(parentWindow, opts)
}
