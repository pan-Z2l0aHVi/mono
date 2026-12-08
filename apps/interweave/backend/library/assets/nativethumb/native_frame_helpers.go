// cspell:ignore bgrx Strided scanline

package nativethumb

import (
	"errors"
	"image"
	"math"
)

// maxWICDecodePixels 与 assets 层 64 MP 像素上限对齐，防止畸形图片在 WIC 解码阶段触发 OOM。
const maxWICDecodePixels = 64_000_000

// copyBGRXRowToRGBA 将单行 32-bit BGRX（忽略 X 通道，强制 A=0xFF）拷贝到目标 RGBA 行缓冲。
func copyBGRXRowToRGBA(dstRow, srcRow []byte) {
	for x := 0; x < len(dstRow); x += 4 {
		dstRow[x+0] = srcRow[x+2] // R
		dstRow[x+1] = srcRow[x+1] // G
		dstRow[x+2] = srcRow[x+0] // B
		dstRow[x+3] = 0xFF        // opaque
	}
}

// bgrxStridedToRGBA 将带行步长（支持正 stride top-down 与负 stride bottom-up）的 32-bit BGRX 连续缓冲
// 转换为紧凑的 top-down 不透明 RGBA 图像（强制 A=0xFF，适配 Media Foundation MFVideoFormat_RGB32）。
//
// 内存布局约定（对应 IMFMediaBuffer::Lock 返回缓冲最低地址 pData）：
//   - stride > 0（top-down）：src[0] 为视觉第 0 行（顶行），向下逐行递增 stride。
//   - stride < 0（bottom-up）：src[0] 为视觉末行（底行），视觉第 0 行位于 src[(height-1)*|stride|]，需要上下翻转。
//
// 注意：与 IMF2DBuffer::Lock2D 的语义区别见 bgrxScanlineToRGBA。
func bgrxStridedToRGBA(src []byte, width, height, stride int) (*image.RGBA, error) {
	if width <= 0 || height <= 0 || width > maxNativeBitmapEdge || height > maxNativeBitmapEdge {
		return nil, errors.New("nativethumb: invalid video frame dimensions")
	}
	absStride := stride
	bottomUp := false
	if absStride < 0 {
		bottomUp = true
		absStride = -absStride
	}
	minRowBytes := width * 4
	if absStride < minRowBytes {
		return nil, errors.New("nativethumb: invalid video frame stride")
	}
	required := int64(absStride)*int64(height-1) + int64(minRowBytes)
	if int64(len(src)) < required {
		return nil, errors.New("nativethumb: truncated video frame buffer")
	}

	dst := image.NewRGBA(image.Rect(0, 0, width, height))
	for y := 0; y < height; y++ {
		srcY := y
		if bottomUp {
			srcY = height - 1 - y
		}
		srcRow := src[srcY*absStride : srcY*absStride+minRowBytes]
		dstRow := dst.Pix[y*dst.Stride : y*dst.Stride+minRowBytes]
		copyBGRXRowToRGBA(dstRow, srcRow)
	}
	return dst, nil
}

// scanlineWindow 根据高度、绝对步长、有效行宽与有符号 pitch 计算从缓冲最低地址出发的窗口跨度
// 以及视觉顶行 scanline0 相对最低地址的字节偏移（正 pitch 为 0；负 pitch 为 (height-1)*absPitch）。
func scanlineWindow(height, absPitch, rowBytes, pitch int) (scanline0Offset, span int) {
	span = (height-1)*absPitch + rowBytes
	if pitch < 0 {
		scanline0Offset = (height - 1) * absPitch
	}
	return scanline0Offset, span
}

// bgrxScanlineToRGBA 按 IMF2DBuffer::Lock2D 规范从 scanline0Offset + y*pitch 读取 32-bit BGRX 帧并转为 top-down RGBA。
//
// 依据 Microsoft Learn IMF2DBuffer::Lock2D 规范：
//   - pbScanline0 始终指向呈现给观察者的“视觉顶行（第 0 行）”首字节，即使图像在内存中为 bottom-up 排列；
//   - plPitch 为行步长：当 bottom-up 时 plPitch < 0，scanline0Offset 位于高地址（最后一行），
//     视觉第 y 行位于 scanline0Offset + y*pitch（逐步向低地址推进）。
func bgrxScanlineToRGBA(buf []byte, scanline0Offset, width, height, pitch int) (*image.RGBA, error) {
	if width <= 0 || height <= 0 || width > maxNativeBitmapEdge || height > maxNativeBitmapEdge {
		return nil, errors.New("nativethumb: invalid video frame dimensions")
	}
	absPitch := pitch
	if absPitch < 0 {
		absPitch = -absPitch
	}
	minRowBytes := width * 4
	if absPitch < minRowBytes {
		return nil, errors.New("nativethumb: invalid video frame pitch")
	}

	dst := image.NewRGBA(image.Rect(0, 0, width, height))
	for y := 0; y < height; y++ {
		rowStart := scanline0Offset + y*pitch
		if rowStart < 0 || rowStart+minRowBytes > len(buf) {
			return nil, errors.New("nativethumb: scanline row out of bounds")
		}
		srcRow := buf[rowStart : rowStart+minRowBytes]
		dstRow := dst.Pix[y*dst.Stride : y*dst.Stride+minRowBytes]
		copyBGRXRowToRGBA(dstRow, srcRow)
	}
	return dst, nil
}

// rotateRGBA 按顺时针角度（0/90/180/270，对应 MF_MT_VIDEO_ROTATION）旋转 RGBA 图像。
func rotateRGBA(src *image.RGBA, degrees uint32) *image.RGBA {
	if src == nil {
		return nil
	}
	norm := degrees % 360
	if norm == 0 {
		return src
	}
	b := src.Bounds()
	w, h := b.Dx(), b.Dy()
	if w <= 0 || h <= 0 {
		return src
	}

	switch norm {
	case 90:
		dst := image.NewRGBA(image.Rect(0, 0, h, w))
		for y := 0; y < h; y++ {
			for x := 0; x < w; x++ {
				si := y*src.Stride + x*4
				dx := h - 1 - y
				dy := x
				di := dy*dst.Stride + dx*4
				copy(dst.Pix[di:di+4], src.Pix[si:si+4])
			}
		}
		return dst
	case 180:
		dst := image.NewRGBA(image.Rect(0, 0, w, h))
		for y := 0; y < h; y++ {
			for x := 0; x < w; x++ {
				si := y*src.Stride + x*4
				dx := w - 1 - x
				dy := h - 1 - y
				di := dy*dst.Stride + dx*4
				copy(dst.Pix[di:di+4], src.Pix[si:si+4])
			}
		}
		return dst
	case 270:
		dst := image.NewRGBA(image.Rect(0, 0, h, w))
		for y := 0; y < h; y++ {
			for x := 0; x < w; x++ {
				si := y*src.Stride + x*4
				dx := y
				dy := w - 1 - x
				di := dy*dst.Stride + dx*4
				copy(dst.Pix[di:di+4], src.Pix[si:si+4])
			}
		}
		return dst
	default:
		return src
	}
}

// fitPDFRenderSize 根据 PDF 页面逻辑宽高与目标最长边 maxEdge 计算 Windows.Data.Pdf 渲染像素尺寸。
// 始终将长边对齐到 maxEdge（上限 maxNativeBitmapEdge），防止超宽/超长页产生 0 像素边或 OOM。
func fitPDFRenderSize(pageW, pageH float32, maxEdge int) (uint32, uint32, bool) {
	w := float64(pageW)
	h := float64(pageH)
	if math.IsNaN(w) || math.IsInf(w, 0) || math.IsNaN(h) || math.IsInf(h, 0) || w <= 0 || h <= 0 {
		return 0, 0, false
	}
	if maxEdge <= 0 {
		maxEdge = DefaultMaxEdge
	}
	if maxEdge > maxNativeBitmapEdge {
		maxEdge = maxNativeBitmapEdge
	}
	target := float64(maxEdge)
	var dstW, dstH int
	if w >= h {
		dstW = maxEdge
		dstH = max(1, int(math.Round(h*(target/w))))
	} else {
		dstH = maxEdge
		dstW = max(1, int(math.Round(w*(target/h))))
	}
	if dstW > maxNativeBitmapEdge {
		dstW = maxNativeBitmapEdge
	}
	if dstH > maxNativeBitmapEdge {
		dstH = maxNativeBitmapEdge
	}
	return uint32(dstW), uint32(dstH), true
}

// fitWICScaleSize 计算 WIC 解码后下采样目标尺寸；若原图已不超过 maxEdge 则返回原尺寸与 needScale=false。
func fitWICScaleSize(srcW, srcH uint32, maxEdge int) (dstW, dstH uint32, needScale bool, ok bool) {
	if srcW == 0 || srcH == 0 {
		return 0, 0, false, false
	}
	if int64(srcW)*int64(srcH) > maxWICDecodePixels {
		return 0, 0, false, false
	}
	if maxEdge <= 0 {
		maxEdge = DefaultMaxEdge
	}
	if maxEdge > maxNativeBitmapEdge {
		maxEdge = maxNativeBitmapEdge
	}
	if int(srcW) <= maxEdge && int(srcH) <= maxEdge {
		return srcW, srcH, false, true
	}
	scale := float64(maxEdge) / math.Max(float64(srcW), float64(srcH))
	outW := max(1, int(math.Round(float64(srcW)*scale)))
	outH := max(1, int(math.Round(float64(srcH)*scale)))
	return uint32(outW), uint32(outH), true, true
}
