package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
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
	listHook    func(ctx context.Context) ([]miniflux.Feed, error)
	createHook  func(ctx context.Context, feedURL, user, pass string) (int64, error)
	entriesHook func(ctx context.Context, feedID int64, limit, offset int) (miniflux.EntriesPage, error)
	lastFeedURL string
	lastUser    string
	lastPass    string
	nextID      int64
}

func (f *fakeMiniflux) ListFeeds(ctx context.Context) ([]miniflux.Feed, error) {
	f.listCalls.Add(1)
	if f.listHook != nil {
		return f.listHook(ctx)
	}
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
		return hook(ctx, feedURL, username, password)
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
	entered := make(chan struct{})
	release := make(chan struct{})
	var mf *fakeMiniflux
	mf = &fakeMiniflux{
		nextID: 10,
		entriesHook: func(ctx context.Context, feedID int64, limit, offset int) (miniflux.EntriesPage, error) {
			select {
			case <-entered:
			default:
				close(entered)
			}
			<-release
			mf.mu.Lock()
			defer mf.mu.Unlock()
			return mf.entriesByID[feedID], nil
		},
	}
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
	var readyWG sync.WaitGroup
	readyWG.Add(n)
	start := make(chan struct{})
	var wg sync.WaitGroup
	wg.Add(n)
	errs := make(chan error, n)
	results := make(chan EntriesResult, n)
	for i := 0; i < n; i++ {
		go func() {
			defer wg.Done()
			readyWG.Done()
			<-start
			res, e := svc.GetEntries(context.Background(), EntriesRequest{Canonical: canon, Limit: 50, Offset: 0})
			if e != nil {
				errs <- e
				return
			}
			results <- res
		}()
	}
	readyWG.Wait()
	close(start)
	select {
	case <-entered:
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for singleflight leader to reach ListFeedEntries")
	}
	close(release)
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

func TestGetEntriesLatecomerHitsL1InsideSingleflightEvenWhenSemaphoreFull(t *testing.T) {
	norm := newTestNormalizer(t)
	mf := &fakeMiniflux{}
	l1 := cache.NewL1(45*time.Second, 16, 1<<20)
	canon, _ := norm.ParseClientSource("/race/l1")
	cacheKey := canon.Key + "\n50\n0"

	// Pre-populate L1 as if an earlier leader just finished and wrote L1 before a latecomer
	// (which already missed outer L1) entered doShared.
	payload := []byte(`{"source":"https://rss.greypan.com/race/l1","feed":{"id":1,"title":"Cached"},"entries":[],"total":0,"limit":50,"offset":0}`)
	etag := computeETag(payload)
	l2MissThenPopulate := &stubL2{data: map[string][]byte{}}

	// Use a custom L2 hook: outer L1 misses, L2 misses while simulating leader finishing and
	// populating L1 + saturating sourceSem right before doShared runs.
	svc, err := New(Options{
		Normalizer:     norm,
		Miniflux:       mf,
		L1:             l1,
		L2:             l2MissThenPopulate,
		FeedProxyToken: "feed-proxy-token-at-least-32-bytes-long",
		MaxConcurrency: 1,
	})
	if err != nil {
		t.Fatalf("New service: %v", err)
	}
	l2MissThenPopulate.onGet = func() {
		l1.Set(cacheKey, cache.Item{Payload: payload, ETag: etag})
		// Occupy the sole sourceSem slot so any attempt to acquire sourceSem would fail with ErrServiceBusy.
		svc.sourceSem <- struct{}{}
	}
	defer func() {
		select {
		case <-svc.sourceSem:
		default:
		}
	}()

	res, err := svc.GetEntries(context.Background(), EntriesRequest{Canonical: canon, Limit: 50, Offset: 0})
	if err != nil {
		t.Fatalf("latecomer should hit L1 inside doShared before acquiring sourceSem, got err: %v", err)
	}
	if string(res.Payload) != string(payload) || res.ETag != etag || !res.HasMaxAge || res.MaxAge <= 0 {
		t.Fatalf("unexpected L1 hit result: etag=%q hasMaxAge=%v maxAge=%v", res.ETag, res.HasMaxAge, res.MaxAge)
	}
	if mf.listCalls.Load() != 0 || mf.entriesCall.Load() != 0 {
		t.Fatalf("expected zero Miniflux calls, got list=%d entries=%d", mf.listCalls.Load(), mf.entriesCall.Load())
	}
}

func TestGetEntries404SelfHealsStaleFeed(t *testing.T) {
	norm := newTestNormalizer(t)
	canon, _ := norm.ParseClientSource("/heal/route")

	// Case 1: Feed 10 exists initially, then is deleted in Miniflux -> 404 -> refreshed + recreated as 11 -> succeeds.
	var mf *fakeMiniflux
	mf = &fakeMiniflux{
		nextID: 10,
		feeds:  []miniflux.Feed{{ID: 10, FeedURL: canon.FeedURL, Title: "Old Feed"}},
		entriesByID: map[int64]miniflux.EntriesPage{
			10: {Total: 1, Entries: []miniflux.Entry{{ID: 1, Title: "Old Entry"}}},
		},
	}
	svc, err := New(Options{
		Normalizer:     norm,
		Miniflux:       mf,
		FeedProxyToken: "feed-proxy-token-at-least-32-bytes-long",
	})
	if err != nil {
		t.Fatalf("New service: %v", err)
	}

	// Warm registry with feed 10.
	res1, err := svc.GetEntries(context.Background(), EntriesRequest{Canonical: canon, Limit: 10})
	if err != nil || !strings.Contains(string(res1.Payload), `"Old Entry"`) {
		t.Fatalf("initial fetch failed: err=%v body=%s", err, string(res1.Payload))
	}

	// Simulate out-of-band deletion of feed 10 in Miniflux.
	mf.mu.Lock()
	mf.feeds = nil
	delete(mf.entriesByID, 10)
	mf.entriesHook = func(ctx context.Context, feedID int64, limit, offset int) (miniflux.EntriesPage, error) {
		if feedID == 10 {
			return miniflux.EntriesPage{}, &miniflux.UpstreamError{Action: "list_entries", Status: http.StatusNotFound}
		}
		mf.mu.Lock()
		defer mf.mu.Unlock()
		return mf.entriesByID[feedID], nil
	}
	mf.mu.Unlock()

	res2, err := svc.GetEntries(context.Background(), EntriesRequest{Canonical: canon, Limit: 10})
	if err != nil {
		t.Fatalf("expected 404 self-healing to succeed, got %v", err)
	}
	if !strings.Contains(string(res2.Payload), `"Hello"`) {
		t.Fatalf("expected entries from recreated feed, got %s", string(res2.Payload))
	}
	if mf.createCalls.Load() != 1 {
		t.Fatalf("expected exactly 1 CreateFeed recreation call, got %d", mf.createCalls.Load())
	}

	// Case 2: Persistent 404 even after recreation stops after at most 1 retry (no infinite loop).
	mfAlways404 := &fakeMiniflux{
		nextID: 20,
		feeds:  []miniflux.Feed{{ID: 20, FeedURL: canon.FeedURL}},
		entriesHook: func(ctx context.Context, feedID int64, limit, offset int) (miniflux.EntriesPage, error) {
			return miniflux.EntriesPage{}, &miniflux.UpstreamError{Action: "list_entries", Status: http.StatusNotFound}
		},
	}
	svc404, _ := New(Options{
		Normalizer:     norm,
		Miniflux:       mfAlways404,
		FeedProxyToken: "feed-proxy-token-at-least-32-bytes-long",
	})
	if _, err := svc404.GetEntries(context.Background(), EntriesRequest{Canonical: canon, Limit: 10}); !errors.Is(err, ErrUpstreamError) {
		t.Fatalf("expected ErrUpstreamError when retry also returns 404, got %v", err)
	}
	if mfAlways404.entriesCall.Load() != 2 {
		t.Fatalf("expected exactly 2 ListFeedEntries calls (initial + 1 retry), got %d", mfAlways404.entriesCall.Load())
	}
}

func TestFeedRegistryRemoveCandidateAndUnappliedRefreshFailClosed(t *testing.T) {
	reg := newFeedRegistry(5*time.Minute, nil)
	reg.upsertCanonical("k1", feedCandidate{ID: 1})
	genBefore := reg.currentGeneration()

	// Removing non-existent feedID must return false and not bump generation.
	if removed := reg.removeCandidate("k1", 999); removed {
		t.Fatalf("expected false when removing absent feedID")
	}
	if reg.currentGeneration() != genBefore {
		t.Fatalf("generation must not increment on no-op removeCandidate")
	}

	// Removing existing feedID returns true and increments generation.
	if removed := reg.removeCandidate("k1", 1); !removed {
		t.Fatalf("expected true when removing existing feedID")
	}
	if reg.currentGeneration() != genBefore+1 {
		t.Fatalf("generation should increment by 1")
	}

	// ensureFeedLocked fails closed (ErrUpstreamUnavailable) if replaceIfUnchanged fails twice,
	// and never calls CreateFeed on an unapplied snapshot.
	norm := newTestNormalizer(t)
	canon, _ := norm.ParseClientSource("/concurrent/failclosed")
	var svc *Service
	mf := &fakeMiniflux{
		listHook: func(ctx context.Context) ([]miniflux.Feed, error) {
			// Simulate concurrent upsert on another key bumping generation during ListFeeds.
			svc.registry.upsertCanonical("other-key", feedCandidate{ID: 99})
			return nil, nil
		},
	}
	svc, _ = New(Options{
		Normalizer:     norm,
		Miniflux:       mf,
		FeedProxyToken: "feed-proxy-token-at-least-32-bytes-long",
	})
	if _, err := svc.GetEntries(context.Background(), EntriesRequest{Canonical: canon, Limit: 10}); !errors.Is(err, ErrUpstreamUnavailable) {
		t.Fatalf("expected ErrUpstreamUnavailable when refresh never applies, got %v", err)
	}
	if mf.createCalls.Load() != 0 {
		t.Fatalf("must not call CreateFeed on unapplied snapshot, got %d calls", mf.createCalls.Load())
	}
	if mf.listCalls.Load() != maxRegistryRefreshAttempts {
		t.Fatalf("expected %d refresh attempts, got %d", maxRegistryRefreshAttempts, mf.listCalls.Load())
	}
}

func TestCreateFeedFailureCooldownAndContextProtection(t *testing.T) {
	norm := newTestNormalizer(t)
	now := time.Date(2026, 12, 29, 10, 0, 0, 0, time.UTC)
	nowFn := func() time.Time { return now }

	// 1. Cold source CreateFeed error enters cooldown, short-circuits subsequent calls, then recovers after TTL.
	mf := &fakeMiniflux{
		nextID:    30,
		createErr: &miniflux.UpstreamError{Action: "create_feed", Status: http.StatusBadGateway},
	}
	svc, _ := New(Options{
		Normalizer:            norm,
		Miniflux:              mf,
		FeedProxyToken:        "feed-proxy-token-at-least-32-bytes-long",
		CreateFailureCooldown: 20 * time.Second,
		Now:                   nowFn,
	})
	canon, _ := norm.ParseClientSource("/cold/failing")

	if _, err := svc.GetEntries(context.Background(), EntriesRequest{Canonical: canon, Limit: 10}); !errors.Is(err, ErrUpstreamError) {
		t.Fatalf("expected ErrUpstreamError on initial CreateFeed failure, got %v", err)
	}
	if mf.createCalls.Load() != 1 || mf.listCalls.Load() != 2 {
		t.Fatalf("expected 1 CreateFeed + 2 ListFeeds on first failure, got create=%d list=%d", mf.createCalls.Load(), mf.listCalls.Load())
	}

	// Within cooldown: short-circuit without calling ListFeeds or CreateFeed.
	now = now.Add(10 * time.Second)
	if _, err := svc.GetEntries(context.Background(), EntriesRequest{Canonical: canon, Limit: 10}); !errors.Is(err, ErrUpstreamError) {
		t.Fatalf("expected cached ErrUpstreamError during cooldown, got %v", err)
	}
	if mf.createCalls.Load() != 1 || mf.listCalls.Load() != 2 {
		t.Fatalf("cooldown must short-circuit Miniflux calls, got create=%d list=%d", mf.createCalls.Load(), mf.listCalls.Load())
	}

	// After cooldown expires and upstream recovers: CreateFeed runs and succeeds.
	now = now.Add(11 * time.Second)
	mf.mu.Lock()
	mf.createErr = nil
	mf.mu.Unlock()
	if _, err := svc.GetEntries(context.Background(), EntriesRequest{Canonical: canon, Limit: 10}); err != nil {
		t.Fatalf("expected recovery after cooldown expiry, got %v", err)
	}
	if mf.createCalls.Load() != 2 {
		t.Fatalf("expected second CreateFeed after cooldown expiry, got %d", mf.createCalls.Load())
	}

	// 2. Context cancellation AND DeadlineExceeded during CreateFeed (even when wrapped as ErrUnavailable
	// like miniflux.Client.doJSON does) must skip secondary refresh and must NOT record cooldown.
	for _, tc := range []struct {
		name    string
		makeCtx func() (context.Context, context.CancelFunc)
		wantErr error
	}{
		{
			name: "canceled",
			makeCtx: func() (context.Context, context.CancelFunc) {
				ctx, cancel := context.WithCancel(context.Background())
				return ctx, cancel
			},
			wantErr: context.Canceled,
		},
		{
			name: "deadline_exceeded",
			makeCtx: func() (context.Context, context.CancelFunc) {
				return context.WithDeadline(context.Background(), time.Now().Add(-time.Second))
			},
			wantErr: context.DeadlineExceeded,
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ctx, cancel := tc.makeCtx()
			defer cancel()
			mfCtx := &fakeMiniflux{
				createHook: func(callCtx context.Context, feedURL, user, pass string) (int64, error) {
					cancel()
					return 0, fmt.Errorf("%w: transport error", miniflux.ErrUnavailable)
				},
			}
			svcCtx, _ := New(Options{
				Normalizer:            norm,
				Miniflux:              mfCtx,
				FeedProxyToken:        "feed-proxy-token-at-least-32-bytes-long",
				CreateFailureCooldown: 20 * time.Second,
				Now:                   nowFn,
			})
			cKey, _ := norm.ParseClientSource("/ctx/" + tc.name)
			_, err := svcCtx.ensureFeedLocked(ctx, cKey, false)
			if !errors.Is(err, tc.wantErr) {
				t.Fatalf("expected %v, got %v", tc.wantErr, err)
			}
			if mfCtx.listCalls.Load() != 1 {
				t.Fatalf("must skip secondary ListFeeds when ctx.Err() != nil, got %d list calls", mfCtx.listCalls.Load())
			}
			if _, cooling := svcCtx.checkCreateCooldown(cKey.Key); cooling {
				t.Fatalf("must not record cooldown on %s", tc.name)
			}
		})
	}

	// 3. Cooldown map is strictly bounded to maxCreateCooldownEntries and evicts earliest-expiring entry.
	svcBound, _ := New(Options{
		Normalizer:            norm,
		Miniflux:              &fakeMiniflux{},
		FeedProxyToken:        "feed-proxy-token-at-least-32-bytes-long",
		CreateFailureCooldown: 20 * time.Second,
		Now:                   nowFn,
	})
	for i := 0; i < maxCreateCooldownEntries+20; i++ {
		now = now.Add(time.Millisecond)
		svcBound.recordCreateCooldown(fmt.Sprintf("k-%d", i), ErrUpstreamError)
	}
	svcBound.createCooldownMu.Lock()
	size := len(svcBound.createCooldown)
	_, oldestStillPresent := svcBound.createCooldown["k-0"]
	_, newestPresent := svcBound.createCooldown[fmt.Sprintf("k-%d", maxCreateCooldownEntries+19)]
	svcBound.createCooldownMu.Unlock()
	if size != maxCreateCooldownEntries {
		t.Fatalf("expected cooldown size capped at %d, got %d", maxCreateCooldownEntries, size)
	}
	if oldestStillPresent || !newestPresent {
		t.Fatalf("expected earliest-expiring entry evicted and newest retained")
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
	mu    sync.Mutex
	data  map[string][]byte
	gets  atomic.Int32
	onGet func()
}

func (s *stubL2) Get(_ context.Context, key string) ([]byte, bool, error) {
	s.gets.Add(1)
	if s.onGet != nil {
		s.onGet()
	}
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
		CacheTTL:       45 * time.Second,
		FeedProxyToken: "feed-proxy-token-at-least-32-bytes-long",
	})

	// First request hits L2 (no Miniflux call) and backfills L1.
	res1, err := svc.GetEntries(context.Background(), EntriesRequest{Canonical: canon, Limit: 10, Offset: 0})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if string(res1.Payload) != string(payload) || mf.listCalls.Load() != 0 || !res1.HasMaxAge || res1.MaxAge != 45*time.Second {
		t.Fatalf("expected L2 hit with CacheTTL MaxAge without Miniflux call, got hasMaxAge=%v maxAge=%v", res1.HasMaxAge, res1.MaxAge)
	}

	// Second request hits L1 directly (L2 gets stays 1) with remaining MaxAge <= 45s.
	res2, err := svc.GetEntries(context.Background(), EntriesRequest{Canonical: canon, Limit: 10, Offset: 0})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if res2.ETag != res1.ETag || l2.gets.Load() != 1 || !res2.HasMaxAge || res2.MaxAge <= 0 || res2.MaxAge > 45*time.Second {
		t.Fatalf("expected second request served from L1 with remaining MaxAge, l2 gets=%d hasMaxAge=%v maxAge=%v", l2.gets.Load(), res2.HasMaxAge, res2.MaxAge)
	}
}
