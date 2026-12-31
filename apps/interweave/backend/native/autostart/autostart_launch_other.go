//go:build !darwin

package autostart

// launchedAtLoginPlatform 在非 macOS 平台只依赖命令行标记（Windows Run 注册表与
// Linux XDG autostart 都会以 AutostartArg 拉起应用）。
func launchedAtLoginPlatform() bool {
	return false
}

// InstallLaunchEventObserver 在非 macOS 平台无需安装启动事件观测器。
func InstallLaunchEventObserver() {}
