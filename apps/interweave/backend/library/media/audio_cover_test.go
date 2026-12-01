// cspell:words apic covr ftyp ilst moov segs udta
package media

import (
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"os"
	"path/filepath"
	"testing"
)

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

func TestBuildAudioCoverThumbnail_ID3v23MP3(t *testing.T) {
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

	got, err := buildAudioCoverThumbnail(p)
	if err != nil {
		t.Fatalf("buildAudioCoverThumbnail mp3 failed: %v", err)
	}
	img, err := jpeg.Decode(bytes.NewReader(got))
	if err != nil {
		t.Fatalf("decode jpeg: %v", err)
	}
	if img.Bounds().Dx() != 64 || img.Bounds().Dy() != 64 {
		t.Fatalf("expected 64x64, got %dx%d", img.Bounds().Dx(), img.Bounds().Dy())
	}
}

func TestBuildAudioCoverThumbnail_FLAC(t *testing.T) {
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

	got, err := buildAudioCoverThumbnail(p)
	if err != nil {
		t.Fatalf("buildAudioCoverThumbnail flac failed: %v", err)
	}
	img, err := jpeg.Decode(bytes.NewReader(got))
	if err != nil {
		t.Fatalf("decode jpeg: %v", err)
	}
	if img.Bounds().Dx() != 80 || img.Bounds().Dy() != 40 {
		t.Fatalf("expected 80x40, got %dx%d", img.Bounds().Dx(), img.Bounds().Dy())
	}
}

func TestBuildAudioCoverThumbnail_MP4M4A(t *testing.T) {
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

	got, err := buildAudioCoverThumbnail(p)
	if err != nil {
		t.Fatalf("buildAudioCoverThumbnail m4a failed: %v", err)
	}
	img, err := jpeg.Decode(bytes.NewReader(got))
	if err != nil {
		t.Fatalf("decode jpeg: %v", err)
	}
	if img.Bounds().Dx() != 48 || img.Bounds().Dy() != 48 {
		t.Fatalf("expected 48x48, got %dx%d", img.Bounds().Dx(), img.Bounds().Dy())
	}
}

func TestBuildAudioCoverThumbnail_OpusOgg(t *testing.T) {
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

	got, err := buildAudioCoverThumbnail(p)
	if err != nil {
		t.Fatalf("buildAudioCoverThumbnail opus failed: %v", err)
	}
	img, err := jpeg.Decode(bytes.NewReader(got))
	if err != nil {
		t.Fatalf("decode jpeg: %v", err)
	}
	if img.Bounds().Dx() != 32 || img.Bounds().Dy() != 32 {
		t.Fatalf("expected 32x32, got %dx%d", img.Bounds().Dx(), img.Bounds().Dy())
	}
}

func TestBuildAudioCoverThumbnail_NoCoverReturnsUnsupported(t *testing.T) {
	p := filepath.Join(t.TempDir(), "plain.mp3")
	if err := os.WriteFile(p, []byte{0xff, 0xfb, 0x90, 0x00, 0x00, 0x00}, 0o600); err != nil {
		t.Fatalf("write plain mp3: %v", err)
	}
	if _, err := buildAudioCoverThumbnail(p); err != ErrUnsupportedThumbnail {
		t.Fatalf("expected ErrUnsupportedThumbnail, got %v", err)
	}
}
