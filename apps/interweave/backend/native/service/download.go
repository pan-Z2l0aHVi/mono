package service

import (
	"context"
	"io"
	"strings"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/download"
)

// DownloadProgressEventName 是远端链接下载实时进度事件名。
const DownloadProgressEventName = "library:download-progress"

// DownloadProgressEvent 描述单个网络链接资源的实时下载进度载荷。
type DownloadProgressEvent struct {
	ResourceID   string  `json:"resource_id"`
	BytesWritten int64   `json:"bytes_written"`
	TotalBytes   int64   `json:"total_bytes"`
	Percent      float64 `json:"percent"`
	Status       string  `json:"status"`
}

const downloadProgressEmitInterval = 60 * time.Millisecond

// WithDownloadFetcher 注入用于用户主动「下载」远端链接的流式读取器（不设 10 秒元数据短超时）。
func WithDownloadFetcher(fetcher StreamFetcher) OSServiceOption {
	return func(s *OSService) {
		s.downloadFetcher = fetcher
	}
}

// WithDownloadMetaFetcher 注入带响应头元数据（Content-Type / Content-Disposition / Content-Length）的下载流式读取器。
func WithDownloadMetaFetcher(fetcher download.MetaStreamFetcher) OSServiceOption {
	return func(s *OSService) {
		s.downloadMetaFetcher = fetcher
	}
}

// WithDownloadEventEmitter 注入下载进度事件推送出口。
func WithDownloadEventEmitter(emitter func(name string, data any)) OSServiceOption {
	return func(s *OSService) {
		s.downloadEventEmitter = emitter
	}
}

// DownloadURLToPath 将远端 http/https 链接流式下载到用户指定的本地路径，返回实际落盘文件路径。
func (s *OSService) DownloadURLToPath(ctx context.Context, rawURL string, destinationPath string) (string, error) {
	return s.DownloadResourceURLToPath(ctx, "", rawURL, destinationPath)
}

// DownloadResourceURLToPath 将远端 http/https 链接流式下载到用户指定的本地路径，按 resourceID 推送实时下载进度，并返回实际落盘文件路径。
func (s *OSService) DownloadResourceURLToPath(ctx context.Context, resourceID string, rawURL string, destinationPath string) (string, error) {
	resourceID = strings.TrimSpace(resourceID)
	emit := func(bytesWritten int64, totalBytes int64, status string) {
		if resourceID == "" || s.downloadEventEmitter == nil {
			return
		}
		percent := -1.0
		if totalBytes > 0 {
			percent = float64(bytesWritten) * 100 / float64(totalBytes)
			if percent < 0 {
				percent = 0
			}
			if percent > 100 {
				percent = 100
			}
		} else if status == "completed" {
			percent = 100
		}
		s.downloadEventEmitter(DownloadProgressEventName, DownloadProgressEvent{
			ResourceID:   resourceID,
			BytesWritten: bytesWritten,
			TotalBytes:   totalBytes,
			Percent:      percent,
			Status:       status,
		})
	}

	emit(0, -1, "downloading")

	var lastEmit time.Time
	var lastWritten int64
	var lastTotal int64 = -1
	onProgress := func(p download.Progress) {
		lastWritten = p.BytesWritten
		lastTotal = p.TotalBytes
		now := time.Now()
		if !lastEmit.IsZero() && now.Sub(lastEmit) < downloadProgressEmitInterval {
			if p.TotalBytes <= 0 || p.BytesWritten < p.TotalBytes {
				return
			}
		}
		lastEmit = now
		emit(p.BytesWritten, p.TotalBytes, "downloading")
	}

	var (
		savedPath string
		err       error
	)
	if s.downloadMetaFetcher != nil {
		savedPath, err = download.URLToPathWithMetaAndProgress(ctx, rawURL, destinationPath, s.downloadMetaFetcher, onProgress)
	} else {
		fetcher := s.downloadFetcher
		if fetcher == nil {
			fetcher = s.streamFetcher
		}
		var metaFetcher download.MetaStreamFetcher
		if fetcher != nil {
			metaFetcher = func(ctx context.Context, url string) (io.ReadCloser, download.Meta, error) {
				body, fetchErr := fetcher(ctx, url)
				return body, download.Meta{ContentLength: -1}, fetchErr
			}
		}
		savedPath, err = download.URLToPathWithMetaAndProgress(ctx, rawURL, destinationPath, metaFetcher, onProgress)
	}

	if err != nil {
		emit(lastWritten, lastTotal, "failed")
		return "", err
	}
	if lastTotal <= 0 && lastWritten > 0 {
		lastTotal = lastWritten
	}
	emit(lastWritten, lastTotal, "completed")
	return savedPath, nil
}
