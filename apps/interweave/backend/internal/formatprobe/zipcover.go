package formatprobe

import (
	"archive/zip"
	"bytes"
	"encoding/binary"
	"encoding/xml"
	"io"
	"path"
	"strings"
)

const (
	maxZipCentralDirBytes = 8 << 20
	maxZipEntries         = 4096
	maxZipXMLBytes        = 1 << 20
)

func extractZIPCover(r io.ReaderAt, size int64) ([]byte, bool) {
	if !zipLimitsOK(r, size) {
		return nil, false
	}
	zr, err := zip.NewReader(r, size)
	if err != nil || len(zr.File) == 0 || len(zr.File) > maxZipEntries {
		return nil, false
	}

	for _, name := range []string{
		"docProps/thumbnail.jpeg",
		"docProps/thumbnail.jpg",
		"docProps/thumbnail.png",
		"Thumbnails/thumbnail.png",
		"Thumbnails/thumbnail.jpg",
	} {
		if data, ok := readZipEntry(zr, name); ok {
			return data, true
		}
	}

	if data, ok := epubCover(zr); ok {
		return data, true
	}
	return nil, false
}

func zipLimitsOK(r io.ReaderAt, size int64) bool {
	if size < 22 {
		return false
	}
	tailLen := min(size, int64(65557))
	tail := make([]byte, tailLen)
	n, _ := r.ReadAt(tail, size-tailLen)
	tail = tail[:n]
	idx := bytes.LastIndex(tail, []byte("PK\x05\x06"))
	if idx < 0 || idx+22 > len(tail) {
		return false
	}
	total := uint64(binary.LittleEndian.Uint16(tail[idx+10 : idx+12]))
	cdSize := uint64(binary.LittleEndian.Uint32(tail[idx+12 : idx+16]))
	if total == 0xFFFF || cdSize == 0xFFFFFFFF {
		locIdx := bytes.LastIndex(tail[:idx], []byte("PK\x06\x07"))
		if locIdx < 0 || locIdx+20 > len(tail) {
			return false
		}
		eocd64Off := binary.LittleEndian.Uint64(tail[locIdx+8 : locIdx+16])
		if eocd64Off > uint64(size) || eocd64Off+56 > uint64(size) {
			return false
		}
		var hdr [56]byte
		if _, err := r.ReadAt(hdr[:], int64(eocd64Off)); err != nil {
			return false
		}
		if !bytes.Equal(hdr[:4], []byte("PK\x06\x06")) {
			return false
		}
		total = binary.LittleEndian.Uint64(hdr[32:40])
		cdSize = binary.LittleEndian.Uint64(hdr[40:48])
	}
	return total > 0 && total <= maxZipEntries && cdSize > 0 && cdSize <= maxZipCentralDirBytes
}

func readZipEntry(zr *zip.Reader, name string) ([]byte, bool) {
	clean := path.Clean(strings.TrimPrefix(name, "/"))
	if clean == "." || strings.HasPrefix(clean, "../") {
		return nil, false
	}
	for _, f := range zr.File {
		if path.Clean(f.Name) != clean {
			continue
		}
		if f.FileInfo().IsDir() || f.Flags&0x1 != 0 {
			return nil, false
		}
		if f.UncompressedSize64 == 0 || f.UncompressedSize64 > maxArtworkBytes {
			return nil, false
		}
		rc, err := f.Open()
		if err != nil {
			return nil, false
		}
		defer rc.Close()
		data, err := io.ReadAll(io.LimitReader(rc, maxArtworkBytes+1))
		if err != nil || len(data) == 0 || len(data) > maxArtworkBytes {
			return nil, false
		}
		return data, true
	}
	return nil, false
}

type epubContainer struct {
	Rootfiles []struct {
		FullPath string `xml:"full-path,attr"`
	} `xml:"rootfiles>rootfile"`
}

type epubPackage struct {
	Manifest struct {
		Items []struct {
			ID         string `xml:"id,attr"`
			Href       string `xml:"href,attr"`
			Properties string `xml:"properties,attr"`
		} `xml:"item"`
	} `xml:"manifest"`
	Metadata struct {
		Meta []struct {
			Name    string `xml:"name,attr"`
			Content string `xml:"content,attr"`
		} `xml:"meta"`
	} `xml:"metadata"`
}

func epubCover(zr *zip.Reader) ([]byte, bool) {
	containerXML, ok := readZipEntryLimit(zr, "META-INF/container.xml", maxZipXMLBytes)
	if !ok {
		return nil, false
	}
	var container epubContainer
	if err := xml.Unmarshal(containerXML, &container); err != nil || len(container.Rootfiles) == 0 {
		return nil, false
	}
	opfPath := path.Clean(strings.TrimPrefix(container.Rootfiles[0].FullPath, "/"))
	if opfPath == "." || strings.HasPrefix(opfPath, "../") {
		return nil, false
	}
	opfXML, ok := readZipEntryLimit(zr, opfPath, maxZipXMLBytes)
	if !ok {
		return nil, false
	}
	var pkg epubPackage
	if err := xml.Unmarshal(opfXML, &pkg); err != nil {
		return nil, false
	}

	href := ""
	for _, item := range pkg.Manifest.Items {
		if strings.Contains(item.Properties, "cover-image") {
			href = item.Href
			break
		}
	}
	if href == "" {
		coverID := ""
		for _, meta := range pkg.Metadata.Meta {
			if strings.EqualFold(meta.Name, "cover") {
				coverID = meta.Content
				break
			}
		}
		if coverID != "" {
			for _, item := range pkg.Manifest.Items {
				if item.ID == coverID {
					href = item.Href
					break
				}
			}
		}
	}
	if href == "" {
		return nil, false
	}
	coverPath := path.Clean(path.Join(path.Dir(opfPath), href))
	if coverPath == "." || strings.HasPrefix(coverPath, "../") {
		return nil, false
	}
	return readZipEntry(zr, coverPath)
}

func readZipEntryLimit(zr *zip.Reader, name string, limit int64) ([]byte, bool) {
	for _, f := range zr.File {
		if path.Clean(f.Name) != path.Clean(strings.TrimPrefix(name, "/")) {
			continue
		}
		if f.FileInfo().IsDir() || f.Flags&0x1 != 0 || f.UncompressedSize64 == 0 || f.UncompressedSize64 > uint64(limit) {
			return nil, false
		}
		rc, err := f.Open()
		if err != nil {
			return nil, false
		}
		defer rc.Close()
		data, err := io.ReadAll(io.LimitReader(rc, limit+1))
		if err != nil || len(data) == 0 || int64(len(data)) > limit {
			return nil, false
		}
		return data, true
	}
	return nil, false
}
