// cspell:ignore ftyp isobmff heic heix mif1 msf1 avis avif
package assets

import (
	"bytes"
	"encoding/binary"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func testImageURL(name string) string {
	return "https://" + "example.test/" + name
}

func writeTempPayload(t *testing.T, cache *RemoteImageCache, data []byte) string {
	t.Helper()
	f, p, err := cache.CreateTempFile()
	if err != nil {
		t.Fatalf("CreateTempFile failed: %v", err)
	}
	if _, err := f.Write(data); err != nil {
		_ = f.Close()
		_ = os.Remove(p)
		t.Fatalf("write temp failed: %v", err)
	}
	if err := f.Close(); err != nil {
		_ = os.Remove(p)
		t.Fatalf("close temp failed: %v", err)
	}
	return p
}

func sampleJPEG(extra int) []byte {
	buf := make([]byte, 0, extra+8)
	buf = append(buf, 0xFF, 0xD8, 0xFF, 0xE0)
	buf = append(buf, bytes.Repeat([]byte{0x42}, extra)...)
	buf = append(buf, 0xFF, 0xD9)
	return buf
}

func samplePNG(extra int) []byte {
	buf := make([]byte, 0, extra+24)
	buf = append(buf, 0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n')
	buf = append(buf, bytes.Repeat([]byte{0x11}, extra)...)
	buf = append(buf, 0x00, 0x00, 0x00, 0x00, 'I', 'E', 'N', 'D', 0xAE, 0x42, 0x60, 0x82)
	return buf
}

func sampleWebP(payloadLen int) []byte {
	total := 12 + payloadLen
	buf := make([]byte, total)
	copy(buf[0:4], "RIFF")
	binary.LittleEndian.PutUint32(buf[4:8], uint32(total-8))
	copy(buf[8:12], "WEBP")
	return buf
}

func sampleISOBMFF(brand string, extraPayload int, zeroLastBox bool) []byte {
	var buf bytes.Buffer
	ftyp := make([]byte, 16)
	binary.BigEndian.PutUint32(ftyp[0:4], 16)
	copy(ftyp[4:8], "ftyp")
	copy(ftyp[8:12], brand)
	buf.Write(ftyp)

	mediaBoxLen := 8 + extraPayload
	mediaBox := make([]byte, mediaBoxLen)
	if !zeroLastBox {
		binary.BigEndian.PutUint32(mediaBox[0:4], uint32(mediaBoxLen))
	}
	copy(mediaBox[4:8], []byte{'m', 'd', 'a', 't'})
	buf.Write(mediaBox)
	return buf.Bytes()
}

func TestRemoteImageCacheCommitOpenAndETagImmutable(t *testing.T) {
	dir := t.TempDir()
	now := time.Date(2026, 12, 24, 10, 0, 0, 0, time.UTC)
	cache, err := NewRemoteImageCache(dir, RemoteImageCacheOptions{
		TouchInterval: 30 * time.Second,
		NowFn:         func() time.Time { return now },
	})
	if err != nil {
		t.Fatalf("NewRemoteImageCacheWithOptions: %v", err)
	}
	defer cache.Close()

	imgURL := testImageURL("a.jpg")
	payload := sampleJPEG(128)
	gen := cache.SourceGen("src-1")
	seq := cache.NextSeq()
	tmp := writeTempPayload(t, cache, payload)
	if err := cache.Commit("src-1", imgURL, tmp, "image/jpeg", int64(len(payload)), gen, seq); err != nil {
		t.Fatalf("Commit: %v", err)
	}

	asset1, ok := cache.Open("src-1", imgURL)
	if !ok {
		t.Fatalf("expected cache hit")
	}
	got, err := io.ReadAll(asset1.File)
	if err != nil {
		t.Fatalf("read asset1: %v", err)
	}
	etag1 := asset1.ETag
	if err := asset1.Close(); err != nil {
		t.Fatalf("close asset1: %v", err)
	}
	if !bytes.Equal(got, payload) {
		t.Fatalf("payload mismatch")
	}

	// 推进时间超过 TouchInterval，触发锁外 Chtimes，但 ETag 必须保持不变。
	now = now.Add(2 * time.Minute)
	asset2, ok := cache.Open("src-1", imgURL)
	if !ok {
		t.Fatalf("expected second cache hit")
	}
	etag2 := asset2.ETag
	_ = asset2.Close()
	if etag1 != etag2 {
		t.Fatalf("ETag changed after touch: %q vs %q", etag1, etag2)
	}
}

func TestRemoteImageCacheLRUEvictionAndPersistence(t *testing.T) {
	dir := t.TempDir()
	now := time.Date(2026, 12, 24, 10, 0, 0, 0, time.UTC)
	cache, err := NewRemoteImageCache(dir, RemoteImageCacheOptions{
		HighWaterBytes: 300,
		LowWaterBytes:  220,
		MaxSingleBytes: 200,
		TouchInterval:  time.Second,
		NowFn:          func() time.Time { return now },
	})
	if err != nil {
		t.Fatalf("NewRemoteImageCacheWithOptions: %v", err)
	}

	commit := func(id string, url string, size int) {
		t.Helper()
		data := sampleJPEG(size - 6)
		tmp := writeTempPayload(t, cache, data)
		if err := cache.Commit(id, url, tmp, "image/jpeg", int64(len(data)), cache.SourceGen(id), cache.NextSeq()); err != nil {
			t.Fatalf("Commit %s: %v", id, err)
		}
		now = now.Add(5 * time.Second)
	}

	u1, u2, u3, u4 := testImageURL("1.jpg"), testImageURL("2.jpg"), testImageURL("3.jpg"), testImageURL("4.jpg")
	commit("s1", u1, 100)
	commit("s2", u2, 100)
	commit("s3", u3, 100)

	// 访问 s1，使其成为最新，s2 变为最旧。
	if a, ok := cache.Open("s1", u1); !ok {
		t.Fatalf("expected s1 hit")
	} else {
		_ = a.Close()
	}
	now = now.Add(5 * time.Second)

	// 写入 s4 后总计 400 > 300，淘汰到 <= 220，应淘汰 s2 和 s3，保留 s1 与 s4。
	commit("s4", u4, 100)

	if _, ok := cache.Open("s2", u2); ok {
		t.Fatalf("expected s2 evicted")
	}
	if _, ok := cache.Open("s3", u3); ok {
		t.Fatalf("expected s3 evicted")
	}
	if a, ok := cache.Open("s1", u1); !ok {
		t.Fatalf("expected s1 retained")
	} else {
		_ = a.Close()
	}
	if a, ok := cache.Open("s4", u4); !ok {
		t.Fatalf("expected s4 retained")
	} else {
		_ = a.Close()
	}
	cache.Close()

	// 重启恢复：应仍能命中 s1 与 s4。
	reopened, err := NewRemoteImageCache(dir, RemoteImageCacheOptions{
		HighWaterBytes: 300,
		LowWaterBytes:  220,
		MaxSingleBytes: 200,
	})
	if err != nil {
		t.Fatalf("reopen cache: %v", err)
	}
	defer reopened.Close()

	if a, ok := reopened.Open("s1", u1); !ok {
		t.Fatalf("expected s1 persisted after restart")
	} else {
		_ = a.Close()
	}
	if a, ok := reopened.Open("s4", u4); !ok {
		t.Fatalf("expected s4 persisted after restart")
	} else {
		_ = a.Close()
	}
}

func TestRemoteImageCacheGenerationAndMonotonicSeqGuards(t *testing.T) {
	dir := t.TempDir()
	cache, err := NewRemoteImageCache(dir)
	if err != nil {
		t.Fatalf("NewRemoteImageCache: %v", err)
	}
	defer cache.Close()

	// 1. 失效代次防幽灵复活
	ghostURL := testImageURL("g.jpg")
	genBefore := cache.SourceGen("src-ghost")
	seq1 := cache.NextSeq()
	cache.InvalidateSource("src-ghost")

	tmp := writeTempPayload(t, cache, sampleJPEG(32))
	err = cache.Commit("src-ghost", ghostURL, tmp, "image/jpeg", 38, genBefore, seq1)
	if !errors.Is(err, errRemoteImageStaleCommit) {
		t.Fatalf("expected errRemoteImageStaleCommit, got %v", err)
	}
	_ = os.Remove(tmp)
	if _, ok := cache.Open("src-ghost", ghostURL); ok {
		t.Fatalf("stale commit must not resurrect entry")
	}

	// 2. 单调序号防慢请求覆盖新 refresh
	seqURL := testImageURL("s.jpg")
	gen := cache.SourceGen("src-seq")
	oldSeq := cache.NextSeq()
	newSeq := cache.NextSeq()

	newPayload := sampleJPEG(64)
	tmpNew := writeTempPayload(t, cache, newPayload)
	if err := cache.Commit("src-seq", seqURL, tmpNew, "image/jpeg", int64(len(newPayload)), gen, newSeq); err != nil {
		t.Fatalf("commit newSeq: %v", err)
	}

	oldPayload := sampleJPEG(16)
	tmpOld := writeTempPayload(t, cache, oldPayload)
	err = cache.Commit("src-seq", seqURL, tmpOld, "image/jpeg", int64(len(oldPayload)), gen, oldSeq)
	if !errors.Is(err, errRemoteImageStaleCommit) {
		t.Fatalf("expected errRemoteImageStaleCommit for older seq, got %v", err)
	}
	_ = os.Remove(tmpOld)

	asset, ok := cache.Open("src-seq", seqURL)
	if !ok {
		t.Fatalf("expected newSeq entry present")
	}
	got, _ := io.ReadAll(asset.File)
	_ = asset.Close()
	if !bytes.Equal(got, newPayload) {
		t.Fatalf("older seq overwrote newer entry")
	}
}

func TestRemoteImageCacheDeferredDeleteWhileOpen(t *testing.T) {
	dir := t.TempDir()
	cache, err := NewRemoteImageCache(dir)
	if err != nil {
		t.Fatalf("NewRemoteImageCache: %v", err)
	}
	defer cache.Close()

	openURL := testImageURL("o.jpg")
	payload := sampleJPEG(48)
	tmp := writeTempPayload(t, cache, payload)
	if err := cache.Commit("src-open", openURL, tmp, "image/jpeg", int64(len(payload)), cache.SourceGen("src-open"), cache.NextSeq()); err != nil {
		t.Fatalf("Commit: %v", err)
	}

	asset, ok := cache.Open("src-open", openURL)
	if !ok {
		t.Fatalf("expected hit")
	}
	imgPath := filepath.Join(dir, asset.Name)

	// 持句柄期间失效：索引摘除，但文件等到 Close() 后再删。
	cache.InvalidateSource("src-open")
	if _, ok := cache.Open("src-open", openURL); ok {
		t.Fatalf("expected miss after invalidate")
	}
	if _, err := os.Stat(imgPath); err != nil {
		t.Fatalf("expected file still present while open handle holds ref, stat err: %v", err)
	}

	if err := asset.Close(); err != nil {
		t.Fatalf("Close: %v", err)
	}
	if _, err := os.Stat(imgPath); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("expected file removed after last ref closed, got err: %v", err)
	}
}

func TestRemoteImageCacheStartupCleansOrphansAndDuplicates(t *testing.T) {
	dir := t.TempDir()
	// 制造残留临时文件与无配对孤儿文件
	_ = os.WriteFile(filepath.Join(dir, ".tmp-deadbeef.part"), []byte("partial"), 0o600)
	_ = os.WriteFile(filepath.Join(dir, "orphan.1234567890abcdef.11111111.img"), []byte("orphan"), 0o600)
	_ = os.WriteFile(filepath.Join(dir, "broken.1234567890abcdef.22222222.meta.json"), []byte("{bad"), 0o600)

	cache, err := NewRemoteImageCache(dir)
	if err != nil {
		t.Fatalf("NewRemoteImageCache: %v", err)
	}
	defer cache.Close()

	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("ReadDir: %v", err)
	}
	if len(entries) != 0 {
		t.Fatalf("expected all temp/orphan files cleaned on startup, got %d entries", len(entries))
	}
}

func TestSniffRemoteImageContentType(t *testing.T) {
	cases := []struct {
		name     string
		headerCT string
		head     []byte
		wantCT   string
		wantOK   bool
	}{
		{"jpeg", "application/octet-stream", sampleJPEG(16), "image/jpeg", true},
		{"png", "", samplePNG(16), "image/png", true},
		{"webp", "", sampleWebP(16), "image/webp", true},
		{"avif", "", sampleISOBMFF("avif", 16, false), "image/avif", true},
		{"heic", "", sampleISOBMFF("heic", 16, false), "image/heic", true},
		{"svg-xml", "text/plain", []byte("<?xml version=\"1.0\"?><svg viewBox=\"0 0 1 1\"></svg>"), "image/svg+xml", true},
		{"tiff-le", "", []byte{'I', 'I', 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00}, "image/tiff", true},
		{"html-disguised", "image/jpeg", []byte("<!DOCTYPE html><html><body>403</body></html>"), "", false},
		{"json-disguised", "image/jpeg", []byte(`{"error":"forbidden"}`), "", false},
		{"plain-text-disguised", "image/svg+xml", []byte("Access Denied"), "", false},
		{"plain-text", "text/plain", []byte("hello world"), "", false},
		{"empty", "image/png", nil, "", false},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			ct, ok := sniffRemoteImageContentType(tc.headerCT, tc.head)
			if ok != tc.wantOK || ct != tc.wantCT {
				t.Fatalf("got (%q, %v), want (%q, %v)", ct, ok, tc.wantCT, tc.wantOK)
			}
		})
	}
}

func TestValidateRemoteImageComplete(t *testing.T) {
	writeTemp := func(data []byte) *os.File {
		t.Helper()
		f, err := os.CreateTemp(t.TempDir(), "val-*")
		if err != nil {
			t.Fatalf("CreateTemp: %v", err)
		}
		if _, err := f.Write(data); err != nil {
			t.Fatalf("Write: %v", err)
		}
		t.Cleanup(func() { _ = f.Close() })
		return f
	}

	completeJPEG := sampleJPEG(32)
	truncJPEG := completeJPEG[:len(completeJPEG)-2]
	completePNG := samplePNG(32)
	truncPNG := completePNG[:len(completePNG)-6]
	completeGIF := append([]byte("GIF89a\x01\x00\x01\x00\x00\x00\x00"), 0x3B)
	truncGIF := completeGIF[:len(completeGIF)-1]
	completeWebP := sampleWebP(20)
	truncWebP := completeWebP[:len(completeWebP)-4]
	completeSVG := []byte("<svg viewBox=\"0 0 1 1\"><rect/></svg>")
	truncSVG := []byte("<svg viewBox=\"0 0 1 1\"><rect/>")
	completeAVIF := sampleISOBMFF("avif", 24, false)
	truncAVIF := completeAVIF[:len(completeAVIF)-4]
	zeroBoxAVIF := sampleISOBMFF("avif", 24, true)

	cases := []struct {
		name string
		ct   string
		data []byte
		want bool
	}{
		{"jpeg-ok", "image/jpeg", completeJPEG, true},
		{"jpeg-trunc", "image/jpeg", truncJPEG, false},
		{"png-ok", "image/png", completePNG, true},
		{"png-trunc", "image/png", truncPNG, false},
		{"gif-ok", "image/gif", completeGIF, true},
		{"gif-trunc", "image/gif", truncGIF, false},
		{"webp-ok", "image/webp", completeWebP, true},
		{"webp-trunc", "image/webp", truncWebP, false},
		{"svg-ok", "image/svg+xml", completeSVG, true},
		{"svg-trunc", "image/svg+xml", truncSVG, false},
		{"avif-ok", "image/avif", completeAVIF, true},
		{"avif-trunc", "image/avif", truncAVIF, false},
		{"avif-zero-box-to-eof", "image/avif", zeroBoxAVIF, false},
		{"unknown-format", "image/bmp", []byte("BM" + strings.Repeat("x", 32)), false},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := writeTemp(tc.data)
			got := validateRemoteImageComplete(tc.ct, tc.data, f, int64(len(tc.data)))
			if got != tc.want {
				t.Fatalf("got %v, want %v", got, tc.want)
			}
		})
	}
}
