package service

import (
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/media"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

// 媒体地址由 service 生成，必须与 media 处理器实际路由逐字一致：
// 前端只消费 DTO 字段，不再有机会拼出另一套前缀。
func TestSourceDTOMediaURLsMatchHandlerRoutes(t *testing.T) {
	dto := sourceToDTO(core.Source{ID: "source-uuid", Type: storage.SourceTypeFile})

	if dto.MediaURL != media.SourceMediaURL("source-uuid") {
		t.Errorf("expected media url %q, got %q", media.SourceMediaURL("source-uuid"), dto.MediaURL)
	}
	if dto.ThumbnailURL != media.SourceThumbnailURL("source-uuid") {
		t.Errorf("expected thumbnail url %q, got %q", media.SourceThumbnailURL("source-uuid"), dto.ThumbnailURL)
	}
}

// 普通网页 url Source 没有本地字节可读，不应暴露会被 404 的媒体或缩略图地址。
func TestSourceDTOOmitsMediaURLsForWebURLSources(t *testing.T) {
	dto := sourceToDTO(core.Source{ID: "source-uuid", Type: storage.SourceTypeURL, Location: "https://example.com/article"})
	if dto.MediaURL != "" || dto.ThumbnailURL != "" {
		t.Errorf("expected no local media urls, got %q / %q", dto.MediaURL, dto.ThumbnailURL)
	}
}

// 图片与视频直链 url Source 暴露 ThumbnailURL 供回填缓存读取，仍不暴露 MediaURL。
func TestSourceDTOExposesThumbnailURLForMediaURLSources(t *testing.T) {
	cases := []core.Source{
		{ID: "url-img", Type: storage.SourceTypeURL, Location: "https://example.com/photo.webp"},
		{ID: "url-vid", Type: storage.SourceTypeURL, Location: "https://example.com/clip.mp4"},
		{ID: "url-vid-ct", Type: storage.SourceTypeURL, Location: "https://example.com/stream", MetadataJSON: `{"content_type":"video/mp4"}`},
		{ID: "url-aud", Type: storage.SourceTypeURL, Location: "https://example.com/song.mp3"},
		{ID: "url-aud-ct", Type: storage.SourceTypeURL, Location: "https://example.com/audio-stream", MetadataJSON: `{"content_type":"audio/ogg"}`},
	}
	for _, src := range cases {
		dto := sourceToDTO(src)
		if dto.MediaURL != "" {
			t.Errorf("%s: expected empty media url, got %q", src.ID, dto.MediaURL)
		}
		if dto.ThumbnailURL != media.SourceThumbnailURL(src.ID) {
			t.Errorf("%s: expected thumbnail url %q, got %q", src.ID, media.SourceThumbnailURL(src.ID), dto.ThumbnailURL)
		}
	}
}
