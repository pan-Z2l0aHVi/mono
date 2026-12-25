// cspell:ignore ftyp moov mdat stbl stsz tkhd mvhd hdlr mdia minf stsd isom
package formatprobe

import (
	"bytes"
	"encoding/binary"
	"testing"
)

func buildBenchMP4WithLargeMoov(stszBytes int) []byte {
	var buf bytes.Buffer
	// ftyp box (20 bytes)
	ftyp := make([]byte, 20)
	binary.BigEndian.PutUint32(ftyp[0:4], 20)
	copy(ftyp[4:8], "ftyp")
	copy(ftyp[8:12], "isom")
	buf.Write(ftyp)

	// Build mvhd (version 0, 108 bytes total: 8 hdr + 100 payload)
	mvhdPayload := make([]byte, 100)
	binary.BigEndian.PutUint32(mvhdPayload[12:16], 1000)  // timescale
	binary.BigEndian.PutUint32(mvhdPayload[16:20], 65000) // duration 65s
	mvhd := wrapBox("mvhd", mvhdPayload)

	// Build tkhd (version 0, 84 bytes payload)
	tkhdPayload := make([]byte, 84)
	// identity matrix a=1<<16, d=1<<16
	binary.BigEndian.PutUint32(tkhdPayload[40:44], 1<<16)
	binary.BigEndian.PutUint32(tkhdPayload[56:60], 1<<16)
	binary.BigEndian.PutUint32(tkhdPayload[76:80], 1920<<16)
	binary.BigEndian.PutUint32(tkhdPayload[80:84], 1080<<16)
	tkhd := wrapBox("tkhd", tkhdPayload)

	// Build hdlr ("vide")
	hdlrPayload := make([]byte, 24)
	copy(hdlrPayload[8:12], "vide")
	hdlr := wrapBox("hdlr", hdlrPayload)

	// Build large stsz inside stbl inside minf inside mdia
	stsz := wrapBox("stsz", make([]byte, stszBytes))
	stbl := wrapBox("stbl", stsz)
	minf := wrapBox("minf", stbl)
	mdia := wrapBox("mdia", append(hdlr, minf...))

	trak := wrapBox("trak", append(tkhd, mdia...))
	moov := wrapBox("moov", append(mvhd, trak...))
	buf.Write(moov)
	return buf.Bytes()
}

func wrapBox(boxType string, payload []byte) []byte {
	out := make([]byte, 8+len(payload))
	binary.BigEndian.PutUint32(out[0:4], uint32(len(out)))
	copy(out[4:8], boxType)
	copy(out[8:], payload)
	return out
}

func buildBenchMP3WithLargeID3(paddingFrameBytes int) []byte {
	// Non-cover PRIV frame of paddingFrameBytes + small APIC frame at end
	privFrame := make([]byte, 10+paddingFrameBytes)
	copy(privFrame[0:4], "PRIV")
	binary.BigEndian.PutUint32(privFrame[4:8], uint32(paddingFrameBytes))

	// APIC frame: encoding(0) + "image/jpeg\x00" + picType(3) + "\x00" + fakeJPEG(1024)
	imgPayload := make([]byte, 1024)
	imgPayload[0], imgPayload[1] = 0xFF, 0xD8
	apicBody := append([]byte{0}, []byte("image/jpeg\x00")...)
	apicBody = append(apicBody, 3, 0)
	apicBody = append(apicBody, imgPayload...)
	apicFrame := make([]byte, 10+len(apicBody))
	copy(apicFrame[0:4], "APIC")
	binary.BigEndian.PutUint32(apicFrame[4:8], uint32(len(apicBody)))
	copy(apicFrame[10:], apicBody)

	tagBody := append(privFrame, apicFrame...)
	hdr := make([]byte, 10)
	copy(hdr[0:3], "ID3")
	hdr[3] = 3 // ID3v2.3
	ss := encodeSynchsafe32(uint32(len(tagBody)))
	copy(hdr[6:10], ss[:])

	return append(hdr, tagBody...)
}

func BenchmarkFormatprobeLargeMP4AndID3(b *testing.B) {
	mp4Data := buildBenchMP4WithLargeMoov(10 * 1024 * 1024) // 10 MiB moov
	mp3Data := buildBenchMP3WithLargeID3(4 * 1024 * 1024)   // 4 MiB ID3v2
	mp4Reader := bytes.NewReader(mp4Data)
	mp3Reader := bytes.NewReader(mp3Data)

	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		desc, ok := Probe(mp4Reader, int64(len(mp4Data)))
		if !ok || desc.Width != 1920 || desc.Height != 1080 {
			b.Fatalf("unexpected MP4 probe: ok=%v desc=%+v", ok, desc)
		}
		art, ok := ExtractArtwork(mp3Reader, int64(len(mp3Data)))
		if !ok || len(art.Data) != 1024 {
			b.Fatalf("unexpected ID3 artwork: ok=%v len=%d", ok, len(art.Data))
		}
	}
}
