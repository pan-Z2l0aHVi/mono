package mediaprobe

import (
	"bytes"
	"encoding/binary"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"os"

	_ "golang.org/x/image/bmp"
	_ "golang.org/x/image/tiff"
	_ "golang.org/x/image/webp"
)

// ProbeImageFile 读取本地图片的真实展示宽高（含 JPEG EXIF 旋转交换）。
func ProbeImageFile(path string) (int, int, bool) {
	file, err := os.Open(path)
	if err != nil {
		return 0, 0, false
	}
	defer file.Close()
	return ProbeImageReader(file)
}

// ProbeImageBytes 从内存字节读取图片真实展示宽高（含 JPEG EXIF 旋转交换）。
func ProbeImageBytes(data []byte) (int, int, bool) {
	if len(data) == 0 {
		return 0, 0, false
	}
	return ProbeImageReader(bytes.NewReader(data))
}

// ProbeImageReader 从可回退读取器读取图片真实展示宽高（含 JPEG EXIF 旋转交换）。
func ProbeImageReader(r io.ReadSeeker) (int, int, bool) {
	if r == nil {
		return 0, 0, false
	}
	if _, err := r.Seek(0, io.SeekStart); err != nil {
		return 0, 0, false
	}
	config, format, err := image.DecodeConfig(r)
	if err != nil || config.Width <= 0 || config.Height <= 0 {
		return 0, 0, false
	}
	w, h := config.Width, config.Height
	if format == "jpeg" {
		if _, err := r.Seek(0, io.SeekStart); err == nil {
			switch JPEGOrientationFromReader(r) {
			case 5, 6, 7, 8:
				w, h = h, w
			}
		}
	}
	return w, h, true
}

// JPEGOrientationFromReader 解析 JPEG APP1 EXIF 中的 Orientation (tag 0x0112)，失败返回 1。
func JPEGOrientationFromReader(r io.Reader) uint16 {
	var soi [2]byte
	if _, err := io.ReadFull(r, soi[:]); err != nil || soi[0] != 0xFF || soi[1] != 0xD8 {
		return 1
	}
	for {
		var b [1]byte
		for {
			if _, err := io.ReadFull(r, b[:]); err != nil {
				return 1
			}
			if b[0] == 0xFF {
				break
			}
		}
		for b[0] == 0xFF {
			if _, err := io.ReadFull(r, b[:]); err != nil {
				return 1
			}
		}
		marker := b[0]
		if marker == 0xD9 || marker == 0xDA || marker == 0x00 {
			return 1
		}
		if marker >= 0xD0 && marker <= 0xD7 {
			continue
		}
		var lenBuf [2]byte
		if _, err := io.ReadFull(r, lenBuf[:]); err != nil {
			return 1
		}
		segLen := int(binary.BigEndian.Uint16(lenBuf[:]))
		if segLen < 2 {
			return 1
		}
		payloadLen := segLen - 2
		if marker == 0xE1 && payloadLen <= 256*1024 {
			payload := make([]byte, payloadLen)
			if _, err := io.ReadFull(r, payload); err != nil {
				return 1
			}
			if orient := parseEXIFOrientation(payload); orient >= 1 && orient <= 8 {
				return orient
			}
			continue
		}
		if _, err := io.CopyN(io.Discard, r, int64(payloadLen)); err != nil {
			return 1
		}
	}
}

func parseEXIFOrientation(payload []byte) uint16 {
	if len(payload) < 14 || !bytes.Equal(payload[:6], []byte("Exif\x00\x00")) {
		return 1
	}
	tiff := payload[6:]
	var order binary.ByteOrder
	switch {
	case bytes.Equal(tiff[:2], []byte("II")):
		order = binary.LittleEndian
	case bytes.Equal(tiff[:2], []byte("MM")):
		order = binary.BigEndian
	default:
		return 1
	}
	if order.Uint16(tiff[2:4]) != 0x002A {
		return 1
	}
	ifdOffset := int(order.Uint32(tiff[4:8]))
	if ifdOffset < 8 || ifdOffset+2 > len(tiff) {
		return 1
	}
	count := int(order.Uint16(tiff[ifdOffset : ifdOffset+2]))
	for i := 0; i < count; i++ {
		entryOffset := ifdOffset + 2 + i*12
		if entryOffset+12 > len(tiff) {
			break
		}
		tag := order.Uint16(tiff[entryOffset : entryOffset+2])
		if tag != 0x0112 {
			continue
		}
		typ := order.Uint16(tiff[entryOffset+2 : entryOffset+4])
		valCount := order.Uint32(tiff[entryOffset+4 : entryOffset+8])
		if typ == 3 && valCount == 1 {
			orient := order.Uint16(tiff[entryOffset+8 : entryOffset+10])
			if orient >= 1 && orient <= 8 {
				return orient
			}
		}
		return 1
	}
	return 1
}
