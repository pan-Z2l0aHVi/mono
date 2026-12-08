// cspell:ignore Strided pixbuf rowstride

package nativethumb

import (
	"errors"
	"image"
	"net/url"
	"path/filepath"
)

// maxGdkPixbufPixels 与 assets 层 64 MP 像素上限对齐，防止异常大图在内存解码阶段造成 OOM。
const maxGdkPixbufPixels = 64_000_000

// filePathToURI 将本地绝对路径安全编码为 RFC 8089 file:// URI，避免直接拼接管线字符串。
func filePathToURI(filePath string) (string, error) {
	if filePath == "" {
		return "", errors.New("nativethumb: empty file path")
	}
	absPath, err := filepath.Abs(filePath)
	if err != nil {
		return "", err
	}
	u := &url.URL{
		Scheme: "file",
		Path:   filepath.ToSlash(absPath),
	}
	return u.String(), nil
}

// rgb24StridedToRGBA 将 top-down 24-bit RGB（每行默认 4 字节对齐，适配 GStreamer video/x-raw,format=RGB）
// 转换为紧凑不透明 RGBA 图像。stride <= 0 时按 GStreamer 默认 4 字节对齐步长计算。
func rgb24StridedToRGBA(src []byte, width, height, stride int) (*image.RGBA, error) {
	if width <= 0 || height <= 0 || width > maxNativeBitmapEdge || height > maxNativeBitmapEdge {
		return nil, errors.New("nativethumb: invalid rgb24 frame dimensions")
	}
	minRow := width * 3
	if stride <= 0 {
		stride = (minRow + 3) &^ 3
	}
	if stride < minRow {
		return nil, errors.New("nativethumb: invalid rgb24 frame stride")
	}
	required := int64(stride) * int64(height)
	if int64(len(src)) < required {
		return nil, errors.New("nativethumb: truncated rgb24 frame buffer")
	}

	dst := image.NewRGBA(image.Rect(0, 0, width, height))
	for y := 0; y < height; y++ {
		srcRow := src[y*stride : y*stride+minRow]
		dstRow := dst.Pix[y*dst.Stride : y*dst.Stride+width*4]
		for x := 0; x < width; x++ {
			si := x * 3
			di := x * 4
			dstRow[di+0] = srcRow[si+0]
			dstRow[di+1] = srcRow[si+1]
			dstRow[di+2] = srcRow[si+2]
			dstRow[di+3] = 0xFF
		}
	}
	return dst, nil
}

// gdkPixbufToRGBA 将 GdkPixbuf 像素缓冲（3 通道 RGB 或 4 通道非预乘 RGBA）转换为白底不透明 RGBA 图像。
func gdkPixbufToRGBA(pixels []byte, width, height, rowstride, nChannels int) (*image.RGBA, error) {
	if width <= 0 || height <= 0 || width > maxNativeBitmapEdge || height > maxNativeBitmapEdge {
		return nil, errors.New("nativethumb: invalid pixbuf dimensions")
	}
	if int64(width)*int64(height) > maxGdkPixbufPixels {
		return nil, errors.New("nativethumb: pixbuf exceeds pixel cap")
	}
	if nChannels != 3 && nChannels != 4 {
		return nil, errors.New("nativethumb: unsupported pixbuf channels")
	}
	minRow := width * nChannels
	if rowstride < minRow {
		return nil, errors.New("nativethumb: invalid pixbuf rowstride")
	}
	// GdkPixbuf 最后一行只需要 width*nChannels 字节，其余行按 rowstride 对齐。
	required := int64(height-1)*int64(rowstride) + int64(minRow)
	if int64(len(pixels)) < required {
		return nil, errors.New("nativethumb: truncated pixbuf buffer")
	}

	dst := image.NewRGBA(image.Rect(0, 0, width, height))
	for y := 0; y < height; y++ {
		srcRow := pixels[y*rowstride : y*rowstride+minRow]
		dstRow := dst.Pix[y*dst.Stride : y*dst.Stride+width*4]
		if nChannels == 3 {
			for x := 0; x < width; x++ {
				si := x * 3
				di := x * 4
				dstRow[di+0] = srcRow[si+0]
				dstRow[di+1] = srcRow[si+1]
				dstRow[di+2] = srcRow[si+2]
				dstRow[di+3] = 0xFF
			}
			continue
		}
		for x := 0; x < width; x++ {
			si := x * 4
			di := x * 4
			r := uint16(srcRow[si+0])
			g := uint16(srcRow[si+1])
			b := uint16(srcRow[si+2])
			a := uint16(srcRow[si+3])
			if a == 255 {
				dstRow[di+0] = uint8(r)
				dstRow[di+1] = uint8(g)
				dstRow[di+2] = uint8(b)
			} else if a == 0 {
				dstRow[di+0] = 255
				dstRow[di+1] = 255
				dstRow[di+2] = 255
			} else {
				// 非预乘 RGBA 铺白底：out = (c*a + 255*(255-a) + 127) / 255
				invA := 255 - a
				dstRow[di+0] = uint8((r*a + 255*invA + 127) / 255)
				dstRow[di+1] = uint8((g*a + 255*invA + 127) / 255)
				dstRow[di+2] = uint8((b*a + 255*invA + 127) / 255)
			}
			dstRow[di+3] = 0xFF
		}
	}
	return dst, nil
}
