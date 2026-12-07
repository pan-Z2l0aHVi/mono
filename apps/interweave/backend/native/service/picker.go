package service

import (
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/picker"
)

// ScopedPickerOptions 描述限定根目录范围的原生文件/文件夹选择面板配置。
type ScopedPickerOptions = picker.ScopedPickerOptions

// ScopedPickerResult 表示原生选择器一次异步弹层的选择结果。
type ScopedPickerResult = picker.ScopedPickerResult

// ResolveScopedPickerMode 将外部传入的 mode 规范化为合法闭集。
func ResolveScopedPickerMode(mode string) (canChooseFiles bool, canChooseDirs bool) {
	return picker.ResolveScopedPickerMode(mode)
}
