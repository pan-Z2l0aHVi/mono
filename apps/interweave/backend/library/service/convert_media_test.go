package service

import (
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/assets"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

// 媒体地址由 service 生成，必须与 media 处理器实际路由逐字一致：
// 前端只消费 DTO 字段，不再有机会拼出另一套前缀。
func TestSourceDTOMediaURLsMatchHandlerRoutes(t *testing.T) {
	dto := sourceToDTO(core.Source{ID: "source-uuid", Type: storage.SourceTypeFile, Location: "/tmp/photo.png"})

	if dto.MediaURL != assets.SourceMediaURL("source-uuid") {
		t.Errorf("expected media url %q, got %q", assets.SourceMediaURL("source-uuid"), dto.MediaURL)
	}
	if dto.ThumbnailURL != assets.SourceThumbnailURL("source-uuid") {
		t.Errorf("expected thumbnail url %q, got %q", assets.SourceThumbnailURL("source-uuid"), dto.ThumbnailURL)
	}
}

// 普通网页 url Source 不暴露本地 MediaURL，但暴露后端缓存的 favicon ThumbnailURL。
func TestSourceDTOOmitsMediaURLsForWebURLSources(t *testing.T) {
	dto := sourceToDTO(core.Source{ID: "source-uuid", Type: storage.SourceTypeURL, Location: "https://example.com/article"})
	if dto.MediaURL != "" {
		t.Errorf("expected empty media url, got %q", dto.MediaURL)
	}
	if dto.ThumbnailURL != assets.SourceThumbnailURL("source-uuid") {
		t.Errorf("expected thumbnail url %q, got %q", assets.SourceThumbnailURL("source-uuid"), dto.ThumbnailURL)
	}
}

// 远程图片直链 url Source 同时暴露 MediaURL（走流式代理缓存）与 ThumbnailURL；
// 视频与音频直链 url Source 暴露 ThumbnailURL 供回填缓存读取，仍不暴露 MediaURL。
func TestSourceDTOExposesThumbnailURLForMediaURLSources(t *testing.T) {
	cases := []struct {
		src          core.Source
		wantMediaURL string
	}{
		{
			src:          core.Source{ID: "url-img", Type: storage.SourceTypeURL, Location: "https://example.com/photo.webp"},
			wantMediaURL: assets.SourceMediaURL("url-img"),
		},
		{
			src:          core.Source{ID: "url-img-ct", Type: storage.SourceTypeURL, Location: "https://example.com/raw", MetadataJSON: `{"content_type":"image/png"}`},
			wantMediaURL: assets.SourceMediaURL("url-img-ct"),
		},
		{
			src:          core.Source{ID: "url-vid", Type: storage.SourceTypeURL, Location: "https://example.com/clip.mp4"},
			wantMediaURL: "",
		},
		{
			src:          core.Source{ID: "url-vid-ct", Type: storage.SourceTypeURL, Location: "https://example.com/stream", MetadataJSON: `{"content_type":"video/mp4"}`},
			wantMediaURL: "",
		},
		{
			src:          core.Source{ID: "url-aud", Type: storage.SourceTypeURL, Location: "https://example.com/song.mp3"},
			wantMediaURL: "",
		},
		{
			src:          core.Source{ID: "url-aud-ct", Type: storage.SourceTypeURL, Location: "https://example.com/audio-stream", MetadataJSON: `{"content_type":"audio/ogg"}`},
			wantMediaURL: "",
		},
	}
	for _, tc := range cases {
		dto := sourceToDTO(tc.src)
		if dto.MediaURL != tc.wantMediaURL {
			t.Errorf("%s: expected media url %q, got %q", tc.src.ID, tc.wantMediaURL, dto.MediaURL)
		}
		if dto.ThumbnailURL != assets.SourceThumbnailURL(tc.src.ID) {
			t.Errorf("%s: expected thumbnail url %q, got %q", tc.src.ID, assets.SourceThumbnailURL(tc.src.ID), dto.ThumbnailURL)
		}
	}
}
