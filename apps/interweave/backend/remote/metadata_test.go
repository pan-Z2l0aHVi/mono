// cspell:ignore ftyp moov mdat isom mvhd tkhd hdlr mdia trak
package remote_test

import (
	"bufio"
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

func TestFetcher_FetchURL_SuccessHTML(t *testing.T) {
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = w.Write([]byte(`
			<!DOCTYPE html>
			<html>
			<head>
				<title>Example Page Title</title>
				<meta property="og:site_name" content="ExampleSite">
				<meta name="description" content="A great test description">
				<link rel="icon" href="/favicon.ico">
			</head>
			<body><h1>Hello</h1></body>
			</html>
		`))
	}))
	defer ts.Close()

	fetcher := remote.NewFetcher()
	meta, reachability, err := fetcher.FetchURL(context.Background(), ts.URL)
	if err != nil {
		t.Fatalf("FetchURL error = %v", err)
	}
	if reachability != remote.ReachabilityAvailable {
		t.Fatalf("expected ReachabilityAvailable, got %v", reachability)
	}
	if meta.Title != "Example Page Title" {
		t.Errorf("expected Title = 'Example Page Title', got %q", meta.Title)
	}
	if meta.SiteName != "ExampleSite" {
		t.Errorf("expected SiteName = 'ExampleSite', got %q", meta.SiteName)
	}
	if meta.Description != "A great test description" {
		t.Errorf("expected Description = 'A great test description', got %q", meta.Description)
	}
	if meta.FaviconURL != ts.URL+"/favicon.ico" {
		t.Errorf("expected FaviconURL = %q, got %q", ts.URL+"/favicon.ico", meta.FaviconURL)
	}
}

func TestFetcher_FetchURL_NonHTML(t *testing.T) {
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"hello": "world"}`))
	}))
	defer ts.Close()

	fetcher := remote.NewFetcher()
	meta, reachability, err := fetcher.FetchURL(context.Background(), ts.URL)
	if err != nil {
		t.Fatalf("FetchURL error = %v", err)
	}
	if reachability != remote.ReachabilityAvailable {
		t.Fatalf("expected available = true for JSON response")
	}
	if meta.Title != "" {
		t.Errorf("expected empty title for JSON, got %q", meta.Title)
	}
}

func TestFetcher_FetchURL_TimeoutIsUnknown(t *testing.T) {
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		<-r.Context().Done()
	}))
	defer ts.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()

	fetcher := remote.NewFetcher()
	_, reachability, err := fetcher.FetchURL(ctx, ts.URL)
	if reachability != remote.ReachabilityUnknown {
		t.Errorf("expected ReachabilityUnknown on timeout/cancellation, got %v", reachability)
	}
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Errorf("expected deadline exceeded, got %v", err)
	}
}

// 服务端明确拒绝与本次无法判定必须可区分：前者可以落库为失效，
// 后者不能，否则断网会把整片 URL 资源误标为失效。
func TestFetcher_FetchURL_ServerRejectionIsUnavailable(t *testing.T) {
	for _, status := range []int{http.StatusNotFound, http.StatusInternalServerError} {
		t.Run(http.StatusText(status), func(t *testing.T) {
			ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(status)
			}))
			defer ts.Close()

			_, reachability, err := remote.NewFetcher().FetchURL(context.Background(), ts.URL)
			if err != nil {
				t.Fatalf("FetchURL error = %v", err)
			}
			if reachability != remote.ReachabilityUnavailable {
				t.Fatalf("expected ReachabilityUnavailable for %d, got %v", status, reachability)
			}
		})
	}
}

func TestFetcher_FetchURL_ClosedServerIsUnknown(t *testing.T) {
	ts := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {}))
	target := ts.URL
	ts.Close()

	_, reachability, err := remote.NewFetcher().FetchURL(context.Background(), target)
	if err == nil {
		t.Errorf("expected transport error after server close")
	}
	if reachability != remote.ReachabilityUnknown {
		t.Fatalf("expected ReachabilityUnknown after server close, got %v", reachability)
	}
}

func TestFetcher_FetchURL_RecordsContentTypeForDirectImage(t *testing.T) {
	var gotType string
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotType = r.Header.Get("Accept")
		w.Header().Set("Content-Type", "Image/PNG; charset=binary")
		_, _ = w.Write([]byte("fake png bytes"))
	}))
	defer ts.Close()

	fetcher := remote.NewFetcher()
	meta, reachability, err := fetcher.FetchURL(context.Background(), ts.URL)
	if err != nil {
		t.Fatalf("FetchURL failed: %v", err)
	}
	if reachability != remote.ReachabilityAvailable {
		t.Fatalf("expected available, got %v", reachability)
	}
	// media type 去参数并小写：展示层拿它把直链图片归为 image。
	if meta.ContentType != "image/png" {
		t.Fatalf("expected content_type image/png, got %q (accept header %q)", meta.ContentType, gotType)
	}
}

func TestFetcher_WithProxyInjectsTransport(t *testing.T) {
	seenHost := ""
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seenHost = r.Host
		w.Header().Set("Content-Type", "text/plain")
	}))
	defer ts.Close()

	// 伪造一个「系统代理」：把请求改写到测试服务器上（仅改 Host，直连 URL 的请求头保留）。
	proxy := func(req *http.Request) (*url.URL, error) {
		return &url.URL{Scheme: "http", Host: strings.TrimPrefix(ts.URL, "http://")}, nil
	}
	fetcher := remote.NewFetcher(remote.WithProxy(proxy))
	_, _, err := fetcher.FetchURL(context.Background(), "http://original.example.com/page")
	if err != nil {
		t.Fatalf("FetchURL via proxy failed: %v", err)
	}
	if seenHost != "original.example.com" {
		t.Fatalf("proxy was not used (host seen: %q)", seenHost)
	}
}

func TestFetcher_FallsBackToDirectWhenProxyUnreachable(t *testing.T) {
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html")
		_, _ = w.Write([]byte("<html><head><title>Direct</title></head></html>"))
	}))
	defer ts.Close()

	addr := closedTCPAddr(t)
	proxy := func(*http.Request) (*url.URL, error) {
		return &url.URL{Scheme: "http", Host: addr}, nil
	}
	fetcher := remote.NewFetcher(remote.WithProxy(proxy))

	meta, reachability, err := fetcher.FetchURL(context.Background(), ts.URL)
	if err != nil {
		t.Fatalf("FetchURL with unreachable proxy failed: %v", err)
	}
	if reachability != remote.ReachabilityAvailable {
		t.Fatalf("expected available through direct fallback, got %v", reachability)
	}
	if meta == nil || meta.Title != "Direct" {
		t.Fatalf("expected direct response metadata, got %+v", meta)
	}
}

// closedTCPAddr 返回一个刚被释放、当前无人监听的本地地址，用来模拟代理进程退出后的残留配置。
func closedTCPAddr(t *testing.T) string {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	addr := listener.Addr().String()
	if err := listener.Close(); err != nil {
		t.Fatalf("close listener: %v", err)
	}
	return addr
}

func TestFetcher_GetStreamReturnsBody(t *testing.T) {
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/missing") {
			http.Error(w, "gone", http.StatusNotFound)
			return
		}
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write([]byte("streamed bytes"))
	}))
	defer ts.Close()

	fetcher := remote.NewFetcher()
	body, err := fetcher.GetStream(context.Background(), ts.URL)
	if err != nil {
		t.Fatalf("GetStream failed: %v", err)
	}
	defer body.Close()
	data, err := io.ReadAll(body)
	if err != nil {
		t.Fatalf("read body failed: %v", err)
	}
	if string(data) != "streamed bytes" {
		t.Fatalf("unexpected body %q", data)
	}

	if _, err := fetcher.GetStream(context.Background(), ts.URL+"/missing"); err == nil {
		t.Fatalf("expected error for non-2xx response")
	}
}

func TestFetcher_FetchURL_AntiBotStatusRemainsAvailable(t *testing.T) {
	for _, status := range []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusMethodNotAllowed, http.StatusTooManyRequests} {
		t.Run(http.StatusText(status), func(t *testing.T) {
			ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Header.Get("Accept") == "" {
					t.Errorf("expected Accept header to be sent")
				}
				w.Header().Set("Content-Type", "text/html")
				w.WriteHeader(status)
			}))
			defer ts.Close()

			meta, reachability, err := remote.NewFetcher().FetchURL(context.Background(), ts.URL)
			if err != nil {
				t.Fatalf("FetchURL error = %v", err)
			}
			if reachability != remote.ReachabilityAvailable {
				t.Fatalf("expected ReachabilityAvailable for %d, got %v", status, reachability)
			}
			if meta == nil || meta.ContentType != "" {
				t.Fatalf("expected empty content_type for %d error/challenge page, got %+v", status, meta)
			}
		})
	}
}

func TestFetcher_FetchURL_DetectsEmbedBlockedHeaders(t *testing.T) {
	cases := []struct {
		name        string
		headers     map[string]string
		wantBlocked bool
	}{
		{"xfo deny", map[string]string{"X-Frame-Options": "DENY"}, true},
		{"xfo sameorigin", map[string]string{"X-Frame-Options": "sameorigin"}, true},
		{"csp frame-ancestors none", map[string]string{"Content-Security-Policy": "default-src 'self'; frame-ancestors 'none'"}, true},
		{"csp frame-ancestors self", map[string]string{"Content-Security-Policy": "frame-ancestors 'self' https://example.com"}, true},
		{"csp frame-ancestors wildcard", map[string]string{"Content-Security-Policy": "frame-ancestors *"}, false},
		{"no framing restriction", map[string]string{}, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				for k, v := range tc.headers {
					w.Header().Set(k, v)
				}
				w.Header().Set("Content-Type", "text/html")
				_, _ = w.Write([]byte("<html><head><title>Page</title></head></html>"))
			}))
			defer ts.Close()

			meta, reachability, err := remote.NewFetcher().FetchURL(context.Background(), ts.URL)
			if err != nil {
				t.Fatalf("FetchURL error = %v", err)
			}
			if reachability != remote.ReachabilityAvailable {
				t.Fatalf("expected ReachabilityAvailable, got %v", reachability)
			}
			if meta.EmbedBlocked != tc.wantBlocked {
				t.Fatalf("EmbedBlocked = %v, want %v", meta.EmbedBlocked, tc.wantBlocked)
			}
		})
	}
}

func makeMP4Box(boxType string, payload []byte) []byte {
	buf := make([]byte, 8+len(payload))
	binary.BigEndian.PutUint32(buf[0:4], uint32(len(buf)))
	copy(buf[4:8], boxType)
	copy(buf[8:], payload)
	return buf
}

func makeTrailingMoovMP4(mdatSize int, width int, height int, durationSec uint32) []byte {
	ftyp := makeMP4Box("ftyp", []byte("isom\x00\x00\x02\x00isom"))
	mdat := makeMP4Box("mdat", make([]byte, mdatSize))

	// mvhd v0: timescale=1000, duration=durationSec*1000
	mvhdPayload := make([]byte, 24)
	binary.BigEndian.PutUint32(mvhdPayload[12:16], 1000)
	binary.BigEndian.PutUint32(mvhdPayload[16:20], durationSec*1000)
	mvhd := makeMP4Box("mvhd", mvhdPayload)

	// tkhd v0: width/height at fixed-point 16.16 offsets 76..84
	tkhdPayload := make([]byte, 84)
	binary.BigEndian.PutUint32(tkhdPayload[76:80], uint32(width)<<16)
	binary.BigEndian.PutUint32(tkhdPayload[80:84], uint32(height)<<16)
	tkhd := makeMP4Box("tkhd", tkhdPayload)

	// hdlr: handler_type = "vide" at offset 8..12
	hdlrPayload := make([]byte, 12)
	copy(hdlrPayload[8:12], "vide")
	mdia := makeMP4Box("mdia", makeMP4Box("hdlr", hdlrPayload))
	trak := makeMP4Box("trak", append(tkhd, mdia...))
	moov := makeMP4Box("moov", append(mvhd, trak...))

	var out bytes.Buffer
	out.Write(ftyp)
	out.Write(mdat)
	out.Write(moov)
	return out.Bytes()
}

func TestFetchURLProbesTrailingMoovMP4ViaRange(t *testing.T) {
	mp4Data := makeTrailingMoovMP4(600*1024, 1280, 720, 5)
	rangeCalls := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Range") != "" {
			rangeCalls++
		}
		w.Header().Set("Content-Type", "video/mp4")
		http.ServeContent(w, r, "clip.mp4", time.Unix(0, 0), bytes.NewReader(mp4Data))
	}))
	defer srv.Close()

	f := remote.NewFetcher()
	meta, reach, err := f.FetchURL(context.Background(), srv.URL+"/clip.mp4")
	if err != nil {
		t.Fatalf("FetchURL error: %v", err)
	}
	if reach != remote.ReachabilityAvailable {
		t.Fatalf("expected ReachabilityAvailable, got %v", reach)
	}
	if rangeCalls == 0 {
		t.Fatalf("expected at least 1 HTTP Range request for trailing moov")
	}
	if meta.MediaWidth != 1280 || meta.MediaHeight != 720 || meta.DurationMs != 5000 {
		t.Fatalf("unexpected probed video meta: %+v", meta)
	}
}

func TestFetchURLRejectsMismatchedContentRange(t *testing.T) {
	mp4Data := makeTrailingMoovMP4(600*1024, 1280, 720, 5)
	moovTypeIdx := bytes.Index(mp4Data, []byte("moov"))
	if moovTypeIdx < 4 {
		t.Fatalf("failed to locate moov box in synthetic MP4")
	}
	moovBox := mp4Data[moovTypeIdx-4:]
	rangeCalls := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "video/mp4")
		if r.Header.Get("Range") != "" {
			rangeCalls++
			// 返回与请求偏移不匹配的 Content-Range，但响应体正好从完整的 moov 盒头开始：
			// 若未校验 Content-Range，探针会将其解析为 1280x720 / 5000ms；校验生效时应放弃探测。
			w.Header().Set("Content-Range", fmt.Sprintf("bytes 0-%d/%d", len(moovBox)-1, len(mp4Data)))
			w.WriteHeader(http.StatusPartialContent)
			_, _ = w.Write(moovBox)
			return
		}
		w.Header().Set("Content-Length", fmt.Sprintf("%d", len(mp4Data)))
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(mp4Data)
	}))
	defer srv.Close()

	f := remote.NewFetcher()
	meta, reach, err := f.FetchURL(context.Background(), srv.URL+"/clip.mp4")
	if err != nil {
		t.Fatalf("FetchURL error: %v", err)
	}
	if reach != remote.ReachabilityAvailable {
		t.Fatalf("expected ReachabilityAvailable, got %v", reach)
	}
	if rangeCalls == 0 {
		t.Fatalf("expected at least 1 HTTP Range request")
	}
	if meta.MediaWidth != 0 || meta.MediaHeight != 0 || meta.DurationMs != 0 {
		t.Fatalf("expected empty media meta on mismatched Content-Range, got %+v", meta)
	}
}

func makeRemoteTestWAVSample(seconds int, sampleRate int) []byte {
	const channels = 1
	const bytesPerSample = 2
	byteRate := sampleRate * channels * bytesPerSample
	dataSize := seconds * byteRate
	var out bytes.Buffer
	out.WriteString("RIFF")
	var tmp [4]byte
	binary.LittleEndian.PutUint32(tmp[:], uint32(36+dataSize))
	out.Write(tmp[:])
	out.WriteString("WAVE")
	out.WriteString("fmt ")
	binary.LittleEndian.PutUint32(tmp[:], 16)
	out.Write(tmp[:])
	var fmtChunk [16]byte
	binary.LittleEndian.PutUint16(fmtChunk[0:2], 1)
	binary.LittleEndian.PutUint16(fmtChunk[2:4], channels)
	binary.LittleEndian.PutUint32(fmtChunk[4:8], uint32(sampleRate))
	binary.LittleEndian.PutUint32(fmtChunk[8:12], uint32(byteRate))
	binary.LittleEndian.PutUint16(fmtChunk[12:14], channels*bytesPerSample)
	binary.LittleEndian.PutUint16(fmtChunk[14:16], bytesPerSample*8)
	out.Write(fmtChunk[:])
	out.WriteString("data")
	binary.LittleEndian.PutUint32(tmp[:], uint32(dataSize))
	out.Write(tmp[:])
	out.Write(make([]byte, dataSize))
	return out.Bytes()
}

func TestFetchURLProbesRemoteAudioDuration(t *testing.T) {
	wavData := makeRemoteTestWAVSample(2, 8000)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "audio/wav")
		http.ServeContent(w, r, "sample.wav", time.Unix(0, 0), bytes.NewReader(wavData))
	}))
	defer srv.Close()

	f := remote.NewFetcher()
	meta, reach, err := f.FetchURL(context.Background(), srv.URL+"/sample.wav")
	if err != nil || reach != remote.ReachabilityAvailable {
		t.Fatalf("FetchURL: %v reach=%v", err, reach)
	}
	if meta.DurationMs != 2000 {
		t.Fatalf("expected 2000ms, got %+v", meta)
	}
}

func makeAudioOnlyMP4WithTrailingMoov(mdatSize int) []byte {
	ftyp := makeMP4Box("ftyp", []byte("M4A \x00\x00\x00\x00M4A mp42"))
	mdat := makeMP4Box("mdat", make([]byte, mdatSize))
	mvhdPayload := make([]byte, 100)
	binary.BigEndian.PutUint32(mvhdPayload[12:16], 1000)
	binary.BigEndian.PutUint32(mvhdPayload[16:20], 3600)
	moov := makeMP4Box("moov", makeMP4Box("mvhd", mvhdPayload))
	return append(append(append([]byte{}, ftyp...), mdat...), moov...)
}

// makeTrailingMoovAudioWithCover 让封面扫描在 moov 内跨过两个 512 KiB 的 Range chunk：
// 两次请求不足以走完 free 盒，必须复用提升后的封面预算。
func makeTrailingMoovAudioWithCover(mdatSize int, cover []byte) []byte {
	ftyp := makeMP4Box("ftyp", []byte("M4A \x00\x00\x00\x00M4A mp42"))
	mdat := makeMP4Box("mdat", make([]byte, mdatSize))

	mvhdPayload := make([]byte, 100)
	binary.BigEndian.PutUint32(mvhdPayload[12:16], 1000)
	binary.BigEndian.PutUint32(mvhdPayload[16:20], 3600)
	mvhd := makeMP4Box("mvhd", mvhdPayload)

	padding := append(
		makeMP4Box("free", make([]byte, 700*1024)),
		makeMP4Box("free", make([]byte, 700*1024))...,
	)
	dataPayload := make([]byte, 8+len(cover))
	copy(dataPayload[8:], cover)
	ilst := makeMP4Box("ilst", makeMP4Box("covr", makeMP4Box("data", dataPayload)))
	meta := makeMP4Box("meta", append([]byte{0, 0, 0, 0}, ilst...))
	udta := makeMP4Box("udta", meta)
	moov := makeMP4Box("moov", append(append(mvhd, padding...), udta...))
	return append(append(append([]byte{}, ftyp...), mdat...), moov...)
}

func TestFetchURLExtractsTrailingMoovAudioArtwork(t *testing.T) {
	cover := []byte{0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A}
	data := makeTrailingMoovAudioWithCover(3*1024*1024, cover)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "audio/mp4")
		http.ServeContent(w, r, "song.m4a", time.Unix(0, 0), bytes.NewReader(data))
	}))
	defer srv.Close()

	f := remote.NewFetcher()
	meta, reach, err := f.FetchURL(context.Background(), srv.URL+"/song.m4a")
	if err != nil || reach != remote.ReachabilityAvailable {
		t.Fatalf("FetchURL: %v reach=%v", err, reach)
	}
	if !bytes.Equal(meta.Artwork, cover) {
		t.Fatalf("expected trailing-moov artwork %v, got %v", cover, meta.Artwork)
	}
}

func TestFetchURLProbesTrailingMoovAudioViaRange(t *testing.T) {
	data := makeAudioOnlyMP4WithTrailingMoov(3 * 1024 * 1024)
	rangeCalls := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Range") != "" {
			rangeCalls++
		}
		w.Header().Set("Content-Type", "audio/mp4")
		http.ServeContent(w, r, "song.m4a", time.Unix(0, 0), bytes.NewReader(data))
	}))
	defer srv.Close()

	f := remote.NewFetcher()
	meta, reach, err := f.FetchURL(context.Background(), srv.URL+"/song.m4a")
	if err != nil || reach != remote.ReachabilityAvailable {
		t.Fatalf("FetchURL: %v reach=%v", err, reach)
	}
	if rangeCalls == 0 {
		t.Fatal("expected Range request for trailing moov")
	}
	if meta.DurationMs != 3600 {
		t.Fatalf("expected 3600ms, got %+v", meta)
	}
}

func makeID3MP3WithAPIC() []byte {
	cover := []byte{0x89, 'P', 'N', 'G'}
	var apic bytes.Buffer
	apic.WriteByte(0)
	apic.WriteString("image/png")
	apic.WriteByte(0)
	apic.WriteByte(3)
	apic.WriteByte(0)
	apic.Write(cover)
	var frame bytes.Buffer
	frame.WriteString("APIC")
	_ = binary.Write(&frame, binary.BigEndian, uint32(apic.Len()))
	frame.Write([]byte{0, 0})
	frame.Write(apic.Bytes())

	var out bytes.Buffer
	out.WriteString("ID3")
	out.Write([]byte{3, 0, 0})
	out.Write([]byte{
		byte((frame.Len() >> 21) & 0x7f),
		byte((frame.Len() >> 14) & 0x7f),
		byte((frame.Len() >> 7) & 0x7f),
		byte(frame.Len() & 0x7f),
	})
	out.Write(frame.Bytes())
	return out.Bytes()
}

func TestFetchURLExtractsRemoteAudioArtwork(t *testing.T) {
	data := makeID3MP3WithAPIC()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "audio/mpeg")
		http.ServeContent(w, r, "song.mp3", time.Unix(0, 0), bytes.NewReader(data))
	}))
	defer srv.Close()

	f := remote.NewFetcher()
	meta, _, err := f.FetchURL(context.Background(), srv.URL+"/song.mp3")
	if err != nil {
		t.Fatalf("FetchURL: %v", err)
	}
	if !bytes.HasPrefix(meta.Artwork, []byte{0x89, 'P', 'N', 'G'}) {
		t.Fatalf("expected inline artwork, got %d bytes", len(meta.Artwork))
	}
}

func TestFetcher_FetchURL_ProxyToggleAndNoProxy(t *testing.T) {
	newCountingProxy := func(t *testing.T) (*httptest.Server, *atomic.Int32) {
		t.Helper()
		var hits atomic.Int32
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			hits.Add(1)
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = w.Write([]byte("<html><head><title>ViaProxy</title></head><body></body></html>"))
		}))
		t.Cleanup(srv.Close)
		return srv, &hits
	}

	t.Run("enabled_routes_via_proxy", func(t *testing.T) {
		proxy, hits := newCountingProxy(t)
		t.Setenv("HTTP_PROXY", proxy.URL)
		t.Setenv("NO_PROXY", "")
		t.Setenv("INTERWEAVE_PROBE_USE_PROXY", "")

		f := remote.NewFetcher()
		meta, reach, err := f.FetchURL(context.Background(), "http://origin.example.test/")
		if err != nil || reach != remote.ReachabilityAvailable || meta == nil || meta.Title != "ViaProxy" {
			t.Fatalf("expected ViaProxy via HTTP_PROXY, got meta=%+v reach=%v err=%v", meta, reach, err)
		}
		if hits.Load() != 1 {
			t.Fatalf("expected 1 proxy hit, got %d", hits.Load())
		}
	})

	t.Run("disabled_via_option_bypasses_proxy", func(t *testing.T) {
		proxy, hits := newCountingProxy(t)
		t.Setenv("HTTP_PROXY", proxy.URL)
		t.Setenv("NO_PROXY", "")
		t.Setenv("INTERWEAVE_PROBE_USE_PROXY", "")

		fOff := remote.NewFetcher(remote.WithProxyEnabled(func() bool { return false }))
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		_, reach, err := fOff.FetchURL(ctx, "http://origin.example.test/")
		if err == nil {
			t.Fatal("expected direct request to non-existent host to fail when proxy is disabled")
		}
		if reach != remote.ReachabilityUnknown {
			t.Fatalf("expected ReachabilityUnknown on direct lookup failure, got %v", reach)
		}
		if hits.Load() != 0 {
			t.Fatalf("expected 0 proxy hits when disabled via WithProxyEnabled, got %d", hits.Load())
		}
	})

	t.Run("disabled_via_env_bypasses_proxy", func(t *testing.T) {
		proxy, hits := newCountingProxy(t)
		t.Setenv("HTTP_PROXY", proxy.URL)
		t.Setenv("NO_PROXY", "")
		t.Setenv("INTERWEAVE_PROBE_USE_PROXY", "false")

		f := remote.NewFetcher()
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		_, reach, err := f.FetchURL(ctx, "http://origin.example.test/")
		if err == nil {
			t.Fatal("expected direct request to fail when INTERWEAVE_PROBE_USE_PROXY=false")
		}
		if reach != remote.ReachabilityUnknown {
			t.Fatalf("expected ReachabilityUnknown when env toggle is false, got %v", reach)
		}
		if hits.Load() != 0 {
			t.Fatalf("expected 0 proxy hits when INTERWEAVE_PROBE_USE_PROXY=false, got %d", hits.Load())
		}

		// 动态恢复环境变量开关后，同一个 Fetcher 实例应恢复走代理。
		t.Setenv("INTERWEAVE_PROBE_USE_PROXY", "true")
		meta, reach, err := f.FetchURL(context.Background(), "http://origin.example.test/")
		if err != nil || reach != remote.ReachabilityAvailable || meta == nil || meta.Title != "ViaProxy" {
			t.Fatalf("expected ViaProxy after re-enabling env toggle, got meta=%+v reach=%v err=%v", meta, reach, err)
		}
		if hits.Load() != 1 {
			t.Fatalf("expected 1 proxy hit after re-enabling env toggle, got %d", hits.Load())
		}
	})

	t.Run("no_proxy_bypasses_proxy", func(t *testing.T) {
		proxy, hits := newCountingProxy(t)
		t.Setenv("HTTP_PROXY", proxy.URL)
		t.Setenv("NO_PROXY", "origin.example.test")
		t.Setenv("INTERWEAVE_PROBE_USE_PROXY", "")

		f := remote.NewFetcher()
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		_, reach, err := f.FetchURL(ctx, "http://origin.example.test/")
		if err == nil {
			t.Fatal("expected direct request to fail when host matches NO_PROXY")
		}
		if reach != remote.ReachabilityUnknown {
			t.Fatalf("expected ReachabilityUnknown when host matches NO_PROXY, got %v", reach)
		}
		if hits.Load() != 0 {
			t.Fatalf("expected 0 proxy hits when host matches NO_PROXY, got %d", hits.Load())
		}
	})
}

type testRoundTripFunc func(*http.Request) (*http.Response, error)

func (fn testRoundTripFunc) RoundTrip(req *http.Request) (*http.Response, error) {
	return fn(req)
}

func TestFetcher_FetchURL_DNSNotFoundReturnsUnknownWithoutRetry(t *testing.T) {
	var attempts atomic.Int32
	f := remote.NewFetcher(remote.WithTransport(testRoundTripFunc(func(req *http.Request) (*http.Response, error) {
		attempts.Add(1)
		return nil, &net.DNSError{
			Err:        "no such host",
			Name:       req.URL.Hostname(),
			IsNotFound: true,
		}
	})))

	_, reach, err := f.FetchURL(context.Background(), "https://offline.example.test/")
	if err == nil {
		t.Fatal("expected DNS error")
	}
	if reach != remote.ReachabilityUnknown {
		t.Fatalf("expected ReachabilityUnknown on DNS IsNotFound (offline/cgo safe), got %v", reach)
	}
	if attempts.Load() != 1 {
		t.Fatalf("expected 1 attempt without transient retry on definitive DNS IsNotFound, got %d", attempts.Load())
	}
}

func TestFetcher_FetchURL_RetriesTransientNetworkError(t *testing.T) {
	var attempts atomic.Int32
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	defer ln.Close()

	go func() {
		body := "<html><head><title>Recovered</title></head><body></body></html>"
		for {
			conn, acceptErr := ln.Accept()
			if acceptErr != nil {
				return
			}
			n := attempts.Add(1)
			if n == 1 {
				if tc, ok := conn.(*net.TCPConn); ok {
					_ = tc.SetLinger(0)
				}
				_ = conn.Close()
				continue
			}
			_ = conn.SetReadDeadline(time.Now().Add(5 * time.Second))
			req, reqErr := http.ReadRequest(bufio.NewReader(conn))
			if reqErr != nil {
				_ = conn.Close()
				continue
			}
			if req != nil && req.Body != nil {
				_, _ = io.Copy(io.Discard, req.Body)
				_ = req.Body.Close()
			}
			_, _ = fmt.Fprintf(conn, "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: %d\r\nConnection: close\r\n\r\n%s", len(body), body)
			_ = conn.Close()
		}
	}()

	f := remote.NewFetcher()
	meta, reach, err := f.FetchURL(context.Background(), "http://"+ln.Addr().String()+"/")
	if err != nil {
		t.Fatalf("expected retry to recover from transient reset, got err=%v", err)
	}
	if reach != remote.ReachabilityAvailable {
		t.Fatalf("expected ReachabilityAvailable after retry, got %v", reach)
	}
	if meta == nil || meta.Title != "Recovered" {
		t.Fatalf("expected title Recovered, got %+v", meta)
	}
	if attempts.Load() < 2 {
		t.Fatalf("expected at least 2 attempts, got %d", attempts.Load())
	}
}

func TestFetcher_FetchURL_AllPaths301ToHomepageDeadLinkAndSafeCases(t *testing.T) {
	// 1. 全路径 301 回首页（如 deadsite.example.com 失效页）-> 判 ReachabilityUnavailable
	deadSite := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/" {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = w.Write([]byte("<html><head><title>Home</title></head></html>"))
			return
		}
		http.Redirect(w, r, "/", http.StatusMovedPermanently)
	}))
	defer deadSite.Close()

	f := remote.NewFetcher()
	_, reach, err := f.FetchURL(context.Background(), deadSite.URL+"/v/deleted-123")
	if err != nil || reach != remote.ReachabilityUnavailable {
		t.Fatalf("expected all-paths-301-to-homepage dead link to be Unavailable, got reach=%v err=%v", reach, err)
	}

	// 2. 全路径 301 回多语言首页（如 /en）-> 判 ReachabilityUnavailable
	localeDeadSite := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/en" || r.URL.Path == "/en/" {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = w.Write([]byte("<html><head><title>Home EN</title></head></html>"))
			return
		}
		http.Redirect(w, r, "/en/", http.StatusMovedPermanently)
	}))
	defer localeDeadSite.Close()

	_, reach, err = f.FetchURL(context.Background(), localeDeadSite.URL+"/dm18/abc-456")
	if err != nil || reach != remote.ReachabilityUnavailable {
		t.Fatalf("expected all-paths-301-to-locale-homepage dead link to be Unavailable, got reach=%v err=%v", reach, err)
	}

	// 3. 有意重定向到首页、但不存在路径正常返回 404 -> 不误杀，保持 ReachabilityAvailable
	intentionalRedirect := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/":
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = w.Write([]byte("<html><head><title>Home</title></head></html>"))
		case "/old-home":
			http.Redirect(w, r, "/", http.StatusMovedPermanently)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer intentionalRedirect.Close()

	_, reach, err = f.FetchURL(context.Background(), intentionalRedirect.URL+"/old-home")
	if err != nil || reach != remote.ReachabilityAvailable {
		t.Fatalf("expected intentional redirect (with 404 on unknown paths) to remain Available, got reach=%v err=%v", reach, err)
	}

	// 4. 根路径域名轮换 301 -> 新域名首页 200（如 origin.example.com/ -> landing.example.net/）-> 保持 ReachabilityAvailable
	landing := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = w.Write([]byte("<html><head><title>Rotated Landing Page</title></head></html>"))
	}))
	defer landing.Close()

	rotator := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, landing.URL+"/", http.StatusMovedPermanently)
	}))
	defer rotator.Close()

	meta, reach, err := f.FetchURL(context.Background(), rotator.URL+"/")
	if err != nil || reach != remote.ReachabilityAvailable || meta == nil || meta.Title != "Rotated Landing Page" {
		t.Fatalf("expected root domain rotation 301->200 to be Available with title, got meta=%+v reach=%v err=%v", meta, reach, err)
	}
}
