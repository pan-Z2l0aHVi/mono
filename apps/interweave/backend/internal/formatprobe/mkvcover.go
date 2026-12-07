package formatprobe

import (
	"bytes"
	"io"
)

const (
	ebmlIDSegment      = 0x18538067
	ebmlIDAttachments  = 0x1941A469
	ebmlIDAttachedFile = 0x61A7
	ebmlIDFileMimeType = 0x4660
	ebmlIDFileData     = 0x465C
	ebmlIDFileName     = 0x466E
	ebmlIDCluster      = 0x1F43B675
)

const (
	maxEBMLScanElements = 4096
	maxEBMLScanBytes    = 32 << 20
)

type ebmlElement struct {
	id        uint64
	size      int64
	headerLen int64
	unknown   bool
}

func extractMKVCover(r io.ReaderAt, size int64) ([]byte, bool) {
	sc := &ebmlScan{r: r, size: size}
	for pos := int64(0); pos+2 <= size; {
		el, ok := sc.headerAt(pos)
		if !ok {
			return nil, false
		}
		if el.id == ebmlIDSegment {
			start := pos + el.headerLen
			end := size
			if !el.unknown {
				end = min(start+el.size, size)
			}
			return sc.scanSegment(start, end, el.unknown)
		}
		if el.unknown || el.size < 0 {
			return nil, false
		}
		pos += el.headerLen + el.size
	}
	return nil, false
}

type ebmlScan struct {
	r       io.ReaderAt
	size    int64
	headers int64
	elems   int
}

func (s *ebmlScan) headerAt(off int64) (ebmlElement, bool) {
	if off < 0 || off+2 > s.size || s.elems >= maxEBMLScanElements || s.headers >= maxEBMLScanBytes {
		return ebmlElement{}, false
	}
	var buf [12]byte
	n, _ := s.r.ReadAt(buf[:], off)
	if n < 2 {
		return ebmlElement{}, false
	}
	b := buf[:n]
	id, idLen := readEBMLVint(b, true)
	if idLen == 0 || idLen >= n {
		return ebmlElement{}, false
	}
	sz, szLen := readEBMLVint(b[idLen:], false)
	if szLen == 0 {
		return ebmlElement{}, false
	}
	s.elems++
	s.headers += int64(idLen + szLen)
	unknown := sz == 0
	return ebmlElement{
		id:        id,
		size:      int64(sz),
		headerLen: int64(idLen + szLen),
		unknown:   unknown,
	}, true
}

func (s *ebmlScan) scanSegment(start, end int64, unknownSize bool) ([]byte, bool) {
	for pos := start; pos+2 <= end; {
		if unknownSize && pos-start > maxEBMLScanBytes {
			return nil, false
		}
		el, ok := s.headerAt(pos)
		if !ok {
			return nil, false
		}
		payloadStart := pos + el.headerLen
		payloadEnd := end
		if !el.unknown {
			payloadEnd = min(payloadStart+el.size, end)
		}
		switch el.id {
		case ebmlIDAttachments:
			if data, ok := s.scanAttachments(payloadStart, payloadEnd); ok {
				return data, true
			}
		case ebmlIDCluster:
			// Cluster is opaque; skip by declared size. Unknown-size clusters cannot be skipped safely.
			if el.unknown {
				return nil, false
			}
		}
		if el.unknown {
			return nil, false
		}
		if payloadEnd <= pos {
			return nil, false
		}
		pos = payloadEnd
	}
	return nil, false
}

func (s *ebmlScan) scanAttachments(start, end int64) ([]byte, bool) {
	for pos := start; pos+2 <= end; {
		el, ok := s.headerAt(pos)
		if !ok {
			return nil, false
		}
		payloadStart := pos + el.headerLen
		payloadEnd := end
		if !el.unknown {
			payloadEnd = min(payloadStart+el.size, end)
		}
		if el.id == ebmlIDAttachedFile {
			if data, ok := s.scanAttachedFile(payloadStart, payloadEnd); ok {
				return data, true
			}
		}
		if el.unknown || payloadEnd <= pos {
			return nil, false
		}
		pos = payloadEnd
	}
	return nil, false
}

func (s *ebmlScan) scanAttachedFile(start, end int64) ([]byte, bool) {
	var mime string
	var data []byte
	for pos := start; pos+2 <= end; {
		el, ok := s.headerAt(pos)
		if !ok {
			return nil, false
		}
		payloadStart := pos + el.headerLen
		payloadEnd := end
		if !el.unknown {
			payloadEnd = min(payloadStart+el.size, end)
		}
		switch el.id {
		case ebmlIDFileMimeType:
			if payloadEnd-payloadStart > 0 && payloadEnd-payloadStart <= 256 {
				buf := make([]byte, payloadEnd-payloadStart)
				if _, err := s.r.ReadAt(buf, payloadStart); err == nil {
					mime = string(bytes.TrimRight(buf, "\x00"))
				}
			}
		case ebmlIDFileData:
			if payloadEnd-payloadStart > 0 && payloadEnd-payloadStart <= maxArtworkBytes {
				buf := make([]byte, payloadEnd-payloadStart)
				if _, err := s.r.ReadAt(buf, payloadStart); err == nil {
					data = buf
				}
			}
		}
		if el.unknown || payloadEnd <= pos {
			return nil, false
		}
		pos = payloadEnd
	}
	if data != nil && (mime == "" || bytes.HasPrefix([]byte(mime), []byte("image/"))) {
		return data, true
	}
	return nil, false
}
