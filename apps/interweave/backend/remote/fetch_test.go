package remote

import (
	"context"
	"crypto/tls"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestGetStreamConditionalHeadersAnd304(t *testing.T) {
	var gotINM, gotIMS string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotINM = r.Header.Get("If-None-Match")
		gotIMS = r.Header.Get("If-Modified-Since")
		if gotINM == `"v1"` {
			w.Header().Set("ETag", `"v1-rotated"`)
			w.Header().Set("Cache-Control", "public, max-age=86400")
			w.WriteHeader(http.StatusNotModified)
			return
		}
		if r.URL.Path == "/err" {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		w.Header().Set("Content-Type", "image/jpeg")
		w.Header().Set("ETag", `"v1"`)
		w.Header().Set("Last-Modified", "Mon, 01 Jan 2026 00:00:00 GMT")
		w.Header().Set("Cache-Control", "public, max-age=604800")
		_, _ = w.Write([]byte("jpeg-bytes"))
	}))
	defer srv.Close()

	f := NewFetcher()

	// 1. 首次 200 返回验证头
	res, err := f.GetStreamWithMeta(context.Background(), srv.URL+"/img.jpg")
	if err != nil {
		t.Fatalf("GetStreamWithMeta: %v", err)
	}
	body, _ := io.ReadAll(res.Body)
	_ = res.Body.Close()
	if string(body) != "jpeg-bytes" || res.ETag != `"v1"` || res.LastModified != "Mon, 01 Jan 2026 00:00:00 GMT" || res.CacheControl != "public, max-age=604800" {
		t.Fatalf("unexpected 200 result: %+v body=%q", res, string(body))
	}

	// 2. 条件请求返回 304（Body=nil，透传轮换后的 ETag 与 Cache-Control）
	res304, err := f.GetStreamConditional(context.Background(), srv.URL+"/img.jpg", ConditionalHeaders{
		IfNoneMatch:     `"v1"`,
		IfModifiedSince: "Mon, 01 Jan 2026 00:00:00 GMT",
	})
	if err != nil {
		t.Fatalf("GetStreamConditional 304: %v", err)
	}
	if gotINM != `"v1"` || gotIMS != "Mon, 01 Jan 2026 00:00:00 GMT" {
		t.Fatalf("conditional headers not sent: INM=%q IMS=%q", gotINM, gotIMS)
	}
	if res304.StatusCode != http.StatusNotModified || res304.Body != nil || res304.ETag != `"v1-rotated"` || res304.CacheControl != "public, max-age=86400" {
		t.Fatalf("unexpected 304 result: %+v", res304)
	}

	// 3. 403 返回 HTTPStatusError
	_, err = f.GetStreamConditional(context.Background(), srv.URL+"/err", ConditionalHeaders{})
	var statusErr *HTTPStatusError
	if !errors.As(err, &statusErr) || statusErr.HTTPStatus() != http.StatusForbidden {
		t.Fatalf("expected HTTPStatusError 403, got %v", err)
	}
}

func TestNewFetcherUsesHTTP2PooledTransportAndParsesRetryAfter(t *testing.T) {
	f := NewFetcher()
	tr, ok := f.client.Transport.(*http.Transport)
	if !ok {
		t.Fatalf("expected *http.Transport, got %T", f.client.Transport)
	}
	if !tr.ForceAttemptHTTP2 || tr.MaxIdleConnsPerHost != defaultMaxIdleConnsPerHost {
		t.Fatalf("unexpected transport settings: ForceAttemptHTTP2=%v MaxIdleConnsPerHost=%d", tr.ForceAttemptHTTP2, tr.MaxIdleConnsPerHost)
	}

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/seconds" {
			w.Header().Set("Retry-After", "4")
			w.WriteHeader(http.StatusTooManyRequests)
			return
		}
		w.Header().Set("Retry-After", time.Now().Add(3*time.Second).UTC().Format(http.TimeFormat))
		w.WriteHeader(http.StatusTooManyRequests)
	}))
	defer srv.Close()

	_, err := f.GetStreamWithMeta(context.Background(), srv.URL+"/seconds")
	var statusErr *HTTPStatusError
	if !errors.As(err, &statusErr) || statusErr.StatusCode != http.StatusTooManyRequests || statusErr.RetryAfter != 4*time.Second {
		t.Fatalf("expected 429 with RetryAfter=4s, got %+v (%v)", statusErr, err)
	}

	_, err = f.GetStreamWithMeta(context.Background(), srv.URL+"/httpdate")
	statusErr = nil
	if !errors.As(err, &statusErr) || statusErr.StatusCode != http.StatusTooManyRequests || statusErr.RetryAfter <= 0 || statusErr.RetryAfter > 5*time.Second {
		t.Fatalf("expected 429 with HTTP-date RetryAfter in (0,5s], got %+v (%v)", statusErr, err)
	}
}

func TestPooledTransportNegotiatesHTTP2OverTLS(t *testing.T) {
	var negotiatedProto string
	srv := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		negotiatedProto = r.Proto
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write([]byte("ok"))
	}))
	srv.EnableHTTP2 = true
	srv.StartTLS()
	defer srv.Close()

	tr := newPooledTransport(nil)
	tr.TLSClientConfig = &tls.Config{InsecureSkipVerify: true}
	f := &Fetcher{client: &http.Client{Timeout: 5 * time.Second, Transport: tr}}

	res, err := f.GetStreamWithMeta(context.Background(), srv.URL+"/asset")
	if err != nil {
		t.Fatalf("GetStreamWithMeta HTTP/2 error: %v", err)
	}
	_ = res.Body.Close()
	if negotiatedProto != "HTTP/2.0" {
		t.Fatalf("negotiatedProto=%q, want HTTP/2.0", negotiatedProto)
	}
}

func TestGetDownloadStreamRejectsUnhandled3xx(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusFound)
	}))
	defer srv.Close()

	fetcher := NewFetcher()
	body, err := fetcher.GetDownloadStream(context.Background(), srv.URL)
	if body != nil {
		body.Close()
	}
	var statusErr *HTTPStatusError
	if !errors.As(err, &statusErr) || statusErr.StatusCode != http.StatusFound {
		t.Fatalf("expected HTTPStatusError(302), got body=%v err=%v", body, err)
	}
}

type stubRoundTripper struct {
	err error
}

func (s stubRoundTripper) RoundTrip(*http.Request) (*http.Response, error) {
	return nil, s.err
}

func TestWithTransport(t *testing.T) {
	// nil 忽略：保留默认 pooled *http.Transport
	defaultFetcher := NewFetcher(WithTransport(nil))
	if _, ok := defaultFetcher.client.Transport.(*http.Transport); !ok {
		t.Fatalf("WithTransport(nil) should preserve default *http.Transport, got %T", defaultFetcher.client.Transport)
	}

	// 非 nil 注入：拦截请求而不触发真实网络
	sentinel := errors.New("offline transport")
	offlineFetcher := NewFetcher(WithTransport(stubRoundTripper{err: sentinel}))
	_, err := offlineFetcher.GetStreamWithMeta(context.Background(), "https://example.com/test")
	if !errors.Is(err, sentinel) {
		t.Fatalf("expected injected transport error %v, got %v", sentinel, err)
	}
}
