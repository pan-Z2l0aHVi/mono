//go:build !windows

package service

import (
	"context"
	"fmt"
	"os/exec"
	"path/filepath"
	"runtime"
)

func openExternalPlatform(ctx context.Context, target string) error {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		// 使用 -- 终止选项解析，防止以 '-' 开头的文件名被 open 解析为参数。
		cmd = exec.CommandContext(ctx, "open", "--", target)
	case "linux":
		cmd = exec.CommandContext(ctx, "xdg-open", target)
	default:
		return fmt.Errorf("unsupported operating system: %s", runtime.GOOS)
	}
	return cmd.Run()
}

func showInFileManagerPlatform(ctx context.Context, filePath string) error {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		cmd = exec.CommandContext(ctx, "open", "-R", "--", filePath)
	case "linux":
		cmd = exec.CommandContext(ctx, "xdg-open", filepath.Dir(filePath))
	default:
		return fmt.Errorf("unsupported operating system: %s", runtime.GOOS)
	}
	return cmd.Run()
}
