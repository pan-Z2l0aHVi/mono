package assets

import (
	"bytes"
	"image"
	"image/color"
	"image/jpeg"
	"math"

	"golang.org/x/image/draw"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/formatprobe"
)

// buildFaviconThumbnailFromBytes 解码光栅 favicon（PNG/JPEG/GIF/WebP/ICO），
// 并在白色背景上合成后再编码为 JPEG，避免透明图标编码为 JPEG 后出现黑底。
func buildFaviconThumbnailFromBytes(raw []byte, maxEdge int) ([]byte, error) {
	if len(raw) == 0 {
		return nil, ErrUnsupportedThumbnail
	}
	maxEdge = normalizeThumbnailSize(maxEdge)

	decoded, err := decodeFaviconImage(raw)
	if err != nil {
		return nil, err
	}
	bounds := decoded.Bounds()
	if err := checkImagePixels(image.Config{Width: bounds.Dx(), Height: bounds.Dy()}); err != nil {
		return nil, err
	}

	width, height := bounds.Dx(), bounds.Dy()
	scale := math.Min(1, float64(maxEdge)/math.Max(float64(width), float64(height)))
	targetW := max(1, int(math.Round(float64(width)*scale)))
	targetH := max(1, int(math.Round(float64(height)*scale)))

	canvas := image.NewRGBA(image.Rect(0, 0, targetW, targetH))
	draw.Draw(canvas, canvas.Bounds(), image.NewUniform(color.White), image.Point{}, draw.Src)
	draw.BiLinear.Scale(canvas, canvas.Bounds(), decoded, bounds, draw.Over, nil)

	var out bytes.Buffer
	if err := jpeg.Encode(&out, canvas, &jpeg.Options{Quality: thumbnailJPEGQuality}); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

func decodeFaviconImage(raw []byte) (image.Image, error) {
	if config, _, err := image.DecodeConfig(bytes.NewReader(raw)); err == nil {
		if err := checkImagePixels(config); err != nil {
			return nil, err
		}
		img, _, decErr := image.Decode(bytes.NewReader(raw))
		if decErr == nil {
			return img, nil
		}
	}
	img, err := decodeICO(raw)
	if err != nil {
		return nil, ErrUnsupportedThumbnail
	}
	return img, nil
}

// decodeICO 委托至 internal/formatprobe.DecodeICO（ADR-0015 格式边界收敛）。
func decodeICO(raw []byte) (image.Image, error) {
	return formatprobe.DecodeICO(raw)
}
