package download

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const defaultDownloadTimeout = 10 * time.Minute

// StreamFetcher 按 URL 拉取远端响应流，由调用方负责关闭。
type StreamFetcher func(ctx context.Context, url string) (io.ReadCloser, error)

// Meta 描述下载响应携带的文件类型元数据，用于在目标路径缺少扩展名时推导补齐。
type Meta struct {
	ContentType        string
	ContentDisposition string
}

// MetaStreamFetcher 按 URL 拉取远端响应流及响应头元数据，由调用方负责关闭。
type MetaStreamFetcher func(ctx context.Context, url string) (io.ReadCloser, Meta, error)

// URLToPath 将远端 http/https 链接流式下载到用户指定的本地路径。
// 下载先写入同目录临时文件并设置常规可读权限，全部写完后再原子替换目标路径，避免失败时留下半截或损坏文件。
func URLToPath(ctx context.Context, rawURL string, destinationPath string, fetcher StreamFetcher) error {
	if fetcher == nil {
		return errors.New("download stream fetcher is not configured")
	}
	return URLToPathWithMeta(ctx, rawURL, destinationPath, func(ctx context.Context, targetURL string) (io.ReadCloser, Meta, error) {
		body, err := fetcher(ctx, targetURL)
		return body, Meta{}, err
	})
}

// URLToPathWithMeta 将远端 http/https 链接流式下载到指定本地路径；
// 当目标路径缺少扩展名时，按 URL 查询参数 → Content-Disposition → Content-Type → 魔数嗅探顺序补齐扩展名。
func URLToPathWithMeta(ctx context.Context, rawURL string, destinationPath string, fetcher MetaStreamFetcher) error {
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

	body, meta, err := fetcher(downloadCtx, trimmedURL)
	if err != nil {
		return err
	}
	defer body.Close()

	var sniffBuf []byte
	var reader io.Reader = body
	finalDest := cleanDest
	if !hasValidExtension(filepath.Base(cleanDest)) {
		buf := make([]byte, 512)
		n, readErr := io.ReadFull(body, buf)
		if readErr != nil && !errors.Is(readErr, io.EOF) && !errors.Is(readErr, io.ErrUnexpectedEOF) {
			return fmt.Errorf("read downloaded content: %w", readErr)
		}
		sniffBuf = buf[:n]
		reader = io.MultiReader(bytes.NewReader(sniffBuf), body)
		if ext := inferExtension(parsed, meta, sniffBuf); ext != "" {
			finalDest = cleanDest + ext
		}
	}

	dir := filepath.Dir(finalDest)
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

	if _, err := io.Copy(tmp, reader); err != nil {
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

	if err := os.Rename(tmpPath, finalDest); err != nil {
		return fmt.Errorf("finalize downloaded file: %w", err)
	}
	cleanupTemp = false
	return nil
}

func hasValidExtension(base string) bool {
	ext := extractValidExt(base)
	return ext != ""
}

func extractValidExt(filename string) string {
	base := filepath.Base(strings.TrimSpace(filename))
	dot := strings.LastIndex(base, ".")
	if dot <= 0 || dot == len(base)-1 {
		return ""
	}
	return normalizeExt(base[dot:])
}

func normalizeExt(raw string) string {
	trimmed := strings.ToLower(strings.TrimSpace(raw))
	trimmed = strings.TrimPrefix(trimmed, ".")
	if len(trimmed) == 0 || len(trimmed) > 12 {
		return ""
	}
	for i := 0; i < len(trimmed); i++ {
		c := trimmed[i]
		isLower := c >= 'a' && c <= 'z'
		isDigit := c >= '0' && c <= '9'
		if !isLower && !isDigit {
			return ""
		}
	}
	return "." + trimmed
}

func inferExtension(parsed *url.URL, meta Meta, sniff []byte) string {
	if ext := extFromURLQuery(parsed); ext != "" {
		return ext
	}
	if ext := extFromContentDisposition(meta.ContentDisposition); ext != "" {
		return ext
	}
	if ext := extFromContentType(meta.ContentType); ext != "" {
		return ext
	}
	return extFromMagicBytes(sniff)
}

func extFromURLQuery(parsed *url.URL) string {
	if parsed == nil {
		return ""
	}
	q := parsed.Query()
	for _, key := range []string{"fm", "format", "ext"} {
		if ext := normalizeExt(q.Get(key)); ext != "" {
			return ext
		}
	}
	return ""
}

func extFromContentDisposition(header string) string {
	if strings.TrimSpace(header) == "" {
		return ""
	}
	_, params, err := mime.ParseMediaType(header)
	if err != nil {
		return ""
	}
	if name := params["filename"]; name != "" {
		return extractValidExt(name)
	}
	return ""
}

var contentTypeExtMap = map[string]string{
	"image/jpeg":                    ".jpg",
	"image/jpg":                     ".jpg",
	"image/png":                     ".png",
	"image/webp":                    ".webp",
	"image/gif":                     ".gif",
	"image/avif":                    ".avif",
	"image/heic":                    ".heic",
	"image/heif":                    ".heif",
	"image/bmp":                     ".bmp",
	"image/svg+xml":                 ".svg",
	"image/tiff":                    ".tiff",
	"image/x-icon":                  ".ico",
	"image/vnd.microsoft.icon":      ".ico",
	"video/mp4":                     ".mp4",
	"video/webm":                    ".webm",
	"video/quicktime":               ".mov",
	"video/x-matroska":              ".mkv",
	"video/x-msvideo":               ".avi",
	"video/mpeg":                    ".mpeg",
	"audio/mpeg":                    ".mp3",
	"audio/mp4":                     ".m4a",
	"audio/aac":                     ".aac",
	"audio/flac":                    ".flac",
	"audio/wav":                     ".wav",
	"audio/x-wav":                   ".wav",
	"audio/ogg":                     ".ogg",
	"audio/opus":                    ".opus",
	"audio/webm":                    ".weba",
	"application/pdf":               ".pdf",
	"application/zip":               ".zip",
	"application/gzip":              ".gz",
	"application/x-7z-compressed":   ".7z",
	"application/vnd.rar":           ".rar",
	"application/json":              ".json",
	"application/xml":               ".xml",
	"text/html":                     ".html",
	"text/plain":                    ".txt",
	"text/markdown":                 ".md",
	"text/csv":                      ".csv",
	"application/msword":            ".doc",
	"application/vnd.ms-excel":      ".xls",
	"application/vnd.ms-powerpoint": ".ppt",
	"application/vnd.openxmlformats-officedocument.wordprocessingml.document":   ".docx",
	"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":         ".xlsx",
	"application/vnd.openxmlformats-officedocument.presentationml.presentation": ".pptx",
}

func extFromContentType(header string) string {
	if strings.TrimSpace(header) == "" {
		return ""
	}
	mediaType, _, err := mime.ParseMediaType(header)
	if err != nil {
		return ""
	}
	mediaType = strings.ToLower(strings.TrimSpace(mediaType))
	if mediaType == "" || mediaType == "application/octet-stream" || mediaType == "binary/octet-stream" {
		return ""
	}
	if ext, ok := contentTypeExtMap[mediaType]; ok {
		return ext
	}
	return ""
}

func extFromMagicBytes(sniff []byte) string {
	if len(sniff) == 0 {
		return ""
	}
	// ISO BMFF (ftyp box): HEIC/HEIF, AVIF, MP4, M4A, MOV
	if len(sniff) >= 12 && string(sniff[4:8]) == "ftyp" {
		brand := string(sniff[8:12])
		switch brand {
		case "heic", "heix", "hevc", "hevx", "mif1", "msf1":
			return ".heic"
		case "avif", "avis":
			return ".avif"
		case "M4A ":
			return ".m4a"
		case "qt  ":
			return ".mov"
		case "isom", "iso2", "mp41", "mp42", "M4V ", "avc1":
			return ".mp4"
		}
	}
	if len(sniff) >= 12 && string(sniff[0:4]) == "RIFF" && string(sniff[8:12]) == "WEBP" {
		return ".webp"
	}
	if len(sniff) >= 4 && bytes.Equal(sniff[0:4], []byte{0x1a, 0x45, 0xdf, 0xa3}) {
		if bytes.Contains(sniff, []byte("webm")) {
			return ".webm"
		}
		return ".mkv"
	}
	if len(sniff) >= 4 && string(sniff[0:4]) == "fLaC" {
		return ".flac"
	}
	if len(sniff) >= 4 && string(sniff[0:4]) == "OggS" {
		return ".ogg"
	}
	if len(sniff) >= 3 && string(sniff[0:3]) == "ID3" {
		return ".mp3"
	}
	if len(sniff) >= 5 && string(sniff[0:5]) == "%PDF-" {
		return ".pdf"
	}
	if len(sniff) >= 4 && bytes.Equal(sniff[0:4], []byte{0x50, 0x4b, 0x03, 0x04}) {
		return ".zip"
	}

	detected := http.DetectContentType(sniff)
	if ext := extFromContentType(detected); ext != "" {
		// 避免把无明确特征的任意二进制误标成 .txt
		if ext == ".txt" {
			return ""
		}
		return ext
	}
	return ""
}
