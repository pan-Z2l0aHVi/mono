package core

import (
	"context"
	"net/url"
	"path"
	"path/filepath"
	"strings"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/formatprobe"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

// MediaProbe 是本地探测结果：展示字段与视频轨存在性。
// VideoTrack 只用于探测阶段决定是否走原生抽帧，不持久化。
type MediaProbe struct {
	Meta       MediaMeta
	VideoTrack formatprobe.VideoTrack
}

// MediaMetaProber 是 core 面向媒体头/原生提取的窄接口，由 library.NewRuntime 注入。
type MediaMetaProber interface {
	ProbeFileMediaMeta(ctx context.Context, path string, kind storage.ResourceKind) (MediaProbe, bool)
}

// URLArtworkSink 保存远程音频内嵌封面；由 library.NewRuntime 注入，nil 时跳过。
type URLArtworkSink interface {
	HasURLArtwork(sourceID string, location string) bool
	SaveURLArtwork(sourceID string, location string, raw []byte) bool
}

// saveArtworkIfMissing 统一远程封面写入前的跳过规则，避免 ingest 与 backfill 各写一份。
func saveArtworkIfMissing(sink URLArtworkSink, sourceID, location string, artwork []byte) bool {
	if sink == nil || len(artwork) == 0 || sourceID == "" {
		return false
	}
	if sink.HasURLArtwork(sourceID, location) {
		return false
	}
	return sink.SaveURLArtwork(sourceID, location, artwork)
}

// MetaFields 描述某类 Source 允许写入的展示字段。
type MetaFields uint8

const (
	MetaWidth MetaFields = 1 << iota
	MetaHeight
	MetaDuration
)

var (
	videoDurationExtensions = map[string]struct{}{
		".3gp": {}, ".avi": {}, ".m4v": {}, ".mkv": {}, ".mov": {},
		".mp4": {}, ".webm": {},
	}
	audioDurationExtensions = map[string]struct{}{
		".flac": {}, ".m4a": {}, ".mp3": {}, ".wav": {},
	}
	documentThumbnailExtensions = map[string]struct{}{
		".pdf": {}, ".epub": {}, ".docx": {}, ".pptx": {}, ".xlsx": {},
		".odt": {}, ".odp": {}, ".ods": {},
	}
	// unsupportedRemoteMediaTypes 本期没有纯 Go 解析能力，按 Content-Type 短路，避免无意义抓取。
	unsupportedRemoteMediaTypes = map[string]struct{}{
		"audio/ogg":      {},
		"audio/opus":     {},
		"audio/aac":      {},
		"audio/aiff":     {},
		"audio/x-aiff":   {},
		"audio/x-ms-wma": {},
		"audio/x-alac":   {},
		"video/x-flv":    {},
		"video/x-ms-wmv": {},
		"video/mpeg":     {},
	}
)

// ExpectedMetaFields 用于 URL/无扩展名入口：只按 kind 决定允许写入的字段。
func ExpectedMetaFields(kind storage.ResourceKind) MetaFields {
	switch kind {
	case storage.ResourceKindImage:
		return MetaWidth | MetaHeight
	case storage.ResourceKindVideo:
		return MetaWidth | MetaHeight | MetaDuration
	case storage.ResourceKindAudio:
		return MetaDuration
	default:
		return 0
	}
}

// ExpectedFileMetaFields 用于本地文件：kind 与扩展名共同决定允许写入的字段。
func ExpectedFileMetaFields(kind storage.ResourceKind, location string) MetaFields {
	switch kind {
	case storage.ResourceKindImage:
		return MetaWidth | MetaHeight
	case storage.ResourceKindVideo:
		if _, ok := videoDurationExtensions[strings.ToLower(filepath.Ext(location))]; ok {
			return MetaWidth | MetaHeight | MetaDuration
		}
		return MetaWidth | MetaHeight
	case storage.ResourceKindAudio:
		if _, ok := audioDurationExtensions[strings.ToLower(filepath.Ext(location))]; ok {
			return MetaDuration
		}
		return 0
	default:
		return 0
	}
}

// ExpectedMetaFieldsForSource 按入口类型选择扩展名规则：本地文件看扩展名，远程按 kind。
func ExpectedMetaFieldsForSource(source storage.SourceModel, kind storage.ResourceKind) MetaFields {
	if source.Type == storage.SourceTypeFile {
		return ExpectedFileMetaFields(kind, source.Location)
	}
	return ExpectedMetaFields(kind)
}

// MediaMetaBackfillEligible 排除没有解析能力或只依赖原生回退的格式。
func MediaMetaBackfillEligible(kind storage.ResourceKind, location string) bool {
	return MediaMetaBackfillEligibleForSource(kind, location, "")
}

// MediaMetaBackfillEligibleForSource 在扩展名之外再按远程 Content-Type 排除无解析能力的格式。
func MediaMetaBackfillEligibleForSource(kind storage.ResourceKind, location string, contentType string) bool {
	if kind != storage.ResourceKindImage && kind != storage.ResourceKindVideo && kind != storage.ResourceKindAudio {
		return false
	}
	ext := localOrURLPathExt(location)
	if ext != "" {
		switch kind {
		case storage.ResourceKindVideo:
			if _, ok := videoDurationExtensions[ext]; !ok {
				return false
			}
		case storage.ResourceKindAudio:
			if _, ok := audioDurationExtensions[ext]; !ok {
				return false
			}
		}
	}
	if mediaType := baseContentType(contentType); mediaType != "" {
		if _, ok := unsupportedRemoteMediaTypes[mediaType]; ok {
			return false
		}
	}
	return true
}

// filterMediaMeta 只保留 fields 允许的字段，避免把容器的额外输出写进不支持的入口。
func filterMediaMeta(meta MediaMeta, fields MetaFields) MediaMeta {
	var out MediaMeta
	if fields&MetaWidth != 0 {
		out.Width = meta.Width
	}
	if fields&MetaHeight != 0 {
		out.Height = meta.Height
	}
	if fields&MetaDuration != 0 {
		out.DurationMs = meta.DurationMs
	}
	return out
}

// mediaMetaAdds 判断探测结果是否为当前记录补充了至少一个缺失字段。
func mediaMetaAdds(fields MetaFields, current MediaMeta, probed MediaMeta) bool {
	if fields&MetaWidth != 0 && current.Width <= 0 && probed.Width > 0 {
		return true
	}
	if fields&MetaHeight != 0 && current.Height <= 0 && probed.Height > 0 {
		return true
	}
	if fields&MetaDuration != 0 && current.DurationMs <= 0 && probed.DurationMs > 0 {
		return true
	}
	return false
}

func baseContentType(contentType string) string {
	if idx := strings.IndexByte(contentType, ';'); idx >= 0 {
		contentType = contentType[:idx]
	}
	return strings.ToLower(strings.TrimSpace(contentType))
}

// MetaComplete 按当前已写入字段判定是否还需要回填。
// 视频以时长作为完成条件；宽高为 best-effort，避免 audio-only MP4 反复重探。
func MetaComplete(kind storage.ResourceKind, meta MediaMeta) bool {
	switch kind {
	case storage.ResourceKindImage:
		return meta.Width > 0 && meta.Height > 0
	case storage.ResourceKindAudio:
		return meta.DurationMs > 0
	case storage.ResourceKindVideo:
		return meta.DurationMs > 0
	default:
		return true
	}
}

// DocumentThumbnailAllowed 是文档进入缩略图链路的扩展名白名单。
func DocumentThumbnailAllowed(location string) bool {
	_, ok := documentThumbnailExtensions[strings.ToLower(filepath.Ext(location))]
	return ok
}

// ThumbnailAllowed 是本地 GET/pending/DTO 的单一门控。
func ThumbnailAllowed(kind storage.ResourceKind, location string) bool {
	switch kind {
	case storage.ResourceKindImage, storage.ResourceKindVideo, storage.ResourceKindAudio:
		return true
	case storage.ResourceKindDocument:
		return DocumentThumbnailAllowed(location)
	default:
		return false
	}
}

// ThumbnailUploadAllowed 只允许前端为图片/视频/音频上传缩略图。
func ThumbnailUploadAllowed(kind storage.ResourceKind) bool {
	return kind == storage.ResourceKindImage || kind == storage.ResourceKindVideo || kind == storage.ResourceKindAudio
}

func localOrURLPathExt(location string) string {
	if parsed, err := url.Parse(location); err == nil && parsed.Scheme != "" {
		return strings.ToLower(path.Ext(strings.TrimRight(parsed.Path, "/")))
	}
	return strings.ToLower(filepath.Ext(location))
}

// URLPDFThumbnailAllowed 判断远程 URL Source 是否为受控开放的 PDF 直链（.pdf 扩展名或 application/pdf Content-Type）。
func URLPDFThumbnailAllowed(source storage.SourceModel) bool {
	if source.Type != storage.SourceTypeURL {
		return false
	}
	if parsed, err := url.Parse(source.Location); err == nil {
		if strings.EqualFold(path.Ext(strings.TrimRight(parsed.Path, "/")), ".pdf") {
			return true
		}
	}
	ct := strings.ToLower(strings.TrimSpace(sourceContentType(source)))
	return ct == "application/pdf" || strings.HasPrefix(ct, "application/pdf;")
}
