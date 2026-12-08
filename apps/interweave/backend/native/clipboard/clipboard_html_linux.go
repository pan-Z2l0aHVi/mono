//go:build linux

package clipboard

import (
	"context"
	"encoding/binary"
	"strings"
	"unicode/utf16"
)

func readClipboardHTML(ctx context.Context) (string, string, error) {
	return readClipboardHTMLWithDeps(ctx, defaultLinuxClipboardDeps)
}

func readClipboardHTMLWithDeps(ctx context.Context, deps linuxClipboardDeps) (string, string, error) {
	raw, err := readLinuxClipboardMIME(ctx, deps, "text/html", false)
	if err != nil {
		return "", "", err
	}
	if len(raw) == 0 {
		return "", "", nil
	}
	decoded := decodeLinuxClipboardHTMLBytes(raw)
	if strings.TrimSpace(decoded) == "" {
		return "", "", nil
	}
	html, sourceURL := parseClipboardHTML(decoded)
	return html, sourceURL, nil
}

// decodeLinuxClipboardHTMLBytes 兼容 Chromium/Firefox 在 Linux 下可能写入的 UTF-16 BOM 与 NUL 填充。
func decodeLinuxClipboardHTMLBytes(raw []byte) string {
	if len(raw) >= 2 {
		if raw[0] == 0xFF && raw[1] == 0xFE {
			return decodeUTF16(raw[2:], binary.LittleEndian)
		}
		if raw[0] == 0xFE && raw[1] == 0xFF {
			return decodeUTF16(raw[2:], binary.BigEndian)
		}
	}
	if len(raw) >= 3 && raw[0] == 0xEF && raw[1] == 0xBB && raw[2] == 0xBF {
		raw = raw[3:]
	}
	return strings.TrimRight(string(raw), "\x00")
}

func decodeUTF16(b []byte, order binary.ByteOrder) string {
	n := len(b) / 2
	u16 := make([]uint16, n)
	for i := 0; i < n; i++ {
		u16[i] = order.Uint16(b[i*2 : i*2+2])
	}
	return strings.TrimRight(string(utf16.Decode(u16)), "\x00")
}
