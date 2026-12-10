package service

import (
	"context"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/download"
)

// WithDownloadFetcher 注入用于用户主动「下载」远端链接的流式读取器（不设 10 秒元数据短超时）。
func WithDownloadFetcher(fetcher StreamFetcher) OSServiceOption {
	return func(s *OSService) {
		s.downloadFetcher = fetcher
	}
}

// DownloadURLToPath 将远端 http/https 链接流式下载到用户指定的本地路径。
func (s *OSService) DownloadURLToPath(ctx context.Context, rawURL string, destinationPath string) error {
	fetcher := s.downloadFetcher
	if fetcher == nil {
		fetcher = s.streamFetcher
	}
	return download.URLToPath(ctx, rawURL, destinationPath, download.StreamFetcher(fetcher))
}
