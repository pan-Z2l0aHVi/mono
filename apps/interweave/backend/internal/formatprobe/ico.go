package formatprobe

import (
	"bytes"
	"encoding/binary"
	"errors"
	"image"
	"image/color"
	"sort"
)

var icoPNGSignature = []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'}

const (
	maxICODimension = 4096
	maxICOPixels    = 16_000_000
)

type icoEntry struct {
	width    int
	height   int
	bitCount uint16
	size     uint32
	offset   uint32
}

func checkICODimensions(w, h int) error {
	if w <= 0 || h <= 0 || w > maxICODimension || h > maxICODimension || int64(w)*int64(h) > maxICOPixels {
		return errors.New("ico: image dimensions exceed limit")
	}
	return nil
}

// DecodeICO 纯 Go 解码 Windows .ico 容器（支持内嵌 PNG 与常见 1/4/8/24/32-bit DIB 位图），
// 自动挑选像素面积最大、色深最高的可解码条目。
func DecodeICO(raw []byte) (image.Image, error) {
	if len(raw) < 6 {
		return nil, errors.New("ico: header too short")
	}
	reserved := binary.LittleEndian.Uint16(raw[0:2])
	imgType := binary.LittleEndian.Uint16(raw[2:4])
	count := int(binary.LittleEndian.Uint16(raw[4:6]))
	if reserved != 0 || imgType != 1 || count <= 0 || count > 256 {
		return nil, errors.New("ico: invalid header")
	}
	if len(raw) < 6+count*16 {
		return nil, errors.New("ico: truncated directory")
	}

	entries := make([]icoEntry, 0, count)
	for i := 0; i < count; i++ {
		base := 6 + i*16
		w := int(raw[base])
		if w == 0 {
			w = 256
		}
		h := int(raw[base+1])
		if h == 0 {
			h = 256
		}
		entries = append(entries, icoEntry{
			width:    w,
			height:   h,
			bitCount: binary.LittleEndian.Uint16(raw[base+6 : base+8]),
			size:     binary.LittleEndian.Uint32(raw[base+8 : base+12]),
			offset:   binary.LittleEndian.Uint32(raw[base+12 : base+16]),
		})
	}

	sort.SliceStable(entries, func(i, j int) bool {
		areaI := entries[i].width * entries[i].height
		areaJ := entries[j].width * entries[j].height
		if areaI != areaJ {
			return areaI > areaJ
		}
		return entries[i].bitCount > entries[j].bitCount
	})

	for _, e := range entries {
		start := uint64(e.offset)
		end := start + uint64(e.size)
		if e.size == 0 || end > uint64(len(raw)) {
			continue
		}
		payload := raw[start:end]
		if bytes.HasPrefix(payload, icoPNGSignature) {
			if cfg, _, err := image.DecodeConfig(bytes.NewReader(payload)); err == nil {
				if err := checkICODimensions(cfg.Width, cfg.Height); err == nil {
					if img, _, decErr := image.Decode(bytes.NewReader(payload)); decErr == nil {
						return img, nil
					}
				}
			}
			continue
		}
		if img, err := decodeIcoBitmap(payload, e.width, e.height); err == nil {
			return img, nil
		}
	}
	return nil, errors.New("ico: no decodable entry")
}

// decodeIcoBitmap 解码 .ico 条目中的无文件头 BMP/DIB 数据（BI_RGB 1/4/8/24/32-bit + AND 掩码）。
func decodeIcoBitmap(payload []byte, entryW int, entryH int) (image.Image, error) {
	if len(payload) < 40 {
		return nil, errors.New("ico: dib header too short")
	}
	headerSize := binary.LittleEndian.Uint32(payload[0:4])
	if headerSize < 40 || uint64(headerSize) > uint64(len(payload)) {
		return nil, errors.New("ico: invalid dib header size")
	}
	width := int(int32(binary.LittleEndian.Uint32(payload[4:8])))
	rawHeight := int(int32(binary.LittleEndian.Uint32(payload[8:12])))
	bitCount := binary.LittleEndian.Uint16(payload[14:16])
	compression := binary.LittleEndian.Uint32(payload[16:20])
	colorsUsed := binary.LittleEndian.Uint32(payload[32:36])

	if compression != 0 {
		return nil, errors.New("ico: unsupported dib compression")
	}
	if width <= 0 {
		width = entryW
	}
	topDown := rawHeight < 0
	if topDown {
		rawHeight = -rawHeight
	}
	height := rawHeight / 2
	if height <= 0 {
		height = entryH
	}
	if err := checkICODimensions(width, height); err != nil {
		return nil, err
	}

	var palette []color.RGBA
	paletteOffset := int(headerSize)
	if bitCount <= 8 {
		numColors := int(colorsUsed)
		if numColors == 0 {
			numColors = 1 << bitCount
		}
		if numColors > 256 || paletteOffset+numColors*4 > len(payload) {
			return nil, errors.New("ico: truncated palette")
		}
		palette = make([]color.RGBA, numColors)
		for i := 0; i < numColors; i++ {
			off := paletteOffset + i*4
			palette[i] = color.RGBA{
				B: payload[off],
				G: payload[off+1],
				R: payload[off+2],
				A: 255,
			}
		}
		paletteOffset += numColors * 4
	}

	xorStride := ((width*int(bitCount) + 31) / 32) * 4
	xorSize := xorStride * height
	if paletteOffset+xorSize > len(payload) {
		return nil, errors.New("ico: truncated pixel data")
	}
	xorData := payload[paletteOffset : paletteOffset+xorSize]

	andStride := ((width + 31) / 32) * 4
	andOffset := paletteOffset + xorSize
	var andData []byte
	if andOffset+andStride*height <= len(payload) {
		andData = payload[andOffset : andOffset+andStride*height]
	}

	dst := image.NewNRGBA(image.Rect(0, 0, width, height))
	hasNonZeroAlpha := false

	for y := 0; y < height; y++ {
		srcY := height - 1 - y
		if topDown {
			srcY = y
		}
		row := xorData[srcY*xorStride : (srcY+1)*xorStride]
		for x := 0; x < width; x++ {
			var px color.NRGBA
			switch bitCount {
			case 32:
				off := x * 4
				px = color.NRGBA{R: row[off+2], G: row[off+1], B: row[off], A: row[off+3]}
				if px.A != 0 {
					hasNonZeroAlpha = true
				}
			case 24:
				off := x * 3
				px = color.NRGBA{R: row[off+2], G: row[off+1], B: row[off], A: 255}
			case 8:
				idx := int(row[x])
				if idx >= len(palette) {
					return nil, errors.New("ico: palette index out of range")
				}
				c := palette[idx]
				px = color.NRGBA{R: c.R, G: c.G, B: c.B, A: 255}
			case 4:
				b := row[x/2]
				var idx int
				if x%2 == 0 {
					idx = int(b >> 4)
				} else {
					idx = int(b & 0x0f)
				}
				if idx >= len(palette) {
					return nil, errors.New("ico: palette index out of range")
				}
				c := palette[idx]
				px = color.NRGBA{R: c.R, G: c.G, B: c.B, A: 255}
			case 1:
				idx := int((row[x/8] >> (7 - uint(x%8))) & 1)
				if idx >= len(palette) {
					return nil, errors.New("ico: palette index out of range")
				}
				c := palette[idx]
				px = color.NRGBA{R: c.R, G: c.G, B: c.B, A: 255}
			default:
				return nil, errors.New("ico: unsupported bit depth")
			}
			dst.SetNRGBA(x, y, px)
		}
	}

	if (bitCount != 32 || !hasNonZeroAlpha) && len(andData) > 0 {
		for y := 0; y < height; y++ {
			srcY := height - 1 - y
			if topDown {
				srcY = y
			}
			andRow := andData[srcY*andStride : (srcY+1)*andStride]
			for x := 0; x < width; x++ {
				transparent := ((andRow[x/8] >> (7 - uint(x%8))) & 1) != 0
				c := dst.NRGBAAt(x, y)
				if transparent {
					c.A = 0
				} else {
					c.A = 255
				}
				dst.SetNRGBA(x, y, c)
			}
		}
	}

	return dst, nil
}
