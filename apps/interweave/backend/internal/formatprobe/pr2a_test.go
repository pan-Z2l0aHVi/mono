// cspell:ignore ftyp moov mdat stbl stsz tkhd mvhd hdlr mdia minf stsd isom unsync apic isobmff
package formatprobe

import (
	"bytes"
	"encoding/binary"
	"image"
	"image/color"
	"image/png"
	"math"
	"testing"
)

func makeBox(boxType string, payload []byte) []byte {
	buf := make([]byte, 8+len(payload))
	binary.BigEndian.PutUint32(buf[0:4], uint32(len(buf)))
	copy(buf[4:8], boxType)
	copy(buf[8:], payload)
	return buf
}

func make1x1PNG(t *testing.T) []byte {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, 1, 1))
	img.Set(0, 0, color.NRGBA{R: 0x12, G: 0x34, B: 0x56, A: 0xff})
	var out bytes.Buffer
	if err := png.Encode(&out, img); err != nil {
		t.Fatalf("png.Encode: %v", err)
	}
	return out.Bytes()
}

func TestNextISOBMFFBox_SizeOverflowAndBounds(t *testing.T) {
	// 1. size == 0 extends to limit
	raw0 := []byte{0, 0, 0, 0, 'm', 'd', 'a', 't', 1, 2, 3, 4}
	box, ok := nextISOBMFFBox(bytes.NewReader(raw0), 0, int64(len(raw0)))
	if !ok || box.Type != "mdat" || box.PayloadStart != 8 || box.End != 12 {
		t.Fatalf("unexpected size==0 box: ok=%v box=%+v", ok, box)
	}

	// 2. size == 1 with valid 64-bit extended size
	raw1 := make([]byte, 20)
	binary.BigEndian.PutUint32(raw1[0:4], 1)
	copy(raw1[4:8], "free")
	binary.BigEndian.PutUint64(raw1[8:16], 20)
	box, ok = nextISOBMFFBox(bytes.NewReader(raw1), 0, int64(len(raw1)))
	if !ok || box.Type != "free" || box.PayloadStart != 16 || box.End != 20 {
		t.Fatalf("unexpected size==1 box: ok=%v box=%+v", ok, box)
	}

	// 3. size == 1 with uint64 > math.MaxInt64 must be rejected (no overflow)
	rawOverflow := make([]byte, 24)
	binary.BigEndian.PutUint32(rawOverflow[0:4], 1)
	copy(rawOverflow[4:8], "free")
	binary.BigEndian.PutUint64(rawOverflow[8:16], math.MaxUint64)
	if _, ok := nextISOBMFFBox(bytes.NewReader(rawOverflow), 0, int64(len(rawOverflow))); ok {
		t.Fatal("expected size==1 uint64 overflow to be rejected")
	}

	// 4. size < 8 (e.g. 4) must be rejected
	rawSmall := []byte{0, 0, 0, 4, 'f', 'r', 'e', 'e'}
	if _, ok := nextISOBMFFBox(bytes.NewReader(rawSmall), 0, int64(len(rawSmall))); ok {
		t.Fatal("expected size<8 box to be rejected")
	}

	// 5. size exceeding limit must be rejected
	rawTrunc := []byte{0, 0, 0, 32, 'f', 'r', 'e', 'e', 0, 0}
	if _, ok := nextISOBMFFBox(bytes.NewReader(rawTrunc), 0, int64(len(rawTrunc))); ok {
		t.Fatal("expected truncated box exceeding limit to be rejected")
	}
}

func TestValidateISOBMFFTopLevelBoxes(t *testing.T) {
	valid := append(makeBox("ftyp", []byte("isom\x00\x00\x02\x00")), makeBox("mdat", []byte("abcd"))...)
	if !ValidateISOBMFFTopLevelBoxes(bytes.NewReader(valid), int64(len(valid))) {
		t.Fatal("expected valid ISOBMFF top-level boxes to pass")
	}
	if ValidateISOBMFFTopLevelBoxes(bytes.NewReader(valid[:len(valid)-2]), int64(len(valid)-2)) {
		t.Fatal("expected truncated ISOBMFF to fail")
	}
}

func TestSniffImageContentTypeAndSVG(t *testing.T) {
	pngBytes := make1x1PNG(t)
	if ct, ok := SniffImageContentType(pngBytes); !ok || ct != "image/png" {
		t.Fatalf("expected image/png, got ct=%q ok=%v", ct, ok)
	}
	svgWithBOM := append([]byte{0xEF, 0xBB, 0xBF}, []byte("<?xml version=\"1.0\"?><svg viewBox=\"0 0 1 1\"></svg>")...)
	if !NeedsExtendedSVGSniff(svgWithBOM) {
		t.Fatal("expected NeedsExtendedSVGSniff true for BOM+XML SVG")
	}
	if ct, ok := SniffImageContentType(svgWithBOM); !ok || ct != "image/svg+xml" {
		t.Fatalf("expected image/svg+xml, got ct=%q ok=%v", ct, ok)
	}
	htmlPayload := []byte("<!DOCTYPE html><html><body>error</body></html>")
	if !LooksLikeHTMLPayload(htmlPayload) {
		t.Fatal("expected LooksLikeHTMLPayload true for HTML")
	}
	if _, ok := SniffImageContentType(htmlPayload); ok {
		t.Fatal("expected HTML payload to be rejected by SniffImageContentType")
	}
}

func TestDecodeICO_PNGAndDimensionLimit(t *testing.T) {
	pngBytes := make1x1PNG(t)
	ico := make([]byte, 6+16+len(pngBytes))
	binary.LittleEndian.PutUint16(ico[2:4], 1)
	binary.LittleEndian.PutUint16(ico[4:6], 1)
	ico[6] = 1
	ico[7] = 1
	binary.LittleEndian.PutUint16(ico[12:14], 32)
	binary.LittleEndian.PutUint32(ico[14:18], uint32(len(pngBytes)))
	binary.LittleEndian.PutUint32(ico[18:22], 6+16)
	copy(ico[22:], pngBytes)

	img, err := DecodeICO(ico)
	if err != nil {
		t.Fatalf("DecodeICO valid PNG: %v", err)
	}
	if img.Bounds().Dx() != 1 || img.Bounds().Dy() != 1 {
		t.Fatalf("unexpected decoded bounds: %v", img.Bounds())
	}

	if err := checkICODimensions(5000, 5000); err == nil {
		t.Fatal("expected checkICODimensions to reject 5000x5000")
	}
}

func TestExtractID3v2Cover_StreamingSkipsNonCoverAndUnsyncFallback(t *testing.T) {
	cover := make1x1PNG(t)

	var apicPayload bytes.Buffer
	apicPayload.WriteByte(0)
	apicPayload.WriteString("image/png")
	apicPayload.WriteByte(0)
	apicPayload.WriteByte(3)
	apicPayload.WriteByte(0)
	apicPayload.Write(cover)

	makeID3v23Frame := func(id string, payload []byte) []byte {
		buf := make([]byte, 10+len(payload))
		copy(buf[0:4], id)
		binary.BigEndian.PutUint32(buf[4:8], uint32(len(payload)))
		copy(buf[10:], payload)
		return buf
	}
	encodeSynch := func(n uint32) [4]byte {
		return [4]byte{
			byte((n >> 21) & 0x7f),
			byte((n >> 14) & 0x7f),
			byte((n >> 7) & 0x7f),
			byte(n & 0x7f),
		}
	}

	priv := makeID3v23Frame("PRIV", make([]byte, 256<<10))
	apic := makeID3v23Frame("APIC", apicPayload.Bytes())
	body := append(priv, apic...)
	hdr := []byte{'I', 'D', '3', 3, 0, 0}
	ss := encodeSynch(uint32(len(body)))
	hdr = append(hdr, ss[:]...)
	tag := append(hdr, body...)

	got, ok := extractID3v2Cover(bytes.NewReader(tag))
	if !ok || !bytes.Equal(got, cover) {
		t.Fatalf("streaming extractID3v2Cover failed: ok=%v len=%d", ok, len(got))
	}

	unsyncBody := bytes.ReplaceAll(apic, []byte{0xFF}, []byte{0xFF, 0x00})
	unsyncHdr := []byte{'I', 'D', '3', 3, 0, 0x80}
	ss2 := encodeSynch(uint32(len(unsyncBody)))
	unsyncHdr = append(unsyncHdr, ss2[:]...)
	unsyncTag := append(unsyncHdr, unsyncBody...)

	got2, ok2 := extractID3v2Cover(bytes.NewReader(unsyncTag))
	if !ok2 || !bytes.Equal(got2, cover) {
		t.Fatalf("unsync fallback extractID3v2Cover failed: ok=%v len=%d", ok2, len(got2))
	}
}

func TestProbeISOBMFF_StreamingSkipsLargeStbl(t *testing.T) {
	mvhdPayload := make([]byte, 20)
	binary.BigEndian.PutUint32(mvhdPayload[12:16], 1000)
	binary.BigEndian.PutUint32(mvhdPayload[16:20], 5000)
	mvhd := makeBox("mvhd", mvhdPayload)

	tkhdPayload := make([]byte, 84)
	binary.BigEndian.PutUint32(tkhdPayload[76:80], 1920<<16)
	binary.BigEndian.PutUint32(tkhdPayload[80:84], 1080<<16)
	tkhd := makeBox("tkhd", tkhdPayload)

	hdlrPayload := make([]byte, 12)
	copy(hdlrPayload[8:12], "vide")
	hdlr := makeBox("hdlr", hdlrPayload)

	stsz := makeBox("stsz", make([]byte, 512<<10))
	stbl := makeBox("stbl", stsz)
	minf := makeBox("minf", stbl)
	mdia := makeBox("mdia", append(hdlr, minf...))
	trak := makeBox("trak", append(tkhd, mdia...))
	moov := makeBox("moov", append(mvhd, trak...))
	ftyp := makeBox("ftyp", []byte("isom\x00\x00\x02\x00isom"))
	file := append(ftyp, moov...)

	meta, ok := probeISOBMFF(bytes.NewReader(file), int64(len(file)))
	if !ok {
		t.Fatal("probeISOBMFF returned false")
	}
	if meta.Width != 1920 || meta.Height != 1080 || meta.DurationMs != 5000 {
		t.Fatalf("unexpected videoMeta: %+v", meta)
	}
}
