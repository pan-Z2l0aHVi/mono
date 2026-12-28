package service

import (
	"context"
	"encoding/json"
	"errors"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/cache"
	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/feedproxy"
	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/miniflux"
	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/source"
)

type fakeMiniflux struct {
	mu          sync.Mutex
	feeds       []miniflux.Feed
	entriesByID map[int64]miniflux.EntriesPage
	createCalls atomic.Int32
	listCalls   atomic.Int32
	entriesCall atomic.Int32
	createErr   error
	countErr    error
	createHook  func(feedURL, user, pass string) (int64, error)
	entriesHook func(ctx context.Context, feedID int64, limit, offset int) (miniflux.EntriesPage, error)
	lastFeedURL string
	lastUser    string
	lastPass    string
	nextID      int64
}

func (f *fakeMiniflux) ListFeeds(ctx context.Context) ([]miniflux.Feed, error) {
	f.listCalls.Add(1)
	f.mu.Lock()
	defer f.mu.Unlock()
	cp := make([]miniflux.Feed, len(f.feeds))
	copy(cp, f.feeds)
	return cp, nil
}

func (f *fakeMiniflux) GetFeed(ctx context.Context, feedID int64) (miniflux.Feed, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	for _, fd := range f.feeds {
		if fd.ID == feedID {
			return fd, nil
		}
	}
	return miniflux.Feed{}, &miniflux.UpstreamError{Action: "get_feed", Status: 404}
}

func (f *fakeMiniflux) CreateFeed(ctx context.Context, feedURL, username, password string) (int64, error) {
	f.createCalls.Add(1)
	f.mu.Lock()
	f.lastFeedURL = feedURL
	f.lastUser = username
	f.lastPass = password
	if f.createHook != nil {
		hook := f.createHook
		f.mu.Unlock()
		return hook(feedURL, username, password)
	}
	if f.createErr != nil {
		err := f.createErr
		f.mu.Unlock()
		return 0, err
	}
	f.nextID++
	id := f.nextID
	f.feeds = append(f.feeds, miniflux.Feed{
		ID:        id,
		FeedURL:   feedURL,
		Title:     "Test Feed",
		SiteURL:   "https://www.bilibili.com",
		CheckedAt: time.Date(2026, 12, 28, 12, 0, 0, 0, time.UTC),
	})
	if f.entriesByID == nil {
		f.entriesByID = make(map[int64]miniflux.EntriesPage)
	}
	f.entriesByID[id] = miniflux.EntriesPage{
		Total: 1,
		Entries: []miniflux.Entry{{
			ID:          9001,
			Title:       "Hello",
			URL:         "https://www.bilibili.com/video/1",
			PublishedAt: time.Date(2026, 12, 28, 14, 0, 0, 0, time.FixedZone("CST", 8*3600)),
			ChangedAt:   time.Date(2026, 12, 28, 14, 5, 0, 0, time.FixedZone("CST", 8*3600)),
			Content:     "<p>ok</p>",
		}},
	}
	f.mu.Unlock()
	return id, nil
}

func (f *fakeMiniflux) ListFeedEntries(ctx context.Context, feedID int64, limit, offset int) (miniflux.EntriesPage, error) {
	f.entriesCall.Add(1)
	if f.entriesHook != nil {
		return f.entriesHook(ctx, feedID, limit, offset)
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	if limit == 1 && f.countErr != nil {
		return miniflux.EntriesPage{}, f.countErr
	}
	if p, ok := f.entriesByID[feedID]; ok {
		return p, nil
	}
	return miniflux.EntriesPage{Total: 0, Entries: []miniflux.Entry{}}, nil
}

func newTestNormalizer(t *testing.T) *source.Normalizer {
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
		t.Fatalf("NewNormalizer: %v", err)
	}
	return n
}

func TestGetEntriesFirstCreateSingleflightAndAllowlist(t *testing.T) {
	norm := newTestNormalizer(t)
	mf := &fakeMiniflux{nextID: 10}
	svc, err := New(Options{
		Normalizer:       norm,
		Miniflux:         mf,
		L1:               cache.NewL1(45*time.Second, 16, 1<<20),
		FeedProxyToken:   "feed-proxy-token-at-least-32-bytes-long",
		Secrets:          []string{"gw-secret-token", "feed-proxy-token-at-least-32-bytes-long", "mf-token", "rsshub-key"},
		CacheTTL:         45 * time.Second,
		UpstreamTimeout:  5 * time.Second,
		MaxResponseBytes: 1 << 20,
		MaxConcurrency:   2,
	})
	if err != nil {
		t.Fatalf("New service: %v", err)
	}

	canon, err := norm.ParseClientSource("/bilibili/popular/all?limit=20&key=ignored")
	if err != nil {
		t.Fatalf("ParseClientSource: %v", err)
	}

	// N concurrent cold requests trigger exactly 1 CreateFeed and 1 entries fetch.
	const n = 8
	var wg sync.WaitGroup
	wg.Add(n)
	errs := make(chan error, n)
	results := make(chan EntriesResult, n)
	for i := 0; i < n; i++ {
		go func() {
			defer wg.Done()
			res, e := svc.GetEntries(context.Background(), EntriesRequest{Canonical: canon, Limit: 50, Offset: 0})
			if e != nil {
				errs <- e
				return
			}
			results <- res
		}()
	}
	wg.Wait()
	close(errs)
	close(results)
	for e := range errs {
		t.Fatalf("unexpected error: %v", e)
	}

	if mf.createCalls.Load() != 1 {
		t.Fatalf("expected exactly 1 CreateFeed call, got %d", mf.createCalls.Load())
	}
	if mf.entriesCall.Load() != 1 {
		t.Fatalf("expected exactly 1 ListFeedEntries call, got %d", mf.entriesCall.Load())
	}
	if strings.Contains(mf.lastFeedURL, "key=") || strings.Contains(mf.lastFeedURL, "rsshub-key") {
		t.Fatalf("CreateFeed feed_url must not contain key: %q", mf.lastFeedURL)
	}
	if mf.lastUser != feedproxy.BasicAuthUsername || mf.lastPass != "feed-proxy-token-at-least-32-bytes-long" {
		t.Fatalf("unexpected CreateFeed basic creds: user=%q", mf.lastUser)
	}

	first := <-results
	if !strings.HasPrefix(first.ETag, `"`) || !strings.HasSuffix(first.ETag, `"`) || len(first.ETag) != 34 {
		t.Fatalf("unexpected strong ETag format: %q", first.ETag)
	}
	body := string(first.Payload)
	for _, forbidden := range []string{"feed_url", "user_id", "username", "password", "gateway:8087", "rsshub-key", "mf-token"} {
		if strings.Contains(body, forbidden) {
			t.Fatalf("response leaked forbidden field/value %q: %s", forbidden, body)
		}
	}
	var parsed map[string]any
	if err := json.Unmarshal(first.Payload, &parsed); err != nil {
		t.Fatalf("invalid JSON response: %v", err)
	}
	entries := parsed["entries"].([]any)
	entry0 := entries[0].(map[string]any)
	if entry0["published_at"] != "2026-12-28T06:00:00Z" {
		t.Fatalf("expected UTC RFC3339 published_at, got %v", entry0["published_at"])
	}
	if _, ok := entry0["enclosures"].([]any); !ok {
		t.Fatalf("enclosures must be JSON array")
	}
	if _, ok := entry0["tags"].([]any); !ok {
		t.Fatalf("tags must be JSON array")
	}
}

func TestLegacyDisabledIgnoredAndMultiCandidateSelection(t *testing.T) {
	norm := newTestNormalizer(t)

	// 1. Legacy feed on known origin -> 409 migration required.
	// External feed with key -> ignored (must NOT block!).
	mfLegacy := &fakeMiniflux{
		nextID: 10,
		feeds: []miniflux.Feed{
			{ID: 1, FeedURL: "http://rsshub:1200/legacy/route?key=old"},
			{ID: 2, FeedURL: "https://external.example/rss?key=ext"},
		},
	}
	svcLegacy, _ := New(Options{
		Normalizer:     norm,
		Miniflux:       mfLegacy,
		FeedProxyToken: "feed-proxy-token-at-least-32-bytes-long",
	})
	legacyCanon, _ := norm.ParseClientSource("/legacy/route")
	if _, err := svcLegacy.GetEntries(context.Background(), EntriesRequest{Canonical: legacyCanon, Limit: 10}); !errors.Is(err, ErrSourceMigrationRequired) {
		t.Fatalf("expected ErrSourceMigrationRequired, got %v", err)
	}
	// External feed route must NOT collide or trigger migration error.
	extCanon, _ := norm.ParseClientSource("/rss")
	if _, err := svcLegacy.GetEntries(context.Background(), EntriesRequest{Canonical: extCanon, Limit: 10}); err != nil {
		t.Fatalf("ignored external feed should not block unrelated route: %v", err)
	}

	// 2. Disabled-only canonical feed -> 409 source_disabled.
	mfDisabled := &fakeMiniflux{
		feeds: []miniflux.Feed{
			{ID: 5, FeedURL: "http://gateway:8087/disabled/route", Disabled: true},
		},
	}
	svcDisabled, _ := New(Options{
		Normalizer:     norm,
		Miniflux:       mfDisabled,
		FeedProxyToken: "feed-proxy-token-at-least-32-bytes-long",
	})
	disCanon, _ := norm.ParseClientSource("/disabled/route")
	if _, err := svcDisabled.GetEntries(context.Background(), EntriesRequest{Canonical: disCanon, Limit: 10}); !errors.Is(err, ErrSourceDisabled) {
		t.Fatalf("expected ErrSourceDisabled, got %v", err)
	}

	// 3. Multi-candidate canonical feeds select highest total.
	mfMulti := &fakeMiniflux{
		feeds: []miniflux.Feed{
			{ID: 11, FeedURL: "http://gateway:8087/multi/route?a=1&b=2", CheckedAt: time.Now().Add(-time.Hour)},
			{ID: 12, FeedURL: "http://gateway:8087/multi/route?b=2&a=1", CheckedAt: time.Now()},
		},
		entriesByID: map[int64]miniflux.EntriesPage{
			11: {Total: 50, Entries: []miniflux.Entry{{ID: 1, Title: "Winner"}}},
			12: {Total: 10, Entries: []miniflux.Entry{{ID: 2, Title: "Loser"}}},
		},
	}
	svcMulti, _ := New(Options{
		Normalizer:     norm,
		Miniflux:       mfMulti,
		FeedProxyToken: "feed-proxy-token-at-least-32-bytes-long",
	})
	multiCanon, _ := norm.ParseClientSource("/multi/route?a=1&b=2")
	res, err := svcMulti.GetEntries(context.Background(), EntriesRequest{Canonical: multiCanon, Limit: 10})
	if err != nil {
		t.Fatalf("multi-candidate failed: %v", err)
	}
	if !strings.Contains(string(res.Payload), `"Winner"`) {
		t.Fatalf("expected candidate 11 (total=50) selected, got %s", string(res.Payload))
	}

	// 4. Count error fails closed instead of guessing.
	mfMultiErr := &fakeMiniflux{
		feeds:    mfMulti.feeds,
		countErr: &miniflux.UpstreamError{Action: "list_entries", Status: 500},
	}
	svcMultiErr, _ := New(Options{
		Normalizer:     norm,
		Miniflux:       mfMultiErr,
		FeedProxyToken: "feed-proxy-token-at-least-32-bytes-long",
	})
	if _, err := svcMultiErr.GetEntries(context.Background(), EntriesRequest{Canonical: multiCanon, Limit: 10}); !errors.Is(err, ErrUpstreamError) {
		t.Fatalf("expected ErrUpstreamError on count failure, got %v", err)
	}
}

func TestMediaProxyAndSecretReflectionBlockedFailClosed(t *testing.T) {
	norm := newTestNormalizer(t)
	const secret = "rsshub-key/special+1"
	canon, _ := norm.ParseClientSource("/safe/route")

	cases := []struct {
		name  string
		entry miniflux.Entry
	}{
		{
			name:  "media proxy in content",
			entry: miniflux.Entry{ID: 1, Content: `<img src="https://read.greypan.com/proxy/abc.png">`},
		},
		{
			name:  "media proxy with explicit default port",
			entry: miniflux.Entry{ID: 5, Content: `<img src="https://read.greypan.com:443/proxy/abc.png">`},
		},
		{
			name:  "media proxy protocol relative",
			entry: miniflux.Entry{ID: 6, Content: `<img src="//read.greypan.com/proxy/abc.png">`},
		},
		{
			name:  "media proxy in enclosure",
			entry: miniflux.Entry{ID: 2, Enclosures: []miniflux.Enclosure{{URL: "https://read.greypan.com/proxy/1.mp3"}}},
		},
		{
			name:  "raw secret reflection",
			entry: miniflux.Entry{ID: 3, Content: "leak " + secret},
		},
		{
			name:  "url-encoded secret reflection",
			entry: miniflux.Entry{ID: 4, Content: "leak " + url.QueryEscape(secret)},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			mf := &fakeMiniflux{
				feeds: []miniflux.Feed{{ID: 1, FeedURL: canon.FeedURL}},
				entriesByID: map[int64]miniflux.EntriesPage{
					1: {Total: 1, Entries: []miniflux.Entry{tc.entry}},
				},
			}
			l1 := cache.NewL1(45*time.Second, 16, 1<<20)
			svc, _ := New(Options{
				Normalizer:     norm,
				Miniflux:       mf,
				L1:             l1,
				FeedProxyToken: "feed-proxy-token-at-least-32-bytes-long",
				Secrets:        []string{secret},
			})
			if _, err := svc.GetEntries(context.Background(), EntriesRequest{Canonical: canon, Limit: 10}); !errors.Is(err, ErrUpstreamError) {
				t.Fatalf("expected ErrUpstreamError, got %v", err)
			}
			if count, _ := l1.Stats(); count != 0 {
				t.Fatalf("blocked response must not be cached")
			}
		})
	}
}

func TestShutdownRejectsNewTasksAndWaitsWithoutRace(t *testing.T) {
	norm := newTestNormalizer(t)
	started := make(chan struct{})
	release := make(chan struct{})

	mf := &fakeMiniflux{
		feeds: []miniflux.Feed{{ID: 1, FeedURL: "http://gateway:8087/slow/route"}},
		entriesHook: func(ctx context.Context, feedID int64, limit, offset int) (miniflux.EntriesPage, error) {
			close(started)
			<-release
			return miniflux.EntriesPage{Total: 0, Entries: []miniflux.Entry{}}, nil
		},
	}
	svc, _ := New(Options{
		Normalizer:     norm,
		Miniflux:       mf,
		FeedProxyToken: "feed-proxy-token-at-least-32-bytes-long",
	})
	canon, _ := norm.ParseClientSource("/slow/route")

	var wg sync.WaitGroup
	wg.Add(1)
	go func() {
		defer wg.Done()
		_, _ = svc.GetEntries(context.Background(), EntriesRequest{Canonical: canon, Limit: 10})
	}()

	<-started
	svc.BeginShutdown()

	if _, err := svc.GetEntries(context.Background(), EntriesRequest{Canonical: canon, Limit: 10}); !errors.Is(err, ErrShuttingDown) {
		t.Fatalf("expected ErrShuttingDown after BeginShutdown, got %v", err)
	}

	waitDone := make(chan bool, 1)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		waitDone <- svc.WaitShutdown(ctx)
	}()

	close(release)
	if ok := <-waitDone; !ok {
		t.Fatalf("WaitShutdown timed out")
	}
	wg.Wait()
}

type stubL2 struct {
	mu   sync.Mutex
	data map[string][]byte
	gets atomic.Int32
}

func (s *stubL2) Get(_ context.Context, key string) ([]byte, bool, error) {
	s.gets.Add(1)
	s.mu.Lock()
	defer s.mu.Unlock()
	v, ok := s.data[key]
	return v, ok, nil
}
func (s *stubL2) Set(_ context.Context, key string, val []byte, _ time.Duration) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.data[key] = val
	return nil
}
func (s *stubL2) Delete(_ context.Context, key string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.data, key)
	return nil
}
func (s *stubL2) Ping(_ context.Context) error { return nil }
func (s *stubL2) Close() error                 { return nil }

func TestGetEntriesL2HitBackfillsL1(t *testing.T) {
	norm := newTestNormalizer(t)
	mf := &fakeMiniflux{}
	l1 := cache.NewL1(45*time.Second, 16, 1<<20)
	canon, _ := norm.ParseClientSource("/l2/route")
	key := canon.Key + "\n10\n0"
	payload := []byte(`{"source":"https://rss.greypan.com/l2/route","feed":{"id":1,"title":"L2"},"entries":[],"total":0,"limit":10,"offset":0}`)
	l2 := &stubL2{data: map[string][]byte{key: payload}}

	svc, _ := New(Options{
		Normalizer:     norm,
		Miniflux:       mf,
		L1:             l1,
		L2:             l2,
		FeedProxyToken: "feed-proxy-token-at-least-32-bytes-long",
	})

	// First request hits L2 (no Miniflux call) and backfills L1.
	res1, err := svc.GetEntries(context.Background(), EntriesRequest{Canonical: canon, Limit: 10, Offset: 0})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if string(res1.Payload) != string(payload) || mf.listCalls.Load() != 0 {
		t.Fatalf("expected L2 hit without Miniflux call")
	}

	// Second request hits L1 directly (L2 gets stays 1).
	res2, err := svc.GetEntries(context.Background(), EntriesRequest{Canonical: canon, Limit: 10, Offset: 0})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if res2.ETag != res1.ETag || l2.gets.Load() != 1 {
		t.Fatalf("expected second request served from L1, l2 gets=%d", l2.gets.Load())
	}
}
