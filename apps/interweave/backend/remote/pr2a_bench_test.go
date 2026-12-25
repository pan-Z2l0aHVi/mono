package remote

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func BenchmarkFaviconParallelProbe(b *testing.B) {
	// 1x1 PNG
	pngBytes := []byte{
		0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n',
		0x00, 0x00, 0x00, 0x0d, 'I', 'H', 'D', 'R',
		0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
		0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
		0x00, 0x00, 0x00, 0x0a, 'I', 'D', 'A', 'T',
		0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01,
		0x0d, 0x0a, 0x2d, 0xb4,
		0x00, 0x00, 0x00, 0x00, 'I', 'E', 'N', 'D', 0xae, 0x42, 0x60, 0x82,
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/":
			w.Header().Set("Content-Type", "text/html")
			_, _ = w.Write([]byte(`<html><head>
				<link rel="apple-touch-icon" sizes="180x180" href="/slow1.png">
				<link rel="icon" sizes="128x128" href="/slow2.png">
				<link rel="icon" sizes="64x64" href="/slow3.png">
				<link rel="icon" sizes="32x32" href="/fast.png">
			</head><body>ok</body></html>`))
		case "/slow1.png", "/slow2.png", "/slow3.png":
			select {
			case <-time.After(40 * time.Millisecond):
				http.NotFound(w, r)
			case <-r.Context().Done():
			}
		case "/fast.png":
			time.Sleep(5 * time.Millisecond)
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write(pngBytes)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	fetcher := NewFetcher(WithTransport(srv.Client().Transport))
	ctx := context.Background()

	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		data, _, err := fetcher.FetchWebFavicon(ctx, srv.URL+"/")
		if err != nil || len(data) == 0 {
			b.Fatalf("FetchWebFavicon failed: err=%v len=%d", err, len(data))
		}
	}
}
