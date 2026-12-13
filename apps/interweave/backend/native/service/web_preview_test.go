package service

import (
	"context"
	"testing"
)

type stubWebPreviewController struct {
	openCalls  int
	closeCalls int
	lastURL    string
	lastTitle  string
}

func (s *stubWebPreviewController) Open(_ context.Context, targetURL, title string) error {
	s.openCalls++
	s.lastURL = targetURL
	s.lastTitle = title
	return nil
}

func (s *stubWebPreviewController) Close(_ context.Context) error {
	s.closeCalls++
	return nil
}

func TestOSService_OpenWebPreview_ValidatesURLAndDelegates(t *testing.T) {
	stub := &stubWebPreviewController{}
	svc := NewOSService(WithWebPreviewController(stub))

	if err := svc.OpenWebPreview(context.Background(), "  https://example.com/article/  ", "  Article Title  "); err != nil {
		t.Fatalf("OpenWebPreview valid URL: %v", err)
	}
	if stub.openCalls != 1 {
		t.Fatalf("expected 1 open call, got %d", stub.openCalls)
	}
	if stub.lastURL != "https://example.com/article/" {
		t.Fatalf("expected normalized URL, got %q", stub.lastURL)
	}
	if stub.lastTitle != "Article Title" {
		t.Fatalf("expected trimmed title, got %q", stub.lastTitle)
	}

	if err := svc.OpenWebPreview(context.Background(), "http://docs.example.org/guide", "   "); err != nil {
		t.Fatalf("OpenWebPreview empty title: %v", err)
	}
	if stub.lastTitle != "http://docs.example.org/guide" {
		t.Fatalf("expected URL fallback title, got %q", stub.lastTitle)
	}

	if err := svc.CloseWebPreview(context.Background()); err != nil {
		t.Fatalf("CloseWebPreview: %v", err)
	}
	if stub.closeCalls != 1 {
		t.Fatalf("expected 1 close call, got %d", stub.closeCalls)
	}
}

func TestOSService_OpenWebPreview_RejectsDisallowedInputs(t *testing.T) {
	stub := &stubWebPreviewController{}
	svc := NewOSService(WithWebPreviewController(stub))

	for _, raw := range []string{
		"",
		"   ",
		"javascript:alert(1)",
		"file:///etc/passwd",
		"data:text/html,hi",
		"https:///no-host",
		"not a url",
	} {
		if err := svc.OpenWebPreview(context.Background(), raw, "Title"); err == nil {
			t.Fatalf("expected error for %q", raw)
		}
	}
	if stub.openCalls != 0 {
		t.Fatalf("expected no delegate calls on invalid inputs, got %d", stub.openCalls)
	}

	withoutCtrl := NewOSService()
	if err := withoutCtrl.OpenWebPreview(context.Background(), "https://example.com/", "Title"); err == nil {
		t.Fatalf("expected error when web preview controller is not configured")
	}
	if err := withoutCtrl.CloseWebPreview(context.Background()); err != nil {
		t.Fatalf("CloseWebPreview without controller should be no-op, got %v", err)
	}
}
