package formatprobe

import (
	"bytes"
	"encoding/binary"
	"io"
	"math"
)

const (
	maxAudioDurationScanBytes = 2 << 20
	maxDurationMs             = int64(30 * 24 * 60 * 60 * 1000)
)

func clampDuration(ms int64) int64 {
	if ms <= 0 || ms > maxDurationMs {
		return 0
	}
	return ms
}

// ==================== MP3 (ID3v2 + Xing/Info) ====================

var (
	mp3BitrateV1L3  = [...]int{0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320}
	mp3BitrateV2L3  = [...]int{0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160}
	mp3SampleRate1  = [...]int{44100, 48000, 32000}
	mp3SampleRate2  = [...]int{22050, 24000, 16000}
	mp3SampleRate25 = [...]int{11025, 12000, 8000}
)

func probeMP3(r io.ReadSeeker, size int64) (Descriptor, bool) {
	offset := int64(0)
	if _, err := r.Seek(0, io.SeekStart); err != nil {
		return Descriptor{}, false
	}
	var header [10]byte
	if _, err := io.ReadFull(r, header[:]); err != nil {
		return Descriptor{}, false
	}
	if bytes.Equal(header[:3], []byte("ID3")) {
		tagSize := int64(decodeSynchsafe32(header[6:10]))
		if tagSize <= 0 || tagSize > maxAudioDurationScanBytes {
			return Descriptor{}, false
		}
		offset = 10 + tagSize
		if header[5]&0x10 != 0 { // footer
			offset += 10
		}
	}
	if offset >= size || offset > maxAudioDurationScanBytes {
		return Descriptor{}, false
	}
	if _, err := r.Seek(offset, io.SeekStart); err != nil {
		return Descriptor{}, false
	}

	scan := make([]byte, 64*1024)
	n, _ := io.ReadFull(r, scan)
	scan = scan[:n]
	for i := 0; i+4 <= len(scan); i++ {
		if scan[i] != 0xFF || scan[i+1]&0xE0 != 0xE0 {
			continue
		}
		desc, ok := parseMP3Frame(scan[i:])
		if ok {
			desc.DurationMs = clampDuration(desc.DurationMs)
			if desc.DurationMs > 0 {
				return desc, true
			}
		}
	}
	return Descriptor{}, false
}

func parseMP3Frame(frame []byte) (Descriptor, bool) {
	if len(frame) < 4 {
		return Descriptor{}, false
	}
	b1, b2, b3 := frame[1], frame[2], frame[3]
	versionBits := (b1 >> 3) & 0x03
	layerBits := (b1 >> 1) & 0x03
	if layerBits != 0x01 { // Layer III only
		return Descriptor{}, false
	}
	bitrateIndex := int(b2 >> 4)
	sampleIndex := int((b2 >> 2) & 0x03)
	if bitrateIndex == 0 || bitrateIndex == 15 || sampleIndex == 3 {
		return Descriptor{}, false
	}

	var bitrate, sampleRate int
	var samplesPerFrame int
	switch versionBits {
	case 0x03: // MPEG-1
		bitrate = mp3BitrateV1L3[bitrateIndex]
		sampleRate = mp3SampleRate1[sampleIndex]
		samplesPerFrame = 1152
	case 0x02: // MPEG-2
		bitrate = mp3BitrateV2L3[bitrateIndex]
		sampleRate = mp3SampleRate2[sampleIndex]
		samplesPerFrame = 576
	case 0x00: // MPEG-2.5
		bitrate = mp3BitrateV2L3[bitrateIndex]
		sampleRate = mp3SampleRate25[sampleIndex]
		samplesPerFrame = 576
	default:
		return Descriptor{}, false
	}
	if bitrate <= 0 || sampleRate <= 0 {
		return Descriptor{}, false
	}

	channelMode := (b3 >> 6) & 0x03
	mono := channelMode == 0x03
	sideInfo := 32
	if mono {
		sideInfo = 17
	}
	if versionBits != 0x03 {
		sideInfo = 17
		if mono {
			sideInfo = 9
		}
	}
	xingOff := 4 + sideInfo
	if len(frame) < xingOff+8 {
		return Descriptor{}, false
	}
	tag := frame[xingOff : xingOff+4]
	if !bytes.Equal(tag, []byte("Xing")) && !bytes.Equal(tag, []byte("Info")) {
		return Descriptor{}, false
	}
	flags := binary.BigEndian.Uint32(frame[xingOff+4 : xingOff+8])
	if flags&0x01 == 0 || len(frame) < xingOff+12 {
		return Descriptor{}, false
	}
	frames := binary.BigEndian.Uint32(frame[xingOff+8 : xingOff+12])
	if frames == 0 {
		return Descriptor{}, false
	}
	duration := int64(frames) * int64(samplesPerFrame) * 1000 / int64(sampleRate)
	return Descriptor{DurationMs: duration}, true
}

// ==================== FLAC (STREAMINFO) ====================

func probeFLAC(r io.ReadSeeker, size int64) (Descriptor, bool) {
	if size <= 0 {
		return Descriptor{}, false
	}
	if _, err := r.Seek(0, io.SeekStart); err != nil {
		return Descriptor{}, false
	}
	var sig [4]byte
	if _, err := io.ReadFull(r, sig[:]); err != nil || !bytes.Equal(sig[:], []byte("fLaC")) {
		return Descriptor{}, false
	}
	var hdr [4]byte
	if _, err := io.ReadFull(r, hdr[:]); err != nil {
		return Descriptor{}, false
	}
	blockType := hdr[0] & 0x7f
	blockLen := (int(hdr[1]) << 16) | (int(hdr[2]) << 8) | int(hdr[3])
	if blockType != 0 || blockLen < 34 || blockLen > maxAudioDurationScanBytes {
		return Descriptor{}, false
	}
	// STREAMINFO 固定 34 字节；只读所需部分，不按声明的块长度分配内存。
	payload := make([]byte, 34)
	if _, err := io.ReadFull(r, payload); err != nil {
		return Descriptor{}, false
	}
	sampleRate := (int(payload[10]) << 12) | (int(payload[11]) << 4) | (int(payload[12]) >> 4)
	totalSamples := (uint64(payload[13]&0x0f) << 32) |
		(uint64(payload[14]) << 24) |
		(uint64(payload[15]) << 16) |
		(uint64(payload[16]) << 8) |
		uint64(payload[17])
	if sampleRate <= 0 || totalSamples == 0 {
		return Descriptor{}, false
	}
	duration := int64(totalSamples) * 1000 / int64(sampleRate)
	duration = clampDuration(duration)
	if duration <= 0 {
		return Descriptor{}, false
	}
	return Descriptor{DurationMs: duration}, true
}

// ==================== WAV (fmt + data) ====================

func probeWAV(r io.ReadSeeker, size int64) (Descriptor, bool) {
	if size <= 0 {
		return Descriptor{}, false
	}
	if _, err := r.Seek(0, io.SeekStart); err != nil {
		return Descriptor{}, false
	}
	var riff [12]byte
	if _, err := io.ReadFull(r, riff[:]); err != nil {
		return Descriptor{}, false
	}
	if !bytes.Equal(riff[0:4], []byte("RIFF")) || !bytes.Equal(riff[8:12], []byte("WAVE")) {
		return Descriptor{}, false
	}

	pos := int64(12)
	byteRate := 0
	var dataSize int64
	var dataStart int64
	for pos+8 <= size && pos < 64*1024 {
		if _, err := r.Seek(pos, io.SeekStart); err != nil {
			return Descriptor{}, false
		}
		var hdr [8]byte
		if _, err := io.ReadFull(r, hdr[:]); err != nil {
			return Descriptor{}, false
		}
		chunkID := string(hdr[0:4])
		chunkSize := int64(binary.LittleEndian.Uint32(hdr[4:8]))
		payload := pos + 8
		switch chunkID {
		case "fmt ":
			if chunkSize < 16 {
				return Descriptor{}, false
			}
			buf := make([]byte, 16)
			if _, err := io.ReadFull(r, buf); err != nil {
				return Descriptor{}, false
			}
			byteRate = int(binary.LittleEndian.Uint32(buf[8:12]))
		case "data":
			dataSize = chunkSize
			dataStart = payload
			if dataSize == 0 || dataSize == 0xFFFFFFFF {
				return Descriptor{}, false
			}
		}
		pos = payload + chunkSize
		if chunkSize&1 != 0 {
			pos++
		}
	}
	if byteRate <= 0 || dataSize <= 0 {
		return Descriptor{}, false
	}
	// 声明的 data 长度必须落在当前可读范围内；头部前缀或截断文件返回未知。
	if dataStart+dataSize > size {
		return Descriptor{}, false
	}
	duration := dataSize * 1000 / int64(byteRate)
	duration = clampDuration(duration)
	if duration <= 0 {
		return Descriptor{}, false
	}
	return Descriptor{DurationMs: duration}, true
}

// ==================== 公共小工具 ====================

func decodeSynchsafe32(b []byte) uint32 {
	return (uint32(b[0]&0x7f) << 21) |
		(uint32(b[1]&0x7f) << 14) |
		(uint32(b[2]&0x7f) << 7) |
		uint32(b[3]&0x7f)
}

func safeFloat(v float64) float64 {
	if math.IsNaN(v) || math.IsInf(v, 0) {
		return 0
	}
	return v
}
