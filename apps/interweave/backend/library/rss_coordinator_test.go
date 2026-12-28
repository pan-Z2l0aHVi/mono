package library_test

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

func TestRSSCoordinator_AddRefresh304AndConcurrentRemove(t *testing.T) {
	var return304 atomic.Bool
	var slowPoll atomic.Bool
	pollStarted := make(chan struct{}, 1)

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/feed.xml":
			if slowPoll.Load() {
				select {
				case pollStarted <- struct{}{}:
				default:
				}
				select {
				case <-r.Context().Done():
					return
				case <-time.After(5 * time.Second):
				}
			}
			if return304.Load() && r.Header.Get("If-None-Match") == `"v1"` {
				w.Header().Set("ETag", `"v1"`)
				w.WriteHeader(http.StatusNotModified)
				return
			}
			w.Header().Set("ETag", `"v1"`)
			w.Header().Set("Content-Type", "application/rss+xml")
			_, _ = fmt.Fprintf(w, `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>Local Feed</title>
  <item><guid>g1</guid><title>Item 1</title><link>%s/item/1</link><pubDate>Sat, 03 Jan 2026 10:00:00 GMT</pubDate></item>
  <item><guid>g2</guid><title>Item 2</title><link>%s/item/2</link><pubDate>Fri, 02 Jan 2026 10:00:00 GMT</pubDate></item>
  <item><guid>g3</guid><title>Item 3</title><link>%s/item/3</link><pubDate>Sun, 01 Jan 2026 10:00:00 GMT</pubDate></item>
</channel></rss>`, "http://"+r.Host, "http://"+r.Host, "http://"+r.Host)
		default:
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = w.Write([]byte("<html><head><title>Item Page</title></head><body>ok</body></html>"))
		}
	}))
	defer srv.Close()

	db, err := storage.Open(filepath.Join(t.TempDir(), "rss.db"))
	if err != nil {
		t.Fatalf("storage.Open: %v", err)
	}
	defer func() { _ = db.Close() }()

	fetcher := remote.NewFetcher()
	coreLib := core.NewLibrary(db, fetcher)
	coreLib.SetSafeFetcher(fetcher)

	coord := library.NewRSSCoordinator(coreLib, fetcher, fetcher)
	defer coord.Stop()

	ctx := context.Background()

	// 1. Preview feed.
	preview, err := coord.PreviewRSSFeed(ctx, srv.URL+"/feed.xml")
	if err != nil {
		t.Fatalf("PreviewRSSFeed: %v", err)
	}
	if preview.ItemCount != 3 || preview.SuggestedTagName == "" {
		t.Fatalf("unexpected preview: %+v", preview)
	}

	// 2. Add feed with initialLimit=2 and wait for initial backfill via RefreshRSSFeed (which awaits in-flight).
	added, err := coord.AddRSSFeed(ctx, core.AddRSSFeedInput{
		FeedURL:      srv.URL + "/feed.xml",
		TagName:      "LocalFeed",
		InitialLimit: 2,
	})
	if err != nil {
		t.Fatalf("AddRSSFeed: %v", err)
	}

	refreshed, err := coord.RefreshRSSFeed(ctx, added.ID)
	if err != nil {
		t.Fatalf("RefreshRSSFeed (await initial): %v", err)
	}
	if refreshed.ResourceCount != 2 {
		t.Fatalf("initial backfill count = %d, want 2 (truncated by InitialLimit=2)", refreshed.ResourceCount)
	}

	// 3. Conditional 304 refresh keeps status active and clears any prior error.
	return304.Store(true)
	after304, err := coord.RefreshRSSFeed(ctx, added.ID)
	if err != nil {
		t.Fatalf("RefreshRSSFeed 304: %v", err)
	}
	if after304.Status != storage.RSSFeedStatusActive {
		t.Fatalf("status after 304 = %q, want active", after304.Status)
	}

	// 4. Prove in-flight poll started, then concurrently RemoveRSSFeed(removeUnedited=true) and verify drain + cleanup.
	return304.Store(false)
	slowPoll.Store(true)
	refreshDone := make(chan error, 1)
	go func() {
		_, rErr := coord.RefreshRSSFeed(ctx, added.ID)
		refreshDone <- rErr
	}()

	select {
	case <-pollStarted:
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for slow poll to enter HTTP handler")
	}

	removedIDs, err := coord.RemoveRSSFeed(ctx, added.ID, true)
	if err != nil {
		t.Fatalf("RemoveRSSFeed during in-flight poll: %v", err)
	}
	if len(removedIDs) != 2 {
		t.Fatalf("removedIDs len = %d, want 2", len(removedIDs))
	}

	select {
	case <-refreshDone:
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for cancelled RefreshRSSFeed to return")
	}
}

func TestRSSCoordinator_FailedFirstPollPreservesInitialLimit(t *testing.T) {
	ctx := context.Background()
	var failFeed atomic.Bool
	failFeed.Store(true)
	var includeItem4 atomic.Bool
	var item3Probes atomic.Int32

	var srvURL string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/feed.xml" {
			if failFeed.Load() {
				w.WriteHeader(http.StatusServiceUnavailable)
				return
			}
			w.Header().Set("Content-Type", "application/rss+xml")
			items := `
  <item><guid>b1</guid><title>Item 1</title><link>` + srvURL + `/1</link><pubDate>Sun, 04 Jan 2026 10:00:00 GMT</pubDate></item>
  <item><guid>b2</guid><title>Item 2</title><link>` + srvURL + `/2</link><pubDate>Sat, 03 Jan 2026 10:00:00 GMT</pubDate></item>
  <item><guid>b3</guid><title>Item 3</title><link>` + srvURL + `/3</link><pubDate>Fri, 02 Jan 2026 10:00:00 GMT</pubDate></item>`
			if includeItem4.Load() {
				w.Header().Set("ETag", `"backoff-v2"`)
				items = `
  <item><guid>b4</guid><title>Item 4</title><link>` + srvURL + `/4</link><pubDate>Mon, 05 Jan 2026 10:00:00 GMT</pubDate></item>` + items
			} else {
				w.Header().Set("ETag", `"backoff-v1"`)
			}
			_, _ = w.Write([]byte(`<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>Backoff Feed</title><link>` + srvURL + `</link>` + items + `
</channel></rss>`))
			return
		}
		if r.URL.Path == "/3" {
			item3Probes.Add(1)
		}
		w.Header().Set("Content-Type", "text/html")
		_, _ = w.Write([]byte(`<html><head><title>OK</title></head></html>`))
	}))
	defer srv.Close()
	srvURL = srv.URL

	db, err := storage.Open(filepath.Join(t.TempDir(), "rss-backoff.db"))
	if err != nil {
		t.Fatalf("storage.Open: %v", err)
	}
	defer func() { _ = db.Close() }()

	fetcher := remote.NewFetcher()
	coreLib := core.NewLibrary(db, fetcher)
	coreLib.SetSafeFetcher(fetcher)
	coord := library.NewRSSCoordinator(coreLib, fetcher, fetcher)
	defer coord.Stop()

	feed, err := coreLib.CreateRSSFeed(ctx, srv.URL+"/feed.xml", "Backoff Feed", srv.URL, "BackoffFeed", 1800, 2)
	if err != nil {
		t.Fatalf("CreateRSSFeed: %v", err)
	}

	if _, err := coord.RefreshRSSFeed(ctx, feed.ID); err == nil {
		t.Fatalf("expected initial poll to fail on 503")
	}

	afterErr, err := coreLib.GetRSSFeed(ctx, feed.ID)
	if err != nil {
		t.Fatalf("GetRSSFeed after error: %v", err)
	}
	if afterErr.LastPolledAt != nil {
		t.Fatalf("LastPolledAt should remain nil after failed poll, got %v", *afterErr.LastPolledAt)
	}
	if afterErr.ConsecutiveErrors != 1 {
		t.Fatalf("ConsecutiveErrors = %d, want 1", afterErr.ConsecutiveErrors)
	}
	skipAfterErr, err := coreLib.ListRSSSkipKeys(ctx, feed.ID)
	if err != nil {
		t.Fatalf("ListRSSSkipKeys after error: %v", err)
	}
	if len(skipAfterErr) != 0 {
		t.Fatalf("skipKeys after failed first poll = %d, want 0", len(skipAfterErr))
	}

	failFeed.Store(false)
	afterSuccess, err := coord.RefreshRSSFeed(ctx, feed.ID)
	if err != nil {
		t.Fatalf("RefreshRSSFeed after recovery: %v", err)
	}
	if afterSuccess.ResourceCount != 2 {
		t.Fatalf("ResourceCount = %d, want 2 (InitialLimit must still apply on first successful poll)", afterSuccess.ResourceCount)
	}
	if afterSuccess.LastPolledAt == nil {
		t.Fatal("expected LastPolledAt to be set after successful poll")
	}

	// Push a new item with a fresh ETag: truncated historical item b3 must not backfill or be probed.
	includeItem4.Store(true)
	afterNext, err := coord.RefreshRSSFeed(ctx, feed.ID)
	if err != nil {
		t.Fatalf("RefreshRSSFeed with b4: %v", err)
	}
	if afterNext.ResourceCount != 3 {
		t.Fatalf("ResourceCount after pushing b4 = %d, want 3 (truncated b3 must not backfill)", afterNext.ResourceCount)
	}
	if got := item3Probes.Load(); got != 0 {
		t.Fatalf("item /3 probe count = %d, want 0", got)
	}
}

func TestRSSCoordinator_TransientProbeFailureStillCommitsWithoutSilentlyDropping(t *testing.T) {
	ctx := context.Background()

	var srvURL string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/feed.xml":
			w.Header().Set("Content-Type", "application/rss+xml")
			w.Header().Set("ETag", `"etag-probe-v1"`)
			_, _ = w.Write([]byte(`<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>Probe Graceful Feed</title><link>` + srvURL + `</link>
  <item><guid>p1</guid><title>OK Item</title><link>` + srvURL + `/ok</link></item>
  <item><guid>p2</guid><title>Flaky Item</title><link>` + srvURL + `/flaky</link></item>
</channel></rss>`))
		case "/ok":
			w.Header().Set("Content-Type", "text/html")
			_, _ = w.Write([]byte(`<html><head><title>OK</title></head></html>`))
		case "/flaky":
			if hj, ok := w.(http.Hijacker); ok {
				conn, _, err := hj.Hijack()
				if err == nil {
					_ = conn.Close()
					return
				}
			}
			w.WriteHeader(http.StatusBadGateway)
		}
	}))
	defer srv.Close()
	srvURL = srv.URL

	db, err := storage.Open(filepath.Join(t.TempDir(), "rss-probe-graceful.db"))
	if err != nil {
		t.Fatalf("storage.Open: %v", err)
	}
	defer func() { _ = db.Close() }()

	fetcher := remote.NewFetcher()
	coreLib := core.NewLibrary(db, fetcher)
	coreLib.SetSafeFetcher(fetcher)
	coord := library.NewRSSCoordinator(coreLib, fetcher, fetcher)
	defer coord.Stop()

	feed, err := coreLib.CreateRSSFeed(ctx, srv.URL+"/feed.xml", "Probe Graceful Feed", srv.URL, "ProbeGraceful", 1800, 50)
	if err != nil {
		t.Fatalf("CreateRSSFeed: %v", err)
	}

	after, err := coord.RefreshRSSFeed(ctx, feed.ID)
	if err != nil {
		t.Fatalf("RefreshRSSFeed: %v", err)
	}
	if after.ResourceCount != 2 {
		t.Fatalf("ResourceCount = %d, want 2 (transient probe failure must degrade gracefully instead of dropping)", after.ResourceCount)
	}
}

func TestRSSCoordinator_InitialLimitOverflowDoesNotBackfillOnNextPoll(t *testing.T) {
	ctx := context.Background()
	var includeItem5 atomic.Bool
	var overflowProbes atomic.Int32

	var srvURL string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/feed.xml":
			w.Header().Set("Content-Type", "application/rss+xml")
			items := `
  <item><guid>g1</guid><title>Item 1</title><link>` + srvURL + `/item/1</link><pubDate>Sun, 04 Jan 2026 10:00:00 GMT</pubDate></item>
  <item><guid>g2</guid><title>Item 2</title><link>` + srvURL + `/item/2</link><pubDate>Sat, 03 Jan 2026 10:00:00 GMT</pubDate></item>
  <item><guid>g3</guid><title>Item 3</title><link>` + srvURL + `/item/3</link><pubDate>Fri, 02 Jan 2026 10:00:00 GMT</pubDate></item>
  <item><guid>g4</guid><title>Item 4</title><link>` + srvURL + `/item/4</link><pubDate>Thu, 01 Jan 2026 10:00:00 GMT</pubDate></item>`
			if includeItem5.Load() {
				w.Header().Set("ETag", `"overflow-v2"`)
				items = `
  <item><guid>g5</guid><title>Item 5</title><link>` + srvURL + `/item/5</link><pubDate>Mon, 05 Jan 2026 10:00:00 GMT</pubDate></item>` + items
			} else {
				w.Header().Set("ETag", `"overflow-v1"`)
			}
			_, _ = w.Write([]byte(`<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>Overflow Feed</title><link>` + srvURL + `</link>` + items + `
</channel></rss>`))
		case "/item/3", "/item/4":
			overflowProbes.Add(1)
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = w.Write([]byte(`<html><head><title>Historical</title></head><body>ok</body></html>`))
		default:
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = w.Write([]byte(`<html><head><title>OK</title></head><body>ok</body></html>`))
		}
	}))
	defer srv.Close()
	srvURL = srv.URL

	db, err := storage.Open(filepath.Join(t.TempDir(), "rss-overflow.db"))
	if err != nil {
		t.Fatalf("storage.Open: %v", err)
	}
	defer func() { _ = db.Close() }()

	fetcher := remote.NewFetcher()
	coreLib := core.NewLibrary(db, fetcher)
	coreLib.SetSafeFetcher(fetcher)
	coord := library.NewRSSCoordinator(coreLib, fetcher, fetcher)
	defer coord.Stop()

	// 1. Initial poll with InitialLimit=2 ingests only g1 and g2, tombstoning g3 and g4 without probing them.
	feed, err := coreLib.CreateRSSFeed(ctx, srv.URL+"/feed.xml", "Overflow Feed", srv.URL, "OverflowFeed", 1800, 2)
	if err != nil {
		t.Fatalf("CreateRSSFeed: %v", err)
	}
	first, err := coord.RefreshRSSFeed(ctx, feed.ID)
	if err != nil {
		t.Fatalf("RefreshRSSFeed (first): %v", err)
	}
	if first.ResourceCount != 2 {
		t.Fatalf("first ResourceCount = %d, want 2", first.ResourceCount)
	}
	skipKeys, err := coreLib.ListRSSSkipKeys(ctx, feed.ID)
	if err != nil {
		t.Fatalf("ListRSSSkipKeys: %v", err)
	}
	if len(skipKeys) != 4 {
		t.Fatalf("skipKeys len = %d, want 4 (2 imported + 2 overflow tombstones)", len(skipKeys))
	}
	if got := overflowProbes.Load(); got != 0 {
		t.Fatalf("overflow probe count after first poll = %d, want 0", got)
	}

	// 2. Non-304 incremental poll with new item g5 ingests only g5; g3 and g4 must not backfill or be probed.
	includeItem5.Store(true)
	second, err := coord.RefreshRSSFeed(ctx, feed.ID)
	if err != nil {
		t.Fatalf("RefreshRSSFeed (second): %v", err)
	}
	if second.ResourceCount != 3 {
		t.Fatalf("second ResourceCount = %d, want 3 (only g5 added; g3/g4 stay tombstoned)", second.ResourceCount)
	}
	if got := overflowProbes.Load(); got != 0 {
		t.Fatalf("overflow probe count after second poll = %d, want 0", got)
	}

	// 3. Unsubscribing cascades tombstones; re-subscribing with InitialLimit=5 imports all 5 items.
	if _, err := coord.RemoveRSSFeed(ctx, feed.ID, true); err != nil {
		t.Fatalf("RemoveRSSFeed: %v", err)
	}
	resubscribed, err := coreLib.CreateRSSFeed(ctx, srv.URL+"/feed.xml", "Overflow Feed", srv.URL, "OverflowFeed", 1800, 5)
	if err != nil {
		t.Fatalf("CreateRSSFeed (resubscribe): %v", err)
	}
	afterResubscribe, err := coord.RefreshRSSFeed(ctx, resubscribed.ID)
	if err != nil {
		t.Fatalf("RefreshRSSFeed (resubscribe): %v", err)
	}
	if afterResubscribe.ResourceCount != 5 {
		t.Fatalf("resubscribe ResourceCount = %d, want 5", afterResubscribe.ResourceCount)
	}
}
