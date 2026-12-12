package service

import (
	"context"
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/webbrowser"
)

type stubWebPreviewController struct {
	lastURL          string
	lastTitle        string
	lastResourceID   string
	focusedID        string
	pinned           bool
	closeUnpinned    bool
	lastWindowAction webbrowser.WindowAction
}

func (s *stubWebPreviewController) Open(_ context.Context, targetURL, title, resourceID string) error {
	s.lastURL = targetURL
	s.lastTitle = title
	s.lastResourceID = resourceID
	return nil
}
func (s *stubWebPreviewController) GetState(_ context.Context) (webbrowser.BrowserSnapshot, error) {
	return webbrowser.BrowserSnapshot{Pinned: s.pinned, Tabs: []webbrowser.TabState{}}, nil
}
func (s *stubWebPreviewController) NotifyFocusedResource(_ context.Context, resourceID string) error {
	s.focusedID = resourceID
	return nil
}
func (s *stubWebPreviewController) CloseIfUnpinned(_ context.Context) error {
	s.closeUnpinned = true
	return nil
}
func (s *stubWebPreviewController) Close(_ context.Context) error { return nil }
func (s *stubWebPreviewController) SetPinned(_ context.Context, pinned bool) (webbrowser.BrowserSnapshot, error) {
	s.pinned = pinned
	return webbrowser.BrowserSnapshot{Pinned: pinned, Tabs: []webbrowser.TabState{}}, nil
}
func (s *stubWebPreviewController) ActivateTab(_ context.Context, _ string) (webbrowser.BrowserSnapshot, error) {
	return webbrowser.BrowserSnapshot{Tabs: []webbrowser.TabState{}}, nil
}
func (s *stubWebPreviewController) CloseTab(_ context.Context, _ string) (webbrowser.BrowserSnapshot, error) {
	return webbrowser.BrowserSnapshot{Tabs: []webbrowser.TabState{}}, nil
}
func (s *stubWebPreviewController) CloseOtherTabs(_ context.Context, _ string) (webbrowser.BrowserSnapshot, error) {
	return webbrowser.BrowserSnapshot{Tabs: []webbrowser.TabState{}}, nil
}
func (s *stubWebPreviewController) GoBack(_ context.Context, _ string) error          { return nil }
func (s *stubWebPreviewController) GoForward(_ context.Context, _ string) error       { return nil }
func (s *stubWebPreviewController) Reload(_ context.Context, _ string) error          { return nil }
func (s *stubWebPreviewController) Stop(_ context.Context, _ string) error            { return nil }
func (s *stubWebPreviewController) RetryTab(_ context.Context, _ string) error        { return nil }
func (s *stubWebPreviewController) OpenTabExternal(_ context.Context, _ string) error { return nil }
func (s *stubWebPreviewController) DismissNotice(_ context.Context) (webbrowser.BrowserSnapshot, error) {
	return webbrowser.BrowserSnapshot{Tabs: []webbrowser.TabState{}}, nil
}
func (s *stubWebPreviewController) SetTheme(_ context.Context, _ bool) error { return nil }
func (s *stubWebPreviewController) WindowAction(_ context.Context, action webbrowser.WindowAction) error {
	s.lastWindowAction = action
	return nil
}

func TestOSService_OpenWebPreview_ValidatesURLAndDelegates(t *testing.T) {
	stub := &stubWebPreviewController{}
	svc := NewOSService(WithWebPreviewController(stub))

	if err := svc.OpenWebPreview(context.Background(), "  https://example.com/article/  ", "  Article Title  ", " res-42 "); err != nil {
		t.Fatalf("OpenWebPreview valid URL: %v", err)
	}
	if stub.lastURL != "https://example.com/article/" {
		t.Fatalf("lastURL = %q, want %q", stub.lastURL, "https://example.com/article/")
	}
	if stub.lastTitle != "Article Title" {
		t.Fatalf("lastTitle = %q, want %q", stub.lastTitle, "Article Title")
	}
	if stub.lastResourceID != "res-42" {
		t.Fatalf("lastResourceID = %q, want %q", stub.lastResourceID, "res-42")
	}

	// 空标题自动回落到 hostname。
	if err := svc.OpenWebPreview(context.Background(), "http://docs.example.org/guide", "   ", "res-99"); err != nil {
		t.Fatalf("OpenWebPreview empty title: %v", err)
	}
	if stub.lastTitle != "docs.example.org" {
		t.Fatalf("lastTitle = %q, want %q", stub.lastTitle, "docs.example.org")
	}

	if err := svc.NotifyWebPreviewFocusedResource(context.Background(), " res-100 "); err != nil {
		t.Fatalf("NotifyWebPreviewFocusedResource: %v", err)
	}
	if stub.focusedID != "res-100" {
		t.Fatalf("focusedID = %q, want res-100", stub.focusedID)
	}

	if err := svc.CloseWebPreviewIfUnpinned(context.Background()); err != nil {
		t.Fatalf("CloseWebPreviewIfUnpinned: %v", err)
	}
	if !stub.closeUnpinned {
		t.Fatal("expected CloseIfUnpinned called")
	}

	if err := svc.WebPreviewWindowAction(context.Background(), webbrowser.WindowActionToggleMaximize); err != nil {
		t.Fatalf("WebPreviewWindowAction: %v", err)
	}
	if stub.lastWindowAction != webbrowser.WindowActionToggleMaximize {
		t.Fatalf("lastWindowAction = %q, want %q", stub.lastWindowAction, webbrowser.WindowActionToggleMaximize)
	}
}

func TestOSService_OpenWebPreview_RejectsDisallowedInputs(t *testing.T) {
	stub := &stubWebPreviewController{}
	svc := NewOSService(WithWebPreviewController(stub))

	invalid := []string{
		"",
		"   ",
		"file:///etc/passwd",
		"javascript:alert(1)",
		"data:text/html,<h1>x</h1>",
		"wails://wails.localhost/index.html",
		"/relative/path",
		"https:///missing-host",
	}
	for _, raw := range invalid {
		if err := svc.OpenWebPreview(context.Background(), raw, "Title", "res-1"); err == nil {
			t.Errorf("expected error for %q, got nil", raw)
		}
	}
	if stub.lastURL != "" {
		t.Fatal("controller must not be called for invalid URLs")
	}

	withoutCtrl := NewOSService()
	if err := withoutCtrl.OpenWebPreview(context.Background(), "https://example.com/", "Title", "res-1"); err == nil {
		t.Fatal("expected error when controller is not configured")
	}
}
