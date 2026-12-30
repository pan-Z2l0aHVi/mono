package core

import (
	"encoding/json"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"strings"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

// resourceKindByExtension 只描述文件入口的展示分类，不读取文件内容。
// 未列出的扩展名稳定归入 file，避免前端各自维护一份降级词表。
var resourceKindByExtension = map[string]storage.ResourceKind{
	// 图片
	".avif": storage.ResourceKindImage,
	".bmp":  storage.ResourceKindImage,
	".gif":  storage.ResourceKindImage,
	".heic": storage.ResourceKindImage,
	".heif": storage.ResourceKindImage,
	".ico":  storage.ResourceKindImage,
	".jpeg": storage.ResourceKindImage,
	".jpg":  storage.ResourceKindImage,
	".png":  storage.ResourceKindImage,
	".svg":  storage.ResourceKindImage,
	".tif":  storage.ResourceKindImage,
	".tiff": storage.ResourceKindImage,
	".webp": storage.ResourceKindImage,

	// 视频
	".3gp":  storage.ResourceKindVideo,
	".avi":  storage.ResourceKindVideo,
	".flv":  storage.ResourceKindVideo,
	".m4v":  storage.ResourceKindVideo,
	".mkv":  storage.ResourceKindVideo,
	".mov":  storage.ResourceKindVideo,
	".mp4":  storage.ResourceKindVideo,
	".mpeg": storage.ResourceKindVideo,
	".mpg":  storage.ResourceKindVideo,
	".webm": storage.ResourceKindVideo,
	".wmv":  storage.ResourceKindVideo,

	// 音频
	".aac":  storage.ResourceKindAudio,
	".aif":  storage.ResourceKindAudio,
	".aiff": storage.ResourceKindAudio,
	".alac": storage.ResourceKindAudio,
	".flac": storage.ResourceKindAudio,
	".m4a":  storage.ResourceKindAudio,
	".mp3":  storage.ResourceKindAudio,
	".oga":  storage.ResourceKindAudio,
	".ogg":  storage.ResourceKindAudio,
	".opus": storage.ResourceKindAudio,
	".wav":  storage.ResourceKindAudio,
	".wma":  storage.ResourceKindAudio,

	// 文档与文本
	".csv":      storage.ResourceKindDocument,
	".doc":      storage.ResourceKindDocument,
	".docx":     storage.ResourceKindDocument,
	".epub":     storage.ResourceKindDocument,
	".md":       storage.ResourceKindDocument,
	".markdown": storage.ResourceKindDocument,
	".odt":      storage.ResourceKindDocument,
	".odp":      storage.ResourceKindDocument,
	".ods":      storage.ResourceKindDocument,
	".pages":    storage.ResourceKindDocument,
	".pdf":      storage.ResourceKindDocument,
	".ppt":      storage.ResourceKindDocument,
	".pptx":     storage.ResourceKindDocument,
	".rtf":      storage.ResourceKindDocument,
	".tex":      storage.ResourceKindDocument,
	".tsv":      storage.ResourceKindDocument,
	".txt":      storage.ResourceKindDocument,
	".xls":      storage.ResourceKindDocument,
	".xlsx":     storage.ResourceKindDocument,

	// 源码与结构化数据
	".bash":       storage.ResourceKindJSON,
	".c":          storage.ResourceKindJSON,
	".cc":         storage.ResourceKindJSON,
	".cpp":        storage.ResourceKindJSON,
	".cs":         storage.ResourceKindJSON,
	".css":        storage.ResourceKindJSON,
	".cxx":        storage.ResourceKindJSON,
	".diff":       storage.ResourceKindJSON,
	".dockerfile": storage.ResourceKindJSON,
	".geojson":    storage.ResourceKindJSON,
	".go":         storage.ResourceKindJSON,
	".h":          storage.ResourceKindJSON,
	".hpp":        storage.ResourceKindJSON,
	".htm":        storage.ResourceKindJSON,
	".html":       storage.ResourceKindJSON,
	".ini":        storage.ResourceKindJSON,
	".java":       storage.ResourceKindJSON,
	".js":         storage.ResourceKindJSON,
	".json":       storage.ResourceKindJSON,
	".jsonl":      storage.ResourceKindJSON,
	".jsx":        storage.ResourceKindJSON,
	".kt":         storage.ResourceKindJSON,
	".less":       storage.ResourceKindJSON,
	".lua":        storage.ResourceKindJSON,
	".mjs":        storage.ResourceKindJSON,
	".ndjson":     storage.ResourceKindJSON,
	".patch":      storage.ResourceKindJSON,
	".php":        storage.ResourceKindJSON,
	".py":         storage.ResourceKindJSON,
	".rb":         storage.ResourceKindJSON,
	".rs":         storage.ResourceKindJSON,
	".sass":       storage.ResourceKindJSON,
	".scss":       storage.ResourceKindJSON,
	".sh":         storage.ResourceKindJSON,
	".sql":        storage.ResourceKindJSON,
	".svelte":     storage.ResourceKindJSON,
	".swift":      storage.ResourceKindJSON,
	".toml":       storage.ResourceKindJSON,
	".ts":         storage.ResourceKindJSON,
	".tsx":        storage.ResourceKindJSON,
	".vue":        storage.ResourceKindJSON,
	".xml":        storage.ResourceKindJSON,
	".yaml":       storage.ResourceKindJSON,
	".yml":        storage.ResourceKindJSON,
	".zsh":        storage.ResourceKindJSON,

	// 压缩包
	".7z":   storage.ResourceKindArchive,
	".ace":  storage.ResourceKindArchive,
	".alz":  storage.ResourceKindArchive,
	".arc":  storage.ResourceKindArchive,
	".arj":  storage.ResourceKindArchive,
	".br":   storage.ResourceKindArchive,
	".bz":   storage.ResourceKindArchive,
	".bz2":  storage.ResourceKindArchive,
	".cab":  storage.ResourceKindArchive,
	".cpio": storage.ResourceKindArchive,
	".dar":  storage.ResourceKindArchive,
	".gz":   storage.ResourceKindArchive,
	".gzip": storage.ResourceKindArchive,
	".kgb":  storage.ResourceKindArchive,
	".lha":  storage.ResourceKindArchive,
	".lz":   storage.ResourceKindArchive,
	".lz4":  storage.ResourceKindArchive,
	".lzh":  storage.ResourceKindArchive,
	".lzma": storage.ResourceKindArchive,
	".lzo":  storage.ResourceKindArchive,
	".pea":  storage.ResourceKindArchive,
	".rar":  storage.ResourceKindArchive,
	".rz":   storage.ResourceKindArchive,
	".s7z":  storage.ResourceKindArchive,
	".shar": storage.ResourceKindArchive,
	".sit":  storage.ResourceKindArchive,
	".sitx": storage.ResourceKindArchive,
	".sqx":  storage.ResourceKindArchive,
	".sz":   storage.ResourceKindArchive,
	".tar":  storage.ResourceKindArchive,
	".taz":  storage.ResourceKindArchive,
	".tbz":  storage.ResourceKindArchive,
	".tbz2": storage.ResourceKindArchive,
	".tgz":  storage.ResourceKindArchive,
	".tlz":  storage.ResourceKindArchive,
	".txz":  storage.ResourceKindArchive,
	".tz":   storage.ResourceKindArchive,
	".tzst": storage.ResourceKindArchive,
	".wim":  storage.ResourceKindArchive,
	".xar":  storage.ResourceKindArchive,
	".xz":   storage.ResourceKindArchive,
	".z":    storage.ResourceKindArchive,
	".zip":  storage.ResourceKindArchive,
	".zipx": storage.ResourceKindArchive,
	".zoo":  storage.ResourceKindArchive,
	".zpaq": storage.ResourceKindArchive,
	".zst":  storage.ResourceKindArchive,
	".zstd": storage.ResourceKindArchive,
	".zz":   storage.ResourceKindArchive,
}

// resourceViewMetadata 从首选 Source 派生仅用于展示的字段。
// 领域规则保证 Resource 始终有首选 Source；首个 Source 只作为异常旧数据的防御性回退。
func resourceViewMetadata(sources []Source) (storage.ResourceKind, *int64) {
	var preferred *Source
	for i := range sources {
		if sources[i].IsPreferred {
			preferred = &sources[i]
			break
		}
	}
	if preferred == nil && len(sources) > 0 {
		preferred = &sources[0]
	}
	if preferred == nil {
		return storage.ResourceKindFile, nil
	}
	if preferred.Type == storage.SourceTypeURL {
		// URL 来源按展示分类（见 resourceKindForURL）：直链图片/视频/音频/压缩包
		// （扩展名优先，探测到的 Content-Type 兜底）归入对应类型，其余保持 web。
		// 见 interweave AGENTS.md「资源（Resource）」。
		if kind := resourceKindForURL(preferred); kind != storage.ResourceKindWeb {
			return kind, nil
		}
		return storage.ResourceKindWeb, nil
	}

	kind := resourceKindForFile(preferred.Location)
	if preferred.Type != storage.SourceTypeFile || !preferred.Available {
		return kind, nil
	}

	verdict, size := ProbeFileServability(preferred.Location)
	if verdict != FileServable {
		return kind, nil
	}
	// 展示型 size 只信任可读文件：额外的 Open 探针保留。
	file, err := os.Open(preferred.Location)
	if err != nil {
		return kind, nil
	}
	_ = file.Close()
	return kind, size
}

// ResourceKindForFile 返回本地文件路径的权威展示分类，供 media 与 service 复用单一扩展名词表。
func ResourceKindForFile(location string) storage.ResourceKind {
	return resourceKindForFile(location)
}

// ResourceKindForSource 返回单个 Source 的权威展示分类（file 按扩展名，url 按扩展名 + Content-Type）。
func ResourceKindForSource(source storage.SourceModel) storage.ResourceKind {
	if source.Type == storage.SourceTypeURL {
		return resourceKindForURL(&source)
	}
	return resourceKindForFile(source.Location)
}

// sourceContentType 读取 URL Source 已抓取的 Content-Type，缺失时返回空串。
func sourceContentType(source storage.SourceModel) string {
	if source.MetadataJSON == "" {
		return ""
	}
	var metadata remote.URLMetadata
	if json.Unmarshal([]byte(source.MetadataJSON), &metadata) != nil {
		return ""
	}
	return metadata.ContentType
}

func resourceKindForFile(location string) storage.ResourceKind {
	ext := strings.ToLower(filepath.Ext(location))
	if kind, ok := resourceKindByExtension[ext]; ok {
		return kind
	}
	return storage.ResourceKindFile
}

var archiveContentTypes = map[string]struct{}{
	"application/zip":                   {},
	"application/x-zip":                 {},
	"application/x-zip-compressed":      {},
	"application/gzip":                  {},
	"application/x-gzip":                {},
	"application/x-tar":                 {},
	"application/x-7z-compressed":       {},
	"application/vnd.rar":               {},
	"application/x-rar-compressed":      {},
	"application/x-bzip":                {},
	"application/x-bzip2":               {},
	"application/x-xz":                  {},
	"application/zstd":                  {},
	"application/x-zstd":                {},
	"application/x-lz4":                 {},
	"application/x-lzh-compressed":      {},
	"application/x-cab":                 {},
	"application/vnd.ms-cab-compressed": {},
	"application/x-cpio":                {},
}

func isArchiveContentType(contentType string) bool {
	ct := strings.ToLower(strings.TrimSpace(contentType))
	if idx := strings.IndexByte(ct, ';'); idx >= 0 {
		ct = strings.TrimSpace(ct[:idx])
	}
	_, ok := archiveContentTypes[ct]
	return ok
}

// resourceKindForURL 把直链图片、视频、音频与压缩包分别归为 image / video / audio / archive：扩展名优先，
// Content-Type 兜底（image/* → image，video/* → video，audio/* → audio，常见压缩包 MIME → archive）。
// 其余一律保持 web——.html/.json 这类扩展名是页面/数据的概率远高于直链文件，页面链接的展示身份不变。
func resourceKindForURL(source *Source) storage.ResourceKind {
	return resourceKindForURLParts(source.Location, sourceContentType(*source))
}

func resourceKindForURLParts(location string, contentType string) storage.ResourceKind {
	if parsed, err := url.Parse(location); err == nil {
		ext := strings.ToLower(path.Ext(strings.TrimRight(parsed.Path, "/")))
		switch resourceKindByExtension[ext] {
		case storage.ResourceKindImage:
			return storage.ResourceKindImage
		case storage.ResourceKindVideo:
			return storage.ResourceKindVideo
		case storage.ResourceKindAudio:
			return storage.ResourceKindAudio
		case storage.ResourceKindArchive:
			return storage.ResourceKindArchive
		}
	}
	switch {
	case strings.HasPrefix(contentType, "image/"):
		return storage.ResourceKindImage
	case strings.HasPrefix(contentType, "video/"):
		return storage.ResourceKindVideo
	case strings.HasPrefix(contentType, "audio/"):
		return storage.ResourceKindAudio
	case isArchiveContentType(contentType):
		return storage.ResourceKindArchive
	}
	return storage.ResourceKindWeb
}
