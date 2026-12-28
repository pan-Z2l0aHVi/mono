package source

import (
	"strings"
	"testing"
)

func testNormalizer(t *testing.T) *Normalizer {
	t.Helper()
	n, err := NewNormalizer(Options{
		PublicBaseURL:         "https://rss.greypan.com",
		RSSHubBaseURL:         "http://rsshub:1200",
		FeedProxyBaseURL:      "http://gateway:8087",
		MinifluxBaseURL:       "http://miniflux:8080",
		MinifluxPublicBaseURL: "https://read.greypan.com",
		BlockedPrefixes:       []string{"/transform", "/rsshub/transform"},
	})
	if err != nil {
		t.Fatalf("NewNormalizer failed: %v", err)
	}
	return n
}

func TestParseClientSourceCanonicalEquivalence(t *testing.T) {
	n := testNormalizer(t)

	equiv := []string{
		"/bilibili/popular/all?limit=20&b=2&a=1&key=secret1&token=tok1",
		"/bilibili/popular/all/?a=1&b=2&limit=20",
		"https://rss.greypan.com/bilibili/popular/all?limit=20&a=1&b=2&key=other",
		"https://RSS.GREYPAN.COM:443/bilibili/popular/all/?limit=20&a=1&b=2",
		"http://rsshub:1200//bilibili//popular/all/?b=2&limit=20&a=1&token=abc",
	}

	var expected Canonical
	for i, raw := range equiv {
		got, err := n.ParseClientSource(raw)
		if err != nil {
			t.Fatalf("case %d (%q) failed: %v", i, raw, err)
		}
		if strings.Contains(got.FeedURL, "key=") || strings.Contains(got.FeedURL, "token=") {
			t.Fatalf("FeedURL must never contain secrets: %q", got.FeedURL)
		}
		if strings.Contains(got.PublicURL, "key=") || strings.Contains(got.PublicURL, "token=") {
			t.Fatalf("PublicURL must never contain secrets: %q", got.PublicURL)
		}
		if i == 0 {
			expected = got
			continue
		}
		if got != expected {
			t.Fatalf("case %d (%q) mismatch:\n got: %+v\nwant: %+v", i, raw, got, expected)
		}
	}

	if expected.Key != "/bilibili/popular/all?a=1&b=2&limit=20" {
		t.Fatalf("unexpected key: %q", expected.Key)
	}
	if expected.FeedURL != "http://gateway:8087/bilibili/popular/all?a=1&b=2&limit=20" {
		t.Fatalf("unexpected FeedURL: %q", expected.FeedURL)
	}
	if expected.PublicURL != "https://rss.greypan.com/bilibili/popular/all?a=1&b=2&limit=20" {
		t.Fatalf("unexpected PublicURL: %q", expected.PublicURL)
	}
}

func TestParseClientSourcePreservesDuplicateQueryValueOrder(t *testing.T) {
	n := testNormalizer(t)
	got, err := n.ParseClientSource("/route/items?z=last&tag=beta&tag=alpha")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if got.Query != "tag=beta&tag=alpha&z=last" {
		t.Fatalf("unexpected query: %q", got.Query)
	}
}

func TestParseClientSourceRejections(t *testing.T) {
	n := testNormalizer(t)

	cases := []struct {
		name string
		raw  string
	}{
		{"empty", "   "},
		{"root path", "/"},
		{"double slash path cleans to root", "///"},
		{"too long", "/" + strings.Repeat("a", MaxSourceBytes)},
		{"control char", "/route\x00/a"},
		{"newline", "/route\n/a"},
		{"protocol relative", "//evil.com/route"},
		{"wrong host", "https://evil.com/bilibili/popular/all"},
		{"lookalike host", "http://rsshub:1200.evil.com/route"},
		{"wrong port", "http://rsshub:1201/route"},
		{"wrong scheme", "http://rss.greypan.com/route"},
		{"userinfo", "https://user:pass@rss.greypan.com/route"},
		{"fragment", "https://rss.greypan.com/route#frag"},
		{"encoded question", "/route%3Fa=1"},
		{"encoded hash", "/route%23frag"},
		{"encoded slash lower", "/route%2fb"},
		{"encoded slash upper", "/route%2Fb"},
		{"encoded backslash lower", "/route%5cb"},
		{"encoded backslash upper", "/route%5Cb"},
		{"dot dot segment", "/a/../b"},
		{"encoded dot dot", "/a/%2e%2e/b"},
		{"reserved healthz", "/healthz"},
		{"reserved Healthz", "/Healthz/sub"},
		{"reserved readyz", "/readyz"},
		{"reserved metrics", "/metrics"},
		{"reserved favicon", "/favicon.ico"},
		{"reserved robots", "/robots.txt"},
		{"reserved logo", "/logo.png"},
		{"blocked transform exact", "/transform"},
		{"blocked transform child", "/transform/html"},
		{"blocked rsshub transform", "/rsshub/transform/json/https://example.com"},
		{"bad percent query", "/route?a=%ZZ"},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := n.ParseClientSource(tc.raw); err == nil {
				t.Fatalf("expected error for %q, got nil", tc.raw)
			}
		})
	}
}

func TestDoubleEncodedSlashDoesNotBypassBlockedPrefixOrTraversal(t *testing.T) {
	n := testNormalizer(t)
	got, err := n.ParseClientSource("/safe/%252f/item")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	// Literal percent sign stays percent-encoded as %252f rather than decoding to '/'.
	if !strings.Contains(got.Path, "%252f") {
		t.Fatalf("expected literal double-encoded segment preserved, got %q", got.Path)
	}
	gotTransform, err := n.ParseClientSource("/transform%252fhtml")
	if err != nil {
		// Segment boundary check treats transform%2fhtml as a distinct route name,
		// not decoded into /transform/html; ensure FeedURL keeps it encoded.
		t.Fatalf("unexpected error: %v", err)
	}
	if !strings.Contains(gotTransform.Path, "%252f") || !strings.Contains(gotTransform.FeedURL, "%252f") {
		t.Fatalf("expected encoded %%252f preserved in Path and FeedURL: path=%q feedURL=%q", gotTransform.Path, gotTransform.FeedURL)
	}
}

func TestParseFeedURLClassification(t *testing.T) {
	n := testNormalizer(t)

	cases := []struct {
		name string
		raw  string
		want FeedClassification
	}{
		{"canonical feed proxy", "http://gateway:8087/bilibili/popular/all?limit=20", FeedCanonical},
		{"legacy feed proxy with key", "http://gateway:8087/bilibili/popular/all?key=abc", FeedLegacy},
		{"legacy feed proxy with token", "http://gateway:8087/bilibili/popular/all?token=abc", FeedLegacy},
		{"legacy feed proxy with fragment", "http://gateway:8087/bilibili/popular/all#frag", FeedLegacy},
		{"legacy direct rsshub", "http://rsshub:1200/bilibili/popular/all", FeedLegacy},
		{"legacy rsshub with userinfo", "http://u:p@rsshub:1200/bilibili/popular/all", FeedLegacy},
		{"legacy public origin", "https://rss.greypan.com/bilibili/popular/all?key=abc", FeedLegacy},
		{"ignored external feed with key", "https://example.com/feed.xml?key=external-secret", FeedIgnored},
		{"ignored lookalike host", "http://rsshub:1200.evil.com/route", FeedIgnored},
		{"ignored userinfo", "http://rsshub:1200@evil.com/route", FeedIgnored},
		{"ignored malformed", "://bad", FeedIgnored},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, _, err := n.ParseFeedURL(tc.raw)
			if err != nil {
				t.Fatalf("unexpected error for %q: %v", tc.raw, err)
			}
			if got != tc.want {
				t.Fatalf("ParseFeedURL(%q) = %v, want %v", tc.raw, got, tc.want)
			}
		})
	}
}

func TestShouldOmitSiteURLAndMinifluxOriginDetection(t *testing.T) {
	n := testNormalizer(t)
	secrets := []string{"my-secret-key"}

	if !n.ShouldOmitSiteURL("https://rss.greypan.com/foo", secrets) {
		t.Fatal("expected public origin site_url omitted")
	}
	if !n.ShouldOmitSiteURL("http://miniflux:8080/feeds", secrets) {
		t.Fatal("expected miniflux origin site_url omitted")
	}
	if !n.ShouldOmitSiteURL("https://read.greypan.com/proxy/123", secrets) {
		t.Fatal("expected miniflux public origin site_url omitted")
	}
	if !n.ShouldOmitSiteURL("https://example.com/?x=my-secret-key", secrets) {
		t.Fatal("expected secret-bearing site_url omitted")
	}
	if n.ShouldOmitSiteURL("https://www.bilibili.com", secrets) {
		t.Fatal("expected external site_url allowed")
	}

	if !n.ContainsMinifluxOrigin(`<img src="https://read.greypan.com/proxy/abc/def.png">`) {
		t.Fatal("expected miniflux public origin detected in HTML")
	}
	if !n.ContainsMinifluxOrigin(`<img src="https://read.greypan.com:443/proxy/abc/def.png">`) {
		t.Fatal("expected explicit default port :443 detected in HTML")
	}
	if !n.ContainsMinifluxOrigin(`<img src="//read.greypan.com/proxy/abc/def.png">`) {
		t.Fatal("expected protocol-relative miniflux origin detected in HTML")
	}
	if !n.ContainsMinifluxOrigin(`<img src="https://read.greypan.com./proxy/abc/def.png">`) {
		t.Fatal("expected FQDN trailing-dot miniflux origin detected in HTML")
	}
	if !n.ContainsMinifluxOrigin(`<img src="https://read.greypan.com.:443/proxy/abc/def.png">`) {
		t.Fatal("expected FQDN trailing-dot + :443 miniflux origin detected in HTML")
	}
	if !n.MatchesMinifluxOrigin("https://read.greypan.com./proxy/abc/def.png") {
		t.Fatal("expected MatchesMinifluxOrigin to normalize FQDN trailing dot")
	}
	if n.ContainsMinifluxOrigin(`<img src="https://other.com//read.greypan.com/img.png">`) {
		t.Fatal("unrelated path containing //read.greypan.com must not false-positive")
	}
	if n.ContainsMinifluxOrigin(`<img src="https://read.greypan.com.evil.org/img.png">`) {
		t.Fatal("lookalike domain must not trigger miniflux origin match")
	}
	if cls, _, err := n.ParseFeedURL("http://rsshub.:1200/route"); err != nil || cls != FeedLegacy {
		t.Fatalf("expected trailing-dot rsshub origin classified as FeedLegacy, got %v %v", cls, err)
	}
}
