package formatprobe

import (
	"bytes"
	"encoding/binary"
	"testing"
)

func buildWAV(totalSamples int, sampleRate int) []byte {
	const channels = 1
	const bytesPerSample = 2
	byteRate := sampleRate * channels * bytesPerSample
	dataSize := totalSamples * channels * bytesPerSample

	var buf bytes.Buffer
	buf.WriteString("RIFF")
	var tmp [4]byte
	binary.LittleEndian.PutUint32(tmp[:], uint32(36+dataSize))
	buf.Write(tmp[:])
	buf.WriteString("WAVE")
	buf.WriteString("fmt ")
	binary.LittleEndian.PutUint32(tmp[:], 16)
	buf.Write(tmp[:])
	var fmtChunk [16]byte
	binary.LittleEndian.PutUint16(fmtChunk[0:2], 1)
	binary.LittleEndian.PutUint16(fmtChunk[2:4], channels)
	binary.LittleEndian.PutUint32(fmtChunk[4:8], uint32(sampleRate))
	binary.LittleEndian.PutUint32(fmtChunk[8:12], uint32(byteRate))
	binary.LittleEndian.PutUint16(fmtChunk[12:14], channels*bytesPerSample)
	binary.LittleEndian.PutUint16(fmtChunk[14:16], bytesPerSample*8)
	buf.Write(fmtChunk[:])
	buf.WriteString("data")
	binary.LittleEndian.PutUint32(tmp[:], uint32(dataSize))
	buf.Write(tmp[:])
	buf.Write(make([]byte, dataSize))
	return buf.Bytes()
}

func TestProbeWAVDuration(t *testing.T) {
	data := buildWAV(8000, 8000)
	desc, ok := Probe(bytes.NewReader(data), int64(len(data)))
	if !ok || desc.DurationMs != 1000 {
		t.Fatalf("expected 1000ms, got %+v ok=%v", desc, ok)
	}
}

func TestProbeWAVTruncatedDataReturnsUnknown(t *testing.T) {
	data := buildWAV(8000, 8000)
	truncated := data[:len(data)-100]
	if desc, ok := Probe(bytes.NewReader(truncated), int64(len(truncated))); ok {
		t.Fatalf("expected unknown for truncated data, got %+v", desc)
	}
}

func TestProbeFLACDuration(t *testing.T) {
	var buf bytes.Buffer
	buf.WriteString("fLaC")
	buf.Write([]byte{0x80, 0x00, 0x00, 34}) // last STREAMINFO block, 34 bytes
	payload := make([]byte, 34)
	// sampleRate=44100, totalSamples=44100 -> 1s.
	payload[10] = 0x0A
	payload[11] = 0xC4
	payload[12] = 0x40
	payload[13] = 0x00
	payload[14] = 0x00
	payload[15] = 0x00
	payload[16] = 0xAC
	payload[17] = 0x44
	buf.Write(payload)

	data := buf.Bytes()
	desc, ok := Probe(bytes.NewReader(data), int64(len(data)))
	if !ok || desc.DurationMs != 1000 {
		t.Fatalf("expected 1000ms, got %+v ok=%v", desc, ok)
	}
}

func buildMP3XingFrame(frames uint32) []byte {
	frame := make([]byte, 64)
	frame[0], frame[1], frame[2], frame[3] = 0xFF, 0xFB, 0x90, 0x00
	copy(frame[36:40], "Xing")
	binary.BigEndian.PutUint32(frame[40:44], 0x01)
	binary.BigEndian.PutUint32(frame[44:48], frames)
	return frame
}

func TestProbeMP3XingDuration(t *testing.T) {
	data := buildMP3XingFrame(38)
	desc, ok := Probe(bytes.NewReader(data), int64(len(data)))
	if !ok || desc.DurationMs <= 0 || desc.DurationMs > 1200 {
		t.Fatalf("expected ~992ms, got %+v ok=%v", desc, ok)
	}
}

func TestProbeMP3WithoutXingReturnsUnknown(t *testing.T) {
	frame := make([]byte, 64)
	frame[0], frame[1], frame[2], frame[3] = 0xFF, 0xFB, 0x90, 0x00
	if desc, ok := Probe(bytes.NewReader(frame), int64(len(frame))); ok {
		t.Fatalf("expected unknown without Xing, got %+v", desc)
	}
}

func TestProbeAudioOnlyMP4UsesMovieDuration(t *testing.T) {
	ftyp := buildMP4Box("ftyp", []byte("M4A \x00\x00\x00\x00M4A mp42"))
	mvhdPayload := make([]byte, 100)
	binary.BigEndian.PutUint32(mvhdPayload[12:16], 1000)
	binary.BigEndian.PutUint32(mvhdPayload[16:20], 4200)
	moov := buildMP4Box("moov", buildMP4Box("mvhd", mvhdPayload))
	data := append(append([]byte{}, ftyp...), moov...)

	desc, ok := Probe(bytes.NewReader(data), int64(len(data)))
	if !ok || desc.DurationMs != 4200 {
		t.Fatalf("expected 4200ms, got %+v ok=%v", desc, ok)
	}
}

func TestProbeAudioOnlyMP4FallsBackToMdhd(t *testing.T) {
	ftyp := buildMP4Box("ftyp", []byte("M4A \x00\x00\x00\x00M4A mp42"))
	mvhdPayload := make([]byte, 100) // duration 0
	mdhdPayload := make([]byte, 32)
	mdhdPayload[0] = 1
	binary.BigEndian.PutUint32(mdhdPayload[20:24], 1000)
	binary.BigEndian.PutUint64(mdhdPayload[24:32], 5000)
	trak := buildMP4Box("trak", buildMP4Box("mdia", buildMP4Box("mdhd", mdhdPayload)))
	moov := buildMP4Box("moov", append(buildMP4Box("mvhd", mvhdPayload), trak...))
	data := append(append([]byte{}, ftyp...), moov...)

	desc, ok := Probe(bytes.NewReader(data), int64(len(data)))
	if !ok || desc.DurationMs != 5000 {
		t.Fatalf("expected mdhd fallback 5000ms, got %+v ok=%v", desc, ok)
	}
}

func TestParseTimescaleDurationRejectsOverflow(t *testing.T) {
	payload := make([]byte, 32)
	payload[0] = 1
	binary.BigEndian.PutUint32(payload[20:24], 1)
	binary.BigEndian.PutUint64(payload[24:32], ^uint64(0))
	if got := parseTimescaleDurationMs(payload); got != 0 {
		t.Fatalf("expected overflow to be rejected, got %d", got)
	}
}

func TestProbeFLACRejectsOversizedStreamInfoBlock(t *testing.T) {
	data := append([]byte("fLaC"), 0x80, 0xFF, 0xFF, 0xFF)
	if desc, ok := Probe(bytes.NewReader(data), int64(len(data))); ok {
		t.Fatalf("expected oversized STREAMINFO block to be rejected, got %+v", desc)
	}
}
