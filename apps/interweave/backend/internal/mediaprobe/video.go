// cspell:ignore ftyp moov mdat free skip wide pnot mvhd trak tkhd mdia hdlr minf stbl stsd avih isom EBML EBMLV ISOBMFF BMFF
package mediaprobe

import (
	"bytes"
	"encoding/binary"
	"io"
	"math"
	"os"
)

// VideoMeta 保存从视频容器头提取的展示宽高与时长。
type VideoMeta struct {
	Width      int
	Height     int
	DurationMs int64
}

// ProbeVideoFile 解析本地视频文件的容器元数据（支持 MP4/MOV/M4V、WebM/MKV、AVI）。
func ProbeVideoFile(path string) (VideoMeta, bool) {
	f, err := os.Open(path)
	if err != nil {
		return VideoMeta{}, false
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return VideoMeta{}, false
	}
	return ProbeVideoReader(f, info.Size())
}

// ProbeVideoBytes 从内存字节解析视频容器元数据。
func ProbeVideoBytes(data []byte) (VideoMeta, bool) {
	if len(data) == 0 {
		return VideoMeta{}, false
	}
	return ProbeVideoReader(bytes.NewReader(data), int64(len(data)))
}

// ProbeVideoReader 从可定位读取器解析视频容器元数据。
func ProbeVideoReader(r io.ReadSeeker, size int64) (VideoMeta, bool) {
	if r == nil || size < 12 {
		return VideoMeta{}, false
	}
	if _, err := r.Seek(0, io.SeekStart); err != nil {
		return VideoMeta{}, false
	}
	var head [12]byte
	if _, err := io.ReadFull(r, head[:]); err != nil {
		return VideoMeta{}, false
	}

	// EBML (WebM / MKV)
	if bytes.Equal(head[:4], []byte{0x1A, 0x45, 0xDF, 0xA3}) {
		return probeEBML(r, size)
	}
	// RIFF AVI
	if bytes.Equal(head[0:4], []byte("RIFF")) && bytes.Equal(head[8:12], []byte("AVI ")) {
		return probeAVI(r, size)
	}
	// ISO BMFF (MP4 / MOV / M4V / 3GP)
	if isISOBMFFHeader(head[4:8]) {
		return probeISOBMFF(r, size)
	}
	return VideoMeta{}, false
}

func isISOBMFFHeader(boxType []byte) bool {
	switch string(boxType) {
	case "ftyp", "moov", "mdat", "free", "skip", "wide", "pnot":
		return true
	default:
		return false
	}
}

const maxMoovReadBytes = 16 * 1024 * 1024

func probeISOBMFF(r io.ReadSeeker, totalSize int64) (VideoMeta, bool) {
	var offset int64
	var header [16]byte

	for offset+8 <= totalSize {
		if _, err := r.Seek(offset, io.SeekStart); err != nil {
			return VideoMeta{}, false
		}
		if _, err := io.ReadFull(r, header[:8]); err != nil {
			return VideoMeta{}, false
		}
		boxSize := int64(binary.BigEndian.Uint32(header[0:4]))
		boxType := string(header[4:8])
		hdrLen := int64(8)

		if boxSize == 1 {
			if offset+16 > totalSize {
				return VideoMeta{}, false
			}
			if _, err := io.ReadFull(r, header[8:16]); err != nil {
				return VideoMeta{}, false
			}
			extSize := binary.BigEndian.Uint64(header[8:16])
			if extSize < 16 || extSize > uint64(totalSize-offset) {
				return VideoMeta{}, false
			}
			boxSize = int64(extSize)
			hdrLen = 16
		} else if boxSize == 0 {
			boxSize = totalSize - offset
		}

		if boxSize < hdrLen {
			return VideoMeta{}, false
		}

		if boxType == "moov" {
			payloadSize := boxSize - hdrLen
			if payloadSize <= 0 || payloadSize > maxMoovReadBytes || offset+boxSize > totalSize {
				return VideoMeta{}, false
			}
			buf := make([]byte, payloadSize)
			if _, err := io.ReadFull(r, buf); err != nil {
				return VideoMeta{}, false
			}
			return parseMoov(buf)
		}

		offset += boxSize
	}
	return VideoMeta{}, false
}

func parseMoov(moov []byte) (VideoMeta, bool) {
	var out VideoMeta
	walkBoxes(moov, func(boxType string, payload []byte) {
		switch boxType {
		case "mvhd":
			if dur := parseMvhdDurationMs(payload); dur > 0 {
				out.DurationMs = dur
			}
		case "trak":
			if w, h := parseTrakVideoDimensions(payload); w > 0 && h > 0 && out.Width == 0 {
				out.Width = w
				out.Height = h
			}
		}
	})
	return out, out.Width > 0 && out.Height > 0
}

func walkBoxes(data []byte, fn func(boxType string, payload []byte)) {
	offset := 0
	for offset+8 <= len(data) {
		boxSize := int(binary.BigEndian.Uint32(data[offset : offset+4]))
		boxType := string(data[offset+4 : offset+8])
		hdrLen := 8
		if boxSize == 1 {
			if offset+16 > len(data) {
				return
			}
			ext := binary.BigEndian.Uint64(data[offset+8 : offset+16])
			if ext < 16 || ext > uint64(len(data)-offset) {
				return
			}
			boxSize = int(ext)
			hdrLen = 16
		} else if boxSize == 0 {
			boxSize = len(data) - offset
		}
		if boxSize < hdrLen || offset+boxSize > len(data) {
			return
		}
		fn(boxType, data[offset+hdrLen:offset+boxSize])
		offset += boxSize
	}
}

func parseMvhdDurationMs(payload []byte) int64 {
	if len(payload) < 20 {
		return 0
	}
	version := payload[0]
	var timescale uint32
	var duration uint64
	if version == 0 {
		if len(payload) < 20 {
			return 0
		}
		timescale = binary.BigEndian.Uint32(payload[12:16])
		duration = uint64(binary.BigEndian.Uint32(payload[16:20]))
	} else if version == 1 {
		if len(payload) < 32 {
			return 0
		}
		timescale = binary.BigEndian.Uint32(payload[20:24])
		duration = binary.BigEndian.Uint64(payload[24:32])
	}
	if timescale == 0 || duration == 0 {
		return 0
	}
	return int64(duration) * 1000 / int64(timescale)
}

func parseTrakVideoDimensions(trak []byte) (int, int) {
	var tkhdW, tkhdH int
	var rotated90 bool
	var isVideo bool
	var stsdW, stsdH int

	walkBoxes(trak, func(boxType string, payload []byte) {
		switch boxType {
		case "tkhd":
			w, h, rot := parseTkhd(payload)
			if w > 0 && h > 0 {
				tkhdW, tkhdH, rotated90 = w, h, rot
			}
		case "mdia":
			walkBoxes(payload, func(mType string, mPayload []byte) {
				switch mType {
				case "hdlr":
					if len(mPayload) >= 12 && string(mPayload[8:12]) == "vide" {
						isVideo = true
					}
				case "minf":
					walkBoxes(mPayload, func(minfType string, minfPayload []byte) {
						if minfType == "stbl" {
							walkBoxes(minfPayload, func(stblType string, stblPayload []byte) {
								if stblType == "stsd" {
									stsdW, stsdH = parseStsdVideoDimensions(stblPayload)
								}
							})
						}
					})
				}
			})
		}
	})

	if !isVideo && stsdW == 0 {
		return 0, 0
	}
	w, h := tkhdW, tkhdH
	if w <= 0 || h <= 0 {
		w, h = stsdW, stsdH
	}
	if w <= 0 || h <= 0 {
		return 0, 0
	}
	if rotated90 {
		w, h = h, w
	}
	return w, h
}

func parseTkhd(payload []byte) (int, int, bool) {
	if len(payload) < 84 {
		return 0, 0, false
	}
	version := payload[0]
	var matrixOff, dimOff int
	if version == 0 {
		matrixOff = 40
		dimOff = 76
	} else if version == 1 {
		if len(payload) < 96 {
			return 0, 0, false
		}
		matrixOff = 52
		dimOff = 88
	} else {
		return 0, 0, false
	}

	// Matrix: 9 x int32 (16.16 fixed for a,b,c,d at indices 0,1,3,4).
	a := int32(binary.BigEndian.Uint32(payload[matrixOff : matrixOff+4]))
	b := int32(binary.BigEndian.Uint32(payload[matrixOff+4 : matrixOff+8]))
	c := int32(binary.BigEndian.Uint32(payload[matrixOff+12 : matrixOff+16]))
	d := int32(binary.BigEndian.Uint32(payload[matrixOff+16 : matrixOff+20]))
	rotated90 := a == 0 && d == 0 && b != 0 && c != 0

	w := int(binary.BigEndian.Uint32(payload[dimOff:dimOff+4]) >> 16)
	h := int(binary.BigEndian.Uint32(payload[dimOff+4:dimOff+8]) >> 16)
	return w, h, rotated90
}

func parseStsdVideoDimensions(payload []byte) (int, int) {
	// version/flags(4) + entry_count(4) + VisualSampleEntry(>= 36 bytes)
	if len(payload) < 44 {
		return 0, 0
	}
	entryCount := binary.BigEndian.Uint32(payload[4:8])
	if entryCount == 0 {
		return 0, 0
	}
	entry := payload[8:]
	if len(entry) < 36 {
		return 0, 0
	}
	w := int(binary.BigEndian.Uint16(entry[32:34]))
	h := int(binary.BigEndian.Uint16(entry[34:36]))
	return w, h
}

// ==================== EBML (WebM / MKV) ====================

const maxEBMLReadBytes = 2 * 1024 * 1024

func probeEBML(r io.ReadSeeker, totalSize int64) (VideoMeta, bool) {
	readLen := min(totalSize, maxEBMLReadBytes)
	if _, err := r.Seek(0, io.SeekStart); err != nil {
		return VideoMeta{}, false
	}
	buf := make([]byte, readLen)
	n, err := io.ReadFull(r, buf)
	if err != nil && err != io.ErrUnexpectedEOF {
		return VideoMeta{}, false
	}
	buf = buf[:n]

	var out VideoMeta
	timecodeScale := uint64(1_000_000) // default 1ms in ns
	var durationFloat float64

	pos := 0
	for pos < len(buf) {
		id, idLen := readEBMLVint(buf[pos:], true)
		if idLen == 0 {
			break
		}
		pos += idLen
		size, sizeLen := readEBMLVint(buf[pos:], false)
		if sizeLen == 0 {
			break
		}
		pos += sizeLen

		// Unknown/streaming size: scan children directly.
		if id == 0x18538067 { // Segment
			segEnd := len(buf)
			if size > 0 && pos+int(size) < segEnd {
				segEnd = pos + int(size)
			}
			parseEBMLSegment(buf[pos:segEnd], &out, &timecodeScale, &durationFloat)
			break
		}
		if size > uint64(len(buf)-pos) {
			break
		}
		pos += int(size)
	}

	if durationFloat > 0 && timecodeScale > 0 {
		out.DurationMs = int64(math.Round(durationFloat * float64(timecodeScale) / 1_000_000.0))
	}
	return out, out.Width > 0 && out.Height > 0
}

func parseEBMLSegment(seg []byte, out *VideoMeta, timecodeScale *uint64, durationFloat *float64) {
	pos := 0
	for pos < len(seg) {
		id, idLen := readEBMLVint(seg[pos:], true)
		if idLen == 0 {
			return
		}
		pos += idLen
		size, sizeLen := readEBMLVint(seg[pos:], false)
		if sizeLen == 0 {
			return
		}
		pos += sizeLen
		end := len(seg)
		if size > 0 && pos+int(size) < end {
			end = pos + int(size)
		}
		switch id {
		case 0x1549A966: // Info
			parseEBMLInfo(seg[pos:end], timecodeScale, durationFloat)
		case 0x1654AE6B: // Tracks
			parseEBMLTracks(seg[pos:end], out)
		case 0x1F43B675: // Cluster -> stop scanning headers
			return
		}
		if size == 0 || end <= pos {
			return
		}
		pos = end
	}
}

func parseEBMLInfo(info []byte, timecodeScale *uint64, durationFloat *float64) {
	pos := 0
	for pos < len(info) {
		id, idLen := readEBMLVint(info[pos:], true)
		if idLen == 0 {
			return
		}
		pos += idLen
		size, sizeLen := readEBMLVint(info[pos:], false)
		if sizeLen == 0 || pos+sizeLen+int(size) > len(info) {
			return
		}
		pos += sizeLen
		payload := info[pos : pos+int(size)]
		switch id {
		case 0x2AD7B1: // TimecodeScale
			if v := readEBMLUint(payload); v > 0 {
				*timecodeScale = v
			}
		case 0x4489: // Duration
			if len(payload) == 4 {
				*durationFloat = float64(math.Float32frombits(binary.BigEndian.Uint32(payload)))
			} else if len(payload) == 8 {
				*durationFloat = math.Float64frombits(binary.BigEndian.Uint64(payload))
			}
		}
		pos += int(size)
	}
}

func parseEBMLTracks(tracks []byte, out *VideoMeta) {
	pos := 0
	for pos < len(tracks) {
		id, idLen := readEBMLVint(tracks[pos:], true)
		if idLen == 0 {
			return
		}
		pos += idLen
		size, sizeLen := readEBMLVint(tracks[pos:], false)
		if sizeLen == 0 || pos+sizeLen+int(size) > len(tracks) {
			return
		}
		pos += sizeLen
		if id == 0xAE { // TrackEntry
			w, h := parseEBMLTrackEntry(tracks[pos : pos+int(size)])
			if w > 0 && h > 0 && out.Width == 0 {
				out.Width = w
				out.Height = h
				return
			}
		}
		pos += int(size)
	}
}

func parseEBMLTrackEntry(entry []byte) (int, int) {
	pos := 0
	var trackType uint64
	var w, h int
	for pos < len(entry) {
		id, idLen := readEBMLVint(entry[pos:], true)
		if idLen == 0 {
			break
		}
		pos += idLen
		size, sizeLen := readEBMLVint(entry[pos:], false)
		if sizeLen == 0 || pos+sizeLen+int(size) > len(entry) {
			break
		}
		pos += sizeLen
		payload := entry[pos : pos+int(size)]
		switch id {
		case 0x83: // TrackType
			trackType = readEBMLUint(payload)
		case 0xE0: // Video
			w, h = parseEBMLVideo(payload)
		}
		pos += int(size)
	}
	if trackType == 1 && w > 0 && h > 0 {
		return w, h
	}
	return 0, 0
}

func parseEBMLVideo(video []byte) (int, int) {
	pos := 0
	var w, h int
	for pos < len(video) {
		id, idLen := readEBMLVint(video[pos:], true)
		if idLen == 0 {
			break
		}
		pos += idLen
		size, sizeLen := readEBMLVint(video[pos:], false)
		if sizeLen == 0 || pos+sizeLen+int(size) > len(video) {
			break
		}
		pos += sizeLen
		payload := video[pos : pos+int(size)]
		switch id {
		case 0xB0: // PixelWidth
			w = int(readEBMLUint(payload))
		case 0xBA: // PixelHeight
			h = int(readEBMLUint(payload))
		}
		pos += int(size)
	}
	return w, h
}

func readEBMLVint(b []byte, keepMarker bool) (uint64, int) {
	if len(b) == 0 || b[0] == 0 {
		return 0, 0
	}
	first := b[0]
	length := 1
	mask := byte(0x80)
	for length <= 8 && (first&mask) == 0 {
		mask >>= 1
		length++
	}
	if length > 8 || length > len(b) {
		return 0, 0
	}
	var val uint64
	if keepMarker {
		val = uint64(first)
	} else {
		val = uint64(first & ^mask)
	}
	for i := 1; i < length; i++ {
		val = (val << 8) | uint64(b[i])
	}
	if !keepMarker {
		allOnes := (uint64(1) << (7 * length)) - 1
		if val == allOnes {
			return 0, length
		}
	}
	return val, length
}

func readEBMLUint(b []byte) uint64 {
	var v uint64
	for _, x := range b {
		v = (v << 8) | uint64(x)
	}
	return v
}

// ==================== RIFF AVI ====================

func probeAVI(r io.ReadSeeker, totalSize int64) (VideoMeta, bool) {
	readLen := min(totalSize, int64(64*1024))
	if _, err := r.Seek(0, io.SeekStart); err != nil {
		return VideoMeta{}, false
	}
	buf := make([]byte, readLen)
	n, err := io.ReadFull(r, buf)
	if err != nil && err != io.ErrUnexpectedEOF {
		return VideoMeta{}, false
	}
	buf = buf[:n]
	idx := bytes.Index(buf, []byte("avih"))
	if idx < 0 || idx+8+56 > len(buf) {
		return VideoMeta{}, false
	}
	avih := buf[idx+8:]
	microSecPerFrame := binary.LittleEndian.Uint32(avih[0:4])
	totalFrames := binary.LittleEndian.Uint32(avih[16:20])
	w := int(binary.LittleEndian.Uint32(avih[32:36]))
	h := int(binary.LittleEndian.Uint32(avih[36:40]))
	if w <= 0 || h <= 0 {
		return VideoMeta{}, false
	}
	var durMs int64
	if microSecPerFrame > 0 && totalFrames > 0 {
		durMs = int64(microSecPerFrame) * int64(totalFrames) / 1000
	}
	return VideoMeta{Width: w, Height: h, DurationMs: durMs}, true
}
