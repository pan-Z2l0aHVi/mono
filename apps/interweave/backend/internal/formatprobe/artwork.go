// cspell:words apic covr ftyp ilst moov udta unsync vorbis
package formatprobe

import (
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"io"
	"strings"
)

const (
	maxArtworkBytes     = 20 << 20
	maxArtworkScanBytes = 32 << 20
	maxWAVArtworkChunks = 64
)

// ExtractArtwork 从容器中提取内嵌封面原始字节。
// size 是 r 可提供的范围；需要尾部结构的 ZIP 与 MP4 只有在 r 覆盖完整对象时才能命中。
func ExtractArtwork(r io.ReaderAt, size int64) (Artwork, bool) {
	if r == nil || size <= 0 {
		return Artwork{}, false
	}
	sr := io.NewSectionReader(r, 0, size)
	var magic [12]byte
	n, _ := r.ReadAt(magic[:], 0)
	if n < 4 {
		return Artwork{}, false
	}
	switch {
	case bytes.HasPrefix(magic[:n], []byte("PK\x03\x04")):
		data, ok := extractZIPCover(r, size)
		if ok {
			return Artwork{Data: data}, true
		}
		return Artwork{}, false
	case bytes.Equal(magic[:4], []byte{0x1A, 0x45, 0xDF, 0xA3}):
		data, ok := extractMKVCover(r, size)
		if ok {
			return Artwork{Data: data}, true
		}
		return Artwork{}, false
	}
	data, ok := extractEmbeddedAudioCover(sr)
	if !ok {
		return Artwork{}, false
	}
	return Artwork{Data: data}, true
}

func extractEmbeddedAudioCover(rs io.ReadSeeker) ([]byte, bool) {
	var magic [12]byte
	n, err := io.ReadFull(rs, magic[:])
	if err != nil && err != io.ErrUnexpectedEOF {
		return nil, false
	}
	if n < 4 {
		return nil, false
	}
	if _, err := rs.Seek(0, io.SeekStart); err != nil {
		return nil, false
	}

	switch {
	case bytes.HasPrefix(magic[:n], []byte("ID3")):
		return extractID3v2Cover(rs)
	case bytes.HasPrefix(magic[:n], []byte("fLaC")):
		return extractFLACCover(rs)
	case bytes.HasPrefix(magic[:n], []byte("OggS")):
		return extractOggCover(rs)
	case n >= 8 && bytes.Equal(magic[4:8], []byte("ftyp")):
		return extractMP4Cover(rs)
	case n >= 12 && bytes.Equal(magic[0:4], []byte("RIFF")) && bytes.Equal(magic[8:12], []byte("WAVE")):
		return extractWAVCover(rs)
	default:
		return nil, false
	}
}

// --- ID3v2 (MP3 / AIFF / FLAC-with-ID3) ---

func skipBytes(r io.Reader, n int64) error {
	if n <= 0 {
		return nil
	}
	if rs, ok := r.(io.Seeker); ok {
		if _, err := rs.Seek(n, io.SeekCurrent); err == nil {
			return nil
		}
	}
	_, err := io.CopyN(io.Discard, r, n)
	return err
}

func extractID3v2Cover(r io.Reader) ([]byte, bool) {
	var header [10]byte
	if _, err := io.ReadFull(r, header[:]); err != nil {
		return nil, false
	}
	if !bytes.Equal(header[:3], []byte("ID3")) {
		return nil, false
	}
	major := header[3]
	if major < 2 || major > 4 {
		return nil, false
	}
	flags := header[5]
	tagSize := int(decodeSynchsafe32(header[6:10]))
	if tagSize <= 0 || tagSize > maxArtworkScanBytes {
		return nil, false
	}

	// 标签级 unsync（ID3v2.2 / v2.3 flags&0x80）会改变全标签帧边界，回退整块读取还原。
	if major <= 3 && (flags&0x80) != 0 {
		tagData := make([]byte, tagSize)
		if _, err := io.ReadFull(r, tagData); err != nil {
			return nil, false
		}
		tagData = undoUnsync(tagData)
		return extractID3v2CoverFromSlice(tagData, major, flags)
	}

	return extractID3v2CoverStream(r, major, flags, int64(tagSize))
}

func extractID3v2CoverStream(r io.Reader, major, flags byte, tagSize int64) ([]byte, bool) {
	remaining := tagSize
	if (flags & 0x40) != 0 {
		if remaining < 4 {
			return nil, false
		}
		var extHdr [4]byte
		if _, err := io.ReadFull(r, extHdr[:]); err != nil {
			return nil, false
		}
		remaining -= 4
		var skipExt int64
		if major == 3 {
			skipExt = int64(binary.BigEndian.Uint32(extHdr[:]))
		} else if major == 4 {
			extSize := int64(decodeSynchsafe32(extHdr[:]))
			if extSize >= 4 {
				skipExt = extSize - 4
			}
		}
		if skipExt < 0 || skipExt > remaining {
			return nil, false
		}
		if err := skipBytes(r, skipExt); err != nil {
			return nil, false
		}
		remaining -= skipExt
	}

	var fallback []byte
	for steps := 0; remaining > 0 && steps < maxContainerSteps; steps++ {
		if major == 2 {
			if remaining < 6 {
				break
			}
			var fHdr [6]byte
			if _, err := io.ReadFull(r, fHdr[:]); err != nil {
				break
			}
			remaining -= 6
			if fHdr[0] == 0 {
				break
			}
			frameID := string(fHdr[0:3])
			frameSize := int64((int(fHdr[3]) << 16) | (int(fHdr[4]) << 8) | int(fHdr[5]))
			if frameSize <= 0 || frameSize > remaining {
				break
			}
			remaining -= frameSize
			if frameID != "PIC" || frameSize > maxArtworkBytes {
				if err := skipBytes(r, frameSize); err != nil {
					break
				}
				continue
			}
			frame := make([]byte, frameSize)
			if _, err := io.ReadFull(r, frame); err != nil {
				break
			}
			picType, imgData := parseID3v22PIC(frame)
			if len(imgData) > 0 {
				if picType == 3 {
					return imgData, true
				}
				if fallback == nil {
					fallback = imgData
				}
			}
			continue
		}

		if remaining < 10 {
			break
		}
		var fHdr [10]byte
		if _, err := io.ReadFull(r, fHdr[:]); err != nil {
			break
		}
		remaining -= 10
		if fHdr[0] == 0 {
			break
		}
		frameID := string(fHdr[0:4])
		var frameSize int64
		if major == 4 {
			frameSize = int64(decodeSynchsafe32(fHdr[4:8]))
		} else {
			frameSize = int64(binary.BigEndian.Uint32(fHdr[4:8]))
		}
		frameFlags := binary.BigEndian.Uint16(fHdr[8:10])
		if frameSize <= 0 || frameSize > remaining {
			break
		}
		remaining -= frameSize
		if frameID != "APIC" || frameSize > maxArtworkBytes {
			if err := skipBytes(r, frameSize); err != nil {
				break
			}
			continue
		}
		frame := make([]byte, frameSize)
		if _, err := io.ReadFull(r, frame); err != nil {
			break
		}
		if major == 4 {
			if (frameFlags & 0x0002) != 0 {
				frame = undoUnsync(frame)
			}
			if (frameFlags & 0x0001) != 0 {
				if len(frame) <= 4 {
					continue
				}
				frame = frame[4:]
			}
		}
		picType, imgData := parseID3APIC(frame)
		if len(imgData) > 0 {
			if picType == 3 {
				return imgData, true
			}
			if fallback == nil {
				fallback = imgData
			}
		}
	}

	if len(fallback) > 0 {
		return fallback, true
	}
	return nil, false
}

func extractID3v2CoverFromSlice(tagData []byte, major, flags byte) ([]byte, bool) {
	pos := 0
	if (flags & 0x40) != 0 {
		if major == 3 && len(tagData) >= 4 {
			extSize := int(binary.BigEndian.Uint32(tagData[:4]))
			if extSize >= 0 && 4+extSize <= len(tagData) {
				pos = 4 + extSize
			}
		} else if major == 4 && len(tagData) >= 4 {
			extSize := int(decodeSynchsafe32(tagData[:4]))
			if extSize >= 4 && extSize <= len(tagData) {
				pos = extSize
			}
		}
	}

	var fallback []byte
	for steps := 0; pos < len(tagData) && steps < maxContainerSteps; steps++ {
		if tagData[pos] == 0 {
			break
		}
		if major == 2 {
			if pos+6 > len(tagData) {
				break
			}
			frameID := string(tagData[pos : pos+3])
			frameSize := (int(tagData[pos+3]) << 16) | (int(tagData[pos+4]) << 8) | int(tagData[pos+5])
			pos += 6
			if frameSize <= 0 || pos+frameSize > len(tagData) {
				break
			}
			frame := tagData[pos : pos+frameSize]
			pos += frameSize
			if frameID == "PIC" {
				picType, imgData := parseID3v22PIC(frame)
				if len(imgData) > 0 {
					if picType == 3 {
						return imgData, true
					}
					if fallback == nil {
						fallback = imgData
					}
				}
			}
			continue
		}

		if pos+10 > len(tagData) {
			break
		}
		frameID := string(tagData[pos : pos+4])
		var frameSize int
		if major == 4 {
			frameSize = int(decodeSynchsafe32(tagData[pos+4 : pos+8]))
		} else {
			frameSize = int(binary.BigEndian.Uint32(tagData[pos+4 : pos+8]))
		}
		frameFlags := binary.BigEndian.Uint16(tagData[pos+8 : pos+10])
		pos += 10
		if frameSize <= 0 || pos+frameSize > len(tagData) {
			break
		}
		frame := tagData[pos : pos+frameSize]
		pos += frameSize

		if frameID != "APIC" {
			continue
		}
		if major == 4 {
			if (frameFlags & 0x0002) != 0 {
				frame = undoUnsync(frame)
			}
			if (frameFlags & 0x0001) != 0 {
				if len(frame) <= 4 {
					continue
				}
				frame = frame[4:]
			}
		}
		picType, imgData := parseID3APIC(frame)
		if len(imgData) > 0 {
			if picType == 3 {
				return imgData, true
			}
			if fallback == nil {
				fallback = imgData
			}
		}
	}

	if len(fallback) > 0 {
		return fallback, true
	}
	return nil, false
}

func undoUnsync(data []byte) []byte {
	out := make([]byte, 0, len(data))
	for i := 0; i < len(data); i++ {
		out = append(out, data[i])
		if data[i] == 0xff && i+1 < len(data) && data[i+1] == 0x00 {
			i++
		}
	}
	return out
}

func parseID3v22PIC(frame []byte) (byte, []byte) {
	if len(frame) < 6 {
		return 0, nil
	}
	encoding := frame[0]
	picType := frame[4]
	rest := skipID3String(frame[5:], encoding)
	if len(rest) == 0 {
		return 0, nil
	}
	return picType, rest
}

func parseID3APIC(frame []byte) (byte, []byte) {
	if len(frame) < 4 {
		return 0, nil
	}
	encoding := frame[0]
	mimeEnd := bytes.IndexByte(frame[1:], 0)
	if mimeEnd < 0 {
		return 0, nil
	}
	afterMime := 1 + mimeEnd + 1
	if afterMime >= len(frame) {
		return 0, nil
	}
	picType := frame[afterMime]
	rest := skipID3String(frame[afterMime+1:], encoding)
	if len(rest) == 0 {
		return 0, nil
	}
	return picType, rest
}

func skipID3String(b []byte, encoding byte) []byte {
	if encoding == 1 || encoding == 2 {
		for i := 0; i+1 < len(b); i += 2 {
			if b[i] == 0 && b[i+1] == 0 {
				return b[i+2:]
			}
		}
		return nil
	}
	idx := bytes.IndexByte(b, 0)
	if idx < 0 {
		return nil
	}
	return b[idx+1:]
}

// --- FLAC (METADATA_BLOCK_PICTURE) ---

func extractFLACCover(r io.Reader) ([]byte, bool) {
	var sig [4]byte
	if _, err := io.ReadFull(r, sig[:]); err != nil || !bytes.Equal(sig[:], []byte("fLaC")) {
		return nil, false
	}

	var fallback []byte
	for {
		var hdr [4]byte
		if _, err := io.ReadFull(r, hdr[:]); err != nil {
			break
		}
		isLast := (hdr[0] & 0x80) != 0
		blockType := hdr[0] & 0x7f
		blockLen := (int(hdr[1]) << 16) | (int(hdr[2]) << 8) | int(hdr[3])
		if blockLen < 0 || blockLen > maxArtworkScanBytes {
			break
		}

		if blockType == 6 && blockLen > 0 {
			block := make([]byte, blockLen)
			if _, err := io.ReadFull(r, block); err != nil {
				break
			}
			picType, imgData := parseFLACPictureBlock(block)
			if len(imgData) > 0 {
				if picType == 3 {
					return imgData, true
				}
				if fallback == nil {
					fallback = imgData
				}
			}
		} else if blockLen > 0 {
			if _, err := io.CopyN(io.Discard, r, int64(blockLen)); err != nil {
				break
			}
		}

		if isLast {
			break
		}
	}

	if len(fallback) > 0 {
		return fallback, true
	}
	return nil, false
}

func parseFLACPictureBlock(block []byte) (uint32, []byte) {
	if len(block) < 32 {
		return 0, nil
	}
	picType := binary.BigEndian.Uint32(block[0:4])
	mimeLen := int(binary.BigEndian.Uint32(block[4:8]))
	pos := 8 + mimeLen
	if mimeLen < 0 || pos+4 > len(block) {
		return 0, nil
	}
	descLen := int(binary.BigEndian.Uint32(block[pos : pos+4]))
	pos += 4 + descLen
	if descLen < 0 || pos+20 > len(block) {
		return 0, nil
	}
	dataLen := int(binary.BigEndian.Uint32(block[pos+16 : pos+20]))
	pos += 20
	if dataLen <= 0 || dataLen > maxArtworkBytes || pos+dataLen > len(block) {
		return 0, nil
	}
	return picType, block[pos : pos+dataLen]
}

// --- OGG / Opus (VorbisComment METADATA_BLOCK_PICTURE) ---

func extractOggCover(r io.Reader) ([]byte, bool) {
	lr := io.LimitReader(r, maxArtworkScanBytes)
	var packetBuf bytes.Buffer
	packetIndex := 0
	var fallback []byte

	for packetIndex < 3 {
		var pageHdr [27]byte
		if _, err := io.ReadFull(lr, pageHdr[:]); err != nil {
			break
		}
		if !bytes.Equal(pageHdr[:4], []byte("OggS")) {
			break
		}
		segCount := int(pageHdr[26])
		segTable := make([]byte, segCount)
		if _, err := io.ReadFull(lr, segTable); err != nil {
			break
		}
		for _, segLen := range segTable {
			n := int(segLen)
			if n > 0 {
				if _, err := io.CopyN(&packetBuf, lr, int64(n)); err != nil {
					return nil, false
				}
			}
			if n < 255 {
				packet := packetBuf.Bytes()
				if packetIndex == 1 {
					if cover := parseOggCommentPacket(packet); len(cover) > 0 {
						return cover, true
					}
					return fallback, len(fallback) > 0
				}
				packetBuf.Reset()
				packetIndex++
				if packetIndex >= 3 {
					break
				}
			}
		}
	}
	if len(fallback) > 0 {
		return fallback, true
	}
	return nil, false
}

func parseOggCommentPacket(packet []byte) []byte {
	var pos int
	switch {
	case bytes.HasPrefix(packet, []byte("\x03vorbis")):
		pos = 7
	case bytes.HasPrefix(packet, []byte("OpusTags")):
		pos = 8
	default:
		return nil
	}
	if pos+4 > len(packet) {
		return nil
	}
	vendorLen := int(binary.LittleEndian.Uint32(packet[pos : pos+4]))
	pos += 4 + vendorLen
	if vendorLen < 0 || pos+4 > len(packet) {
		return nil
	}
	commentCount := int(binary.LittleEndian.Uint32(packet[pos : pos+4]))
	pos += 4

	var fallback []byte
	for i := 0; i < commentCount && pos+4 <= len(packet); i++ {
		cLen := int(binary.LittleEndian.Uint32(packet[pos : pos+4]))
		pos += 4
		if cLen < 0 || pos+cLen > len(packet) {
			break
		}
		entry := string(packet[pos : pos+cLen])
		pos += cLen
		eq := strings.IndexByte(entry, '=')
		if eq <= 0 {
			continue
		}
		if !strings.EqualFold(entry[:eq], "METADATA_BLOCK_PICTURE") {
			continue
		}
		decoded, err := base64.StdEncoding.DecodeString(strings.TrimSpace(entry[eq+1:]))
		if err != nil {
			continue
		}
		picType, imgData := parseFLACPictureBlock(decoded)
		if len(imgData) > 0 {
			if picType == 3 {
				return imgData
			}
			if fallback == nil {
				fallback = imgData
			}
		}
	}
	return fallback
}

// --- MP4 / M4A (ISO BMFF moov/udta/meta/ilst/covr/data) ---

func extractMP4Cover(rs io.ReadSeeker) ([]byte, bool) {
	fileSize, err := rs.Seek(0, io.SeekEnd)
	if err != nil || fileSize <= 0 {
		return nil, false
	}
	if _, err := rs.Seek(0, io.SeekStart); err != nil {
		return nil, false
	}
	steps := 0
	cover, ok := findMP4AtomCover(rs, 0, fileSize, []string{"moov", "udta", "meta", "ilst", "covr", "data"}, &steps)
	if !ok || len(cover) == 0 {
		return nil, false
	}
	return cover, true
}

func findMP4AtomCover(rs io.ReadSeeker, start, end int64, path []string, steps *int) ([]byte, bool) {
	if len(path) == 0 || start >= end {
		return nil, false
	}
	target := path[0]
	pos := start
	for pos+8 <= end && *steps < maxContainerSteps {
		box, ok := nextISOBMFFBox(rs, pos, end)
		if !ok {
			break
		}
		*steps++
		if box.Type == target {
			if len(path) == 1 {
				dataLen := box.End - box.PayloadStart - 8
				if dataLen <= 0 || dataLen > maxArtworkBytes {
					return nil, false
				}
				if _, err := rs.Seek(box.PayloadStart+8, io.SeekStart); err != nil {
					return nil, false
				}
				data := make([]byte, dataLen)
				if _, err := io.ReadFull(rs, data); err != nil {
					return nil, false
				}
				return data, true
			}
			nextStart := box.PayloadStart
			if box.Type == "meta" {
				nextStart += 4
			}
			if found, ok := findMP4AtomCover(rs, nextStart, box.End, path[1:], steps); ok {
				return found, true
			}
		}
		pos = box.End
	}
	return nil, false
}

// --- WAV (RIFF id3 / ID3 chunk) ---

func extractWAVCover(rs io.ReadSeeker) ([]byte, bool) {
	fileSize, err := rs.Seek(0, io.SeekEnd)
	if err != nil || fileSize < 12 {
		return nil, false
	}
	if _, err := rs.Seek(0, io.SeekStart); err != nil {
		return nil, false
	}
	var riff [12]byte
	if _, err := io.ReadFull(rs, riff[:]); err != nil {
		return nil, false
	}
	if !bytes.Equal(riff[0:4], []byte("RIFF")) || !bytes.Equal(riff[8:12], []byte("WAVE")) {
		return nil, false
	}

	pos := int64(12)
	for chunks := 0; chunks < maxWAVArtworkChunks && pos+8 <= fileSize; chunks++ {
		if _, err := rs.Seek(pos, io.SeekStart); err != nil {
			return nil, false
		}
		var hdr [8]byte
		if _, err := io.ReadFull(rs, hdr[:]); err != nil {
			return nil, false
		}
		chunkSize := int64(binary.LittleEndian.Uint32(hdr[4:8]))
		payload := pos + 8
		if chunkSize < 0 || chunkSize > fileSize-payload {
			break
		}
		if bytes.EqualFold(hdr[0:4], []byte("id3 ")) && chunkSize > 0 {
			if data, ok := extractID3v2Cover(io.LimitReader(rs, chunkSize)); ok {
				return data, true
			}
		}
		pos = payload + chunkSize
		if chunkSize&1 != 0 {
			pos++
		}
	}
	return nil, false
}
