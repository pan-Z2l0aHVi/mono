package service

import (
	"context"
	"errors"
	"sync/atomic"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/miniflux"
	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/source"
)

type blockingMinifluxStub struct {
	listCalls atomic.Int32
	listFn    func(ctx context.Context) ([]miniflux.Feed, error)
}

func (s *blockingMinifluxStub) ListFeeds(ctx context.Context) ([]miniflux.Feed, error) {
	s.listCalls.Add(1)
	if s.listFn != nil {
		return s.listFn(ctx)
	}
	return nil, nil
}

func (s *blockingMinifluxStub) CreateFeed(context.Context, string, string, string) (int64, error) {
	return 0, errors.New("not implemented")
}

func (s *blockingMinifluxStub) GetFeed(context.Context, int64) (miniflux.Feed, error) {
	return miniflux.Feed{}, errors.New("not implemented")
}

func (s *blockingMinifluxStub) ListFeedEntries(context.Context, int64, miniflux.ListEntriesOptions) (miniflux.EntriesPage, error) {
	return miniflux.EntriesPage{}, errors.New("not implemented")
}

func TestActiveSourcesNonBlockingCooldownAndShutdown(t *testing.T) {
	norm, err := source.NewNormalizer(source.Options{
		PublicBaseURL:         "https://rss.greypan.com",
		RSSHubBaseURL:         "http://rsshub:1200",
		FeedProxyBaseURL:      "http://gateway:8087",
		MinifluxBaseURL:       "http://miniflux:8080",
		MinifluxPublicBaseURL: "https://read.greypan.com",
	})
	if err != nil {
		t.Fatalf("NewNormalizer: %v", err)
	}

	started := make(chan struct{})
	release := make(chan struct{})
	stub := &blockingMinifluxStub{
		listFn: func(ctx context.Context) ([]miniflux.Feed, error) {
			close(started)
			<-release
			return []miniflux.Feed{
				{ID: 1, FeedURL: "http://gateway:8087/zhihu/hot", Title: "Zhihu Hot", SiteURL: "https://zhihu.com/hot", Disabled: false},
				{ID: 2, FeedURL: "http://gateway:8087/disabled/route", Title: "Disabled", Disabled: true},
				{ID: 3, FeedURL: "http://rsshub:1200/legacy/route", Title: "Legacy", Disabled: false},
			}, nil
		},
	}

	svc, err := New(Options{
		Normalizer:     norm,
		Miniflux:       stub,
		FeedProxyToken: "feed-proxy-token-at-least-32-bytes-long",
		Secrets:        []string{"feed-proxy-token-at-least-32-bytes-long"},
	})
	if err != nil {
		t.Fatalf("service.New: %v", err)
	}

	// First call returns immediately (non-blocking) while ListFeeds is blocked.
	t0 := time.Now()
	sources, gen := svc.ActiveSources(context.Background())
	if elapsed := time.Since(t0); elapsed > 200*time.Millisecond {
		t.Fatalf("ActiveSources blocked for %v", elapsed)
	}
	if len(sources) != 0 || gen != 0 {
		t.Fatalf("expected empty initial snapshot, got len=%d gen=%d", len(sources), gen)
	}

	// Prove background refresh actually started.
	select {
	case <-started:
	case <-time.After(2 * time.Second):
		t.Fatal("background registry refresh did not start")
	}
	close(release)

	// Wait until generation advances and verify enabled canonical feed is exported while disabled/legacy are omitted.
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		sources, gen = svc.ActiveSources(context.Background())
		if gen > 0 {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if gen == 0 {
		t.Fatal("expected registry generation to increment after refresh")
	}
	if len(sources) != 1 || sources[0].Source != "/zhihu/hot" || sources[0].Platform != "zhihu" {
		t.Fatalf("unexpected active sources: %+v", sources)
	}

	// Shutdown completes cleanly.
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	if !svc.WaitShutdown(ctx) {
		t.Fatal("WaitShutdown timed out")
	}
}

func TestActiveSourcesRefreshFailureCooldown(t *testing.T) {
	norm, err := source.NewNormalizer(source.Options{
		PublicBaseURL:         "https://rss.greypan.com",
		RSSHubBaseURL:         "http://rsshub:1200",
		FeedProxyBaseURL:      "http://gateway:8087",
		MinifluxBaseURL:       "http://miniflux:8080",
		MinifluxPublicBaseURL: "https://read.greypan.com",
	})
	if err != nil {
		t.Fatalf("NewNormalizer: %v", err)
	}

	failedDone := make(chan struct{})
	stub := &blockingMinifluxStub{
		listFn: func(ctx context.Context) ([]miniflux.Feed, error) {
			defer func() {
				select {
				case <-failedDone:
				default:
					close(failedDone)
				}
			}()
			return nil, errors.New("miniflux down")
		},
	}

	svc, err := New(Options{
		Normalizer:     norm,
		Miniflux:       stub,
		FeedProxyToken: "feed-proxy-token-at-least-32-bytes-long",
	})
	if err != nil {
		t.Fatalf("service.New: %v", err)
	}

	svc.ActiveSources(context.Background())
	select {
	case <-failedDone:
	case <-time.After(2 * time.Second):
		t.Fatal("first failing refresh did not run")
	}

	// Wait briefly for cooldown to be recorded, then invoke ActiveSources again.
	deadline := time.Now().Add(time.Second)
	for time.Now().Before(deadline) {
		svc.registryCooldownMu.Lock()
		inCooldown := !svc.registryCooldownUntil.IsZero()
		svc.registryCooldownMu.Unlock()
		if inCooldown {
			break
		}
		time.Sleep(5 * time.Millisecond)
	}

	svc.ActiveSources(context.Background())
	svc.ActiveSources(context.Background())

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	if !svc.WaitShutdown(ctx) {
		t.Fatal("WaitShutdown timed out")
	}

	if calls := stub.listCalls.Load(); calls != 1 {
		t.Fatalf("expected cooldown to suppress retries, got %d ListFeeds calls", calls)
	}
}
