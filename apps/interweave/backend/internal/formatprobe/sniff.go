// cspell:ignore ftyp moov mdat free skip wide pnot isobmff heic heix hevc hevx mif1 msf1 avis avif
package formatprobe

import (
	"bytes"
	"encoding/binary"
	"mime"
	"net/http"
	"strings"
)

// NeedsExtendedSVGSniff 判断首块是否可能为带前导 BOM/XML 声明/注释的 SVG，需扩大首块嗅探窗口。
func NeedsExtendedSVGSniff(head []byte) bool {
	trimmed := bytes.TrimSpace(bytes.TrimPrefix(head, []byte{0xEF, 0xBB, 0xBF}))
	if len(trimmed) == 0 {
		return false
	}
	lower := strings.ToLower(string(trimmed[:min(len(trimmed), 64)]))
	return strings.HasPrefix(lower, "<?xml") || strings.HasPrefix(lower, "<!--") || strings.HasPrefix(lower, "<!doctype svg")
}

// LooksLikeHTMLPayload 检查首块是否为 HTML 错误页或登录页，防止伪装成媒体字节。
func LooksLikeHTMLPayload(head []byte) bool {
	trimmed := bytes.TrimSpace(bytes.TrimPrefix(head, []byte{0xEF, 0xBB, 0xBF}))
	if len(trimmed) == 0 || trimmed[0] != '<' {
		return false
	}
	lower := strings.ToLower(string(trimmed[:min(len(trimmed), 256)]))
	return strings.HasPrefix(lower, "<!doctype html") ||
		strings.HasPrefix(lower, "<html") ||
		strings.HasPrefix(lower, "<head") ||
		strings.HasPrefix(lower, "<body") ||
		strings.HasPrefix(lower, "<script")
}

// SniffImageContentType 结合首块魔数判定合法图像 Content-Type。
// 拦截 HTML/JSON/纯文本等伪装为 image/* 的错误页，仅放行魔数确认的图像类型（含 WebP/AVIF/HEIC/HEIF/JXL/TIFF/SVG）。
func SniffImageContentType(head []byte) (string, bool) {
	if len(head) == 0 || LooksLikeHTMLPayload(head) {
		return "", false
	}

	if magicCT := detectExtendedImageMagic(head); magicCT != "" {
		return magicCT, true
	}

	detected := http.DetectContentType(head)
	if mediaType, _, err := mime.ParseMediaType(detected); err == nil && strings.HasPrefix(strings.ToLower(mediaType), "image/") {
		return strings.ToLower(mediaType), true
	}

	return "", false
}

func detectExtendedImageMagic(head []byte) string {
	// WebP: RIFF....WEBP
	if len(head) >= 12 && bytes.Equal(head[0:4], []byte("RIFF")) && bytes.Equal(head[8:12], []byte("WEBP")) {
		return "image/webp"
	}
	// TIFF: II*\x00 or MM\x00*
	if len(head) >= 4 && ((head[0] == 'I' && head[1] == 'I' && head[2] == 0x2A && head[3] == 0x00) ||
		(head[0] == 'M' && head[1] == 'M' && head[2] == 0x00 && head[3] == 0x2A)) {
		return "image/tiff"
	}
	// JPEG XL: naked codestream (FF 0A) or ISOBMFF container
	if (len(head) >= 2 && head[0] == 0xFF && head[1] == 0x0A) ||
		(len(head) >= 12 && bytes.Equal(head[0:12], []byte{0x00, 0x00, 0x00, 0x0C, 0x4A, 0x58, 0x4C, 0x20, 0x0D, 0x0A, 0x87, 0x0A})) {
		return "image/jxl"
	}
	// ISOBMFF: AVIF / HEIC / HEIF (ftyp box at offset 4)
	if len(head) >= 12 && bytes.Equal(head[4:8], []byte("ftyp")) {
		brand := string(head[8:12])
		switch brand {
		case "avif", "avis":
			return "image/avif"
		case "heic", "heix", "hevc", "hevx":
			return "image/heic"
		case "mif1", "msf1", "heif":
			boxLen := int(binary.BigEndian.Uint32(head[0:4]))
			limit := min(len(head), boxLen)
			for off := 16; off+4 <= limit; off += 4 {
				compat := string(head[off : off+4])
				if compat == "avif" || compat == "avis" {
					return "image/avif"
				}
				if compat == "heic" || compat == "heix" {
					return "image/heic"
				}
			}
			return "image/heif"
		}
	}
	// SVG: <svg 标签（允许前导 BOM、空白、XML 声明或注释）
	trimmed := bytes.TrimSpace(bytes.TrimPrefix(head, []byte{0xEF, 0xBB, 0xBF}))
	if len(trimmed) > 0 && trimmed[0] == '<' {
		lower := strings.ToLower(string(trimmed))
		if strings.Contains(lower, "<svg") && !LooksLikeHTMLPayload(trimmed) {
			return "image/svg+xml"
		}
	}
	return ""
}

// IsProgressiveVideoMagic 执行偏移 0 首包渐进式视频容器魔数白名单校验。
func IsProgressiveVideoMagic(b []byte) bool {
	if len(b) < 4 {
		return false
	}
	// ISO BMFF (MP4 / MOV / M4V / 3GP)
	if len(b) >= 8 && isISOBMFFHeader(b[4:8]) {
		return true
	}
	// EBML (MKV / WebM)
	if b[0] == 0x1a && b[1] == 0x45 && b[2] == 0xdf && b[3] == 0xa3 {
		return true
	}
	// AVI: RIFF....AVI
	if len(b) >= 12 && bytes.Equal(b[0:4], []byte("RIFF")) && bytes.Equal(b[8:12], []byte("AVI ")) {
		return true
	}
	// Ogg
	if bytes.Equal(b[0:4], []byte("OggS")) {
		return true
	}
	// MPEG-PS pack start code
	if b[0] == 0x00 && b[1] == 0x00 && b[2] == 0x01 && b[3] == 0xba {
		return true
	}
	// FLV
	if bytes.Equal(b[0:4], []byte{'F', 'L', 'V', 0x01}) {
		return true
	}
	// ASF / WMV
	if len(b) >= 8 && bytes.Equal(b[0:8], []byte{0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11}) {
		return true
	}
	// MPEG-TS：防 ASCII 'G'（0x47）文本误判，校验至少 2~3 个 188 字节同步间隔
	if b[0] == 0x47 {
		if len(b) >= 377 && b[188] == 0x47 && b[376] == 0x47 {
			return true
		}
		if len(b) < 377 && len(b) >= 189 && b[188] == 0x47 {
			return true
		}
	}
	return false
}
