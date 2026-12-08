//go:build linux

package assets

import (
	"context"
	"fmt"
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

func extractNativeThumbnailPlatform(ctx context.Context, originalPath string, mode nativeThumbMode, maxEdge int) ([]byte, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	runCtx, release, err := linuxThumbPool.acquire(ctx)
	if err != nil {
		return nil, err
	}
	defer release()

	return extractLinuxThumbnailWithDeps(runCtx, originalPath, mode, maxEdge, defaultLinuxThumbDeps)
}

func closeNativeThumbnailResourcesPlatform(drainTimeout time.Duration) {
	linuxThumbPool.closeAndReset(drainTimeout)
}

func extractLinuxThumbnailWithDeps(
	ctx context.Context,
	originalPath string,
	mode nativeThumbMode,
	maxEdge int,
	deps linuxThumbDeps,
) ([]byte, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if maxEdge <= 0 {
		maxEdge = thumbnailMaxEdge
	}
	absPath, err := filepath.Abs(originalPath)
	if err != nil {
		return nil, err
	}

	if mode == nativeThumbVideoFrame {
		return extractLinuxVideoThumb(ctx, absPath, maxEdge, deps)
	}
	if strings.EqualFold(filepath.Ext(absPath), ".pdf") {
		return extractLinuxPDFThumb(ctx, absPath, maxEdge, deps)
	}
	return nil, ErrUnsupportedThumbnail
}

func extractLinuxVideoThumb(ctx context.Context, absPath string, maxEdge int, deps linuxThumbDeps) ([]byte, error) {
	if _, err := deps.lookPath("ffmpegthumbnailer"); err == nil {
		out, runErr := deps.runCmd(
			ctx,
			"ffmpegthumbnailer",
			"-i", absPath,
			"-o", "-",
			"-s", strconv.Itoa(maxEdge),
			"-c", "jpeg",
		)
		if runErr == nil && isJPEGBytes(out) {
			return out, nil
		}
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
	}

	if _, err := deps.lookPath("ffmpeg"); err == nil {
		scaleFilter := fmt.Sprintf("scale='min(%d,iw)':'min(%d,ih)':force_original_aspect_ratio=decrease", maxEdge, maxEdge)
		fileInput := "file:" + absPath
		for _, seek := range []string{"00:00:01", ""} {
			args := []string{"-nostdin", "-v", "error", "-protocol_whitelist", "file"}
			if seek != "" {
				args = append(args, "-ss", seek)
			}
			args = append(args,
				"-i", fileInput,
				"-an", "-sn", "-dn",
				"-frames:v", "1",
				"-vf", scaleFilter,
				"-f", "image2pipe",
				"-vcodec", "mjpeg",
				"-",
			)
			out, runErr := deps.runCmd(ctx, "ffmpeg", args...)
			if runErr == nil && isJPEGBytes(out) {
				return out, nil
			}
			if ctx.Err() != nil {
				return nil, ctx.Err()
			}
		}
	}

	return nil, ErrUnsupportedThumbnail
}

func extractLinuxPDFThumb(ctx context.Context, absPath string, maxEdge int, deps linuxThumbDeps) ([]byte, error) {
	if _, err := deps.lookPath("pdftoppm"); err != nil {
		return nil, ErrUnsupportedThumbnail
	}
	tmpDir, err := os.MkdirTemp("", "iw-pdf-thumb-*")
	if err != nil {
		return nil, err
	}
	defer func() { _ = os.RemoveAll(tmpDir) }()
	if err := os.Chmod(tmpDir, 0o700); err != nil {
		return nil, err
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
		absPath,
		prefix,
	); err != nil {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		return nil, ErrUnsupportedThumbnail
	}

	data, err := os.ReadFile(prefix + ".jpg")
	if err != nil || !isJPEGBytes(data) {
		return nil, ErrUnsupportedThumbnail
	}
	return data, nil
}

func isJPEGBytes(data []byte) bool {
	return len(data) >= 3 && data[0] == 0xFF && data[1] == 0xD8 && data[2] == 0xFF
}

// runLinuxThumbCmd 在独立进程组内运行外部 CLI，输出受上限约束，取消/超时向整组发 SIGKILL。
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
