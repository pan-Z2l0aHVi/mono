// cspell:ignore MSNV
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
	"path"
	"path/filepath"
	"strings"
	"time"
)

const (
	defaultDownloadTimeout         = 10 * time.Minute
	downloadProgressReportInterval = 60 * time.Millisecond
)

// StreamFetcher 按 URL 拉取远端响应流，由调用方负责关闭。
type StreamFetcher func(ctx context.Context, url string) (io.ReadCloser, error)

// Meta 描述下载响应携带的文件类型元数据，用于在目标路径缺少或错配扩展名时推导补齐，以及回报总字节数。
type Meta struct {
	ContentType        string
	ContentDisposition string
	ContentLength      int64
}

// Progress 描述单次流式下载的实时字节进度；TotalBytes <= 0 表示远端未提供 Content-Length。
type Progress struct {
	BytesWritten int64
	TotalBytes   int64
}

// ProgressFunc 在流式下载写入期间被回调，用于向前端推送实时下载进度。
type ProgressFunc func(Progress)

// MetaStreamFetcher 按 URL 拉取远端响应流及响应头元数据，由调用方负责关闭。
type MetaStreamFetcher func(ctx context.Context, url string) (io.ReadCloser, Meta, error)

// URLToPath 将远端 http/https 链接流式下载到用户指定的本地路径，并返回实际落盘路径。
// 下载先写入同目录临时文件并设置常规可读权限，全部写完后再原子替换目标路径，避免失败时留下半截或损坏文件。
func URLToPath(ctx context.Context, rawURL string, destinationPath string, fetcher StreamFetcher) (string, error) {
	if fetcher == nil {
		return "", errors.New("download stream fetcher is not configured")
	}
	return URLToPathWithMetaAndProgress(ctx, rawURL, destinationPath, func(ctx context.Context, targetURL string) (io.ReadCloser, Meta, error) {
		body, err := fetcher(ctx, targetURL)
		return body, Meta{}, err
	}, nil)
}

// URLToPathWithMeta 将远端 http/https 链接流式下载到指定本地路径并返回实际落盘路径；
// 当目标路径缺少已知文件扩展名或与实际二进制容器不符时自动补齐/修正扩展名。
func URLToPathWithMeta(ctx context.Context, rawURL string, destinationPath string, fetcher MetaStreamFetcher) (string, error) {
	return URLToPathWithMetaAndProgress(ctx, rawURL, destinationPath, fetcher, nil)
}

// URLToPathWithMetaAndProgress 在 URLToPathWithMeta 基础上支持通过 onProgress 回报实时下载字节进度，并返回实际落盘路径。
func URLToPathWithMetaAndProgress(
	ctx context.Context,
	rawURL string,
	destinationPath string,
	fetcher MetaStreamFetcher,
	onProgress ProgressFunc,
) (string, error) {
	trimmedURL := strings.TrimSpace(rawURL)
	if trimmedURL == "" {
		return "", errors.New("download URL cannot be empty")
	}
	parsed, err := url.Parse(trimmedURL)
	if err != nil || parsed.Host == "" || (parsed.Scheme != "http" && parsed.Scheme != "https") {
		return "", fmt.Errorf("download URL must be a valid http or https URL: %q", trimmedURL)
	}

	trimmedDest := strings.TrimSpace(destinationPath)
	if trimmedDest == "" {
		return "", errors.New("destination path cannot be empty")
	}
	cleanDest := filepath.Clean(trimmedDest)

	if fetcher == nil {
		return "", errors.New("download stream fetcher is not configured")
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
		return "", err
	}
	defer body.Close()

	// 始终预读最多 512 字节用于魔数嗅探与 HTML 错误页拦截，避免防盗链/过期链接把 HTML 静默写进视频/图片文件。
	buf := make([]byte, 512)
	n, readErr := io.ReadFull(body, buf)
	if readErr != nil && !errors.Is(readErr, io.EOF) && !errors.Is(readErr, io.ErrUnexpectedEOF) {
		return "", fmt.Errorf("read downloaded content: %w", readErr)
	}
	sniffBuf := buf[:n]
	reader := io.MultiReader(bytes.NewReader(sniffBuf), body)

	destExt := extractKnownExt(filepath.Base(cleanDest))
	urlHintExt := extFromURLPath(parsed)
	if urlHintExt == "" {
		urlHintExt = extFromURLQuery(parsed)
	}
	expectedExt := destExt
	if expectedExt == "" {
		expectedExt = urlHintExt
	}
	if isBinaryMediaExt(expectedExt) && isHTMLResponse(meta.ContentType, sniffBuf) {
		return "", fmt.Errorf("remote server returned an HTML page instead of %s content", expectedExt)
	}

	finalDest := filepath.Clean(resolveFinalDest(cleanDest, destExt, parsed, meta, sniffBuf))

	dir := filepath.Dir(finalDest)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", fmt.Errorf("create destination directory: %w", err)
	}

	tmp, err := os.CreateTemp(dir, ".interweave-download-*")
	if err != nil {
		return "", fmt.Errorf("create temporary download file: %w", err)
	}
	tmpPath := tmp.Name()
	cleanupTemp := true
	defer func() {
		if cleanupTemp {
			_ = os.Remove(tmpPath)
		}
	}()

	totalBytes := meta.ContentLength
	if totalBytes < 0 {
		totalBytes = 0
	}
	var dst io.Writer = tmp
	var pw *progressWriter
	if onProgress != nil {
		onProgress(Progress{BytesWritten: 0, TotalBytes: totalBytes})
		pw = &progressWriter{
			w:          tmp,
			totalBytes: totalBytes,
			onProgress: onProgress,
		}
		dst = pw
	}

	if _, err := io.Copy(dst, reader); err != nil {
		_ = tmp.Close()
		return "", fmt.Errorf("write downloaded content: %w", err)
	}
	if err := tmp.Chmod(0o644); err != nil {
		_ = tmp.Close()
		return "", fmt.Errorf("set downloaded file permissions: %w", err)
	}
	if err := tmp.Close(); err != nil {
		return "", fmt.Errorf("close temporary download file: %w", err)
	}

	actualDest := finalDest
	reservedPath := ""
	if finalDest != cleanDest {
		// 当扩展名补全或容器魔数修正改变了落盘路径时，绕过了系统保存框的覆盖确认，
		// 通过原子排他占位自动避让同名文件，绝不静默覆盖已有磁盘文件。
		reserved, reserveErr := reserveUniquePath(finalDest)
		if reserveErr != nil {
			return "", fmt.Errorf("reserve destination file: %w", reserveErr)
		}
		actualDest = reserved
		reservedPath = reserved
	}

	if err := os.Rename(tmpPath, actualDest); err != nil {
		if reservedPath != "" {
			_ = os.Remove(reservedPath)
		}
		return "", fmt.Errorf("finalize downloaded file: %w", err)
	}
	cleanupTemp = false
	if pw != nil {
		finalTotal := totalBytes
		if finalTotal <= 0 {
			finalTotal = pw.written
		}
		onProgress(Progress{BytesWritten: pw.written, TotalBytes: finalTotal})
	}
	return filepath.Clean(actualDest), nil
}

func reserveUniquePath(target string) (string, error) {
	ext := filepath.Ext(target)
	stem := strings.TrimSuffix(target, ext)
	for i := 0; i <= 999; i++ {
		candidate := target
		if i > 0 {
			candidate = fmt.Sprintf("%s (%d)%s", stem, i, ext)
		}
		f, err := os.OpenFile(candidate, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)
		if err == nil {
			_ = f.Close()
			return candidate, nil
		}
		if !errors.Is(err, os.ErrExist) {
			return "", err
		}
	}
	return "", fmt.Errorf("failed to allocate unique destination path for %q", target)
}

type progressWriter struct {
	w          io.Writer
	written    int64
	totalBytes int64
	lastReport time.Time
	onProgress ProgressFunc
}

func (p *progressWriter) Write(b []byte) (int, error) {
	n, err := p.w.Write(b)
	if n > 0 {
		p.written += int64(n)
		now := time.Now()
		// 底层回调本身节流至 60ms（与 Wails 服务层节流间隔对齐），减少高频 32 KiB 写入对上层回调的开销；
		// 下载完成时的终态进度由调用方在 rename 后显式补发。
		if p.lastReport.IsZero() || now.Sub(p.lastReport) >= downloadProgressReportInterval || (p.totalBytes > 0 && p.written >= p.totalBytes) {
			p.lastReport = now
			p.onProgress(Progress{
				BytesWritten: p.written,
				TotalBytes:   p.totalBytes,
			})
		}
	}
	return n, err
}

func resolveFinalDest(cleanDest, destExt string, parsed *url.URL, meta Meta, sniff []byte) string {
	magicExt := extFromMagicBytes(sniff)
	if destExt == "" {
		if inferred := inferExtension(parsed, meta, sniff, magicExt); inferred != "" {
			return cleanDest + inferred
		}
		return cleanDest
	}
	// 当目标文件名已带媒体扩展名，但实际字节流魔数明确指向另一种不兼容容器（如 .mp4 实为 WebM/MKV 或 PNG 实为 WebP）时，
	// 替换为真实容器扩展名，避免系统播放器因扩展名与容器不匹配无法打开。
	if magicExt != "" && isBinaryMediaExt(destExt) && isBinaryMediaExt(magicExt) && !equivalentMediaExt(destExt, magicExt) {
		return strings.TrimSuffix(cleanDest, filepath.Ext(cleanDest)) + magicExt
	}
	return cleanDest
}

func equivalentMediaExt(a, b string) bool {
	if a == b {
		return true
	}
	pair := func(x, y string) bool {
		return (a == x && b == y) || (a == y && b == x)
	}
	return pair(".jpg", ".jpeg") ||
		pair(".tif", ".tiff") ||
		pair(".mp4", ".m4v") ||
		pair(".mpg", ".mpeg") ||
		pair(".oga", ".ogg") ||
		pair(".heic", ".heif")
}

// knownFileExts 列出已知真实文件扩展名，避免把域名后缀（.com/.net/.org）或分辨率/版本号（.1080p/.v2）误判为扩展名。
var knownFileExts = map[string]struct{}{
	// Image
	".avif": {}, ".bmp": {}, ".gif": {}, ".heic": {}, ".heif": {}, ".ico": {},
	".jpeg": {}, ".jpg": {}, ".png": {}, ".svg": {}, ".tif": {}, ".tiff": {}, ".webp": {},
	// Video
	".3gp": {}, ".avi": {}, ".flv": {}, ".m4v": {}, ".mkv": {}, ".mov": {},
	".mp4": {}, ".mpeg": {}, ".mpg": {}, ".ts": {}, ".webm": {}, ".wmv": {},
	// Audio
	".aac": {}, ".aif": {}, ".aiff": {}, ".alac": {}, ".flac": {}, ".m4a": {},
	".mp3": {}, ".oga": {}, ".ogg": {}, ".opus": {}, ".wav": {}, ".weba": {}, ".wma": {},
	// Document & Text
	".csv": {}, ".doc": {}, ".docx": {}, ".epub": {}, ".htm": {}, ".html": {},
	".json": {}, ".jsonl": {}, ".log": {}, ".markdown": {}, ".md": {}, ".odp": {},
	".ods": {}, ".odt": {}, ".pages": {}, ".pdf": {}, ".ppt": {}, ".pptx": {},
	".rtf": {}, ".srt": {}, ".tex": {}, ".tsv": {}, ".txt": {}, ".vtt": {},
	".xls": {}, ".xlsx": {}, ".xml": {}, ".yaml": {}, ".yml": {},
	// Archive & Binary
	".7z": {}, ".apk": {}, ".bin": {}, ".br": {}, ".bz2": {}, ".cab": {},
	".deb": {}, ".dmg": {}, ".exe": {}, ".gz": {}, ".iso": {}, ".lz4": {},
	".msi": {}, ".pkg": {}, ".rar": {}, ".rpm": {}, ".tar": {}, ".tgz": {},
	".txz": {}, ".xz": {}, ".zip": {}, ".zst": {},
}

func isBinaryMediaExt(ext string) bool {
	switch ext {
	case ".mp4", ".m4v", ".mov", ".webm", ".mkv", ".avi", ".flv", ".wmv", ".mpeg", ".mpg", ".3gp", ".ts",
		".mp3", ".m4a", ".aac", ".flac", ".wav", ".ogg", ".oga", ".opus", ".weba", ".wma",
		".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif", ".heic", ".heif", ".bmp", ".tif", ".tiff", ".ico",
		".pdf", ".zip", ".gz", ".7z", ".rar", ".tar", ".xz", ".zst":
		return true
	default:
		return false
	}
}

func isHTMLResponse(contentType string, sniff []byte) bool {
	if strings.TrimSpace(contentType) != "" {
		if mediaType, _, err := mime.ParseMediaType(contentType); err == nil {
			mt := strings.ToLower(strings.TrimSpace(mediaType))
			if mt == "text/html" || mt == "application/xhtml+xml" {
				return true
			}
		}
	}
	trimmed := bytes.TrimSpace(sniff)
	if len(trimmed) < 5 {
		return false
	}
	lower := strings.ToLower(string(trimmed[:min(len(trimmed), 64)]))
	return strings.HasPrefix(lower, "<!doctype html") ||
		strings.HasPrefix(lower, "<html") ||
		strings.HasPrefix(lower, "<head") ||
		strings.HasPrefix(lower, "<body")
}

func extractKnownExt(filename string) string {
	ext := extractValidExt(filename)
	if _, ok := knownFileExts[ext]; ok {
		return ext
	}
	return ""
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

func inferExtension(parsed *url.URL, meta Meta, sniff []byte, magicExt string) string {
	// 1. 明确的二进制魔数最权威（可纠正 CDN 错误的 text/plain 或 application/octet-stream 响应头）。
	if magicExt != "" && isBinaryMediaExt(magicExt) {
		return magicExt
	}
	// 2. URL 查询参数（如 Twitter ?format=jpg、Unsplash ?fm=webp）。
	if ext := extFromURLQuery(parsed); ext != "" {
		return ext
	}
	// 3. Content-Disposition 文件名扩展名。
	if ext := extFromContentDisposition(meta.ContentDisposition); ext != "" {
		return ext
	}
	// 4. 响应 Content-Type（排除误导性的 text/plain 当 URL 路径已有明确扩展名时）。
	ctExt := extFromContentType(meta.ContentType)
	pathExt := extFromURLPath(parsed)
	if ctExt != "" && !(ctExt == ".txt" && pathExt != "") {
		return ctExt
	}
	// 5. URL 路径末段扩展名（兼容带尾斜杠的媒体路径，如 /.../4775540_1080p.mp4/）。
	if pathExt != "" {
		return pathExt
	}
	if ctExt != "" {
		return ctExt
	}
	return magicExt
}

func extFromURLPath(parsed *url.URL) string {
	if parsed == nil {
		return ""
	}
	trimmed := strings.TrimRight(parsed.Path, "/")
	if trimmed == "" {
		return ""
	}
	base := path.Base(trimmed)
	return extractKnownExt(base)
}

func extFromURLQuery(parsed *url.URL) string {
	if parsed == nil {
		return ""
	}
	q := parsed.Query()
	for _, key := range []string{"fm", "format", "ext"} {
		if ext := normalizeExt(q.Get(key)); ext != "" {
			if _, ok := knownFileExts[ext]; ok {
				return ext
			}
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
		return extractKnownExt(name)
	}
	return ""
}

var contentTypeExtMap = map[string]string{
	"image/jpeg":                    ".jpg",
	"image/jpg":                     ".jpg",
	"image/png":                     ".png",
	"image/x-png":                   ".png",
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
	"application/mp4":               ".mp4",
	"video/x-m4v":                   ".m4v",
	"video/webm":                    ".webm",
	"video/quicktime":               ".mov",
	"video/x-matroska":              ".mkv",
	"video/x-msvideo":               ".avi",
	"video/x-flv":                   ".flv",
	"video/x-ms-wmv":                ".wmv",
	"video/3gpp":                    ".3gp",
	"video/ogg":                     ".ogg",
	"video/mp2t":                    ".ts",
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
	// ISO BMFF (ftyp box): HEIC/HEIF, AVIF, MP4, M4A, MOV, 3GP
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
		case "3gp4", "3gp5", "3gp6", "3gp7", "3g2a":
			return ".3gp"
		case "isom", "iso2", "iso3", "iso4", "iso5", "iso6", "mp41", "mp42", "mp71", "M4V ", "avc1", "dash", "MSNV", "f4v ", "mmp4":
			return ".mp4"
		default:
			// 兼容其余未知 MP4/ISO-BMFF 变体（如部分转码器生成的自定义 major brand），避免漏判。
			if bytes.Contains(sniff[:min(len(sniff), 64)], []byte("mp42")) ||
				bytes.Contains(sniff[:min(len(sniff), 64)], []byte("isom")) ||
				bytes.Contains(sniff[:min(len(sniff), 64)], []byte("avc1")) {
				return ".mp4"
			}
		}
	}
	if len(sniff) >= 12 && string(sniff[0:4]) == "RIFF" {
		switch string(sniff[8:12]) {
		case "WEBP":
			return ".webp"
		case "AVI ":
			return ".avi"
		case "WAVE":
			return ".wav"
		}
	}
	if len(sniff) >= 4 && bytes.Equal(sniff[0:4], []byte{0x1a, 0x45, 0xdf, 0xa3}) {
		if bytes.Contains(sniff, []byte("webm")) {
			return ".webm"
		}
		return ".mkv"
	}
	if len(sniff) >= 4 && string(sniff[0:3]) == "FLV" && sniff[3] == 0x01 {
		return ".flv"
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
