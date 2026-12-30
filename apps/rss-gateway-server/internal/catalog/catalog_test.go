package catalog

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/source"
)

func testNormalizer(t *testing.T) *source.Normalizer {
	t.Helper()
	n, err := source.NewNormalizer(source.Options{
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

func TestEmbeddedSeedsValidAndSearchable(t *testing.T) {
	n := testNormalizer(t)
	svc, err := New(Options{
		Normalizer: n,
		Secrets:    []string{"super-secret-token-123456"},
		FetchNamespace: func(context.Context) ([]rawEntry, error) {
			return nil, nil
		},
	})
	if err != nil {
		t.Fatalf("New with embedded seeds failed: %v", err)
	}

	// Default listing returns curated seeds.
	res, err := svc.SearchSources(context.Background(), SearchRequest{Limit: 10, Offset: 0})
	if err != nil {
		t.Fatalf("SearchSources default failed: %v", err)
	}
	var body struct {
		Sources []map[string]any `json:"sources"`
		Total   int              `json:"total"`
		Limit   int              `json:"limit"`
		Offset  int              `json:"offset"`
		HasMore bool             `json:"has_more"`
	}
	if err := json.Unmarshal(res.Payload, &body); err != nil {
		t.Fatalf("unmarshal response: %v", err)
	}
	if body.Total < 20 || len(body.Sources) != 10 || !body.HasMore {
		t.Fatalf("unexpected default pagination: total=%d len=%d has_more=%v", body.Total, len(body.Sources), body.HasMore)
	}
	if res.ETag == "" {
		t.Fatal("expected non-empty strong ETag")
	}

	// Chinese alias search: "川普" -> /truthsocial/user/realDonaldTrump
	resTrump, err := svc.SearchSources(context.Background(), SearchRequest{Query: "川普", Limit: 5})
	if err != nil {
		t.Fatalf("SearchSources trump failed: %v", err)
	}
	var trumpBody sourcesResponse
	if err := json.Unmarshal(resTrump.Payload, &trumpBody); err != nil {
		t.Fatalf("unmarshal trump response: %v", err)
	}
	if len(trumpBody.Sources) == 0 || trumpBody.Sources[0].Source != "/truthsocial/user/realDonaldTrump" {
		t.Fatalf("expected Trump Truth Social first, got: %+v", trumpBody.Sources)
	}

	// CJK no-space search: "知乎热榜" matches "知乎 · 热榜"
	resZhihu, err := svc.SearchSources(context.Background(), SearchRequest{Query: "知乎热榜", Limit: 5})
	if err != nil {
		t.Fatalf("SearchSources zhihu failed: %v", err)
	}
	var zhihuBody sourcesResponse
	if err := json.Unmarshal(resZhihu.Payload, &zhihuBody); err != nil {
		t.Fatalf("unmarshal zhihu response: %v", err)
	}
	if len(zhihuBody.Sources) == 0 || zhihuBody.Sources[0].Source != "/zhihu/hot" {
		t.Fatalf("expected /zhihu/hot first, got: %+v", zhihuBody.Sources)
	}
}

func TestSeedDirOverrideAppendAndSecurityGuards(t *testing.T) {
	n := testNormalizer(t)

	t.Run("override and append", func(t *testing.T) {
		dir := t.TempDir()
		content := `[
			{"source": "/zhihu/hot", "title": "知乎热榜（自定义）", "platform": "Zhihu", "aliases": ["自定义热榜"], "weight": 200},
			{"source": "/custom/feed", "title": "Custom Feed", "description": "Extra source", "site_url": "example.com/news", "aliases": ["custom"], "weight": 50}
		]`
		if err := os.WriteFile(filepath.Join(dir, "extra.json"), []byte(content), 0o600); err != nil {
			t.Fatalf("write seed file: %v", err)
		}
		svc, err := New(Options{
			Normalizer: n,
			SeedDir:    dir,
			FetchNamespace: func(context.Context) ([]rawEntry, error) {
				return nil, nil
			},
		})
		if err != nil {
			t.Fatalf("New with seed dir failed: %v", err)
		}
		res, err := svc.SearchSources(context.Background(), SearchRequest{Query: "自定义热榜", Limit: 5})
		if err != nil {
			t.Fatalf("search overridden seed: %v", err)
		}
		var out sourcesResponse
		if err := json.Unmarshal(res.Payload, &out); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		if len(out.Sources) != 1 || out.Sources[0].Title != "知乎热榜（自定义）" || out.Sources[0].Platform != "zhihu" {
			t.Fatalf("unexpected overridden seed: %+v", out.Sources)
		}

		res2, err := svc.SearchSources(context.Background(), SearchRequest{Query: "custom", Limit: 5})
		if err != nil {
			t.Fatalf("search appended seed: %v", err)
		}
		var out2 sourcesResponse
		_ = json.Unmarshal(res2.Payload, &out2)
		if len(out2.Sources) != 1 || out2.Sources[0].Source != "/custom/feed" || out2.Sources[0].SiteURL != "https://example.com/news" {
			t.Fatalf("unexpected appended seed: %+v", out2.Sources)
		}
	})

	t.Run("rejects symlink in seed dir", func(t *testing.T) {
		dir := t.TempDir()
		target := filepath.Join(t.TempDir(), "outside.json")
		_ = os.WriteFile(target, []byte(`[]`), 0o600)
		if err := os.Symlink(target, filepath.Join(dir, "link.json")); err != nil {
			t.Skipf("symlink not supported: %v", err)
		}
		if _, err := New(Options{Normalizer: n, SeedDir: dir}); err == nil {
			t.Fatal("expected symlink in CATALOG_SEED_DIR to fail")
		}
	})

	t.Run("rejects cross-file duplicate source in seed dir", func(t *testing.T) {
		dir := t.TempDir()
		_ = os.WriteFile(filepath.Join(dir, "a.json"), []byte(`[{"source":"/dup/test","title":"A"}]`), 0o600)
		_ = os.WriteFile(filepath.Join(dir, "b.json"), []byte(`[{"source":"/dup/test","title":"B"}]`), 0o600)
		if _, err := New(Options{Normalizer: n, SeedDir: dir}); err == nil {
			t.Fatal("expected duplicate source across seed dir files to fail")
		}
	})

	t.Run("rejects secret reflection without leaking secret", func(t *testing.T) {
		dir := t.TempDir()
		secret := "top-secret-key-987654"
		_ = os.WriteFile(filepath.Join(dir, "bad.json"), []byte(`[{"source":"/bad/test","title":"Leak `+secret+`"}]`), 0o600)
		_, err := New(Options{Normalizer: n, SeedDir: dir, Secrets: []string{secret}})
		if err == nil {
			t.Fatal("expected secret in seed to fail")
		}
		if strings.Contains(err.Error(), secret) {
			t.Fatalf("error message leaked secret: %v", err)
		}
	})
}

func TestNamespaceFetcherStreamingAndFilters(t *testing.T) {
	n := testNormalizer(t)
	secret := "rsshub-secret-key-abc123"

	sawKeyCh := make(chan string, 1)
	sawAcceptEncodingCh := make(chan string, 1)
	payload := `{
		"good": {
			"name": "Good Site",
			"url": "good.example.com",
			"zh": {"name": "好站", "description": "好站简介"},
			"routes": {
				"/": {"path": ["/", "/:param"], "name": "Home", "zh": {"name": "首页"}},
				"/hot": {"path": "/hot", "name": "Hot", "features": {"requireConfig": false}},
				"/opt": {"path": "/opt", "name": "Opt", "features": {"requireConfig": [{"name": "OPT", "optional": true}]}},
				"/req": {"path": "/req", "name": "Req", "features": {"requireConfig": [{"name": "KEY", "optional": false}]}},
				"/reqtrue": {"path": "/reqtrue", "name": "ReqTrue", "features": {"requireConfig": true}},
				"/reqbad": {"path": "/reqbad", "name": "ReqBad", "features": {"requireConfig": "invalid"}},
				"/anti": {"path": "/anti", "name": "Anti", "features": {"antiCrawler": true}},
				"/pup": {"path": "/pup", "name": "Pup", "features": {"requirePuppeteer": true}},
				"/nsfw": {"path": "/nsfw", "name": "NSFW", "features": {"nsfw": true}},
				"/regex": {"path": "/items/:id(\\d+)", "name": "Regex"},
				"/plus": {"path": "/items/+", "name": "Plus"},
				"/dirty": {"path": "/dirty", "name": "Leak ` + secret + `"},
				"/badsite": {"path": "/badsite", "name": "BadSite", "url": "javascript:alert(1)"},
				"/miniflux-site": {"path": "/miniflux-site", "name": "MinifluxSite", "url": "https://read.greypan.com/feeds"}
			}
		},
		"transform": {
			"name": "Blocked Prefix",
			"routes": {
				"/rss": {"path": "/rss", "name": "Blocked"}
			}
		}
	}`

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		sawKeyCh <- r.URL.Query().Get("key")
		sawAcceptEncodingCh <- r.Header.Get("Accept-Encoding")
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(payload))
	}))
	defer srv.Close()

	fetcher := newNamespaceFetcher(namespaceFetcherOptions{
		RSSHubBaseURL: srv.URL,
		AccessKey:     secret,
		Timeout:       5 * time.Second,
		MaxBytes:      1 << 20,
		Normalizer:    n,
		SecretsRaw:    []string{secret},
		SecretForms:   source.BuildSecretForms([]string{secret}),
	})

	entries, err := fetcher.Fetch(context.Background())
	if err != nil {
		t.Fatalf("Fetch failed: %v", err)
	}
	if sawKey := <-sawKeyCh; sawKey != secret {
		t.Fatalf("expected access key query param, got %q", sawKey)
	}
	if sawAcceptEncoding := <-sawAcceptEncodingCh; sawAcceptEncoding != "identity" {
		t.Fatalf("expected Accept-Encoding: identity, got %q", sawAcceptEncoding)
	}

	got := make(map[string]rawEntry, len(entries))
	for _, e := range entries {
		got[e.Source] = e
	}

	expectedAllowed := []string{"/good", "/good/hot", "/good/opt", "/good/badsite", "/good/miniflux-site"}
	for _, k := range expectedAllowed {
		if _, ok := got[k]; !ok {
			t.Fatalf("expected route %s to be included; got keys: %v", k, got)
		}
	}
	expectedExcluded := []string{
		"/good/req", "/good/reqtrue", "/good/reqbad",
		"/good/anti", "/good/pup", "/good/nsfw",
		"/good/regex", "/good/plus", "/good/dirty",
		"/transform/rss",
	}
	for _, k := range expectedExcluded {
		if _, ok := got[k]; ok {
			t.Fatalf("expected route %s to be filtered out", k)
		}
	}

	if got["/good"].Title != "好站 · 首页" || got["/good"].SiteURL != "https://good.example.com" {
		t.Fatalf("unexpected /good entry: %+v", got["/good"])
	}
	if got["/good/badsite"].SiteURL != "" {
		t.Fatalf("expected javascript: site_url to be omitted, got %q", got["/good/badsite"].SiteURL)
	}
	if got["/good/miniflux-site"].SiteURL != "" {
		t.Fatalf("expected miniflux origin site_url to be omitted, got %q", got["/good/miniflux-site"].SiteURL)
	}
}

func TestNamespaceFetcherGuardsEncodingSizeAndErrorRedaction(t *testing.T) {
	n := testNormalizer(t)
	secret := "rsshub-key-do-not-leak-999"

	t.Run("rejects non-identity Content-Encoding", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Add("Content-Encoding", "identity, gzip")
			_, _ = w.Write([]byte(`{}`))
		}))
		defer srv.Close()

		f := newNamespaceFetcher(namespaceFetcherOptions{
			RSSHubBaseURL: srv.URL,
			AccessKey:     secret,
			Normalizer:    n,
		})
		if _, err := f.Fetch(context.Background()); !errors.Is(err, errNamespaceEncoded) {
			t.Fatalf("expected errNamespaceEncoded, got %v", err)
		}
	})

	t.Run("rejects oversized body", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			_, _ = w.Write([]byte(`{"a":{"name":"` + strings.Repeat("x", 512) + `","routes":{"/":{"name":"r"}}}}`))
		}))
		defer srv.Close()

		f := newNamespaceFetcher(namespaceFetcherOptions{
			RSSHubBaseURL: srv.URL,
			AccessKey:     secret,
			MaxBytes:      128,
			Normalizer:    n,
		})
		if _, err := f.Fetch(context.Background()); !errors.Is(err, errNamespaceTooLarge) {
			t.Fatalf("expected errNamespaceTooLarge, got %v", err)
		}
	})

	t.Run("rejects trailing garbage after top-level json", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			_, _ = w.Write([]byte(`{} trailing`))
		}))
		defer srv.Close()

		f := newNamespaceFetcher(namespaceFetcherOptions{
			RSSHubBaseURL: srv.URL,
			AccessKey:     secret,
			Normalizer:    n,
		})
		if _, err := f.Fetch(context.Background()); !errors.Is(err, errNamespaceInvalidJSON) {
			t.Fatalf("expected errNamespaceInvalidJSON, got %v", err)
		}
	})

	t.Run("rejects non-200 status", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusForbidden)
		}))
		defer srv.Close()

		f := newNamespaceFetcher(namespaceFetcherOptions{
			RSSHubBaseURL: srv.URL,
			AccessKey:     secret,
			Normalizer:    n,
		})
		if _, err := f.Fetch(context.Background()); !errors.Is(err, errNamespaceStatus) {
			t.Fatalf("expected errNamespaceStatus, got %v", err)
		}
	})

	t.Run("redacts access key on network error", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
		closedURL := srv.URL
		srv.Close()

		f := newNamespaceFetcher(namespaceFetcherOptions{
			RSSHubBaseURL: closedURL,
			AccessKey:     secret,
			Timeout:       time.Second,
			Normalizer:    n,
		})
		_, err := f.Fetch(context.Background())
		if err == nil {
			t.Fatal("expected error from closed server")
		}
		if strings.Contains(err.Error(), secret) {
			t.Fatalf("error leaked access key: %v", err)
		}
	})
}

func TestServiceMergePrioritySearchAndGracefulShutdown(t *testing.T) {
	n := testNormalizer(t)

	startedCh := make(chan struct{})
	releaseCh := make(chan struct{})
	var fetchCalls atomic.Int32

	svc, err := New(Options{
		Normalizer:      n,
		RefreshInterval: time.Hour,
		ActiveSources: func(context.Context) ([]ActiveSource, uint64) {
			return []ActiveSource{
				{
					Source:      "/mf/only",
					Title:       "Miniflux Only Feed",
					Description: "Active in Miniflux",
					SiteURL:     "https://mf.example.com",
					Platform:    "MF",
				},
				{
					Source:      "/zhihu/hot",
					Title:       "Miniflux Zhihu Title",
					Description: "Miniflux desc",
				},
			}, 1
		},
		FetchNamespace: func(ctx context.Context) ([]rawEntry, error) {
			call := fetchCalls.Add(1)
			if call == 1 {
				close(startedCh)
				select {
				case <-releaseCh:
					return []rawEntry{
						{
							Source:      "/rsshub/only",
							Title:       "RSSHub Discovered",
							Description: "From namespace",
							Platform:    "rsshub",
							Aliases:     []string{"discovered"},
							Tier:        tierRSSHub,
						},
					}, nil
				case <-ctx.Done():
					return nil, ctx.Err()
				}
			}
			return nil, errors.New("unexpected")
		},
	})
	if err != nil {
		t.Fatalf("New failed: %v", err)
	}

	// Idempotent Start + prove in-flight fetch actually started before releasing.
	svc.Start()
	svc.Start()
	select {
	case <-startedCh:
	case <-time.After(2 * time.Second):
		t.Fatal("background refresh did not start")
	}
	close(releaseCh)

	// Poll deterministically until RSSHub route appears in snapshot.
	deadline := time.Now().Add(2 * time.Second)
	foundRSSHub := false
	for time.Now().Before(deadline) {
		res, err := svc.SearchSources(context.Background(), SearchRequest{Query: "discovered", Limit: 5})
		if err != nil {
			t.Fatalf("search failed: %v", err)
		}
		var out sourcesResponse
		_ = json.Unmarshal(res.Payload, &out)
		if len(out.Sources) == 1 && out.Sources[0].Source == "/rsshub/only" {
			foundRSSHub = true
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if !foundRSSHub {
		t.Fatal("RSSHub namespace entry never appeared in catalog snapshot")
	}

	// Verify seed > miniflux merge priority on /zhihu/hot and Miniflux-only entry presence.
	resMF, err := svc.SearchSources(context.Background(), SearchRequest{Query: "miniflux only", Limit: 5})
	if err != nil {
		t.Fatalf("search miniflux failed: %v", err)
	}
	var outMF sourcesResponse
	_ = json.Unmarshal(resMF.Payload, &outMF)
	if len(outMF.Sources) != 1 || outMF.Sources[0].Source != "/mf/only" || outMF.Sources[0].Platform != "mf" {
		t.Fatalf("unexpected miniflux search result: %+v", outMF.Sources)
	}

	resZhihu, err := svc.SearchSources(context.Background(), SearchRequest{Query: "zhihu hot", Limit: 5})
	if err != nil {
		t.Fatalf("search zhihu failed: %v", err)
	}
	var outZhihu sourcesResponse
	_ = json.Unmarshal(resZhihu.Payload, &outZhihu)
	if len(outZhihu.Sources) == 0 || outZhihu.Sources[0].Title != "知乎 · 热榜" {
		t.Fatalf("expected seed title to take priority over miniflux, got: %+v", outZhihu.Sources)
	}

	// Concurrent reads under -race.
	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for j := 0; j < 20; j++ {
				if _, err := svc.SearchSources(context.Background(), SearchRequest{Query: "github", Limit: 5}); err != nil {
					t.Errorf("concurrent search error: %v", err)
				}
			}
		}()
	}
	wg.Wait()

	// Graceful shutdown completes promptly.
	shutCtx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	if !svc.WaitShutdown(shutCtx) {
		t.Fatal("WaitShutdown timed out")
	}
}

func TestParseQueryValidation(t *testing.T) {
	if tokens, err := ParseQuery("   "); err != nil || len(tokens) != 0 {
		t.Fatalf("expected empty tokens for whitespace, got %v, %v", tokens, err)
	}
	if tokens, err := ParseQuery("知乎\u3000热榜 知乎"); err != nil || len(tokens) != 2 {
		t.Fatalf("expected 2 deduplicated tokens with full-width space, got %v, %v", tokens, err)
	}
	if _, err := ParseQuery("bad\x00query"); !errors.Is(err, ErrInvalidQuery) {
		t.Fatalf("expected ErrInvalidQuery for control char, got %v", err)
	}
	if _, err := ParseQuery(strings.Repeat("a", MaxQueryRunes+1)); !errors.Is(err, ErrInvalidQuery) {
		t.Fatalf("expected ErrInvalidQuery for >128 runes, got %v", err)
	}
	tooMany := "t1 t2 t3 t4 t5 t6 t7 t8 t9 t10 t11 t12 t13 t14 t15 t16 t17"
	if _, err := ParseQuery(tooMany); !errors.Is(err, ErrInvalidQuery) {
		t.Fatalf("expected ErrInvalidQuery for >16 tokens, got %v", err)
	}
}

func TestCurrentSnapshotNeverRegressesAcrossAxes(t *testing.T) {
	n := testNormalizer(t)

	var mfGen atomic.Uint64
	mfGen.Store(2)

	svc, err := New(Options{
		Normalizer: n,
		ActiveSources: func(context.Context) ([]ActiveSource, uint64) {
			g := mfGen.Load()
			if g == 2 {
				return []ActiveSource{{Source: "/mf/gen2", Title: "MF Gen2"}}, 2
			}
			return []ActiveSource{{Source: "/mf/gen1", Title: "MF Gen1"}}, 1
		},
		FetchNamespace: func(context.Context) ([]rawEntry, error) {
			return []rawEntry{{Source: "/rh/gen2", Title: "RH Gen2", Platform: "rh", Tier: tierRSSHub}}, nil
		},
	})
	if err != nil {
		t.Fatalf("New failed: %v", err)
	}

	// Advance RSSHub to gen 1 and Miniflux to gen 2.
	if !svc.refreshOnce(context.Background()) {
		t.Fatal("refreshOnce failed")
	}
	snap1 := svc.currentSnapshot(context.Background())
	if snap1.rsshubGen != 1 || snap1.minifluxGen != 2 {
		t.Fatalf("unexpected snap1 gens: (%d, %d)", snap1.rsshubGen, snap1.minifluxGen)
	}

	// Simulate stale Miniflux reader returning gen 1 while RSSHub advances to gen 2.
	mfGen.Store(1)
	if !svc.refreshOnce(context.Background()) {
		t.Fatal("second refreshOnce failed")
	}
	snap2 := svc.currentSnapshot(context.Background())
	if snap2.rsshubGen != 2 || snap2.minifluxGen != 2 {
		t.Fatalf("expected monotonic (2, 2), got (%d, %d)", snap2.rsshubGen, snap2.minifluxGen)
	}
}
