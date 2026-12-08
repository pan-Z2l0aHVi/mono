package remote

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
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
