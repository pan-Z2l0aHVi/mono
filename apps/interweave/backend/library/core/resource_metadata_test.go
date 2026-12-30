package core

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

func TestResourceViewMetadataUsesPreferredSource(t *testing.T) {
	dir := t.TempDir()
	filePath := filepath.Join(dir, "asset.JSON")
	if err := os.WriteFile(filePath, []byte("12345"), 0o644); err != nil {
		t.Fatalf("failed to write fixture: %v", err)
	}

	kind, size := resourceViewMetadata([]Source{
		{
			Type:        storage.SourceTypeFile,
			Location:    "/not-used.txt",
			Available:   false,
			IsPreferred: false,
		},
		{
			Type:        storage.SourceTypeFile,
			Location:    filePath,
			Available:   true,
			IsPreferred: true,
		},
	})
	if kind != storage.ResourceKindJSON {
		t.Fatalf("expected preferred file kind %q, got %q", storage.ResourceKindJSON, kind)
	}
	if size == nil || *size != 5 {
		t.Fatalf("expected preferred file size 5, got %v", size)
	}

	kind, size = resourceViewMetadata([]Source{
		{
			Type:        storage.SourceTypeURL,
			Location:    "https://example.com/asset.json",
			IsPreferred: true,
		},
		{
			Type:        storage.SourceTypeFile,
			Location:    filePath,
			IsPreferred: false,
		},
	})
	// URL 来源只有直链图片才脱离 web（见 resourceKindForURL）：.json 数据链接保持 web，无 size。
	if kind != storage.ResourceKindWeb || size != nil {
		t.Fatalf("expected URL source to be web without size, got kind=%q size=%v", kind, size)
	}
}

func TestResourceViewMetadataUsesFileFallbackAndZeroSize(t *testing.T) {
	dir := t.TempDir()
	filePath := filepath.Join(dir, "archive.unknown")
	if err := os.WriteFile(filePath, nil, 0o644); err != nil {
		t.Fatalf("failed to write fixture: %v", err)
	}

	kind, size := resourceViewMetadata([]Source{{
		Type:        storage.SourceTypeFile,
		Location:    filePath,
		Available:   true,
		IsPreferred: true,
	}})
	if kind != storage.ResourceKindFile {
		t.Fatalf("expected unknown extension kind %q, got %q", storage.ResourceKindFile, kind)
	}
	if size == nil || *size != 0 {
		t.Fatalf("expected a present zero-byte size pointer, got %v", size)
	}

	kind, size = resourceViewMetadata([]Source{{
		Type:        storage.SourceTypeFile,
		Location:    filepath.Join(dir, "missing.json"),
		IsPreferred: true,
	}})
	if kind != storage.ResourceKindJSON || size != nil {
		t.Fatalf("expected missing JSON file to keep kind without size, got kind=%q size=%v", kind, size)
	}

	kind, size = resourceViewMetadata([]Source{{
		Type:        storage.SourceTypeFile,
		Location:    filePath,
		Available:   false,
		IsPreferred: true,
	}})
	if kind != storage.ResourceKindFile || size != nil {
		t.Fatalf("expected unavailable file to keep kind without size, got kind=%q size=%v", kind, size)
	}
}

func TestResourceKindClosedSet(t *testing.T) {
	want := []struct {
		kind storage.ResourceKind
		text string
	}{
		{kind: storage.ResourceKindImage, text: "image"},
		{kind: storage.ResourceKindVideo, text: "video"},
		{kind: storage.ResourceKindAudio, text: "audio"},
		{kind: storage.ResourceKindDocument, text: "document"},
		{kind: storage.ResourceKindArchive, text: "archive"},
		{kind: storage.ResourceKindWeb, text: "web"},
		{kind: storage.ResourceKindJSON, text: "json"},
		{kind: storage.ResourceKindFile, text: "file"},
	}

	seen := make(map[storage.ResourceKind]struct{}, len(want))
	for _, expected := range want {
		if got := string(expected.kind); got != expected.text {
			t.Errorf("expected ResourceKind constant %q, got %q", expected.text, got)
		}
		if _, exists := seen[expected.kind]; exists {
			t.Errorf("duplicate ResourceKind value %q", expected.kind)
		}
		seen[expected.kind] = struct{}{}
	}

	if len(seen) != 8 {
		t.Fatalf("expected closed ResourceKind set of 8 values, got %d", len(seen))
	}
}

func TestResourceKindForFileRepresentatives(t *testing.T) {
	tests := map[string]storage.ResourceKind{
		"photo.JPG":    storage.ResourceKindImage,
		"clip.MP4":     storage.ResourceKindVideo,
		"track.MP3":    storage.ResourceKindAudio,
		"paper.pdf":    storage.ResourceKindDocument,
		"bundle.ZIP":   storage.ResourceKindArchive,
		"release.tgz":  storage.ResourceKindArchive,
		"backup.tar":   storage.ResourceKindArchive,
		"package.7z":   storage.ResourceKindArchive,
		"content.rar":  storage.ResourceKindArchive,
		"archive.zst":  storage.ResourceKindArchive,
		"data.json":    storage.ResourceKindJSON,
		"page.html":    storage.ResourceKindJSON,
		"index.htm":    storage.ResourceKindJSON,
		"config.yaml":  storage.ResourceKindJSON,
		"config.yml":   storage.ResourceKindJSON,
		"feed.xml":     storage.ResourceKindJSON,
		"setup.bash":   storage.ResourceKindJSON,
		"changes.diff": storage.ResourceKindJSON,
		"app.ini":      storage.ResourceKindJSON,
		"solver.ts":    storage.ResourceKindJSON,
		"server.go":    storage.ResourceKindJSON,
		"analyzer.py":  storage.ResourceKindJSON,
		"archive.bin":  storage.ResourceKindFile,
	}
	for location, want := range tests {
		if got := resourceKindForFile(location); got != want {
			t.Errorf("resourceKindForFile(%q) = %q, want %q", location, got, want)
		}
	}
}

func TestResourceKindForURLDirectImage(t *testing.T) {
	t.Run("扩展名优先", func(t *testing.T) {
		source := &Source{Type: storage.SourceTypeURL, Location: "https://w.wallhaven.cc/full/gw/wallhaven-gwvvw7.png?x=1"}
		if kind := resourceKindForURL(source); kind != storage.ResourceKindImage {
			t.Fatalf("expected image, got %s", kind)
		}
	})

	t.Run("Content-Type 兜底", func(t *testing.T) {
		source := &Source{
			Type:         storage.SourceTypeURL,
			Location:     "https://example.com/blob/1234",
			MetadataJSON: `{"content_type":"image/png"}`,
		}
		if kind := resourceKindForURL(source); kind != storage.ResourceKindImage {
			t.Fatalf("expected image, got %s", kind)
		}
	})

	t.Run("页面链接与数据链接保持 web，Content-Type 兑底只认 image", func(t *testing.T) {
		source := &Source{
			Type:         storage.SourceTypeURL,
			Location:     "https://example.com/gallery",
			MetadataJSON: `{"content_type":"text/html"}`,
		}
		if kind := resourceKindForURL(source); kind != storage.ResourceKindWeb {
			t.Fatalf("expected web, got %s", kind)
		}
		// .json 这类已知扩展名不再是页面/直链资源的决定性证据：页面链接保持 web。
		dataLink := &Source{Type: storage.SourceTypeURL, Location: "https://example.com/asset.json"}
		if kind := resourceKindForURL(dataLink); kind != storage.ResourceKindWeb {
			t.Fatalf("expected web for .json link, got %s", kind)
		}
	})

	t.Run("直链视频按扩展名与 Content-Type 归为 video", func(t *testing.T) {
		byExt := &Source{Type: storage.SourceTypeURL, Location: "https://cdn.example.com/clips/demo.mp4?token=1"}
		if kind := resourceKindForURL(byExt); kind != storage.ResourceKindVideo {
			t.Fatalf("expected video by extension, got %s", kind)
		}
		byType := &Source{
			Type:         storage.SourceTypeURL,
			Location:     "https://cdn.example.com/stream/1234",
			MetadataJSON: `{"content_type":"video/mp4"}`,
		}
		if kind := resourceKindForURL(byType); kind != storage.ResourceKindVideo {
			t.Fatalf("expected video by content_type, got %s", kind)
		}
	})

	t.Run("元数据缺失保持 web", func(t *testing.T) {
		source := &Source{Type: storage.SourceTypeURL, Location: "https://example.com/blob/1234"}
		if kind := resourceKindForURL(source); kind != storage.ResourceKindWeb {
			t.Fatalf("expected web, got %s", kind)
		}
	})

	t.Run("展示层 kind 跟随首选来源", func(t *testing.T) {
		kind, _ := resourceViewMetadata([]Source{
			{Type: storage.SourceTypeFile, Location: "/tmp/note.md"},
			{Type: storage.SourceTypeURL, Location: "https://example.com/pic.png", IsPreferred: true},
		})
		if kind != storage.ResourceKindImage {
			t.Fatalf("expected image from preferred URL, got %s", kind)
		}
	})
}

func TestResourceKindForURLSupportsAudio(t *testing.T) {
	cases := []struct {
		name string
		src  Source
		want storage.ResourceKind
	}{
		{
			name: "audio extension",
			src:  Source{Type: storage.SourceTypeURL, Location: "https://example.com/tracks/theme.mp3"},
			want: storage.ResourceKindAudio,
		},
		{
			name: "audio content-type fallback",
			src:  Source{Type: storage.SourceTypeURL, Location: "https://example.com/stream", MetadataJSON: `{"content_type":"audio/mpeg"}`},
			want: storage.ResourceKindAudio,
		},
	}
	for _, tc := range cases {
		if got := resourceKindForURL(&tc.src); got != tc.want {
			t.Fatalf("%s: expected %q, got %q", tc.name, tc.want, got)
		}
	}
}

func TestResourceKindForURLSupportsArchive(t *testing.T) {
	cases := []struct {
		name string
		src  Source
		want storage.ResourceKind
	}{
		{
			name: "zip url extension",
			src:  Source{Type: storage.SourceTypeURL, Location: "https://archive.apache.org/dist/tomcat/tomcat-10/v10.1.34/bin/apache-tomcat-10.1.34.zip"},
			want: storage.ResourceKindArchive,
		},
		{
			name: "tgz url with query",
			src:  Source{Type: storage.SourceTypeURL, Location: "https://cdn.example.com/releases/app.tgz?download=1"},
			want: storage.ResourceKindArchive,
		},
		{
			name: "7z uppercase extension",
			src:  Source{Type: storage.SourceTypeURL, Location: "https://cdn.example.com/releases/bundle.7Z"},
			want: storage.ResourceKindArchive,
		},
		{
			name: "application/zip content-type fallback",
			src:  Source{Type: storage.SourceTypeURL, Location: "https://example.com/download?id=42", MetadataJSON: `{"content_type":"application/zip"}`},
			want: storage.ResourceKindArchive,
		},
		{
			name: "content-type with parameters and uppercase",
			src:  Source{Type: storage.SourceTypeURL, Location: "https://example.com/download?id=43", MetadataJSON: `{"content_type":"Application/X-7z-Compressed; charset=binary"}`},
			want: storage.ResourceKindArchive,
		},
		{
			name: "html page still web",
			src:  Source{Type: storage.SourceTypeURL, Location: "https://archive.apache.org/dist/tomcat/tomcat-10/", MetadataJSON: `{"content_type":"text/html"}`},
			want: storage.ResourceKindWeb,
		},
	}
	for _, tc := range cases {
		if got := resourceKindForURL(&tc.src); got != tc.want {
			t.Fatalf("%s: expected %q, got %q", tc.name, tc.want, got)
		}
	}
}
