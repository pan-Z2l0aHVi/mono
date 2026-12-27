package rss_test

import (
	"bytes"
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/rss"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

func TestParseBytes_RSSAtomJSONAndMediaPriority(t *testing.T) {
	t.Run("RSS 2.0 media priority video > audio > image > link", func(t *testing.T) {
		xmlDoc := `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/">
  <channel>
    <title>Design Weekly</title>
    <link>https://example.com</link>
    <item>
      <guid>item-video</guid>
      <title>Video Priority</title>
      <link>https://example.com/posts/video</link>
      <pubDate>Mon, 02 Jan 2026 12:00:00 GMT</pubDate>
      <enclosure url="https://cdn.example.com/pic.jpg" type="image/jpeg" length="1024"/>
      <media:content url="https://cdn.example.com/clip.mp4" type="video/mp4" width="1920" height="1080" duration="90"/>
      <media:content url="https://cdn.example.com/audio.mp3" type="audio/mpeg"/>
    </item>
    <item>
      <guid>item-audio</guid>
      <title>Audio Over Image</title>
      <link>https://example.com/posts/audio</link>
      <pubDate>Mon, 01 Jan 2026 12:00:00 GMT</pubDate>
      <media:group>
        <media:content url="https://cdn.example.com/cover.png" type="image/png"/>
        <media:content url="https://cdn.example.com/ep1.mp3" type="audio/mpeg" duration="600"/>
      </media:group>
    </item>
    <item>
      <guid>item-article</guid>
      <title>Article Only</title>
      <link>/posts/relative-article</link>
      <enclosure url="javascript:alert(1)" type="video/mp4"/>
      <enclosure url="file:///etc/passwd" type="image/png"/>
    </item>
    <item>
      <guid>item-video</guid>
      <title>Duplicate GUID Ignored</title>
      <link>https://example.com/posts/dup</link>
    </item>
  </channel>
</rss>`

		res, err := rss.ParseBytes([]byte(xmlDoc), "https://example.com/feed.xml")
		if err != nil {
			t.Fatalf("ParseBytes failed: %v", err)
		}
		if res.Title != "Design Weekly" {
			t.Fatalf("Title = %q, want Design Weekly", res.Title)
		}
		if len(res.Items) != 3 {
			t.Fatalf("len(Items) = %d, want 3 (duplicate guid deduplicated)", len(res.Items))
		}
		if res.Items[0].ItemKey != "item-video" || res.Items[0].TargetURL != "https://cdn.example.com/clip.mp4" {
			t.Fatalf("item[0] = %+v, want video enclosure selected", res.Items[0])
		}
		if res.Items[0].FallbackWidth != 1920 || res.Items[0].FallbackHeight != 1080 || res.Items[0].FallbackDurMs != 90_000 {
			t.Fatalf("item[0] fallback media meta mismatch: %+v", res.Items[0])
		}
		if res.Items[1].ItemKey != "item-audio" || res.Items[1].TargetURL != "https://cdn.example.com/ep1.mp3" {
			t.Fatalf("item[1] = %+v, want audio over image", res.Items[1])
		}
		if res.Items[2].TargetURL != "https://example.com/posts/relative-article" {
			t.Fatalf("item[2] = %+v, want resolved relative link after rejecting non-http enclosures", res.Items[2])
		}
	})

	t.Run("Atom 1.0", func(t *testing.T) {
		atomDoc := `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Atom Feed</title>
  <link href="https://atom.example.com/"/>
  <entry>
    <id>urn:uuid:1234</id>
    <title>Atom Entry</title>
    <link href="https://atom.example.com/1"/>
    <updated>2026-01-03T10:00:00Z</updated>
  </entry>
</feed>`
		res, err := rss.ParseBytes([]byte(atomDoc), "https://atom.example.com/atom.xml")
		if err != nil {
			t.Fatalf("ParseBytes atom failed: %v", err)
		}
		if len(res.Items) != 1 || res.Items[0].ItemKey != "urn:uuid:1234" || res.Items[0].TargetURL != "https://atom.example.com/1" {
			t.Fatalf("unexpected atom items: %+v", res.Items)
		}
	})

	t.Run("JSON Feed 1.1", func(t *testing.T) {
		jsonDoc := `{
			"version": "https://jsonfeed.org/version/1.1",
			"title": "JSON Feed",
			"home_page_url": "https://json.example.com",
			"items": [
				{
					"id": "jf-1",
					"url": "https://json.example.com/1",
					"title": "JSON Item",
					"attachments": [{"url": "https://json.example.com/photo.webp", "mime_type": "image/webp"}]
				}
			]
		}`
		res, err := rss.ParseBytes([]byte(jsonDoc), "https://json.example.com/feed.json")
		if err != nil {
			t.Fatalf("ParseBytes json feed failed: %v", err)
		}
		if len(res.Items) != 1 || res.Items[0].TargetURL != "https://json.example.com/photo.webp" {
			t.Fatalf("unexpected json feed items: %+v", res.Items)
		}
	})
}

func TestFetchAndParse_Conditional304AndOversize(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/conditional":
			if r.Header.Get("If-None-Match") == `"etag-v1"` {
				w.Header().Set("ETag", `"etag-v1"`)
				w.WriteHeader(http.StatusNotModified)
				return
			}
			w.Header().Set("ETag", `"etag-v1"`)
			w.Header().Set("Content-Type", "application/rss+xml")
			_, _ = w.Write([]byte(`<rss version="2.0"><channel><title>Cond</title><item><guid>1</guid><title>One</title><link>https://example.com/1</link></item></channel></rss>`))
		case "/oversize":
			w.Header().Set("Content-Type", "application/xml")
			_, _ = w.Write(bytes.Repeat([]byte("a"), rss.MaxFeedBodyBytes+1))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	fetcher := remote.NewFetcher()
	ctx := context.Background()

	res1, err := rss.FetchAndParse(ctx, fetcher, srv.URL+"/conditional", remote.ConditionalHeaders{})
	if err != nil {
		t.Fatalf("first fetch failed: %v", err)
	}
	if res1.NotModified || res1.ETag != `"etag-v1"` || len(res1.Items) != 1 {
		t.Fatalf("unexpected first fetch result: %+v", res1)
	}

	res2, err := rss.FetchAndParse(ctx, fetcher, srv.URL+"/conditional", remote.ConditionalHeaders{IfNoneMatch: `"etag-v1"`})
	if err != nil {
		t.Fatalf("conditional 304 fetch failed: %v", err)
	}
	if !res2.NotModified || res2.ETag != `"etag-v1"` {
		t.Fatalf("expected NotModified=true, got %+v", res2)
	}

	_, err = rss.FetchAndParse(ctx, fetcher, srv.URL+"/oversize", remote.ConditionalHeaders{})
	if !errors.Is(err, rss.ErrFeedTooLarge) {
		t.Fatalf("oversize err = %v, want ErrFeedTooLarge", err)
	}
}

func TestValidateHTTPURL(t *testing.T) {
	if _, err := rss.ValidateHTTPURL("file:///etc/passwd"); !errors.Is(err, rss.ErrInvalidFeedURL) {
		t.Fatalf("expected ErrInvalidFeedURL for file://, got %v", err)
	}
	norm, err := rss.ValidateHTTPURL("https://Example.COM/feed.xml")
	if err != nil {
		t.Fatalf("ValidateHTTPURL failed: %v", err)
	}
	if !strings.HasPrefix(norm, "https://example.com/") {
		t.Fatalf("unexpected normalized URL: %q", norm)
	}
}
