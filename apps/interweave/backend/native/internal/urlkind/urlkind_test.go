package urlkind

import "testing"

func TestIsHTTPURLCoversLinksAndFilePaths(t *testing.T) {
	cases := map[string]bool{
		"https://example.com":        true,
		"http://example.com/a.png":   true,
		"HTTPS://example.com":        true,
		"/tmp/a.png":                 false,
		`C:\Users\me\a.png`:          false,
		"example.com":                false,
		"file:///tmp/a.png":          false,
		"mailto:someone@example.com": false,
	}
	for raw, expected := range cases {
		if actual := IsHTTPURL(raw); actual != expected {
			t.Errorf("IsHTTPURL(%q) = %v, want %v", raw, actual, expected)
		}
	}
}
