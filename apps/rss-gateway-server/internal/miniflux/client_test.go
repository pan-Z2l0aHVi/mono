package miniflux

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestClientEndpointsHeadersAndNoRedirect(t *testing.T) {
	var methods []string
	var seenToken string
	var seenCreate map[string]any
	var seenEntriesQuery string

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		methods = append(methods, r.Method+" "+r.URL.Path)
		seenToken = r.Header.Get("X-Auth-Token")

		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/v1/version":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"version":"2.3.7","commit":"abc","build_date":"2026-12-24"}`))
		case r.Method == http.MethodGet && r.URL.Path == "/v1/feeds":
			_, _ = w.Write([]byte(`[{"id":7,"feed_url":"http://gateway:8087/a/b","title":"Demo","site_url":"https://example.com","disabled":false}]`))
		case r.Method == http.MethodPost && r.URL.Path == "/v1/feeds":
			if err := json.NewDecoder(r.Body).Decode(&seenCreate); err != nil {
				http.Error(w, "bad json", http.StatusBadRequest)
				return
			}
			w.WriteHeader(http.StatusCreated)
			_, _ = w.Write([]byte(`{"feed_id":42}`))
		case r.Method == http.MethodGet && r.URL.Path == "/v1/feeds/42":
			_, _ = w.Write([]byte(`{"id":42,"feed_url":"http://gateway:8087/a/b","title":"Created"}`))
		case r.Method == http.MethodGet && r.URL.Path == "/v1/feeds/42/entries":
			seenEntriesQuery = r.URL.RawQuery
			_, _ = w.Write([]byte(`{"total":1,"entries":[{"id":9,"title":"Hi","url":"https://example.com/1","published_at":"2026-12-28T10:00:00+02:00","changed_at":"2026-12-28T11:00:00+02:00","content":"<p>x</p>","enclosures":[],"tags":["t"]}]}`))
		case r.URL.Path == "/redirect":
			http.Redirect(w, r, "/v1/version", http.StatusFound)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	c, err := NewClient(Options{
		BaseURL:      srv.URL,
		APIToken:     "mf-secret-token",
		Timeout:      2 * time.Second,
		MaxBodyBytes: 4096,
	})
	if err != nil {
		t.Fatalf("NewClient: %v", err)
	}

	ctx := context.Background()
	if err := c.CheckReady(ctx); err != nil {
		t.Fatalf("CheckReady failed: %v", err)
	}
	if seenToken != "mf-secret-token" {
		t.Fatalf("expected X-Auth-Token header, got %q", seenToken)
	}

	feeds, err := c.ListFeeds(ctx)
	if err != nil || len(feeds) != 1 || feeds[0].ID != 7 {
		t.Fatalf("ListFeeds unexpected: %v %+v", err, feeds)
	}

	id, err := c.CreateFeed(ctx, "http://gateway:8087/a/b", "rss-gateway", "proxy-pass-32-chars-minimum-123456")
	if err != nil || id != 42 {
		t.Fatalf("CreateFeed unexpected: %v %d", err, id)
	}
	if seenCreate["feed_url"] != "http://gateway:8087/a/b" || seenCreate["username"] != "rss-gateway" || seenCreate["password"] != "proxy-pass-32-chars-minimum-123456" {
		t.Fatalf("unexpected CreateFeed payload: %v", seenCreate)
	}
	if _, hasCat := seenCreate["category_id"]; hasCat {
		t.Fatalf("category_id must not be sent")
	}

	feed, err := c.GetFeed(ctx, 42)
	if err != nil || feed.Title != "Created" {
		t.Fatalf("GetFeed unexpected: %v %+v", err, feed)
	}

	page, err := c.ListFeedEntries(ctx, 42, ListEntriesOptions{Limit: 20, Offset: 5})
	if err != nil || page.Total != 1 || len(page.Entries) != 1 {
		t.Fatalf("ListFeedEntries unexpected: %v %+v", err, page)
	}
	if !strings.Contains(seenEntriesQuery, "direction=desc") || !strings.Contains(seenEntriesQuery, "order=published_at") || !strings.Contains(seenEntriesQuery, "limit=20") || !strings.Contains(seenEntriesQuery, "offset=5") {
		t.Fatalf("unexpected entries query: %q", seenEntriesQuery)
	}

	for _, m := range methods {
		if strings.HasPrefix(m, "PUT ") || strings.HasPrefix(m, "PATCH ") || strings.HasPrefix(m, "DELETE ") {
			t.Fatalf("forbidden HTTP method invoked: %s", m)
		}
	}
}

func TestClientRejectsOversizedRedirectAndRedactsErrors(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/v1/feeds":
			_, _ = w.Write([]byte(`[` + strings.Repeat(" ", 2048) + `]`))
		case "/v1/feeds/99":
			w.WriteHeader(http.StatusInternalServerError)
			_, _ = w.Write([]byte("secret-upstream-body-leak"))
		case "/v1/version":
			http.Redirect(w, r, "https://evil.example/v1/version", http.StatusFound)
		case "/v1/feeds/1/entries":
			_, _ = w.Write([]byte(`not-json-body-secret`))
		case "/redirect":
			http.Redirect(w, r, "/v1/feeds", http.StatusFound)
		}
	}))
	defer srv.Close()

	c, err := NewClient(Options{
		BaseURL:      srv.URL,
		APIToken:     "mf-secret-token",
		Timeout:      2 * time.Second,
		MaxBodyBytes: 256,
	})
	if err != nil {
		t.Fatalf("NewClient: %v", err)
	}

	ctx := context.Background()
	if _, err := c.ListFeeds(ctx); !errors.Is(err, ErrResponseTooLarge) {
		t.Fatalf("expected ErrResponseTooLarge, got %v", err)
	}
	if _, err := c.GetFeed(ctx, 99); err == nil || strings.Contains(err.Error(), "secret-upstream-body-leak") {
		t.Fatalf("expected redacted upstream error, got %v", err)
	}
	if err := c.CheckReady(ctx); err == nil {
		t.Fatal("expected redirect on /v1/version to fail readiness (non-200)")
	}
	if _, err := c.ListFeedEntries(ctx, 1, ListEntriesOptions{Limit: 10, Offset: 0}); err == nil || strings.Contains(err.Error(), "not-json-body-secret") {
		t.Fatalf("expected redacted decode error, got %v", err)
	}
	// Verify general REST calls (not only readiness) also refuse redirects.
	if err := c.doJSON(ctx, "redirect", http.MethodGet, "/redirect", nil, nil, http.StatusOK, &struct{}{}); err == nil {
		t.Fatal("expected doJSON not to follow redirects")
	}
}

func TestListFeedEntriesCursorAndSortOptions(t *testing.T) {
	var seenQueries []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seenQueries = append(seenQueries, r.URL.RawQuery)
		_, _ = w.Write([]byte(`{"total":0,"entries":[]}`))
	}))
	defer srv.Close()

	c, err := NewClient(Options{
		BaseURL:      srv.URL,
		APIToken:     "mf-secret-token",
		Timeout:      2 * time.Second,
		MaxBodyBytes: 4096,
	})
	if err != nil {
		t.Fatalf("NewClient: %v", err)
	}

	ctx := context.Background()
	// Explicit id asc with zero cursors must NOT send after_entry_id or changed_after.
	if _, err := c.ListFeedEntries(ctx, 7, ListEntriesOptions{
		Limit:     25,
		Offset:    0,
		Order:     "id",
		Direction: "asc",
	}); err != nil {
		t.Fatalf("ListFeedEntries zero cursor: %v", err)
	}
	// Positive cursors must send after_entry_id and changed_after.
	if _, err := c.ListFeedEntries(ctx, 7, ListEntriesOptions{
		Limit:        50,
		Offset:       0,
		AfterEntryID: 12345,
		ChangedAfter: 1700000000,
		Order:        "id",
		Direction:    "asc",
	}); err != nil {
		t.Fatalf("ListFeedEntries positive cursors: %v", err)
	}

	if len(seenQueries) != 2 {
		t.Fatalf("expected 2 queries, got %d", len(seenQueries))
	}
	if strings.Contains(seenQueries[0], "after_entry_id") || strings.Contains(seenQueries[0], "changed_after") {
		t.Fatalf("zero cursors must be omitted, got %q", seenQueries[0])
	}
	if !strings.Contains(seenQueries[0], "order=id") || !strings.Contains(seenQueries[0], "direction=asc") {
		t.Fatalf("expected order=id&direction=asc, got %q", seenQueries[0])
	}
	if !strings.Contains(seenQueries[1], "after_entry_id=12345") || !strings.Contains(seenQueries[1], "changed_after=1700000000") {
		t.Fatalf("expected cursor params in query, got %q", seenQueries[1])
	}
}
