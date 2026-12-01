// cspell:words apic bmff covr ftyp ilst moov udta unsync unsynchronisation vorbis
package media

import (
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"image"
	"image/jpeg"
	"io"
	"os"
	"strings"
)

const (
	// maxAudioCoverBytes 限制单张音频内嵌封面的读取上限（20 MiB），防止畸形标签触发内存尖峰。
	maxAudioCoverBytes = 20 << 20
	// maxAudioHeaderScanBytes 限制元数据头扫描上限（32 MiB），足够覆盖大尺寸封面与多段标签。
	maxAudioHeaderScanBytes = 32 << 20
)

// buildAudioCoverThumbnail 从音频文件元数据提取内嵌封面并编码为标准缩略图 JPEG。
// 覆盖主流音频容器：MP3（ID3v2.2/2.3/2.4）、FLAC、MP4/M4A（covr atom）、OGG/Opus（METADATA_BLOCK_PICTURE）。
// 未包含有效封面或格式不支持时返回 ErrUnsupportedThumbnail，供调用方回退 OS 原生或前端占位图标。
func buildAudioCoverThumbnail(originalPath string) ([]byte, error) {
	file, err := os.Open(originalPath)
	if err != nil {
		return nil, err
	}
	defer file.Close()

	rawCover, err := extractEmbeddedAudioCover(file)
	if err != nil || len(rawCover) == 0 {
		return nil, ErrUnsupportedThumbnail
	}
	return buildThumbnailFromBytes(rawCover)
}

func buildThumbnailFromBytes(raw []byte) ([]byte, error) {
	if len(raw) == 0 || len(raw) > maxAudioCoverBytes {
		return nil, ErrUnsupportedThumbnail
	}
	reader := bytes.NewReader(raw)
	config, format, err := image.DecodeConfig(reader)
	if err != nil {
		if errors.Is(err, image.ErrFormat) {
			return nil, ErrUnsupportedThumbnail
		}
		return nil, err
	}
	if config.Width <= 0 || config.Height <= 0 {
		return nil, ErrUnsupportedThumbnail
	}

	orientation := uint16(1)
	if format == "jpeg" {
		if _, err := reader.Seek(0, io.SeekStart); err == nil {
			orientation = jpegOrientationFromReader(reader)
		}
	}
	if _, err := reader.Seek(0, io.SeekStart); err != nil {
		return nil, err
	}
	decoded, _, err := image.Decode(reader)
	if err != nil {
		if errors.Is(err, image.ErrFormat) {
			return nil, ErrUnsupportedThumbnail
		}
		return nil, err
	}

	scaled := fitThumbnail(decoded)
	if scaled == nil {
		return nil, ErrUnsupportedThumbnail
	}
	var out bytes.Buffer
	if err := jpeg.Encode(&out, applyOrientation(scaled, orientation), &jpeg.Options{Quality: thumbnailJPEGQuality}); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

func extractEmbeddedAudioCover(rs io.ReadSeeker) ([]byte, error) {
	var magic [12]byte
	n, err := io.ReadFull(rs, magic[:])
	if err != nil && !errors.Is(err, io.ErrUnexpectedEOF) {
		return nil, ErrUnsupportedThumbnail
	}
	if n < 4 {
		return nil, ErrUnsupportedThumbnail
	}
	if _, err := rs.Seek(0, io.SeekStart); err != nil {
		return nil, err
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
	default:
		return nil, ErrUnsupportedThumbnail
	}
}

// --- ID3v2 (MP3 / AIFF / FLAC-with-ID3) ---

func decodeSynchsafe32(b []byte) uint32 {
	return (uint32(b[0]&0x7f) << 21) |
		(uint32(b[1]&0x7f) << 14) |
		(uint32(b[2]&0x7f) << 7) |
		uint32(b[3]&0x7f)
}

func extractID3v2Cover(r io.Reader) ([]byte, error) {
	var header [10]byte
	if _, err := io.ReadFull(r, header[:]); err != nil {
		return nil, ErrUnsupportedThumbnail
	}
	if !bytes.Equal(header[:3], []byte("ID3")) {
		return nil, ErrUnsupportedThumbnail
	}
	major := header[3]
	if major < 2 || major > 4 {
		return nil, ErrUnsupportedThumbnail
	}
	flags := header[5]
	tagSize := int(decodeSynchsafe32(header[6:10]))
	if tagSize <= 0 || tagSize > maxAudioHeaderScanBytes {
		return nil, ErrUnsupportedThumbnail
	}

	tagData := make([]byte, tagSize)
	if _, err := io.ReadFull(r, tagData); err != nil {
		return nil, ErrUnsupportedThumbnail
	}
	// ID3v2.3 全局 unsynchronisation 标志：先还原整个标签体。
	if major <= 3 && (flags&0x80) != 0 {
		tagData = undoUnsync(tagData)
	}

	pos := 0
	// 跳过可选的 extended header。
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
	for pos < len(tagData) {
		if tagData[pos] == 0 {
			break // padding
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
						return imgData, nil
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
			// v2.4 frame-level data-length indicator (bit 0) & unsync (bit 1)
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
				return imgData, nil
			}
			if fallback == nil {
				fallback = imgData
			}
		}
	}

	if len(fallback) > 0 {
		return fallback, nil
	}
	return nil, ErrUnsupportedThumbnail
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
	// encoding (1) + image format (3) + picture type (1) + description (null-terminated) + data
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
	// encoding (1) + MIME (null-terminated ASCII) + picture type (1) + description (null-terminated) + data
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
	// encoding 1 (UTF-16 with BOM) and 2 (UTF-16BE) terminate with 0x00 0x00 on 2-byte boundary.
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

func extractFLACCover(r io.Reader) ([]byte, error) {
	var sig [4]byte
	if _, err := io.ReadFull(r, sig[:]); err != nil || !bytes.Equal(sig[:], []byte("fLaC")) {
		return nil, ErrUnsupportedThumbnail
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
		if blockLen < 0 || blockLen > maxAudioHeaderScanBytes {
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
					return imgData, nil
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
		return fallback, nil
	}
	return nil, ErrUnsupportedThumbnail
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
	// width (4) + height (4) + depth (4) + colors (4) + dataLen (4) = 20 bytes
	if descLen < 0 || pos+20 > len(block) {
		return 0, nil
	}
	dataLen := int(binary.BigEndian.Uint32(block[pos+16 : pos+20]))
	pos += 20
	if dataLen <= 0 || dataLen > maxAudioCoverBytes || pos+dataLen > len(block) {
		return 0, nil
	}
	return picType, block[pos : pos+dataLen]
}

// --- OGG / Opus (VorbisComment METADATA_BLOCK_PICTURE) ---

func extractOggCover(r io.Reader) ([]byte, error) {
	// 只读取前若干页以拼出第 2 个逻辑包（Vorbis/Opus 注释头），避免扫描整首音频。
	lr := io.LimitReader(r, maxAudioHeaderScanBytes)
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
					return nil, ErrUnsupportedThumbnail
				}
			}
			if n < 255 {
				// 一个完整的 Ogg packet 结束。
				packet := packetBuf.Bytes()
				if packetIndex == 1 {
					if cover := parseOggCommentPacket(packet); len(cover) > 0 {
						return cover, nil
					}
					return fallback, ErrUnsupportedThumbnail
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
		return fallback, nil
	}
	return nil, ErrUnsupportedThumbnail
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

func extractMP4Cover(rs io.ReadSeeker) ([]byte, error) {
	fileSize, err := rs.Seek(0, io.SeekEnd)
	if err != nil || fileSize <= 0 {
		return nil, ErrUnsupportedThumbnail
	}
	if _, err := rs.Seek(0, io.SeekStart); err != nil {
		return nil, err
	}
	cover, ok := findMP4AtomCover(rs, 0, fileSize, []string{"moov", "udta", "meta", "ilst", "covr", "data"})
	if !ok || len(cover) == 0 {
		return nil, ErrUnsupportedThumbnail
	}
	return cover, nil
}

func findMP4AtomCover(rs io.ReadSeeker, start, end int64, path []string) ([]byte, bool) {
	if len(path) == 0 || start >= end {
		return nil, false
	}
	target := path[0]
	pos := start
	for pos+8 <= end {
		if _, err := rs.Seek(pos, io.SeekStart); err != nil {
			return nil, false
		}
		var hdr [8]byte
		if _, err := io.ReadFull(rs, hdr[:]); err != nil {
			return nil, false
		}
		size := int64(binary.BigEndian.Uint32(hdr[0:4]))
		atomType := string(hdr[4:8])
		headerLen := int64(8)
		if size == 1 {
			var ext [8]byte
			if _, err := io.ReadFull(rs, ext[:]); err != nil {
				return nil, false
			}
			size = int64(binary.BigEndian.Uint64(ext[:]))
			headerLen = 16
		} else if size == 0 {
			size = end - pos
		}
		if size < headerLen || pos+size > end {
			break
		}
		payloadStart := pos + headerLen
		payloadEnd := pos + size

		if atomType == target {
			if len(path) == 1 {
				// data atom: 4 bytes type indicator + 4 bytes locale + image bytes
				if payloadEnd-payloadStart <= 8 || payloadEnd-payloadStart-8 > maxAudioCoverBytes {
					return nil, false
				}
				if _, err := rs.Seek(payloadStart+8, io.SeekStart); err != nil {
					return nil, false
				}
				data := make([]byte, payloadEnd-payloadStart-8)
				if _, err := io.ReadFull(rs, data); err != nil {
					return nil, false
				}
				return data, true
			}
			nextStart := payloadStart
			// `meta` is a FullBox (4-byte version + flags before child atoms).
			if atomType == "meta" {
				nextStart += 4
			}
			if found, ok := findMP4AtomCover(rs, nextStart, payloadEnd, path[1:]); ok {
				return found, true
			}
		}
		pos += size
	}
	return nil, false
}
