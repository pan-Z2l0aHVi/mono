//go:build linux

// cspell:ignore pdftoppm singlefile Setpgid pixbuf

package nativethumb

import (
	"context"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

const (
	linuxThumbMaxConcurrency = 3
	linuxThumbTimeout        = 15 * time.Second
	maxLinuxThumbOutputBytes = 8 << 20 // 8 MiB
)

type linuxThumbDeps struct {
	lookPath func(string) (string, error)
	runCmd   func(ctx context.Context, name string, args ...string) ([]byte, error)
}

var defaultLinuxThumbDeps = linuxThumbDeps{
	lookPath: exec.LookPath,
	runCmd:   runLinuxThumbCmd,
}

type linuxThumbGeneration struct {
	ctx    context.Context
	cancel context.CancelFunc
	wg     sync.WaitGroup
}

func newLinuxThumbGeneration() *linuxThumbGeneration {
	ctx, cancel := context.WithCancel(context.Background())
	return &linuxThumbGeneration{
		ctx:    ctx,
		cancel: cancel,
	}
}

type linuxThumbLimiter struct {
	mu  sync.Mutex
	sem chan struct{}
	gen *linuxThumbGeneration
}

func newLinuxThumbLimiter(limit int) *linuxThumbLimiter {
	return &linuxThumbLimiter{
		sem: make(chan struct{}, limit),
		gen: newLinuxThumbGeneration(),
	}
}

func (l *linuxThumbLimiter) acquire(ctx context.Context) (context.Context, func(), error) {
	l.mu.Lock()
	gen := l.gen
	gen.wg.Add(1)
	l.mu.Unlock()

	select {
	case <-ctx.Done():
		gen.wg.Done()
		return nil, nil, ctx.Err()
	case <-gen.ctx.Done():
		gen.wg.Done()
		return nil, nil, context.Canceled
	case l.sem <- struct{}{}:
	}

	mergedCtx, cancel := context.WithCancel(ctx)
	stopBase := context.AfterFunc(gen.ctx, cancel)

	release := func() {
		stopBase()
		cancel()
		<-l.sem
		gen.wg.Done()
	}
	return mergedCtx, release, nil
}

func (l *linuxThumbLimiter) closeAndReset(drainTimeout time.Duration) {
	l.mu.Lock()
	oldGen := l.gen
	l.gen = newLinuxThumbGeneration()
	l.mu.Unlock()

	oldGen.cancel()

	done := make(chan struct{})
	go func() {
		oldGen.wg.Wait()
		close(done)
	}()
	if drainTimeout <= 0 {
		<-done
		return
	}
	timer := time.NewTimer(drainTimeout)
	defer timer.Stop()
	select {
	case <-done:
	case <-timer.C:
	}
}

var linuxThumbPool = newLinuxThumbLimiter(linuxThumbMaxConcurrency)

func extractPlatform(ctx context.Context, in Input, mode Mode, maxEdge int) ([]byte, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if maxEdge <= 0 {
		maxEdge = DefaultMaxEdge
	}
	runCtx, release, err := linuxThumbPool.acquire(ctx)
	if err != nil {
		return nil, err
	}
	defer release()

	switch mode {
	case ModeVideoFrame:
		timeoutCtx, cancel := context.WithTimeout(runCtx, linuxThumbTimeout)
		defer cancel()
		return extractLinuxVideoFrameGStreamer(timeoutCtx, in, maxEdge)
	case ModePDFPage:
		return extractLinuxPDFThumbInput(runCtx, in, maxEdge, defaultLinuxThumbDeps)
	case ModeStill:
		// 本地 PDF 经旧兼容入口以 ModeStill 进入时仍转发给 pdftoppm。
		if in.FilePath != "" && strings.EqualFold(filepath.Ext(in.FilePath), ".pdf") {
			return extractLinuxPDFThumbInput(runCtx, in, maxEdge, defaultLinuxThumbDeps)
		}
		timeoutCtx, cancel := context.WithTimeout(runCtx, linuxThumbTimeout)
		defer cancel()
		return extractLinuxStillGdkPixbuf(timeoutCtx, in, maxEdge)
	default:
		return nil, ErrUnsupported
	}
}

func closePlatform(drainTimeout time.Duration) {
	linuxThumbPool.closeAndReset(drainTimeout)
}

func extractLinuxPDFThumbInput(ctx context.Context, in Input, maxEdge int, deps linuxThumbDeps) ([]byte, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if maxEdge <= 0 {
		maxEdge = DefaultMaxEdge
	}
	if _, err := deps.lookPath("pdftoppm"); err != nil {
		return nil, ErrPlatformUnsupported
	}

	tmpDir, err := os.MkdirTemp("", "iw-pdf-thumb-*")
	if err != nil {
		return nil, err
	}
	defer func() { _ = os.RemoveAll(tmpDir) }()
	if err := os.Chmod(tmpDir, 0o700); err != nil {
		return nil, err
	}

	var pdfPath string
	if in.FilePath != "" {
		absPath, err := filepath.Abs(in.FilePath)
		if err != nil {
			return nil, err
		}
		pdfPath = absPath
	} else if len(in.Data) > 0 {
		pdfPath = filepath.Join(tmpDir, "input.pdf")
		if err := os.WriteFile(pdfPath, in.Data, 0o600); err != nil {
			return nil, err
		}
	} else {
		return nil, ErrUnsupported
	}

	prefix := filepath.Join(tmpDir, "page")
	if _, err := deps.runCmd(
		ctx,
		"pdftoppm",
		"-jpeg",
		"-f", "1",
		"-l", "1",
		"-scale-to", strconv.Itoa(maxEdge),
		"-singlefile",
		pdfPath,
		prefix,
	); err != nil {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		return nil, ErrUnsupported
	}

	data, err := os.ReadFile(prefix + ".jpg")
	if err != nil || !isJPEGBytes(data) {
		return nil, ErrUnsupported
	}
	return data, nil
}

func isJPEGBytes(data []byte) bool {
	return len(data) >= 3 && data[0] == 0xFF && data[1] == 0xD8 && data[2] == 0xFF
}

// runLinuxThumbCmd 在独立进程组内运行外部 CLI（仅用于 pdftoppm），输出受上限约束，取消/超时向整组发 SIGKILL。
func runLinuxThumbCmd(ctx context.Context, name string, args ...string) ([]byte, error) {
	cmdCtx, cancel := context.WithTimeout(ctx, linuxThumbTimeout)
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
		case <-cmdCtx.Done():
			if cmd.Process != nil && cmd.Process.Pid > 0 {
				_ = syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
			}
		case <-done:
		}
	}()

	data, readErr := io.ReadAll(io.LimitReader(stdout, maxLinuxThumbOutputBytes))
	waitErr := cmd.Wait()
	close(done)

	if cmdCtx.Err() != nil {
		return nil, cmdCtx.Err()
	}
	if readErr != nil {
		return nil, readErr
	}
	if waitErr != nil {
		return nil, waitErr
	}
	return data, nil
}
