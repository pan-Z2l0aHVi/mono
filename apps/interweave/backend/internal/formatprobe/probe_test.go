// cspell:ignore ftyp moov mdat free skip wide pnot mvhd trak tkhd mdia hdlr minf stbl stsd avih isom EBML EBMLV ISOBMFF BMFF
package formatprobe

import (
	"bytes"
	"encoding/binary"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"testing"
)

func TestProbeImageBytes_PNG(t *testing.T) {
	img := image.NewRGBA(image.Rect(0, 0, 320, 180))
	img.Set(0, 0, color.RGBA{R: 255, A: 255})
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatalf("png encode failed: %v", err)
	}
	desc, ok := Probe(bytes.NewReader(buf.Bytes()), int64(buf.Len()))
	if !ok || desc.Width != 320 || desc.Height != 180 {
		t.Fatalf("expected 320x180, got %dx%d ok=%v", desc.Width, desc.Height, ok)
	}
}

func TestProbeImageBytes_JPEGWithEXIFRotation(t *testing.T) {
	img := image.NewRGBA(image.Rect(0, 0, 200, 100))
	var raw bytes.Buffer
	if err := jpeg.Encode(&raw, img, nil); err != nil {
		t.Fatalf("jpeg encode failed: %v", err)
	}
	jpegData := raw.Bytes()

	// Build APP1 EXIF with Orientation = 6 (90 deg CW -> swaps 200x100 to 100x200)
	var app1 bytes.Buffer
	app1.Write([]byte{0xFF, 0xE1})
	exifBody := make([]byte, 6+8+2+12+4)
	copy(exifBody[:6], []byte("Exif\x00\x00"))
	copy(exifBody[6:8], []byte("MM"))
	binary.BigEndian.PutUint16(exifBody[8:10], 0x002A)
	binary.BigEndian.PutUint32(exifBody[10:14], 8)
	binary.BigEndian.PutUint16(exifBody[14:16], 1)
	binary.BigEndian.PutUint16(exifBody[16:18], 0x0112) // Orientation
	binary.BigEndian.PutUint16(exifBody[18:20], 3)      // SHORT
	binary.BigEndian.PutUint32(exifBody[20:24], 1)
	binary.BigEndian.PutUint16(exifBody[24:26], 6)
	binary.BigEndian.PutUint16(app1LenBuf[:], uint16(len(exifBody)+2))
	app1.Write(app1LenBuf[:])
	app1.Write(exifBody)

	var combined bytes.Buffer
	combined.Write(jpegData[:2])
	combined.Write(app1.Bytes())
	combined.Write(jpegData[2:])

	desc, ok := Probe(bytes.NewReader(combined.Bytes()), int64(combined.Len()))
	if !ok || desc.Width != 100 || desc.Height != 200 {
		t.Fatalf("expected 100x200 after EXIF rotation, got %dx%d ok=%v", desc.Width, desc.Height, ok)
	}
}

var app1LenBuf [2]byte

func buildMP4Box(boxType string, payload []byte) []byte {
	out := make([]byte, 8+len(payload))
	binary.BigEndian.PutUint32(out[0:4], uint32(len(out)))
	copy(out[4:8], boxType)
	copy(out[8:], payload)
	return out
}

func TestProbeVideoBytes_MP4WithMoovAtEndAndRotation(t *testing.T) {
	ftyp := buildMP4Box("ftyp", []byte("isom\x00\x00\x02\x00isom"))
	mdat := buildMP4Box("mdat", make([]byte, 64))

	// mvhd v0: timescale=1000, duration=5400
	mvhdPayload := make([]byte, 100)
	binary.BigEndian.PutUint32(mvhdPayload[12:16], 1000)
	binary.BigEndian.PutUint32(mvhdPayload[16:20], 5400)
	mvhd := buildMP4Box("mvhd", mvhdPayload)

	// tkhd v0: width=1920, height=1080, 90deg matrix -> swaps to 1080x1920
	tkhdPayload := make([]byte, 84)
	binary.BigEndian.PutUint32(tkhdPayload[40:44], 0)
	binary.BigEndian.PutUint32(tkhdPayload[44:48], 1<<16)
	binary.BigEndian.PutUint32(tkhdPayload[52:56], 0xFFFF0000) // -1 << 16
	binary.BigEndian.PutUint32(tkhdPayload[56:60], 0)
	binary.BigEndian.PutUint32(tkhdPayload[76:80], 1920<<16)
	binary.BigEndian.PutUint32(tkhdPayload[80:84], 1080<<16)
	tkhd := buildMP4Box("tkhd", tkhdPayload)

	hdlrPayload := make([]byte, 24)
	copy(hdlrPayload[8:12], "vide")
	hdlr := buildMP4Box("hdlr", hdlrPayload)
	mdia := buildMP4Box("mdia", hdlr)
	trak := buildMP4Box("trak", append(tkhd, mdia...))
	moov := buildMP4Box("moov", append(mvhd, trak...))

	var mp4 []byte
	mp4 = append(mp4, ftyp...)
	mp4 = append(mp4, mdat...)
	mp4 = append(mp4, moov...)

	meta, ok := Probe(bytes.NewReader(mp4), int64(len(mp4)))
	if !ok {
		t.Fatalf("expected Probe to succeed")
	}
	if meta.Width != 1080 || meta.Height != 1920 || meta.DurationMs != 5400 {
		t.Fatalf("unexpected mp4 meta: %+v", meta)
	}
}

func buildAVI(microSecPerFrame, totalFrames, width, height uint32) []byte {
	var buf bytes.Buffer
	buf.WriteString("RIFF")
	var sz [4]byte
	binary.LittleEndian.PutUint32(sz[:], 100)
	buf.Write(sz[:])
	buf.WriteString("AVI ")
	buf.WriteString("avih")
	avih := make([]byte, 56)
	binary.LittleEndian.PutUint32(avih[0:4], microSecPerFrame)
	binary.LittleEndian.PutUint32(avih[16:20], totalFrames)
	binary.LittleEndian.PutUint32(avih[32:36], width)
	binary.LittleEndian.PutUint32(avih[36:40], height)
	var avihLen [4]byte
	binary.LittleEndian.PutUint32(avihLen[:], 56)
	buf.Write(avihLen[:])
	buf.Write(avih)
	return buf.Bytes()
}

func TestProbeVideoBytes_AVI(t *testing.T) {
	data := buildAVI(40000, 250, 1280, 720) // 25fps, 10s

	meta, ok := Probe(bytes.NewReader(data), int64(len(data)))
	if !ok || meta.Width != 1280 || meta.Height != 720 || meta.DurationMs != 10000 {
		t.Fatalf("unexpected avi meta: %+v ok=%v", meta, ok)
	}
}

func TestProbeVideoBytes_AVIDurationOverflowAndBounds(t *testing.T) {
	tests := []struct {
		name             string
		microSecPerFrame uint32
		totalFrames      uint32
		wantDurationMs   int64
	}{
		{
			name:             "huge uint32 product is rejected",
			microSecPerFrame: ^uint32(0),
			totalFrames:      ^uint32(0),
			wantDurationMs:   0,
		},
		{
			name:             "exactly max duration is kept",
			microSecPerFrame: 1_000_000,
			totalFrames:      2_592_000,
			wantDurationMs:   maxDurationMs,
		},
		{
			name:             "over max duration is rejected",
			microSecPerFrame: 1_000_000,
			totalFrames:      2_592_001,
			wantDurationMs:   0,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			data := buildAVI(tt.microSecPerFrame, tt.totalFrames, 640, 480)
			desc, ok := Probe(bytes.NewReader(data), int64(len(data)))
			if !ok {
				t.Fatalf("expected Probe to succeed")
			}
			if desc.DurationMs != tt.wantDurationMs {
				t.Fatalf("DurationMs = %d, want %d", desc.DurationMs, tt.wantDurationMs)
			}
		})
	}
}

func TestDescriptorFromVideoRejectsOutOfRangeDuration(t *testing.T) {
	if got := descriptorFromVideo(videoMeta{DurationMs: maxDurationMs + 1}); got.DurationMs != 0 {
		t.Fatalf("over-max duration = %d, want 0", got.DurationMs)
	}
	if got := descriptorFromVideo(videoMeta{DurationMs: -1}); got.DurationMs != 0 {
		t.Fatalf("negative duration = %d, want 0", got.DurationMs)
	}
}
