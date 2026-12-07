package formatprobe

import (
	"bytes"
	"io"
)

// VideoTrack 描述容器中视频轨的存在性。Unknown 表示未解析出轨道信息，
// 不能当作「无视频轨」使用。
type VideoTrack uint8

const (
	VideoTrackUnknown VideoTrack = iota
	VideoTrackAbsent
	VideoTrackPresent
)

// Descriptor 是格式探测能给出的展示字段；0 表示未知。
type Descriptor struct {
	Width      int
	Height     int
	DurationMs int64
	VideoTrack VideoTrack
}

// Artwork 是容器内嵌的原始封面字节，未验证、未解码。
type Artwork struct {
	Data []byte
}

// Probe 从随机访问读取器识别容器并返回展示字段。
// size 是 r 当前可提供的字节范围，可能是远程对象的头部前缀；
// 解析器不得把 size 当作容器声明的总长来计算时长。
func Probe(r io.ReaderAt, size int64) (Descriptor, bool) {
	if r == nil || size <= 0 {
		return Descriptor{}, false
	}
	sr := io.NewSectionReader(r, 0, size)

	head := make([]byte, 16)
	n, _ := r.ReadAt(head, 0)
	head = head[:n]

	if n >= 12 {
		switch {
		case bytes.Equal(head[:4], []byte{0x1A, 0x45, 0xDF, 0xA3}):
			if meta, ok := probeEBML(sr, size); ok {
				return descriptorFromVideo(meta), true
			}
		case bytes.Equal(head[0:4], []byte("RIFF")) && bytes.Equal(head[8:12], []byte("AVI ")):
			if meta, ok := probeAVI(sr, size); ok {
				return descriptorFromVideo(meta), true
			}
		case bytes.Equal(head[0:4], []byte("RIFF")) && bytes.Equal(head[8:12], []byte("WAVE")):
			if meta, ok := probeWAV(sr, size); ok {
				return meta, true
			}
		case isISOBMFFHeader(head[4:8]):
			if meta, ok := probeISOBMFF(sr, size); ok {
				return descriptorFromVideo(meta), true
			}
			// 没有 moov 的 ISO BMFF 可能是 HEIC/AVIF，继续尝试图片解码。
		case bytes.HasPrefix(head, []byte("ID3")):
			if meta, ok := probeMP3(sr, size); ok {
				return meta, true
			}
		case bytes.HasPrefix(head, []byte("fLaC")):
			if meta, ok := probeFLAC(sr, size); ok {
				return meta, true
			}
		case n >= 2 && head[0] == 0xFF && head[1]&0xE0 == 0xE0:
			if meta, ok := probeMP3(sr, size); ok {
				return meta, true
			}
		}
	}

	if w, h, ok := probeImageReader(sr); ok {
		return Descriptor{Width: w, Height: h}, true
	}
	return Descriptor{}, false
}

func descriptorFromVideo(meta videoMeta) Descriptor {
	return Descriptor{
		Width:      meta.Width,
		Height:     meta.Height,
		DurationMs: clampDuration(meta.DurationMs),
		VideoTrack: meta.VideoTrack,
	}
}
