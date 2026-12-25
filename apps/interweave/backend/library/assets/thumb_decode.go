package assets

import (
	"bytes"
	"errors"
	"image"
	"image/color"
	_ "image/gif" // 注册 gif 解码器，image.Decode 按 magic 分派
	"image/jpeg"
	_ "image/png" // 注册 png 解码器
	"io"
	"math"
	"os"

	_ "golang.org/x/image/bmp" // 注册 bmp 解码器
	"golang.org/x/image/draw"
	_ "golang.org/x/image/tiff" // 注册 tiff 解码器
	_ "golang.org/x/image/webp" // 注册 webp 解码器

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/formatprobe"
)

// validateThumbnailJPEG 严格校验前端回填载荷：
// 1. 字节大小在 (0, 512KB]；
// 2. 先用 jpeg.DecodeConfig 校验合法宽高 <= 4*thumbnailMaxEdge，拦截超大尺寸炸弹；
// 3. 再用 jpeg.Decode 完整解码，拦截截断或伪造头部的损坏载荷。
func validateThumbnailJPEG(data []byte) bool {
	if len(data) == 0 || len(data) > maxThumbnailUploadBytes {
		return false
	}
	config, err := jpeg.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return false
	}
	if config.Width <= 0 || config.Height <= 0 ||
		config.Width > 4*thumbnailMaxEdge || config.Height > 4*thumbnailMaxEdge {
		return false
	}
	if _, err := jpeg.Decode(bytes.NewReader(data)); err != nil {
		return false
	}
	return true
}

// buildThumbnail 解码原文件并产出默认 320px 缩略图字节。格式不受支持时返回 ErrUnsupportedThumbnail。
func buildThumbnail(originalPath string) ([]byte, error) {
	return buildThumbnailWithSize(originalPath, defaultThumbnailSize)
}

func buildThumbnailWithSize(originalPath string, maxEdge int) ([]byte, error) {
	file, err := os.Open(originalPath)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	return buildThumbnailFromReaderWithSize(file, maxEdge)
}

// buildThumbnailFromBytes 把内嵌封面原始字节解码为默认 320px 缩略图；调用方负责并发闸门。
func buildThumbnailFromBytes(raw []byte) ([]byte, error) {
	return buildThumbnailFromBytesWithSize(raw, defaultThumbnailSize)
}

func buildThumbnailFromBytesWithSize(raw []byte, maxEdge int) ([]byte, error) {
	if len(raw) == 0 {
		return nil, ErrUnsupportedThumbnail
	}
	return buildThumbnailFromReaderWithSize(bytes.NewReader(raw), maxEdge)
}

// buildThumbnailFromReader 是文件与内嵌封面共用的解码、定向、缩放与编码路径（默认 320px）。
func buildThumbnailFromReader(reader io.ReadSeeker) ([]byte, error) {
	return buildThumbnailFromReaderWithSize(reader, defaultThumbnailSize)
}

func buildThumbnailFromReaderWithSize(reader io.ReadSeeker, maxEdge int) ([]byte, error) {
	maxEdge = normalizeThumbnailSize(maxEdge)
	config, format, err := image.DecodeConfig(reader)
	if err != nil {
		if errors.Is(err, image.ErrFormat) {
			return nil, ErrUnsupportedThumbnail
		}
		return nil, err
	}
	if err := checkImagePixels(config); err != nil {
		return nil, err
	}

	orientation := uint16(1)
	if format == "jpeg" {
		if _, err := reader.Seek(0, io.SeekStart); err == nil {
			orientation = formatprobe.JPEGOrientation(reader)
		}
	}
	if _, err := reader.Seek(0, io.SeekStart); err != nil {
		return nil, err
	}
	decoded, _, err := image.Decode(reader)
	if err != nil {
		if errors.Is(err, image.ErrFormat) {
			return nil, ErrUnsupportedThumbnail
		}
		return nil, err
	}

	scaled := fitThumbnailWithSize(decoded, maxEdge)
	if scaled == nil {
		return nil, ErrUnsupportedThumbnail
	}
	var out bytes.Buffer
	if err := jpeg.Encode(&out, applyOrientation(scaled, orientation), &jpeg.Options{Quality: thumbnailJPEGQuality}); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

// checkImagePixels 在 Decode 之前拒绝超大像素图或单边超限图，避免解码期内存尖峰。
func checkImagePixels(config image.Config) error {
	if config.Width <= 0 || config.Height <= 0 {
		return errors.New("thumbnail: empty image")
	}
	if config.Width > maxThumbnailEdge || config.Height > maxThumbnailEdge {
		return ErrUnsupportedThumbnail
	}
	if int64(config.Width)*int64(config.Height) > maxThumbnailPixels {
		return ErrUnsupportedThumbnail
	}
	return nil
}

// fitThumbnail 等比缩到最长边不超过 thumbnailMaxEdge，只缩小不放大。
func fitThumbnail(src image.Image) *image.RGBA {
	return fitThumbnailWithSize(src, defaultThumbnailSize)
}

func fitThumbnailWithSize(src image.Image, maxEdge int) *image.RGBA {
	maxEdge = normalizeThumbnailSize(maxEdge)
	bounds := src.Bounds()
	width, height := bounds.Dx(), bounds.Dy()
	if width <= 0 || height <= 0 {
		return nil
	}
	scale := math.Min(1, float64(maxEdge)/math.Max(float64(width), float64(height)))
	targetW := max(1, int(math.Round(float64(width)*scale)))
	targetH := max(1, int(math.Round(float64(height)*scale)))
	dst := image.NewRGBA(image.Rect(0, 0, targetW, targetH))
	draw.BiLinear.Scale(dst, dst.Bounds(), src, bounds, draw.Over, nil)
	return dst
}

// applyOrientation 按 EXIF 方向变换缩放后的小图。
func applyOrientation(src *image.RGBA, orientation uint16) image.Image {
	if orientation <= 1 || orientation > 8 {
		return src
	}
	bounds := src.Bounds()
	width, height := bounds.Dx(), bounds.Dy()
	outW, outH := width, height
	if orientation >= 5 {
		outW, outH = height, width
	}
	dst := image.NewRGBA(image.Rect(0, 0, outW, outH))
	at := func(x, y int) color.RGBA { return src.RGBAAt(bounds.Min.X+x, bounds.Min.Y+y) }
	for y := 0; y < outH; y++ {
		for x := 0; x < outW; x++ {
			switch orientation {
			case 2:
				dst.SetRGBA(x, y, at(width-1-x, y))
			case 3:
				dst.SetRGBA(x, y, at(width-1-x, height-1-y))
			case 4:
				dst.SetRGBA(x, y, at(x, height-1-y))
			case 5:
				dst.SetRGBA(x, y, at(y, x))
			case 6:
				dst.SetRGBA(x, y, at(y, height-1-x))
			case 7:
				dst.SetRGBA(x, y, at(width-1-y, height-1-x))
			case 8:
				dst.SetRGBA(x, y, at(width-1-y, x))
			}
		}
	}
	return dst
}
