package remote

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"
)

func TestExtensionFetcher_GETAndHEAD(t *testing.T) {
	var seenMethods []string
	var seenHeaders http.Header

	client := &http.Client{
		Transport: roundTripFunc(func(req *http.Request) (*http.Response, error) {
			seenMethods = append(seenMethods, req.Method)
			seenHeaders = req.Header.Clone()
			h := make(http.Header)
			h.Set("Content-Type", "application/json")
			h.Set("ETag", `"v1"`)
			h.Set("Last-Modified", "Mon, 01 Jan 2024 00:00:00 GMT")
			h.Set("Cache-Control", "max-age=60")
			h.Set("Retry-After", "10")
			h.Set("Content-Length", "11")
			h.Set("X-Ignored", "should-not-collect")

			body := io.NopCloser(strings.NewReader(`{"ok":true}`))
			if req.Method == http.MethodHead {
				body = io.NopCloser(bytes.NewReader(nil))
			}
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     h,
				Body:       body,
				Request:    req,
			}, nil
		}),
	}

	fetcher := newExtensionFetcherWithClient(client)

	// 默认空 method -> GET，同时验证白名单请求头大小写不敏感透传与非白名单头剥离
	resp, err := fetcher.Fetch(context.Background(), ExtensionFetchRequest{
		URL: "https://example.com/feed.json",
		Headers: map[string]string{
			"accept":            "application/json",
			"if-none-match":     `"v0"`,
			"if-modified-since": "Sun, 31 Dec 2023 00:00:00 GMT",
			"user-agent":        "InterweaveTest/1.0",
			"accept-language":   "zh-CN",
			"cache-control":     "no-cache",
			"authorization":     "Bearer secret",
			"cookie":            "sid=123",
			"x-custom":          "drop-me",
		},
	})
	if err != nil {
		t.Fatalf("GET failed: %v", err)
	}
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("unexpected status: %d", resp.StatusCode)
	}
	if string(resp.Body) != `{"ok":true}` {
		t.Fatalf("unexpected body: %q", string(resp.Body))
	}
	if resp.Truncated {
		t.Fatalf("expected Truncated=false")
	}
	if resp.FinalURL != "https://example.com/feed.json" {
		t.Fatalf("unexpected final URL: %q", resp.FinalURL)
	}
	if seenHeaders.Get("Accept") != "application/json" ||
		seenHeaders.Get("If-None-Match") != `"v0"` ||
		seenHeaders.Get("If-Modified-Since") != "Sun, 31 Dec 2023 00:00:00 GMT" ||
		seenHeaders.Get("User-Agent") != "InterweaveTest/1.0" ||
		seenHeaders.Get("Accept-Language") != "zh-CN" ||
		seenHeaders.Get("Cache-Control") != "no-cache" {
		t.Fatalf("expected allowlisted headers to be forwarded, got: %#v", seenHeaders)
	}
	if seenHeaders.Get("Authorization") != "" || seenHeaders.Get("Cookie") != "" || seenHeaders.Get("X-Custom") != "" {
		t.Fatalf("unexpected non-allowlisted header forwarded: %#v", seenHeaders)
	}
	if resp.Headers["Content-Type"] != "application/json" ||
		resp.Headers["ETag"] != `"v1"` ||
		resp.Headers["Last-Modified"] != "Mon, 01 Jan 2024 00:00:00 GMT" ||
		resp.Headers["Cache-Control"] != "max-age=60" ||
		resp.Headers["Retry-After"] != "10" ||
		resp.Headers["Content-Length"] != "11" {
		t.Fatalf("unexpected collected response headers: %#v", resp.Headers)
	}
	if _, exists := resp.Headers["X-Ignored"]; exists {
		t.Fatalf("expected X-Ignored not to be collected")
	}

	// HEAD（小写输入归一化）
	headResp, err := fetcher.Fetch(context.Background(), ExtensionFetchRequest{
		Method: "head",
		URL:    "https://example.com/feed.json",
	})
	if err != nil {
		t.Fatalf("HEAD failed: %v", err)
	}
	if len(headResp.Body) != 0 || headResp.Truncated {
		t.Fatalf("expected empty non-truncated HEAD body, got len=%d truncated=%v", len(headResp.Body), headResp.Truncated)
	}
	if len(seenMethods) != 2 || seenMethods[0] != http.MethodGet || seenMethods[1] != http.MethodHead {
		t.Fatalf("unexpected methods: %#v", seenMethods)
	}
}

func TestExtensionFetcher_TimeoutClamping(t *testing.T) {
	if got := resolveExtensionFetchTimeout(0); got != 15*time.Second {
		t.Fatalf("default timeout = %v, want 15s", got)
	}
	if got := resolveExtensionFetchTimeout(60_000); got != 30*time.Second {
		t.Fatalf("clamped timeout = %v, want 30s", got)
	}

	var remaining time.Duration
	client := &http.Client{
		Transport: roundTripFunc(func(req *http.Request) (*http.Response, error) {
			deadline, ok := req.Context().Deadline()
			if !ok {
				t.Fatal("expected request context to have deadline")
			}
			remaining = time.Until(deadline)
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     make(http.Header),
				Body:       io.NopCloser(strings.NewReader("ok")),
				Request:    req,
			}, nil
		}),
	}
	fetcher := newExtensionFetcherWithClient(client)
	_, err := fetcher.Fetch(context.Background(), ExtensionFetchRequest{
		URL:       "https://example.com/slow",
		TimeoutMs: 120_000,
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if remaining > 30*time.Second+200*time.Millisecond || remaining <= 25*time.Second {
		t.Fatalf("expected clamped deadline around 30s, got remaining=%v", remaining)
	}
}

func TestExtensionFetcher_BodyTruncation(t *testing.T) {
	if got := resolveExtensionFetchMaxBodyBytes(0); got != 4*1024*1024 {
		t.Fatalf("default max body = %d, want 4 MiB", got)
	}
	if got := resolveExtensionFetchMaxBodyBytes(50 * 1024 * 1024); got != 10*1024*1024 {
		t.Fatalf("clamped max body = %d, want 10 MiB", got)
	}

	client := &http.Client{
		Transport: roundTripFunc(func(req *http.Request) (*http.Response, error) {
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     make(http.Header),
				Body:       io.NopCloser(bytes.NewReader([]byte("0123456789"))),
				Request:    req,
			}, nil
		}),
	}
	fetcher := newExtensionFetcherWithClient(client)

	resp, err := fetcher.Fetch(context.Background(), ExtensionFetchRequest{
		URL:          "https://example.com/data",
		MaxBodyBytes: 5,
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !resp.Truncated {
		t.Fatalf("expected Truncated=true")
	}
	if string(resp.Body) != "01234" {
		t.Fatalf("unexpected truncated body: %q", string(resp.Body))
	}

	exactResp, err := fetcher.Fetch(context.Background(), ExtensionFetchRequest{
		URL:          "https://example.com/data",
		MaxBodyBytes: 10,
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if exactResp.Truncated {
		t.Fatalf("expected Truncated=false for exact limit")
	}
	if string(exactResp.Body) != "0123456789" {
		t.Fatalf("unexpected body: %q", string(exactResp.Body))
	}
}

func TestExtensionFetcher_RejectInvalidMethodAndScheme(t *testing.T) {
	fetcher := NewExtensionFetcher(nil)

	for _, method := range []string{"POST", "PUT", "DELETE", "PATCH"} {
		if _, err := fetcher.Fetch(context.Background(), ExtensionFetchRequest{
			Method: method,
			URL:    "https://example.com",
		}); err == nil {
			t.Fatalf("expected method %q to be rejected", method)
		}
	}

	for _, rawURL := range []string{
		"file:///etc/passwd",
		"ftp://example.com/a",
		"javascript:alert(1)",
		"https:///no-host",
		"",
	} {
		_, err := fetcher.Fetch(context.Background(), ExtensionFetchRequest{URL: rawURL})
		if err == nil {
			t.Fatalf("expected URL %q to be rejected", rawURL)
		}
		if !errors.Is(err, ErrSSRFBlocked) {
			t.Fatalf("expected ErrSSRFBlocked for %q, got %v", rawURL, err)
		}
	}
}

func TestExtensionFetcher_SSRFBlocked(t *testing.T) {
	fetcher := NewExtensionFetcher(nil)
	_, err := fetcher.Fetch(context.Background(), ExtensionFetchRequest{
		URL: "http://127.0.0.1:1/",
	})
	if err == nil {
		t.Fatal("expected loopback request to be blocked")
	}
	if !errors.Is(err, ErrSSRFBlocked) {
		t.Fatalf("expected ErrSSRFBlocked, got %v", err)
	}
}
