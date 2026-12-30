package service

import (
	"context"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/openwith"
)

// DefaultOpenWith 返回操作系统为 target 选定的默认应用显示名。
//
// http/https 链接取默认浏览器，其余按本地文件路径取默认打开方式。只读取系统关联，
// 不枚举可选应用，也不启动任何进程；真正打开仍走 OpenExternal。
func (s *OSService) DefaultOpenWith(ctx context.Context, target string) (string, error) {
	return openwith.DefaultName(ctx, target)
}

// DefaultOpenWithIcon 返回操作系统为 target 选定的默认应用图标的 PNG data URL。
//
// 与 DefaultOpenWith 同源解析（同一套系统关联），供「打开方式」菜单项展示真实应用图标；
// 未实现图标能力的平台返回空字符串与 nil，由前端回落抽象图标。只读取系统关联，不启动任何进程。
func (s *OSService) DefaultOpenWithIcon(ctx context.Context, target string) (string, error) {
	return openwith.DefaultIcon(ctx, target)
}

// FileManagerIcon 返回系统文件管理器（macOS 为访达）的应用图标 PNG data URL。
//
// 供「在访达中打开」菜单项展示真实图标；未实现图标能力的平台返回空字符串与 nil，由前端回落抽象图标。
func (s *OSService) FileManagerIcon(ctx context.Context) (string, error) {
	return openwith.FileManagerIcon(ctx)
}
