package openwith

import (
	"bytes"
	"encoding/base64"
	"fmt"
	"image"
	"image/png"
	"strconv"
	"strings"
)

// encodeWinIconPixelsToPNGDataURL 将 top-down 32-bit BGRA 图标像素（及可选的 32-bit top-down
// AND mask 像素）编码为 PNG data URL。
// 当 colorPixels 的 alpha 通道全为 0（传统 24-bit + 1-bit mask 图标）且提供了 maskPixels 时，
// 按 mask 亮度还原透明度（mask 为黑表示不透明，非黑表示透明）。
func encodeWinIconPixelsToPNGDataURL(colorPixels, maskPixels []byte, width, height int) (string, error) {
	if width <= 0 || height <= 0 {
		return "", fmt.Errorf("invalid icon dimensions %dx%d", width, height)
	}
	expected := width * height * 4
	if len(colorPixels) < expected {
		return "", fmt.Errorf("color buffer too short: got %d, want %d", len(colorPixels), expected)
	}

	hasAlpha := false
	for i := 3; i < expected; i += 4 {
		if colorPixels[i] != 0 {
			hasAlpha = true
			break
		}
	}
	useMask := !hasAlpha && len(maskPixels) >= expected

	img := image.NewNRGBA(image.Rect(0, 0, width, height))
	for i := 0; i < expected; i += 4 {
		b := colorPixels[i]
		g := colorPixels[i+1]
		r := colorPixels[i+2]
		a := colorPixels[i+3]
		if useMask {
			if maskPixels[i] == 0 && maskPixels[i+1] == 0 && maskPixels[i+2] == 0 {
				a = 255
			} else {
				a = 0
			}
		} else if !hasAlpha {
			a = 255
		}
		img.Pix[i] = r
		img.Pix[i+1] = g
		img.Pix[i+2] = b
		img.Pix[i+3] = a
	}

	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		return "", fmt.Errorf("encode icon png: %w", err)
	}
	return "data:image/png;base64," + base64.StdEncoding.EncodeToString(buf.Bytes()), nil
}

// parseWindowsIconLocation 解析 Windows 注册表 DefaultIcon 字符串（如 `"C:\App\app.exe",-101` 或 `C:\App\app.ico`）。
func parseWindowsIconLocation(raw string) (string, int) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return "", 0
	}
	index := 0
	if comma := strings.LastIndexByte(s, ','); comma > 0 {
		if parsed, err := strconv.Atoi(strings.TrimSpace(s[comma+1:])); err == nil {
			index = parsed
			s = strings.TrimSpace(s[:comma])
		}
	}
	s = strings.Trim(s, `"`)
	return strings.TrimSpace(s), index
}
