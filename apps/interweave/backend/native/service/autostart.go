package service

import (
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/autostart"
)

// AutostartArg 是开机自启拉起应用时传入的命令行标记。
const AutostartArg = autostart.AutostartArg

// AutoLaunchConfig 描述开机自启注册项在不同平台上的标识与目标可执行文件路径。
type AutoLaunchConfig = autostart.AutoLaunchConfig

// HasAutostartArg 判断命令行参数切片是否包含开机自启标记。
func HasAutostartArg(args []string) bool {
	return autostart.HasAutostartArg(args)
}

// LaunchedAtLogin 判断当前进程是否由系统开机/登录自启拉起。
func LaunchedAtLogin(args []string) bool {
	return autostart.LaunchedAtLogin(args)
}

// InstallLaunchEventObserver 在 macOS 上安装启动事件观测器（其他平台为 no-op）。
// 必须在 application.Run 之前调用，否则 launch AppleEvent 已被 AppKit 处理完而丢失。
func InstallLaunchEventObserver() {
	autostart.InstallLaunchEventObserver()
}

// SyncAutoLaunch 按目标平台同步开机自启注册状态。
func SyncAutoLaunch(cfg AutoLaunchConfig, enabled bool) error {
	return autostart.SyncAutoLaunch(cfg, enabled)
}
