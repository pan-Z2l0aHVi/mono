package webbrowser

import "testing"

func TestValidateExternalURL(t *testing.T) {
	valid := []struct {
		raw      string
		host     string
		isSecure bool
	}{
		{"https://example.com/article?id=1", "example.com", true},
		{"http://docs.golang.org/pkg", "docs.golang.org", false},
	}
	for _, tc := range valid {
		norm, host, secure, err := ValidateExternalURL(tc.raw, "http://127.0.0.1:9245")
		if err != nil {
			t.Fatalf("ValidateExternalURL(%q) unexpected error: %v", tc.raw, err)
		}
		if norm != tc.raw || host != tc.host || secure != tc.isSecure {
			t.Fatalf("ValidateExternalURL(%q) = (%q, %q, %v), want (%q, %q, %v)", tc.raw, norm, host, secure, tc.raw, tc.host, tc.isSecure)
		}
	}

	invalid := []string{
		"",
		"   ",
		"file:///etc/passwd",
		"javascript:alert(1)",
		"data:text/html,<h1>hi</h1>",
		"wails://wails.localhost/index.html",
		"http://wails.localhost/",
		"https://app.wails.localhost/api",
		"http://127.0.0.1:9245/web-preview",
		"https:///missing-host",
	}
	for _, raw := range invalid {
		if _, _, _, err := ValidateExternalURL(raw, "http://127.0.0.1:9245"); err == nil {
			t.Fatalf("ValidateExternalURL(%q) expected error, got nil", raw)
		}
	}
}

func TestIsAllowedNavigationURL(t *testing.T) {
	if !IsAllowedNavigationURL("about:blank", true) {
		t.Fatalf("expected about:blank allowed when allowAboutBlank=true")
	}
	if IsAllowedNavigationURL("about:blank", false) {
		t.Fatalf("expected about:blank rejected when allowAboutBlank=false")
	}
	if IsAllowedNavigationURL("file:///tmp/test.html", true) {
		t.Fatalf("expected file:// rejected")
	}
}

func TestSanitizeURLForLog(t *testing.T) {
	got := SanitizeURLForLog("https://user:secret@example.com/path/to/page?token=abc&sig=123#section")
	want := "https://example.com/path/to/page"
	if got != want {
		t.Fatalf("SanitizeURLForLog() = %q, want %q", got, want)
	}
}
