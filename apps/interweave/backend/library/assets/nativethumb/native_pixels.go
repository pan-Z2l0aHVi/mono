package nativethumb

import (
	"bytes"
	"errors"
	"image"
	"image/color"
	"image/jpeg"
	"math"

	"golang.org/x/image/draw"
)

// maxNativeBitmapEdge 限制原生 API 返回位图的单边像素上限（防异常 Shell 扩展返回超大 DIB 造成 OOM）。
const maxNativeBitmapEdge = 4096

// bgraToThumbnailJPEG 将 top-down 32-bit BGRA/BGRX 像素缓冲转换为最长边不超过 maxEdge 的不透明 JPEG。
//
// 自动识别两种常见 Windows GDI/Shell 输出格式：
// - 全零 Alpha（所有像素 A == 0）：按不透明 BGRX 处理，直接忽略 Alpha 通道（避免视频缩略图发白）。
// - 含有效 Alpha（存在非零 Alpha 且不全为 0xFF）：按预乘 BGRA 铺底到白色背景转不透明 RGB。
func bgraToThumbnailJPEG(pixels []byte, width, height, maxEdge int) ([]byte, error) {
	if width <= 0 || height <= 0 || width > maxNativeBitmapEdge || height > maxNativeBitmapEdge {
		return nil, errors.New("thumbnail: invalid native bitmap dimensions")
	}
	if maxEdge <= 0 {
		maxEdge = DefaultMaxEdge
	}
	expectedBytes := int64(width) * int64(height) * 4
	if int64(len(pixels)) < expectedBytes {
		return nil, errors.New("thumbnail: truncated native bitmap buffer")
	}

	hasNonZeroAlpha := false
	hasNonOpaqueAlpha := false
	for i := 3; i < int(expectedBytes); i += 4 {
		a := pixels[i]
		if a != 0 {
			hasNonZeroAlpha = true
		}
		if a != 0xFF {
			hasNonOpaqueAlpha = true
		}
		if hasNonZeroAlpha && hasNonOpaqueAlpha {
			break
		}
	}

	// 只有同时存在非零和非 0xFF 的像素时才按预乘 BGRA 铺底；全 0 视为不透明 BGRX，全 0xFF 本身不透明。
	compositePremul := hasNonZeroAlpha && hasNonOpaqueAlpha

	src := image.NewRGBA(image.Rect(0, 0, width, height))
	dstPix := src.Pix
	for i := 0; i < int(expectedBytes); i += 4 {
		b := pixels[i]
		g := pixels[i+1]
		r := pixels[i+2]
		a := pixels[i+3]
		if compositePremul {
			// 预乘 BGRA 铺在白色背景（255）上：out = c + (255 - a)，并钳位到 255 防止异常预乘数据溢出。
			invA := uint16(255 - a)
			r = clampUint8(uint16(r) + invA)
			g = clampUint8(uint16(g) + invA)
			b = clampUint8(uint16(b) + invA)
		}
		dstPix[i] = r
		dstPix[i+1] = g
		dstPix[i+2] = b
		dstPix[i+3] = 0xFF
	}

	var outImg image.Image = src
	if width > maxEdge || height > maxEdge {
		scale := math.Min(1, float64(maxEdge)/math.Max(float64(width), float64(height)))
		targetW := max(1, int(math.Round(float64(width)*scale)))
		targetH := max(1, int(math.Round(float64(height)*scale)))
		scaled := image.NewRGBA(image.Rect(0, 0, targetW, targetH))
		draw.BiLinear.Scale(scaled, scaled.Bounds(), src, src.Bounds(), draw.Over, nil)
		outImg = scaled
	}

	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, outImg, &jpeg.Options{Quality: DefaultJPEGQuality}); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func clampUint8(v uint16) uint8 {
	if v > 255 {
		return 255
	}
	return uint8(v)
}

// isLikelyBlackFrame 在已缩放的小图上计算平均亮度（<= 16 判为纯黑帧）。
func isLikelyBlackFrame(img image.Image) bool {
	bounds := img.Bounds()
	w, h := bounds.Dx(), bounds.Dy()
	if w <= 0 || h <= 0 {
		return true
	}
	stepX := max(1, w/16)
	stepY := max(1, h/16)
	var sum float64
	var count int
	for y := bounds.Min.Y; y < bounds.Max.Y; y += stepY {
		for x := bounds.Min.X; x < bounds.Max.X; x += stepX {
			c := color.RGBAModel.Convert(img.At(x, y)).(color.RGBA)
			luma := 0.299*float64(c.R) + 0.587*float64(c.G) + 0.114*float64(c.B)
			sum += luma
			count++
		}
	}
	return count == 0 || (sum/float64(count)) <= 16
}
