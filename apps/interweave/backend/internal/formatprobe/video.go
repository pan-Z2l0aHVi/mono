// cspell:ignore ftyp moov mdat free skip wide pnot mvhd trak tkhd mdia hdlr minf stbl stsd avih isom EBML EBMLV ISOBMFF BMFF
package formatprobe

import (
	"bytes"
	"encoding/binary"
	"io"
	"math"
)

// videoMeta 保存从视频容器头提取的展示宽高与时长。
type videoMeta struct {
	Width      int
	Height     int
	DurationMs int64
	VideoTrack VideoTrack
}

func isISOBMFFHeader(boxType []byte) bool {
	switch string(boxType) {
	case "ftyp", "moov", "mdat", "free", "skip", "wide", "pnot":
		return true
	default:
		return false
	}
}

const maxMoovBytes = 24 * 1024 * 1024

func probeISOBMFF(r io.ReadSeeker, totalSize int64) (videoMeta, bool) {
	if totalSize <= 0 {
		return videoMeta{}, false
	}
	var offset int64
	var header [16]byte

	for offset+8 <= totalSize {
		if _, err := r.Seek(offset, io.SeekStart); err != nil {
			return videoMeta{}, false
		}
		if _, err := io.ReadFull(r, header[:8]); err != nil {
			return videoMeta{}, false
		}
		boxSize := int64(binary.BigEndian.Uint32(header[0:4]))
		boxType := string(header[4:8])
		hdrLen := int64(8)

		if boxSize == 1 {
			if offset+16 > totalSize {
				return videoMeta{}, false
			}
			if _, err := io.ReadFull(r, header[8:16]); err != nil {
				return videoMeta{}, false
			}
			extSize := binary.BigEndian.Uint64(header[8:16])
			if extSize < 16 || extSize > uint64(totalSize-offset) {
				return videoMeta{}, false
			}
			boxSize = int64(extSize)
			hdrLen = 16
		} else if boxSize == 0 {
			boxSize = totalSize - offset
		}

		if boxSize < hdrLen {
			return videoMeta{}, false
		}

		if boxType == "moov" {
			payloadSize := boxSize - hdrLen
			if payloadSize <= 0 || payloadSize > maxMoovBytes || offset+boxSize > totalSize {
				return videoMeta{}, false
			}
			buf := make([]byte, payloadSize)
			if _, err := io.ReadFull(r, buf); err != nil {
				return videoMeta{}, false
			}
			return parseMoov(buf)
		}

		offset += boxSize
	}
	return videoMeta{}, false
}

func parseMoov(moov []byte) (videoMeta, bool) {
	var out videoMeta
	var trackDuration int64
	walkBoxes(moov, func(boxType string, payload []byte) {
		switch boxType {
		case "mvhd":
			if dur := parseTimescaleDurationMs(payload); dur > 0 {
				out.DurationMs = dur
			}
		case "trak":
			w, h, track, dur := parseTrakVideo(payload)
			if trackDuration == 0 && dur > 0 {
				trackDuration = dur
			}
			if track == VideoTrackPresent {
				out.VideoTrack = VideoTrackPresent
			} else if track == VideoTrackAbsent && out.VideoTrack == VideoTrackUnknown {
				out.VideoTrack = VideoTrackAbsent
			}
			if w > 0 && h > 0 && out.Width == 0 {
				out.Width = w
				out.Height = h
			}
		}
	})
	// mvhd 为 0 的 fragmented/部分 M4A 回退首个 mdhd 时长。
	if out.DurationMs == 0 {
		out.DurationMs = trackDuration
	}
	return out, out.Width > 0 || out.Height > 0 || out.DurationMs > 0 || out.VideoTrack != VideoTrackUnknown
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

func parseTimescaleDurationMs(payload []byte) int64 {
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
	// 先按 MaxInt64/1000 限定被乘数，避免 duration*1000 溢出。
	if duration > uint64(math.MaxInt64)/1000 {
		return 0
	}
	return clampDuration(int64(duration*1000) / int64(timescale))
}

func parseTrakVideo(trak []byte) (int, int, VideoTrack, int64) {
	var tkhdW, tkhdH int
	var rotated90 bool
	var hdlrSeen, isVideo bool
	var stsdW, stsdH int
	var durationMs int64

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
					if len(mPayload) >= 12 {
						hdlrSeen = true
						if string(mPayload[8:12]) == "vide" {
							isVideo = true
						}
					}
				case "mdhd":
					if durationMs == 0 {
						durationMs = parseTimescaleDurationMs(mPayload)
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

	track := VideoTrackUnknown
	if isVideo || stsdW > 0 || tkhdW > 0 || tkhdH > 0 {
		track = VideoTrackPresent
	} else if hdlrSeen {
		track = VideoTrackAbsent
	}

	w, h := tkhdW, tkhdH
	if w <= 0 || h <= 0 {
		w, h = stsdW, stsdH
	}
	if rotated90 {
		w, h = h, w
	}
	if w <= 0 || h <= 0 {
		return 0, 0, track, durationMs
	}
	return w, h, track, durationMs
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

func probeEBML(r io.ReadSeeker, totalSize int64) (videoMeta, bool) {
	if totalSize <= 0 {
		return videoMeta{}, false
	}
	readLen := min(totalSize, maxEBMLReadBytes)
	if _, err := r.Seek(0, io.SeekStart); err != nil {
		return videoMeta{}, false
	}
	buf := make([]byte, readLen)
	n, err := io.ReadFull(r, buf)
	if err != nil && err != io.ErrUnexpectedEOF {
		return videoMeta{}, false
	}
	buf = buf[:n]

	var out videoMeta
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

	if dur := safeFloat(durationFloat); dur > 0 && timecodeScale > 0 {
		out.DurationMs = int64(math.Round(dur * float64(timecodeScale) / 1_000_000.0))
	}
	return out, out.Width > 0 || out.Height > 0 || out.DurationMs > 0 || out.VideoTrack != VideoTrackUnknown
}

func parseEBMLSegment(seg []byte, out *videoMeta, timecodeScale *uint64, durationFloat *float64) {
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

func parseEBMLTracks(tracks []byte, out *videoMeta) {
	pos := 0
	entryCount := 0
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
			entryCount++
			w, h, track := parseEBMLTrackEntry(tracks[pos : pos+int(size)])
			if track == VideoTrackPresent {
				out.VideoTrack = VideoTrackPresent
			} else if track == VideoTrackAbsent && out.VideoTrack == VideoTrackUnknown {
				out.VideoTrack = VideoTrackAbsent
			}
			if w > 0 && h > 0 && out.Width == 0 {
				out.Width = w
				out.Height = h
			}
		}
		pos += int(size)
	}
	if entryCount > 0 && out.VideoTrack == VideoTrackUnknown {
		out.VideoTrack = VideoTrackAbsent
	}
}

func parseEBMLTrackEntry(entry []byte) (int, int, VideoTrack) {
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
	track := VideoTrackUnknown
	switch trackType {
	case 1:
		track = VideoTrackPresent
	case 2, 3:
		track = VideoTrackAbsent
	}
	if w > 0 && h > 0 {
		track = VideoTrackPresent
	}
	return w, h, track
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

func probeAVI(r io.ReadSeeker, totalSize int64) (videoMeta, bool) {
	if totalSize <= 0 {
		return videoMeta{}, false
	}
	readLen := min(totalSize, int64(64*1024))
	if _, err := r.Seek(0, io.SeekStart); err != nil {
		return videoMeta{}, false
	}
	buf := make([]byte, readLen)
	n, err := io.ReadFull(r, buf)
	if err != nil && err != io.ErrUnexpectedEOF {
		return videoMeta{}, false
	}
	buf = buf[:n]
	idx := bytes.Index(buf, []byte("avih"))
	if idx < 0 || idx+8+56 > len(buf) {
		return videoMeta{}, false
	}
	avih := buf[idx+8:]
	microSecPerFrame := binary.LittleEndian.Uint32(avih[0:4])
	totalFrames := binary.LittleEndian.Uint32(avih[16:20])
	w := int(binary.LittleEndian.Uint32(avih[32:36]))
	h := int(binary.LittleEndian.Uint32(avih[36:40]))
	if w <= 0 || h <= 0 {
		return videoMeta{}, false
	}
	var durMs int64
	if microSecPerFrame > 0 && totalFrames > 0 {
		// uint32 乘积最大约 1.8e19，先转 uint64 再除，避免 int64 溢出。
		micros := uint64(microSecPerFrame) * uint64(totalFrames)
		durMs = clampDuration(int64(micros / 1000))
	}
	return videoMeta{Width: w, Height: h, DurationMs: durMs, VideoTrack: VideoTrackPresent}, true
}
