//go:build linux

package clipboard

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"strings"
	"syscall"
	"time"
)

const (
	linuxClipboardReadTimeout  = 2 * time.Second
	linuxClipboardWriteTimeout = 2 * time.Second
	maxLinuxClipboardBytes     = 16 << 20 // 16 MiB
)

type linuxClipboardBackend uint8

const (
	linuxBackendWayland linuxClipboardBackend = iota
	linuxBackendXclip
	linuxBackendXsel
)

type linuxClipboardDeps struct {
	getenv   func(string) string
	lookPath func(string) (string, error)
	readCmd  func(ctx context.Context, name string, args ...string) ([]byte, error)
	writeCmd func(ctx context.Context, payload string, name string, args ...string) error
}

var defaultLinuxClipboardDeps = linuxClipboardDeps{
	getenv:   os.Getenv,
	lookPath: exec.LookPath,
	readCmd:  runLinuxClipboardRead,
	writeCmd: runLinuxClipboardWrite,
}

// preferredLinuxBackends 按当前显示会话优先排序后端，避免 X11 下无条件先探 wl-paste。
func preferredLinuxBackends(getenv func(string) string, includeXsel bool) []linuxClipboardBackend {
	hasWayland := strings.TrimSpace(getenv("WAYLAND_DISPLAY")) != ""
	hasX11 := strings.TrimSpace(getenv("DISPLAY")) != ""

	var backends []linuxClipboardBackend
	if hasWayland {
		backends = append(backends, linuxBackendWayland, linuxBackendXclip)
		if includeXsel {
			backends = append(backends, linuxBackendXsel)
		}
		return backends
	}
	if hasX11 {
		backends = append(backends, linuxBackendXclip)
		if includeXsel {
			backends = append(backends, linuxBackendXsel)
		}
		backends = append(backends, linuxBackendWayland)
		return backends
	}
	backends = append(backends, linuxBackendWayland, linuxBackendXclip)
	if includeXsel {
		backends = append(backends, linuxBackendXsel)
	}
	return backends
}

// runLinuxClipboardRead 在独立进程组中执行读取命令，限制最大输出体积，
// 超时或取消时向整组发送 SIGKILL 避免孤儿进程。
func runLinuxClipboardRead(ctx context.Context, name string, args ...string) ([]byte, error) {
	readCtx, cancel := context.WithTimeout(ctx, linuxClipboardReadTimeout)
	defer cancel()

	cmd := exec.Command(name, args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	cmd.Stderr = nil
	if err := cmd.Start(); err != nil {
		return nil, err
	}

	done := make(chan struct{})
	go func() {
		select {
		case <-readCtx.Done():
			if cmd.Process != nil && cmd.Process.Pid > 0 {
				_ = syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
			}
		case <-done:
		}
	}()

	data, readErr := io.ReadAll(io.LimitReader(stdout, maxLinuxClipboardBytes))
	waitErr := cmd.Wait()
	close(done)

	if readCtx.Err() != nil {
		return nil, readCtx.Err()
	}
	if readErr != nil {
		return nil, readErr
	}
	if waitErr != nil {
		return nil, waitErr
	}
	return data, nil
}

// runLinuxClipboardWrite 写入剪贴板并显式脱离 stdout/stderr 管道：
// 正常情况下 wl-copy / xclip 派生常驻子进程后父进程会迅速退出（保留后台 selection 持有者）；
// 若显示会话异常导致写入挂起，则在超时或 ctx 取消时强杀当前子进程，避免永久阻塞并允许回退下一后端。
func runLinuxClipboardWrite(ctx context.Context, payload string, name string, args ...string) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	writeCtx, cancel := context.WithTimeout(ctx, linuxClipboardWriteTimeout)
	defer cancel()

	cmd := exec.Command(name, args...)
	cmd.Stdin = bytes.NewBufferString(payload)
	cmd.Stdout = nil
	cmd.Stderr = nil
	if err := cmd.Start(); err != nil {
		return err
	}
	waitCh := make(chan error, 1)
	go func() { waitCh <- cmd.Wait() }()

	select {
	case err := <-waitCh:
		return err
	case <-writeCtx.Done():
		if cmd.Process != nil {
			_ = cmd.Process.Kill()
		}
		<-waitCh
		return writeCtx.Err()
	}
}

func readLinuxClipboardMIME(ctx context.Context, deps linuxClipboardDeps, mime string, includeXsel bool) ([]byte, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	backends := preferredLinuxBackends(deps.getenv, includeXsel)
	toolFound := false
	var errs []string

	for _, backend := range backends {
		var tool string
		var args []string
		switch backend {
		case linuxBackendWayland:
			tool = "wl-paste"
			if mime == "" {
				args = []string{"--no-newline"}
			} else {
				args = []string{"--no-newline", "--type", mime}
			}
		case linuxBackendXclip:
			tool = "xclip"
			if mime == "" {
				args = []string{"-selection", "clipboard", "-o"}
			} else {
				args = []string{"-selection", "clipboard", "-t", mime, "-o"}
			}
		case linuxBackendXsel:
			tool = "xsel"
			args = []string{"-b", "-o"}
		default:
			continue
		}

		if _, err := deps.lookPath(tool); err != nil {
			errs = append(errs, fmt.Sprintf("%s: %v", tool, err))
			continue
		}
		toolFound = true

		out, err := deps.readCmd(ctx, tool, args...)
		if err == nil {
			return out, nil
		}
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		if errors.Is(err, context.DeadlineExceeded) || errors.Is(err, context.Canceled) {
			return nil, err
		}
		errs = append(errs, fmt.Sprintf("%s: %v", tool, err))
	}

	// 工具存在但返回非零（剪贴板为空或不含目标 MIME）按正常空结果处理。
	if toolFound {
		return nil, nil
	}
	return nil, fmt.Errorf("read Linux clipboard (%s): %s", mime, strings.Join(errs, "; "))
}

func writeLinuxClipboardMIME(ctx context.Context, deps linuxClipboardDeps, mime string, payload string, includeXsel bool) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	backends := preferredLinuxBackends(deps.getenv, includeXsel)
	var errs []string

	for _, backend := range backends {
		var tool string
		var args []string
		switch backend {
		case linuxBackendWayland:
			tool = "wl-copy"
			if mime != "" {
				args = []string{"--type", mime}
			}
		case linuxBackendXclip:
			tool = "xclip"
			if mime == "" {
				args = []string{"-selection", "clipboard", "-i"}
			} else {
				args = []string{"-selection", "clipboard", "-t", mime, "-i"}
			}
		case linuxBackendXsel:
			tool = "xsel"
			args = []string{"-b", "-i"}
		default:
			continue
		}

		if _, err := deps.lookPath(tool); err != nil {
			errs = append(errs, fmt.Sprintf("%s: %v", tool, err))
			continue
		}
		if err := deps.writeCmd(ctx, payload, tool, args...); err == nil {
			return nil
		} else {
			if ctx.Err() != nil {
				return ctx.Err()
			}
			errs = append(errs, fmt.Sprintf("%s: %v", tool, err))
		}
	}
	return fmt.Errorf("write Linux clipboard (%s): %s", mime, strings.Join(errs, "; "))
}

func readClipboardFilePaths(ctx context.Context) ([]string, error) {
	raw, err := readLinuxClipboardMIME(ctx, defaultLinuxClipboardDeps, "text/uri-list", false)
	if err != nil {
		return nil, err
	}
	if len(raw) == 0 {
		return []string{}, nil
	}
	return parseClipboardURIList(string(raw)), nil
}

func writeClipboardFilePath(ctx context.Context, filePath string) error {
	payload := formatClipboardFileURI(filePath)
	return writeLinuxClipboardMIME(ctx, defaultLinuxClipboardDeps, "text/uri-list", payload, false)
}
