// cspell:ignore HKCU

package autostart

import (
	"bytes"
	"encoding/xml"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/atomicfile"
)

// AutostartArg 是开机自启拉起应用时传入的命令行标记，
// 用于在开启「关闭时最小化到托盘」时直接以轻量模式启动而不弹出主窗口。
const AutostartArg = "--autostart"

// AutoLaunchConfig 描述开机自启注册项在不同平台上的标识与目标可执行文件路径。
type AutoLaunchConfig struct {
	// Label 用于 macOS LaunchAgent plist 的 Label/文件名，也是旧版自启项的迁移凭据（如 com.greypan.interweave）。
	Label string
	// DisplayName 用于 Windows HKCU Run 注册表值名（如 Interweave）。
	DisplayName string
	// ExecutablePath 可选覆盖；为空时自动解析当前进程可执行文件路径。
	ExecutablePath string
}

// HasAutostartArg 判断命令行参数切片（如 os.Args）是否包含开机自启标记。
// 按惯例忽略 args[0]（程序路径本身）。
func HasAutostartArg(args []string) bool {
	if len(args) <= 1 {
		return false
	}
	return slices.Contains(args[1:], AutostartArg)
}

// LaunchedAtLogin 判断当前进程是否由系统开机/登录自启拉起：
// 优先识别命令行里的 AutostartArg（Windows Run 注册表、Linux XDG autostart 与
// macOS 旧版 LaunchAgent 都会传入）；macOS 13+ 的 SMAppService 主应用登录项不会
// 附带命令行参数，由平台实现从启动 AppleEvent 与登录项状态判定。
func LaunchedAtLogin(args []string) bool {
	if HasAutostartArg(args) {
		return true
	}
	return launchedAtLoginPlatform()
}

// SyncAutoLaunch 按目标平台同步开机自启注册状态（macOS SMAppService/LaunchAgent、Windows HKCU Run、Linux XDG autostart）。
// 其他平台为幂等 no-op。
func SyncAutoLaunch(cfg AutoLaunchConfig, enabled bool) error {
	return syncAutoLaunchPlatform(cfg, enabled)
}

func resolveAutoLaunchExecutable(override string) (string, error) {
	if trimmed := strings.TrimSpace(override); trimmed != "" {
		return trimmed, nil
	}
	exe, err := os.Executable()
	if err != nil {
		return "", fmt.Errorf("resolve executable path: %w", err)
	}
	if resolved, err := filepath.EvalSymlinks(exe); err == nil && resolved != "" {
		return resolved, nil
	}
	return exe, nil
}

// buildLaunchAgentPlist 生成 macOS per-user LaunchAgent plist XML。
// 使用 xml.EscapeText 避免路径或标签中的特殊字符破坏 XML 结构。
func buildLaunchAgentPlist(label, execPath string) []byte {
	var buf bytes.Buffer
	buf.WriteString("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n")
	buf.WriteString("<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n")
	buf.WriteString("<plist version=\"1.0\">\n")
	buf.WriteString("<dict>\n")
	buf.WriteString("\t<key>Label</key>\n")
	buf.WriteString("\t<string>")
	_ = xml.EscapeText(&buf, []byte(label))
	buf.WriteString("</string>\n")
	buf.WriteString("\t<key>ProgramArguments</key>\n")
	buf.WriteString("\t<array>\n")
	buf.WriteString("\t\t<string>")
	_ = xml.EscapeText(&buf, []byte(execPath))
	buf.WriteString("</string>\n")
	buf.WriteString("\t\t<string>")
	_ = xml.EscapeText(&buf, []byte(AutostartArg))
	buf.WriteString("</string>\n")
	buf.WriteString("\t</array>\n")
	buf.WriteString("\t<key>RunAtLoad</key>\n")
	buf.WriteString("\t<true/>\n")
	buf.WriteString("\t<key>KeepAlive</key>\n")
	buf.WriteString("\t<false/>\n")
	buf.WriteString("\t<key>ProcessType</key>\n")
	buf.WriteString("\t<string>Interactive</string>\n")
	buf.WriteString("</dict>\n")
	buf.WriteString("</plist>\n")
	return buf.Bytes()
}

// syncLaunchAgentFile 原子写入或删除指定路径的 LaunchAgent plist 文件。
func syncLaunchAgentFile(plistPath, label, execPath string, enabled bool) error {
	if !enabled {
		if err := os.Remove(plistPath); err != nil && !errors.Is(err, os.ErrNotExist) {
			return fmt.Errorf("remove launch agent %s: %w", plistPath, err)
		}
		return nil
	}
	if strings.TrimSpace(label) == "" {
		return errors.New("launch agent label is required")
	}
	if strings.TrimSpace(execPath) == "" {
		return errors.New("executable path is required")
	}
	if err := os.MkdirAll(filepath.Dir(plistPath), 0o755); err != nil {
		return fmt.Errorf("create launch agents directory: %w", err)
	}
	data := buildLaunchAgentPlist(label, execPath)
	if err := atomicfile.WriteFile(plistPath, data, 0o644); err != nil {
		return fmt.Errorf("write launch agent %s: %w", plistPath, err)
	}
	return nil
}

// buildWindowsRunCommand 构造写入 Windows HKCU Run 注册表的启动命令行。
// 不使用 fmt %q，以免将 Windows 路径分隔符 `\` 错误转义为 `\\`。
func buildWindowsRunCommand(execPath string) string {
	clean := strings.Trim(strings.TrimSpace(execPath), `"`)
	return `"` + clean + `" ` + AutostartArg
}
