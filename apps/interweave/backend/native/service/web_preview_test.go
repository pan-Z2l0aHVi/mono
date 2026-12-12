package service

import (
	"context"
	"testing"
)

func TestOSService_OpenWebPreview_ValidatesURLAndDelegates(t *testing.T) {
	var gotURL, gotTitle string
	svc := NewOSService(WithWebPreviewOpener(func(_ context.Context, targetURL string, title string) error {
		gotURL = targetURL
		gotTitle = title
		return nil
	}))

	if err := svc.OpenWebPreview(context.Background(), "  https://example.com/article/  ", "  Article Title  "); err != nil {
		t.Fatalf("OpenWebPreview valid URL: %v", err)
	}
	if gotURL != "https://example.com/article/" {
		t.Fatalf("gotURL = %q, want %q", gotURL, "https://example.com/article/")
	}
	if gotTitle != "Article Title" {
		t.Fatalf("gotTitle = %q, want %q", gotTitle, "Article Title")
	}

	// 空标题自动回落到 hostname。
	if err := svc.OpenWebPreview(context.Background(), "http://docs.example.org/guide", "   "); err != nil {
		t.Fatalf("OpenWebPreview empty title: %v", err)
	}
	if gotTitle != "docs.example.org" {
		t.Fatalf("gotTitle = %q, want %q", gotTitle, "docs.example.org")
	}
}

func TestOSService_OpenWebPreview_RejectsDisallowedInputs(t *testing.T) {
	called := false
	svc := NewOSService(WithWebPreviewOpener(func(_ context.Context, _ string, _ string) error {
		called = true
		return nil
	}))

	invalid := []string{
		"",
		"   ",
		"file:///etc/passwd",
		"javascript:alert(1)",
		"data:text/html,<h1>x</h1>",
		"/relative/path",
		"https:///missing-host",
	}
	for _, raw := range invalid {
		if err := svc.OpenWebPreview(context.Background(), raw, "Title"); err == nil {
			t.Errorf("expected error for %q, got nil", raw)
		}
	}
	if called {
		t.Fatal("opener must not be called for invalid URLs")
	}

	withoutOpener := NewOSService()
	if err := withoutOpener.OpenWebPreview(context.Background(), "https://example.com/", "Title"); err == nil {
		t.Fatal("expected error when opener is not configured")
	}
}
