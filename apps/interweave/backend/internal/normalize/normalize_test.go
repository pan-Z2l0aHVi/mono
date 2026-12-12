package normalize_test

import (
	"os"
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/normalize"
)

func TestTagName(t *testing.T) {
	tests := []struct {
		input    string
		expected string
		wantErr  bool
	}{
		{"  Tokyo  ", "Tokyo", false},
		{"Tokyo   Travel", "Tokyo Travel", false},
		{"  #ios-dev  ", "#ios-dev", false},
		{"   ", "", true},
		{"", "", true},
		{"  人工智能  ", "人工智能", false},
		{"iOS", "iOS", false},
	}

	for _, tt := range tests {
		got, err := normalize.TagName(tt.input)
		if (err != nil) != tt.wantErr {
			t.Errorf("TagName(%q) error = %v, wantErr %v", tt.input, err, tt.wantErr)
			continue
		}
		if got != tt.expected {
			t.Errorf("TagName(%q) = %q, want %q", tt.input, got, tt.expected)
		}
	}
}

func TestURL(t *testing.T) {
	tests := []struct {
		input    string
		expected string
		wantErr  bool
	}{
		{"  https://Example.COM:443/Path?q=1#frag ", "https://example.com/Path?q=1#frag", false},
		{"http://TEST.org:80", "http://test.org/", false},
		{"http://test.org:8080/foo", "http://test.org:8080/foo", false},
		{"ftp://example.com", "", true},
		{"not a url", "", true},
		{"", "", true},
	}

	for _, tt := range tests {
		got, err := normalize.URL(tt.input)
		if (err != nil) != tt.wantErr {
			t.Errorf("URL(%q) error = %v, wantErr %v", tt.input, err, tt.wantErr)
			continue
		}
		if got != tt.expected {
			t.Errorf("URL(%q) = %q, want %q", tt.input, got, tt.expected)
		}
	}
}

func TestURL_IPv6AndCanonical(t *testing.T) {
	tests := []struct {
		input    string
		expected string
		wantErr  bool
	}{
		{"http://[::1]:38415/mcp", "http://[::1]:38415/mcp", false},
		{"http://[::1]/", "http://[::1]/", false},
		{"http://[2001:DB8::1]/x", "http://[2001:db8::1]/x", false},
		{"https://[::ffff:127.0.0.1]:443/x", "https://[::ffff:127.0.0.1]/x", false},
		{"http://[::1]:80", "http://[::1]/", false},
		{"https://example.com/path/", "https://example.com/path/", false},
		{"https://example.com/get_file/58/hash/4775540_1080p.mp4/?v-acctoken=abc&rnd=123", "https://example.com/get_file/58/hash/4775540_1080p.mp4/?v-acctoken=abc&rnd=123", false},
		{"https://example.com/path?utm_source=x&id=1", "https://example.com/path?id=1", false},
		{"https://example.com/path?utm_medium=social", "https://example.com/path", false},
	}
	for _, tt := range tests {
		got, err := normalize.URL(tt.input)
		if (err != nil) != tt.wantErr {
			t.Errorf("URL(%q) error = %v, wantErr %v", tt.input, err, tt.wantErr)
			continue
		}
		if got != tt.expected {
			t.Errorf("URL(%q) = %q, want %q", tt.input, got, tt.expected)
		}
	}
}

func TestFilePath_RejectRelativeAndResolveSymlinks(t *testing.T) {
	if _, err := normalize.FilePath("relative/x.txt"); err == nil {
		t.Fatalf("expected error for relative path, got nil")
	}

	tmp := t.TempDir()
	realDir := tmp + "/real"
	linkDir := tmp + "/link"
	if err := os.MkdirAll(realDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(realDir+"/one.txt", []byte("hi"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(realDir, linkDir); err != nil {
		t.Fatal(err)
	}

	got1, err := normalize.FilePath(realDir + "/one.txt")
	if err != nil {
		t.Fatal(err)
	}
	got2, err := normalize.FilePath(linkDir + "/one.txt")
	if err != nil {
		t.Fatal(err)
	}
	got3, err := normalize.FilePath(realDir + "/one.txt/")
	if err != nil {
		t.Fatal(err)
	}
	if got1 != got2 || got1 != got3 {
		t.Fatalf("expected identical canonical paths: got1=%q got2=%q got3=%q", got1, got2, got3)
	}
}
