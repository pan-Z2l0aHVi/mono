package remote

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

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
