//go:build linux

package updater

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

const debArMagic = "!<arch>\n"

type linuxInstaller struct {
	getenv     func(string) string
	homeDir    func() (string, error)
	openTarget func(ctx context.Context, target string) error
}

// NewPlatformInstaller 返回 Linux .deb 外部安装器适配器。
func NewPlatformInstaller() Installer {
	return &linuxInstaller{
		getenv:     os.Getenv,
		homeDir:    os.UserHomeDir,
		openTarget: launchXDGOpenAsync,
	}
}

func (l *linuxInstaller) CheckTargetWritable() (TargetWriteStatus, string, error) {
	return TargetExternalInstaller, "", nil
}

// Prepare 校验 .deb 符合 Debian ar 归档结构，包含 debian-binary、control.tar.* 与 data.tar.*。
func (l *linuxInstaller) Prepare(ctx context.Context, stagedPath string, _ *ReleaseInfo) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	return verifyDebianPackage(stagedPath)
}

func (l *linuxInstaller) InstallAndRelaunch(_ context.Context, _ InstallRequest) error {
	return errors.New("Linux .deb 更新请通过系统安装器打开安装包完成")
}

// OpenDownloadedPackage 将暂存的 .deb 原子复制到用户持久下载目录（0644，避免 0700 缓存权限与
// Shutdown() 清理竞态），再异步交由 xdg-open 打开（失败时回退打开所在目录）。
func (l *linuxInstaller) OpenDownloadedPackage(ctx context.Context, stagedPath string) (string, error) {
	if err := ctx.Err(); err != nil {
		return "", err
	}
	if err := verifyDebianPackage(stagedPath); err != nil {
		return "", err
	}
	downloadDir, err := resolveLinuxDownloadDir(l.getenv, l.homeDir)
	if err != nil {
		return "", err
	}
	persistedPath, err := copyPackageAtomically(stagedPath, downloadDir, filepath.Base(stagedPath))
	if err != nil {
		return "", err
	}
	if l.openTarget != nil {
		if err := l.openTarget(ctx, persistedPath); err != nil && !errors.Is(err, exec.ErrNotFound) {
			// 无 .deb 图形关联时回退打开所在目录，仍返回持久化路径给用户提示。
			_ = l.openTarget(ctx, downloadDir)
		}
	}
	return persistedPath, nil
}

func verifyDebianPackage(path string) error {
	f, err := os.Open(path)
	if err != nil {
		return fmt.Errorf("open deb package: %w", err)
	}
	defer func() { _ = f.Close() }()

	magic := make([]byte, len(debArMagic))
	if _, err := io.ReadFull(f, magic); err != nil {
		return fmt.Errorf("read deb magic: %w", err)
	}
	if string(magic) != debArMagic {
		return errors.New("invalid deb archive magic")
	}

	var (
		hasDebianBinary bool
		hasControlTar   bool
		hasDataTar      bool
	)
	header := make([]byte, 60)
	for i := 0; i < 64; i++ {
		_, err := io.ReadFull(f, header)
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return fmt.Errorf("read deb ar header: %w", err)
		}
		if header[58] != '`' || header[59] != '\n' {
			return errors.New("corrupted deb ar member header")
		}
		name := strings.TrimSpace(string(header[0:16]))
		name = strings.TrimSuffix(name, "/")
		sizeStr := strings.TrimSpace(string(header[48:58]))
		size, err := strconv.ParseInt(sizeStr, 10, 64)
		if err != nil || size < 0 {
			return fmt.Errorf("invalid deb ar member size %q", sizeStr)
		}

		switch {
		case name == "debian-binary":
			hasDebianBinary = true
		case strings.HasPrefix(name, "control.tar"):
			hasControlTar = true
		case strings.HasPrefix(name, "data.tar"):
			hasDataTar = true
		}

		skip := size
		if skip%2 == 1 {
			skip++
		}
		if _, err := f.Seek(skip, io.SeekCurrent); err != nil {
			return fmt.Errorf("seek deb ar member: %w", err)
		}
	}

	if !hasDebianBinary || !hasControlTar || !hasDataTar {
		return errors.New("incomplete deb package: missing debian-binary, control.tar.*, or data.tar.*")
	}
	return nil
}

func resolveLinuxDownloadDir(getenv func(string) string, homeDirFn func() (string, error)) (string, error) {
	if getenv == nil {
		getenv = os.Getenv
	}
	if homeDirFn == nil {
		homeDirFn = os.UserHomeDir
	}
	home, err := homeDirFn()
	if err != nil {
		return "", fmt.Errorf("resolve user home directory: %w", err)
	}
	if strings.TrimSpace(home) == "" {
		return "", errors.New("resolve user home directory: empty path")
	}
	if envDir := strings.TrimSpace(getenv("XDG_DOWNLOAD_DIR")); envDir != "" && filepath.IsAbs(envDir) {
		return envDir, nil
	}
	configHome := strings.TrimSpace(getenv("XDG_CONFIG_HOME"))
	if configHome == "" || !filepath.IsAbs(configHome) {
		configHome = filepath.Join(home, ".config")
	}
	if parsed, ok := parseUserDirsDownload(filepath.Join(configHome, "user-dirs.dirs"), home); ok {
		return parsed, nil
	}
	return filepath.Join(home, "Downloads"), nil
}

func parseUserDirsDownload(userDirsPath, home string) (string, bool) {
	raw, err := os.ReadFile(userDirsPath)
	if err != nil {
		return "", false
	}
	for _, line := range bytes.Split(raw, []byte{'\n'}) {
		trimmed := strings.TrimSpace(string(line))
		if trimmed == "" || strings.HasPrefix(trimmed, "#") {
			continue
		}
		rest, ok := strings.CutPrefix(trimmed, "XDG_DOWNLOAD_DIR=")
		if !ok {
			continue
		}
		val := strings.Trim(strings.TrimSpace(rest), `"`)
		if val == "" {
			continue
		}
		if strings.HasPrefix(val, "$HOME/") {
			val = filepath.Join(home, strings.TrimPrefix(val, "$HOME/"))
		} else if val == "$HOME" {
			val = home
		}
		if filepath.IsAbs(val) {
			return filepath.Clean(val), true
		}
	}
	return "", false
}

// copyPackageAtomically 使用 CreateTemp + Chmod(0644) + Rename 原子落盘，
// 既避免目标位置已有同名 symlink 被跟随覆写，又保证软件中心 / PackageKit 可读。
func copyPackageAtomically(srcPath, destDir, fileName string) (string, error) {
	if err := os.MkdirAll(destDir, 0o755); err != nil {
		return "", fmt.Errorf("create download directory: %w", err)
	}
	src, err := os.Open(srcPath)
	if err != nil {
		return "", fmt.Errorf("open staged package: %w", err)
	}
	defer func() { _ = src.Close() }()

	tmp, err := os.CreateTemp(destDir, ".interweave-update-*.deb.tmp")
	if err != nil {
		return "", fmt.Errorf("create temp package: %w", err)
	}
	tmpPath := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpPath)
		}
	}()

	if _, err := io.Copy(tmp, src); err != nil {
		_ = tmp.Close()
		return "", fmt.Errorf("copy staged package: %w", err)
	}
	if err := tmp.Chmod(0o644); err != nil {
		_ = tmp.Close()
		return "", fmt.Errorf("chmod temp package: %w", err)
	}
	if err := tmp.Sync(); err != nil {
		_ = tmp.Close()
		return "", fmt.Errorf("sync temp package: %w", err)
	}
	if err := tmp.Close(); err != nil {
		return "", fmt.Errorf("close temp package: %w", err)
	}

	destPath := filepath.Join(destDir, filepath.Base(fileName))
	if err := os.Rename(tmpPath, destPath); err != nil {
		return "", fmt.Errorf("move package to %s: %w", destPath, err)
	}
	cleanup = false
	return destPath, nil
}

const xdgOpenProbeWindow = 1500 * time.Millisecond

// launchXDGOpenAsync 启动 xdg-open 并在短暂探测窗口内捕获快速非零退出（例如缺少 .deb 图形关联），
// 若窗口内保持运行则异步由后台 goroutine 回收子进程，避免阻塞状态机或遗留僵尸进程。
func launchXDGOpenAsync(ctx context.Context, target string) error {
	return launchExternalOpen(ctx, xdgOpenProbeWindow, "xdg-open", target)
}

func launchExternalOpen(ctx context.Context, probeWindow time.Duration, name string, args ...string) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	cmd := exec.Command(name, args...)
	cmd.Stdout = nil
	cmd.Stderr = nil
	if err := cmd.Start(); err != nil {
		return err
	}
	done := make(chan error, 1)
	go func() { done <- cmd.Wait() }()

	timer := time.NewTimer(probeWindow)
	defer timer.Stop()
	select {
	case err := <-done:
		return err
	case <-timer.C:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func runApplyUpdate(_ ApplyUpdateArgs) error {
	return errors.New("in-place update apply is not supported for Linux .deb packages")
}

func runWatchdogRelaunch(_ WatchdogRelaunchArgs) error {
	return errors.New("watchdog relaunch is not supported for Linux .deb packages")
}
