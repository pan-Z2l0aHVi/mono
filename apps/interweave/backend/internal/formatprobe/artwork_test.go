package formatprobe

import (
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"testing"
)

func extractArtworkForTest(t *testing.T, path string) ([]byte, bool) {
	t.Helper()
	f, err := os.Open(path)
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		t.Fatalf("stat: %v", err)
	}
	art, ok := ExtractArtwork(f, info.Size())
	return art.Data, ok
}

func makeCoverPNG(t *testing.T, w, h int, c color.RGBA) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.SetRGBA(x, y, c)
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatalf("encode png: %v", err)
	}
	return buf.Bytes()
}

func makeFLACPicturePayload(picType uint32, mimeType string, imgData []byte) []byte {
	var buf bytes.Buffer
	_ = binary.Write(&buf, binary.BigEndian, picType)
	_ = binary.Write(&buf, binary.BigEndian, uint32(len(mimeType)))
	buf.WriteString(mimeType)
	_ = binary.Write(&buf, binary.BigEndian, uint32(0)) // description
	_ = binary.Write(&buf, binary.BigEndian, uint32(0)) // width
	_ = binary.Write(&buf, binary.BigEndian, uint32(0)) // height
	_ = binary.Write(&buf, binary.BigEndian, uint32(0)) // depth
	_ = binary.Write(&buf, binary.BigEndian, uint32(0)) // colors
	_ = binary.Write(&buf, binary.BigEndian, uint32(len(imgData)))
	buf.Write(imgData)
	return buf.Bytes()
}

func encodeSynchsafe32(v uint32) [4]byte {
	return [4]byte{
		byte((v >> 21) & 0x7f),
		byte((v >> 14) & 0x7f),
		byte((v >> 7) & 0x7f),
		byte(v & 0x7f),
	}
}

func TestExtractArtwork_ID3v23MP3(t *testing.T) {
	cover := makeCoverPNG(t, 64, 64, color.RGBA{R: 220, G: 40, B: 60, A: 255})

	var apic bytes.Buffer
	apic.WriteByte(0) // ISO-8859-1
	apic.WriteString("image/png")
	apic.WriteByte(0)
	apic.WriteByte(3) // front cover
	apic.WriteByte(0) // empty description
	apic.Write(cover)

	var frame bytes.Buffer
	frame.WriteString("APIC")
	_ = binary.Write(&frame, binary.BigEndian, uint32(apic.Len()))
	frame.Write([]byte{0, 0})
	frame.Write(apic.Bytes())

	var mp3 bytes.Buffer
	mp3.WriteString("ID3")
	mp3.Write([]byte{3, 0, 0}) // v2.3.0, flags=0
	sz := encodeSynchsafe32(uint32(frame.Len()))
	mp3.Write(sz[:])
	mp3.Write(frame.Bytes())
	mp3.Write([]byte{0xff, 0xfb, 0x90, 0x00}) // dummy MPEG frame

	p := filepath.Join(t.TempDir(), "track.mp3")
	if err := os.WriteFile(p, mp3.Bytes(), 0o600); err != nil {
		t.Fatalf("write mp3: %v", err)
	}

	got, ok := extractArtworkForTest(t, p)
	if !ok {
		t.Fatalf("expected artwork")
	}
	img, _, err := image.DecodeConfig(bytes.NewReader(got))
	if err != nil {
		t.Fatalf("decode config: %v", err)
	}
	if img.Width != 64 || img.Height != 64 {
		t.Fatalf("expected 64x64, got %dx%d", img.Width, img.Height)
	}
}

func TestExtractArtwork_FLAC(t *testing.T) {
	cover := makeCoverPNG(t, 80, 40, color.RGBA{R: 40, G: 180, B: 100, A: 255})
	picBlock := makeFLACPicturePayload(3, "image/png", cover)

	var flac bytes.Buffer
	flac.WriteString("fLaC")
	// Last metadata block (0x80) | PICTURE (6)
	flac.WriteByte(0x80 | 6)
	flac.Write([]byte{byte(len(picBlock) >> 16), byte(len(picBlock) >> 8), byte(len(picBlock))})
	flac.Write(picBlock)

	p := filepath.Join(t.TempDir(), "track.flac")
	if err := os.WriteFile(p, flac.Bytes(), 0o600); err != nil {
		t.Fatalf("write flac: %v", err)
	}

	got, ok := extractArtworkForTest(t, p)
	if !ok {
		t.Fatalf("expected artwork")
	}
	img, _, err := image.DecodeConfig(bytes.NewReader(got))
	if err != nil {
		t.Fatalf("decode config: %v", err)
	}
	if img.Width != 80 || img.Height != 40 {
		t.Fatalf("expected 80x40, got %dx%d", img.Width, img.Height)
	}
}

func TestExtractArtwork_MP4M4A(t *testing.T) {
	cover := makeCoverPNG(t, 48, 48, color.RGBA{R: 30, G: 90, B: 220, A: 255})

	wrapAtom := func(typ string, payload []byte) []byte {
		var b bytes.Buffer
		_ = binary.Write(&b, binary.BigEndian, uint32(8+len(payload)))
		b.WriteString(typ)
		b.Write(payload)
		return b.Bytes()
	}

	var dataPayload bytes.Buffer
	dataPayload.Write([]byte{0, 0, 0, 14, 0, 0, 0, 0}) // PNG type + locale
	dataPayload.Write(cover)

	covr := wrapAtom("covr", wrapAtom("data", dataPayload.Bytes()))
	ilst := wrapAtom("ilst", covr)
	meta := wrapAtom("meta", append([]byte{0, 0, 0, 0}, ilst...))
	udta := wrapAtom("udta", meta)
	moov := wrapAtom("moov", udta)
	ftyp := wrapAtom("ftyp", []byte("M4A \x00\x00\x00\x00M4A mp42"))

	p := filepath.Join(t.TempDir(), "track.m4a")
	if err := os.WriteFile(p, append(ftyp, moov...), 0o600); err != nil {
		t.Fatalf("write m4a: %v", err)
	}

	got, ok := extractArtworkForTest(t, p)
	if !ok {
		t.Fatalf("expected artwork")
	}
	img, _, err := image.DecodeConfig(bytes.NewReader(got))
	if err != nil {
		t.Fatalf("decode config: %v", err)
	}
	if img.Width != 48 || img.Height != 48 {
		t.Fatalf("expected 48x48, got %dx%d", img.Width, img.Height)
	}
}

func TestExtractArtwork_OpusOgg(t *testing.T) {
	cover := makeCoverPNG(t, 32, 32, color.RGBA{R: 200, G: 160, B: 20, A: 255})
	picBlock := makeFLACPicturePayload(3, "image/png", cover)
	tag := "METADATA_BLOCK_PICTURE=" + base64.StdEncoding.EncodeToString(picBlock)

	var commentPkt bytes.Buffer
	commentPkt.WriteString("OpusTags")
	_ = binary.Write(&commentPkt, binary.LittleEndian, uint32(4))
	commentPkt.WriteString("test")
	_ = binary.Write(&commentPkt, binary.LittleEndian, uint32(1))
	_ = binary.Write(&commentPkt, binary.LittleEndian, uint32(len(tag)))
	commentPkt.WriteString(tag)

	writeOggPage := func(buf *bytes.Buffer, payload []byte) {
		var segs []byte
		rem := len(payload)
		for rem >= 255 {
			segs = append(segs, 255)
			rem -= 255
		}
		segs = append(segs, byte(rem))
		var hdr [27]byte
		copy(hdr[:4], "OggS")
		hdr[26] = byte(len(segs))
		buf.Write(hdr[:])
		buf.Write(segs)
		buf.Write(payload)
	}

	var ogg bytes.Buffer
	writeOggPage(&ogg, []byte("OpusHead\x01\x02\x00\x00\x80\xbb\x00\x00\x00\x00\x00"))
	writeOggPage(&ogg, commentPkt.Bytes())

	p := filepath.Join(t.TempDir(), "track.opus")
	if err := os.WriteFile(p, ogg.Bytes(), 0o600); err != nil {
		t.Fatalf("write opus: %v", err)
	}

	got, ok := extractArtworkForTest(t, p)
	if !ok {
		t.Fatalf("expected artwork")
	}
	img, _, err := image.DecodeConfig(bytes.NewReader(got))
	if err != nil {
		t.Fatalf("decode config: %v", err)
	}
	if img.Width != 32 || img.Height != 32 {
		t.Fatalf("expected 32x32, got %dx%d", img.Width, img.Height)
	}
}

func TestExtractArtwork_NoCoverReturnsUnsupported(t *testing.T) {
	p := filepath.Join(t.TempDir(), "plain.mp3")
	if err := os.WriteFile(p, []byte{0xff, 0xfb, 0x90, 0x00, 0x00, 0x00}, 0o600); err != nil {
		t.Fatalf("write plain mp3: %v", err)
	}
	if _, ok := extractArtworkForTest(t, p); ok {
		t.Fatalf("expected no artwork")
	}
}

func makeID3v23TagWithPNG(cover []byte) []byte {
	var apic bytes.Buffer
	apic.WriteByte(0) // ISO-8859-1
	apic.WriteString("image/png")
	apic.WriteByte(0)
	apic.WriteByte(3) // front cover
	apic.WriteByte(0) // empty description
	apic.Write(cover)

	var frame bytes.Buffer
	frame.WriteString("APIC")
	_ = binary.Write(&frame, binary.BigEndian, uint32(apic.Len()))
	frame.Write([]byte{0, 0})
	frame.Write(apic.Bytes())

	var tag bytes.Buffer
	tag.WriteString("ID3")
	tag.Write([]byte{3, 0, 0}) // v2.3.0, flags=0
	sz := encodeSynchsafe32(uint32(frame.Len()))
	tag.Write(sz[:])
	tag.Write(frame.Bytes())
	return tag.Bytes()
}

func appendRIFFChunk(dst *bytes.Buffer, id string, payload []byte) {
	dst.WriteString(id)
	_ = binary.Write(dst, binary.LittleEndian, uint32(len(payload)))
	dst.Write(payload)
	if len(payload)&1 != 0 {
		dst.WriteByte(0)
	}
}

func buildRIFFWAVE(chunks ...struct {
	id      string
	payload []byte
}) []byte {
	var body bytes.Buffer
	body.WriteString("WAVE")
	for _, chunk := range chunks {
		appendRIFFChunk(&body, chunk.id, chunk.payload)
	}
	var out bytes.Buffer
	out.WriteString("RIFF")
	_ = binary.Write(&out, binary.LittleEndian, uint32(body.Len()))
	out.Write(body.Bytes())
	return out.Bytes()
}

func TestExtractArtwork_WAVTrailingID3WithOddDataPadding(t *testing.T) {
	cover := makeCoverPNG(t, 48, 36, color.RGBA{R: 30, G: 120, B: 220, A: 255})
	id3Tag := makeID3v23TagWithPNG(cover)
	wav := buildRIFFWAVE(
		struct {
			id      string
			payload []byte
		}{"fmt ", make([]byte, 16)},
		// 奇数长度 data 块，验证 RIFF 2 字节偶对齐跳过逻辑。
		struct {
			id      string
			payload []byte
		}{"data", []byte{1, 2, 3, 4, 5}},
		struct {
			id      string
			payload []byte
		}{"id3 ", id3Tag},
	)

	p := filepath.Join(t.TempDir(), "track.wav")
	if err := os.WriteFile(p, wav, 0o600); err != nil {
		t.Fatalf("write wav: %v", err)
	}

	got, ok := extractArtworkForTest(t, p)
	if !ok {
		t.Fatalf("expected artwork from WAV trailing id3 chunk")
	}
	img, _, err := image.DecodeConfig(bytes.NewReader(got))
	if err != nil {
		t.Fatalf("decode config: %v", err)
	}
	if img.Width != 48 || img.Height != 36 {
		t.Fatalf("expected 48x36, got %dx%d", img.Width, img.Height)
	}
}

func TestExtractArtwork_WAVUppercaseID3BeforeData(t *testing.T) {
	cover := makeCoverPNG(t, 24, 24, color.RGBA{R: 180, G: 60, B: 140, A: 255})
	id3Tag := makeID3v23TagWithPNG(cover)
	wav := buildRIFFWAVE(
		struct {
			id      string
			payload []byte
		}{"fmt ", make([]byte, 16)},
		struct {
			id      string
			payload []byte
		}{"ID3 ", id3Tag},
		struct {
			id      string
			payload []byte
		}{"data", make([]byte, 32)},
	)

	art, ok := ExtractArtwork(bytes.NewReader(wav), int64(len(wav)))
	if !ok {
		t.Fatalf("expected artwork from WAV uppercase ID3 chunk")
	}
	img, _, err := image.DecodeConfig(bytes.NewReader(art.Data))
	if err != nil {
		t.Fatalf("decode config: %v", err)
	}
	if img.Width != 24 || img.Height != 24 {
		t.Fatalf("expected 24x24, got %dx%d", img.Width, img.Height)
	}
}

func TestExtractArtwork_WAVPrefixOnlyAndNoCover(t *testing.T) {
	// 无封面 WAV
	plain := buildRIFFWAVE(
		struct {
			id      string
			payload []byte
		}{"fmt ", make([]byte, 16)},
		struct {
			id      string
			payload []byte
		}{"data", make([]byte, 64)},
	)
	if _, ok := ExtractArtwork(bytes.NewReader(plain), int64(len(plain))); ok {
		t.Fatalf("expected no artwork for plain wav")
	}

	// 仅头部前缀（data 块超出可读范围）应安全返回 false，以便远程探测回退 Range。
	cover := makeCoverPNG(t, 16, 16, color.RGBA{R: 10, G: 20, B: 30, A: 255})
	withTail := buildRIFFWAVE(
		struct {
			id      string
			payload []byte
		}{"fmt ", make([]byte, 16)},
		struct {
			id      string
			payload []byte
		}{"data", make([]byte, 256)},
		struct {
			id      string
			payload []byte
		}{"id3 ", makeID3v23TagWithPNG(cover)},
	)
	if _, ok := ExtractArtwork(bytes.NewReader(withTail[:64]), 64); ok {
		t.Fatalf("expected false when data chunk extends past prefix buffer")
	}
}
