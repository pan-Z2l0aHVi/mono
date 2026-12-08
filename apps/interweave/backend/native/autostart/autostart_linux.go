//go:build linux

package autostart

import (
	"bytes"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/atomicfile"
)

func syncAutoLaunchPlatform(cfg AutoLaunchConfig, enabled bool) error {
	home, err := os.UserHomeDir()
	if err != nil {
		return fmt.Errorf("resolve user home directory: %w", err)
	}
	autostartDir, err := resolveLinuxAutostartDir(os.Getenv("XDG_CONFIG_HOME"), home)
	if err != nil {
		return err
	}
	label := strings.TrimSpace(cfg.Label)
	if label == "" {
		return errors.New("autostart label is required")
	}
	desktopPath := filepath.Join(autostartDir, label+".desktop")
	if !enabled {
		return syncLinuxAutostartFile(desktopPath, cfg.DisplayName, "", false)
	}
	execPath, err := resolveAutoLaunchExecutable(cfg.ExecutablePath)
	if err != nil {
		return err
	}
	displayName := strings.TrimSpace(cfg.DisplayName)
	if displayName == "" {
		displayName = label
	}
	return syncLinuxAutostartFile(desktopPath, displayName, execPath, true)
}

// resolveLinuxAutostartDir 遵循 Freedesktop Base Directory 规范：
// 仅当 XDG_CONFIG_HOME 为非空绝对路径时采用，否则回退 ~/.config/autostart。
func resolveLinuxAutostartDir(xdgConfigHome, homeDir string) (string, error) {
	if trimmed := strings.TrimSpace(xdgConfigHome); trimmed != "" && filepath.IsAbs(trimmed) {
		return filepath.Join(trimmed, "autostart"), nil
	}
	if strings.TrimSpace(homeDir) == "" {
		return "", errors.New("user home directory is required")
	}
	return filepath.Join(homeDir, ".config", "autostart"), nil
}

// escapeDesktopExecArg 按 Freedesktop Desktop Entry Spec 双层转义 Exec 参数：
//  1. 将 `%` 双写为 `%%` 防止字段码展开；
//  2. 含空格或保留字符时用双引号包裹，对 `"`、“ ` “、`$`、`\` 做 Exec 引号转义，
//     并再按 .desktop string 键值规则双写反斜杠（`\\"`、`\\$`、“ \\` “、`\\\\`）。
func escapeDesktopExecArg(arg string) string {
	escapedPercent := strings.ReplaceAll(arg, "%", "%%")
	needsQuote := escapedPercent == "" || strings.ContainsAny(escapedPercent, " \t\n\"'\\><~|&;$*?#()`")
	if !needsQuote {
		return escapedPercent
	}
	var b strings.Builder
	b.Grow(len(escapedPercent) + 6)
	b.WriteByte('"')
	for i := 0; i < len(escapedPercent); i++ {
		ch := escapedPercent[i]
		switch ch {
		case '"', '`', '$':
			b.WriteString(`\\`)
			b.WriteByte(ch)
		case '\\':
			b.WriteString(`\\\\`)
		default:
			b.WriteByte(ch)
		}
	}
	b.WriteByte('"')
	return b.String()
}

// buildLinuxAutostartDesktop 生成遵循 Freedesktop Autostart Spec 的 .desktop 内容。
func buildLinuxAutostartDesktop(displayName, execPath string) []byte {
	cleanName := strings.NewReplacer("\r", "", "\n", " ").Replace(strings.TrimSpace(displayName))
	cleanExec := strings.NewReplacer("\r", "", "\n", "").Replace(strings.TrimSpace(execPath))

	var buf bytes.Buffer
	buf.WriteString("[Desktop Entry]\n")
	buf.WriteString("Type=Application\n")
	buf.WriteString("Version=1.0\n")
	buf.WriteString("Name=")
	buf.WriteString(cleanName)
	buf.WriteString("\n")
	buf.WriteString("TryExec=")
	buf.WriteString(cleanExec)
	buf.WriteString("\n")
	buf.WriteString("Exec=")
	buf.WriteString(escapeDesktopExecArg(cleanExec))
	buf.WriteByte(' ')
	buf.WriteString(AutostartArg)
	buf.WriteString("\n")
	buf.WriteString("Terminal=false\n")
	buf.WriteString("X-GNOME-Autostart-enabled=true\n")
	return buf.Bytes()
}

// syncLinuxAutostartFile 原子写入或删除指定路径的 XDG autostart .desktop 文件。
func syncLinuxAutostartFile(desktopPath, displayName, execPath string, enabled bool) error {
	if !enabled {
		if err := os.Remove(desktopPath); err != nil && !errors.Is(err, os.ErrNotExist) {
			return fmt.Errorf("remove linux autostart entry %s: %w", desktopPath, err)
		}
		return nil
	}
	if strings.TrimSpace(displayName) == "" {
		return errors.New("autostart display name is required")
	}
	if strings.TrimSpace(execPath) == "" {
		return errors.New("executable path is required")
	}
	if err := os.MkdirAll(filepath.Dir(desktopPath), 0o755); err != nil {
		return fmt.Errorf("create autostart directory: %w", err)
	}
	data := buildLinuxAutostartDesktop(displayName, execPath)
	if err := atomicfile.WriteFile(desktopPath, data, 0o644); err != nil {
		return fmt.Errorf("write linux autostart entry %s: %w", desktopPath, err)
	}
	return nil
}
