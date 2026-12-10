package download

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const defaultDownloadTimeout = 10 * time.Minute

// StreamFetcher 按 URL 拉取远端响应流，由调用方负责关闭。
type StreamFetcher func(ctx context.Context, url string) (io.ReadCloser, error)

// URLToPath 将远端 http/https 链接流式下载到用户指定的本地路径。
// 下载先写入同目录临时文件并设置常规可读权限，全部写完后再原子替换目标路径，避免失败时留下半截或损坏文件。
func URLToPath(ctx context.Context, rawURL string, destinationPath string, fetcher StreamFetcher) error {
	trimmedURL := strings.TrimSpace(rawURL)
	if trimmedURL == "" {
		return errors.New("download URL cannot be empty")
	}
	parsed, err := url.Parse(trimmedURL)
	if err != nil || parsed.Host == "" || (parsed.Scheme != "http" && parsed.Scheme != "https") {
		return fmt.Errorf("download URL must be a valid http or https URL: %q", trimmedURL)
	}

	trimmedDest := strings.TrimSpace(destinationPath)
	if trimmedDest == "" {
		return errors.New("destination path cannot be empty")
	}
	cleanDest := filepath.Clean(trimmedDest)

	if fetcher == nil {
		return errors.New("download stream fetcher is not configured")
	}

	if ctx == nil {
		ctx = context.Background()
	}
	downloadCtx := ctx
	var cancel context.CancelFunc
	if _, hasDeadline := ctx.Deadline(); !hasDeadline {
		downloadCtx, cancel = context.WithTimeout(ctx, defaultDownloadTimeout)
		defer cancel()
	}

	body, err := fetcher(downloadCtx, trimmedURL)
	if err != nil {
		return err
	}
	defer body.Close()

	dir := filepath.Dir(cleanDest)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return fmt.Errorf("create destination directory: %w", err)
	}

	tmp, err := os.CreateTemp(dir, ".interweave-download-*")
	if err != nil {
		return fmt.Errorf("create temporary download file: %w", err)
	}
	tmpPath := tmp.Name()
	cleanupTemp := true
	defer func() {
		if cleanupTemp {
			_ = os.Remove(tmpPath)
		}
	}()

	if _, err := io.Copy(tmp, body); err != nil {
		_ = tmp.Close()
		return fmt.Errorf("write downloaded content: %w", err)
	}
	if err := tmp.Chmod(0o644); err != nil {
		_ = tmp.Close()
		return fmt.Errorf("set downloaded file permissions: %w", err)
	}
	if err := tmp.Close(); err != nil {
		return fmt.Errorf("close temporary download file: %w", err)
	}

	if err := os.Rename(tmpPath, cleanDest); err != nil {
		return fmt.Errorf("finalize downloaded file: %w", err)
	}
	cleanupTemp = false
	return nil
}
