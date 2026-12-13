package remote

import (
	"context"
	"image/color"
	"net/http"
	"net/http/httptest"
	"testing"
)

func newGitHubPagesSPAServer(t *testing.T) *httptest.Server {
	t.Helper()
	iconPNG := makeSmallPNG(t, color.RGBA{R: 0, G: 136, B: 254, A: 255})
	spa404HTML := `<!doctype html>
<script>
  var demoApps = new Set('react-web-ui-demo vue-web-ui-demo dev-kit-demo'.split(' '))
  var segs = location.pathname.replace('/mono/', '').split('/')
  var appDir = segs[0]
  if (demoApps.has(appDir)) {
    var route = '/' + segs.slice(1).join('/') + location.search + location.hash
    location.replace('/mono/' + appDir + '/?redirect=' + encodeURIComponent(route))
  } else {
    document.title = '404'
    document.write('<h1>404</h1><p><a href="/mono/">Go home</a></p>')
  }
</script>`
	analytics404HTML := `<!doctype html>
<html>
  <head><title>404 Not Found</title></head>
  <body>
    <h1>404 Not Found</h1>
    <script>
      window.__analytics = { url: location.href, same: window.location == 'https://example.com/' }
    </script>
  </body>
</html>`
	plainRedirect404HTML := `<!doctype html>
<html>
  <head><title>404 Not Found</title></head>
  <body>
    <h1>Page Missing</h1>
    <script>
      setTimeout(function () {
        var from = location.pathname
        location.replace('/plain-site/?from=' + encodeURIComponent(from))
      }, 3000)
    </script>
  </body>
</html>`
	plainSiteHomeHTML := `<!doctype html>
<html>
  <head>
    <title>Plain Static Site</title>
    <script src="/plain-site/analytics.js"></script>
  </head>
  <body><h1>Welcome</h1><p>Not a SPA.</p></body>
</html>`
	spaEntryHTML := `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" type="image/png" href="/mono/react-web-ui-demo/bo-transparent.png" />
    <link rel="apple-touch-icon" href="/mono/react-web-ui-demo/bo-transparent.png" />
    <title>Web UI (React)</title>
    <script type="module" src="/mono/react-web-ui-demo/assets/index.js"></script>
  </head>
  <body><div id="root"></div></body>
</html>`

	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/mono/react-web-ui-demo/":
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(spaEntryHTML))
		case "/mono/react-web-ui-demo/bo-transparent.png":
			w.Header().Set("Content-Type", "image/png")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write(iconPNG)
		case "/plain-site/":
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(plainSiteHomeHTML))
		case "/plain-site/missing/page":
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.WriteHeader(http.StatusNotFound)
			_, _ = w.Write([]byte(plainRedirect404HTML))
		case "/plain-404":
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.WriteHeader(http.StatusNotFound)
			_, _ = w.Write([]byte("<!doctype html><html><body><h1>404 Not Found</h1></body></html>"))
		case "/mono/react-web-ui-demo/analytics-404":
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.WriteHeader(http.StatusNotFound)
			_, _ = w.Write([]byte(analytics404HTML))
		case "/mono/react-web-ui-demo/missing.png":
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.WriteHeader(http.StatusNotFound)
			_, _ = w.Write([]byte(spa404HTML))
		default:
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.WriteHeader(http.StatusNotFound)
			_, _ = w.Write([]byte(spa404HTML))
		}
	}))
}

func TestFetchURLResolvesGitHubPagesSPA404Redirect(t *testing.T) {
	srv := newGitHubPagesSPAServer(t)
	defer srv.Close()

	fetcher := NewFetcher()
	target := srv.URL + "/mono/react-web-ui-demo/components/dropdown"
	meta, reachability, err := fetcher.FetchURL(context.Background(), target)
	if err != nil {
		t.Fatalf("FetchURL error: %v", err)
	}
	if reachability != ReachabilityAvailable {
		t.Fatalf("expected ReachabilityAvailable, got %v", reachability)
	}
	if meta == nil || meta.Title != "Web UI (React)" {
		t.Fatalf("expected title 'Web UI (React)', got %+v", meta)
	}
	wantIcon := srv.URL + "/mono/react-web-ui-demo/bo-transparent.png"
	if meta.FaviconURL != wantIcon {
		t.Fatalf("expected FaviconURL %q, got %q", wantIcon, meta.FaviconURL)
	}
}

func TestFetchWebFaviconResolvesGitHubPagesSPA404Redirect(t *testing.T) {
	srv := newGitHubPagesSPAServer(t)
	defer srv.Close()

	fetcher := NewFetcher()
	target := srv.URL + "/mono/react-web-ui-demo/components/dropdown"
	data, iconURL, err := fetcher.FetchWebFavicon(context.Background(), target)
	if err != nil {
		t.Fatalf("FetchWebFavicon error: %v", err)
	}
	if len(data) == 0 {
		t.Fatalf("expected non-empty favicon bytes")
	}
	wantIcon := srv.URL + "/mono/react-web-ui-demo/bo-transparent.png"
	if iconURL != wantIcon {
		t.Fatalf("expected iconURL %q, got %q", wantIcon, iconURL)
	}
}

func TestFetchURLDoesNotRescueReal404OrMedia404(t *testing.T) {
	srv := newGitHubPagesSPAServer(t)
	defer srv.Close()

	fetcher := NewFetcher()
	for _, path := range []string{
		"/plain-404",
		"/plain-site/missing/page",
		"/mono/nonexistent-app/foo",
		"/mono/react-web-ui-demo/analytics-404",
		"/mono/react-web-ui-demo/missing.png",
	} {
		t.Run(path, func(t *testing.T) {
			_, reachability, err := fetcher.FetchURL(context.Background(), srv.URL+path)
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if reachability != ReachabilityUnavailable {
				t.Fatalf("expected ReachabilityUnavailable for %s, got %v", path, reachability)
			}
		})
	}
}
