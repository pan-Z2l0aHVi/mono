// cspell:ignore ftyp moov mdat free skip wide pnot ISOBMFF BMFF
package formatprobe

import (
	"encoding/binary"
	"io"
)

// maxContainerSteps 限制单文件容器遍历的最大 box / frame / element 步数，防畸形文件 CPU DoS。
const maxContainerSteps = 10000

// isobmffBox 描述单个 ISO BMFF box 的边界与类型。
type isobmffBox struct {
	Type         string
	Start        int64
	PayloadStart int64
	End          int64
}

// nextISOBMFFBox 从 offset 读取单个 ISO BMFF box 头部并执行严格边界与溢出校验：
//   - size == 0：延至 limit（容器末尾 / EOF）；
//   - size == 1：读取 64 位扩展长度，防止 uint64 -> int64 溢出；
//   - size < headerLen 或越界均拒绝；
//   - 保证 box.End > offset && box.End <= limit。
func nextISOBMFFBox(r io.ReadSeeker, offset, limit int64) (isobmffBox, bool) {
	if r == nil || offset < 0 || offset+8 > limit {
		return isobmffBox{}, false
	}
	if _, err := r.Seek(offset, io.SeekStart); err != nil {
		return isobmffBox{}, false
	}
	var hdr [16]byte
	if _, err := io.ReadFull(r, hdr[:8]); err != nil {
		return isobmffBox{}, false
	}
	size32 := binary.BigEndian.Uint32(hdr[0:4])
	boxType := string(hdr[4:8])
	hdrLen := int64(8)

	var boxSize int64
	switch size32 {
	case 0:
		boxSize = limit - offset
	case 1:
		if offset+16 > limit {
			return isobmffBox{}, false
		}
		if _, err := io.ReadFull(r, hdr[8:16]); err != nil {
			return isobmffBox{}, false
		}
		extSize := binary.BigEndian.Uint64(hdr[8:16])
		if extSize < 16 || extSize > uint64(limit-offset) {
			return isobmffBox{}, false
		}
		boxSize = int64(extSize)
		hdrLen = 16
	default:
		if size32 < 8 {
			return isobmffBox{}, false
		}
		boxSize = int64(size32)
	}

	if boxSize < hdrLen || boxSize > limit-offset {
		return isobmffBox{}, false
	}
	end := offset + boxSize
	if end <= offset || end > limit {
		return isobmffBox{}, false
	}
	return isobmffBox{
		Type:         boxType,
		Start:        offset,
		PayloadStart: offset + hdrLen,
		End:          end,
	}, true
}

// ValidateISOBMFFTopLevelBoxes 遍历顶层 ISO BMFF box 长度链，要求全部 box 闭合且精确等于 totalSize。
// boxSize == 0（延至 EOF）在无 Content-Length 场景下无法判定是否截断，显式判为不完整。
func ValidateISOBMFFTopLevelBoxes(r io.ReaderAt, totalSize int64) bool {
	if r == nil || totalSize < 8 {
		return false
	}
	var offset int64
	var hdr [16]byte
	boxes := 0
	for offset < totalSize {
		if boxes >= maxContainerSteps || totalSize-offset < 8 {
			return false
		}
		if _, err := r.ReadAt(hdr[:8], offset); err != nil {
			return false
		}
		size32 := binary.BigEndian.Uint32(hdr[0:4])
		var boxSize int64
		switch size32 {
		case 0:
			// 延至 EOF 的 box 在 chunked 流下无法证明未被截断。
			return false
		case 1:
			if totalSize-offset < 16 {
				return false
			}
			if _, err := r.ReadAt(hdr[8:16], offset+8); err != nil {
				return false
			}
			size64 := binary.BigEndian.Uint64(hdr[8:16])
			if size64 < 16 || size64 > uint64(totalSize-offset) {
				return false
			}
			boxSize = int64(size64)
		default:
			if size32 < 8 {
				return false
			}
			boxSize = int64(size32)
		}
		if boxSize > totalSize-offset {
			return false
		}
		offset += boxSize
		boxes++
	}
	return offset == totalSize && boxes > 0
}
