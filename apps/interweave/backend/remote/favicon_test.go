package remote

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"image"
	"image/color"
	"image/png"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func sha256HexForTest(b []byte) string {
	s := sha256.Sum256(b)
	return hex.EncodeToString(s[:])
}

func publicLookupIPForTest(_ context.Context, _ string) ([]net.IPAddr, error) {
	return []net.IPAddr{{IP: net.ParseIP("93.184.216.34")}}, nil
}

func makeSmallPNG(t *testing.T, c color.RGBA) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 16, 16))
	for y := 0; y < 16; y++ {
		for x := 0; x < 16; x++ {
			img.SetRGBA(x, y, c)
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatalf("png.Encode: %v", err)
	}
	return buf.Bytes()
}

func TestFetchWebFaviconPrefersAppleTouchAndRasterOverSVGAndICO(t *testing.T) {
	applePNG := makeSmallPNG(t, color.RGBA{R: 10, G: 20, B: 30, A: 255})
	smallPNG := makeSmallPNG(t, color.RGBA{R: 200, G: 10, B: 10, A: 255})

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/page":
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = w.Write([]byte(`<!doctype html><html><head>
				<link rel="icon" type="image/svg+xml" href="/logo.svg">
				<link rel="mask-icon" href="/safari.svg" color="#000">
				<link rel="shortcut icon" href="/favicon.ico">
				<link rel="icon" type="image/png" sizes="32x32" href="/icon-32.png">
				<link rel="apple-touch-icon" sizes="180x180" href="/apple-180.png">
			</head><body>ok</body></html>`))
		case "/apple-180.png":
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write(applePNG)
		case "/icon-32.png":
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write(smallPNG)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	fetcher := NewFetcher()
	data, iconURL, err := fetcher.FetchWebFavicon(context.Background(), srv.URL+"/page")
	if err != nil {
		t.Fatalf("FetchWebFavicon: %v", err)
	}
	if !strings.HasSuffix(iconURL, "/apple-180.png") {
		t.Fatalf("iconURL = %q, want suffix /apple-180.png", iconURL)
	}
	if !bytes.Equal(data, applePNG) {
		t.Fatalf("returned bytes do not match apple-180.png")
	}
}

func TestFetchWebFaviconFallsBackToRootFaviconICO(t *testing.T) {
	fallbackPNG := makeSmallPNG(t, color.RGBA{R: 40, G: 120, B: 220, A: 255})

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/blocked":
			w.WriteHeader(http.StatusForbidden)
		case "/favicon.ico":
			w.Header().Set("Content-Type", "image/x-icon")
			_, _ = w.Write(fallbackPNG)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	fetcher := NewFetcher()
	data, iconURL, err := fetcher.FetchWebFavicon(context.Background(), srv.URL+"/blocked")
	if err != nil {
		t.Fatalf("FetchWebFavicon fallback: %v", err)
	}
	if iconURL != srv.URL+"/favicon.ico" {
		t.Fatalf("iconURL = %q, want %q", iconURL, srv.URL+"/favicon.ico")
	}
	if !bytes.Equal(data, fallbackPNG) {
		t.Fatalf("returned bytes do not match fallback icon")
	}
}

func TestFetchWebFaviconRejectsHTMLMasqueradingAsIcon(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/page":
			w.Header().Set("Content-Type", "text/html")
			_, _ = w.Write([]byte(`<html><head><link rel="icon" href="/fake.ico"></head></html>`))
		case "/fake.ico", "/favicon.ico":
			// 200 OK with octet-stream header but HTML body (common SPA catch-all).
			w.Header().Set("Content-Type", "application/octet-stream")
			_, _ = w.Write([]byte(`<!DOCTYPE html><html><body>Not Found</body></html>`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	fetcher := NewFetcher()
	_, _, err := fetcher.FetchWebFavicon(context.Background(), srv.URL+"/page")
	if !errors.Is(err, ErrFaviconNotFound) {
		t.Fatalf("err = %v, want ErrFaviconNotFound", err)
	}
}

func TestFetchWebFaviconReturnsTransientErrorOn5xxAnd429(t *testing.T) {
	for _, status := range []int{http.StatusServiceUnavailable, http.StatusTooManyRequests} {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(status)
		}))
		fetcher := NewFetcher()
		_, _, err := fetcher.FetchWebFavicon(context.Background(), srv.URL+"/page")
		srv.Close()
		if !errors.Is(err, ErrFaviconFetchTransient) {
			t.Fatalf("status=%d err = %v, want ErrFaviconFetchTransient", status, err)
		}
		if errors.Is(err, ErrFaviconNotFound) {
			t.Fatalf("status=%d err = %v, must not match ErrFaviconNotFound", status, err)
		}
	}
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (fn roundTripFunc) RoundTrip(req *http.Request) (*http.Response, error) {
	return fn(req)
}

func TestFetchWebFaviconFallsBackToThirdPartyOnCloudflare403(t *testing.T) {
	npmPNG := makeSmallPNG(t, color.RGBA{R: 203, G: 56, B: 55, A: 255})

	fallbackSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/first":
			w.WriteHeader(http.StatusServiceUnavailable)
		case "/second":
			if got := r.URL.Query().Get("host"); got != "www.npmjs.com" {
				t.Errorf("fallback host = %q, want www.npmjs.com", got)
			}
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write(npmPNG)
		default:
			http.NotFound(w, r)
		}
	}))
	defer fallbackSrv.Close()

	baseTransport := fallbackSrv.Client().Transport
	fetcher := &Fetcher{
		client: &http.Client{
			Transport: roundTripFunc(func(req *http.Request) (*http.Response, error) {
				if req.URL.Hostname() == "www.npmjs.com" {
					return &http.Response{
						StatusCode: http.StatusForbidden,
						Header:     http.Header{"Content-Type": []string{"text/html; charset=UTF-8"}},
						Body:       http.NoBody,
						Request:    req,
					}, nil
				}
				return baseTransport.RoundTrip(req)
			}),
		},
		faviconFallbackBuilders: []func(host string) string{
			func(host string) string { return fallbackSrv.URL + "/first?host=" + host },
			func(host string) string { return fallbackSrv.URL + "/second?host=" + host },
		},
		faviconLookupIP: publicLookupIPForTest,
	}

	data, iconURL, err := fetcher.FetchWebFavicon(context.Background(), "https://www.npmjs.com/package/@greypan/codeblock-sandbox?activeTab=versions")
	if err != nil {
		t.Fatalf("FetchWebFavicon: %v", err)
	}
	if !strings.Contains(iconURL, "/second?host=www.npmjs.com") {
		t.Fatalf("iconURL = %q, want second fallback URL", iconURL)
	}
	if !bytes.Equal(data, npmPNG) {
		t.Fatalf("returned bytes do not match fallback PNG")
	}
}

func TestFetchWebFaviconSkipsThirdPartyDefaultPlaceholder(t *testing.T) {
	placeholder := []byte("synthetic-third-party-default-globe")
	sum := sha256HexForTest(placeholder)

	realPNG := makeSmallPNG(t, color.RGBA{R: 12, G: 160, B: 90, A: 255})
	fallbackSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/placeholder":
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write(placeholder)
		case "/real":
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write(realPNG)
		default:
			http.NotFound(w, r)
		}
	}))
	defer fallbackSrv.Close()

	baseTransport := fallbackSrv.Client().Transport
	fetcher := &Fetcher{
		client: &http.Client{
			Transport: roundTripFunc(func(req *http.Request) (*http.Response, error) {
				if req.URL.Hostname() == "blocked.example.com" {
					return &http.Response{
						StatusCode: http.StatusForbidden,
						Header:     http.Header{"Content-Type": []string{"text/html"}},
						Body:       http.NoBody,
						Request:    req,
					}, nil
				}
				return baseTransport.RoundTrip(req)
			}),
		},
		faviconFallbackBuilders: []func(host string) string{
			func(string) string { return fallbackSrv.URL + "/placeholder" },
			func(string) string { return fallbackSrv.URL + "/real" },
		},
		faviconLookupIP:          publicLookupIPForTest,
		faviconPlaceholderHashes: map[string]struct{}{sum: {}},
	}

	data, iconURL, err := fetcher.FetchWebFavicon(context.Background(), "https://blocked.example.com/page")
	if err != nil {
		t.Fatalf("FetchWebFavicon: %v", err)
	}
	if !strings.HasSuffix(iconURL, "/real") {
		t.Fatalf("iconURL = %q, want /real after skipping placeholder", iconURL)
	}
	if !bytes.Equal(data, realPNG) {
		t.Fatalf("returned bytes do not match realPNG")
	}
}

func TestFetchWebFaviconPreservesTransientErrorForPublicHostWhenFallbackFails(t *testing.T) {
	for _, status := range []int{http.StatusServiceUnavailable, http.StatusTooManyRequests} {
		fetcher := &Fetcher{
			client: &http.Client{
				Transport: roundTripFunc(func(req *http.Request) (*http.Response, error) {
					if req.URL.Hostname() == "transient.npmjs.com" {
						return &http.Response{
							StatusCode: status,
							Header:     make(http.Header),
							Body:       http.NoBody,
							Request:    req,
						}, nil
					}
					return &http.Response{
						StatusCode: http.StatusNotFound,
						Header:     make(http.Header),
						Body:       http.NoBody,
						Request:    req,
					}, nil
				}),
			},
			faviconFallbackBuilders: []func(host string) string{
				func(host string) string { return "https://fallback.test/" + host },
			},
			faviconLookupIP: publicLookupIPForTest,
		}
		_, _, err := fetcher.FetchWebFavicon(context.Background(), "https://transient.npmjs.com/page")
		if !errors.Is(err, ErrFaviconFetchTransient) {
			t.Fatalf("status=%d err = %v, want ErrFaviconFetchTransient", status, err)
		}
	}
}

func TestFetchWebFaviconDoesNotLeakPrivateOrLocalHostsToThirdParty(t *testing.T) {
	called := false
	fetcher := &Fetcher{
		client: &http.Client{
			Transport: roundTripFunc(func(req *http.Request) (*http.Response, error) {
				return &http.Response{
					StatusCode: http.StatusNotFound,
					Header:     make(http.Header),
					Body:       http.NoBody,
					Request:    req,
				}, nil
			}),
		},
		faviconFallbackBuilders: []func(host string) string{
			func(host string) string {
				called = true
				return "https://fallback.invalid/" + host
			},
		},
		faviconLookupIP: func(_ context.Context, host string) ([]net.IPAddr, error) {
			switch host {
			case "wiki.company.com":
				return []net.IPAddr{{IP: net.ParseIP("10.0.0.8")}}, nil
			case "127.0.0.1.nip.io":
				return []net.IPAddr{{IP: net.ParseIP("127.0.0.1")}}, nil
			default:
				return []net.IPAddr{{IP: net.ParseIP("93.184.216.34")}}, nil
			}
		},
	}

	privateURLs := []string{
		"http://localhost:3000/app",
		"http://127.0.0.1:8080/page",
		"http://192.168.1.20/dashboard",
		"http://intranet/docs",
		"http://printer.local/status",
		"https://service.internal/health",
		"http://nas.home.arpa/files",
		"http://router.lan/admin",
		"http://media.home/library",
		"https://wiki.corp/docs",
		"https://wiki.corp.example.com/page",
		"https://git.internal.company.com/repo",
		"https://wiki.company.com/page",
		"https://127.0.0.1.nip.io/app",
	}
	for _, raw := range privateURLs {
		_, _, err := fetcher.FetchWebFavicon(context.Background(), raw)
		if !errors.Is(err, ErrFaviconNotFound) {
			t.Fatalf("url=%q err=%v, want ErrFaviconNotFound", raw, err)
		}
		if called {
			t.Fatalf("third-party fallback must not be called for non-public host %q", raw)
		}
	}
}
