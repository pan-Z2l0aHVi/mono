package domain

import (
	"strings"
	"testing"
	"unicode/utf8"
)

func TestNormalizeAndValidateEmail(t *testing.T) {
	got, err := NormalizeAndValidateEmail("  Alice@Example.COM ")
	if err != nil || got != "alice@example.com" {
		t.Fatalf("unexpected email result: got=%q err=%v", got, err)
	}

	invalid := []string{
		"",
		"not-an-email",
		"Alice <alice@example.com>",
		"alice@localhost",
		"alice\x00@example.com",
		"alice @example.com",
		strings.Repeat("a", 250) + "@b.com",
	}
	for _, in := range invalid {
		if _, err := NormalizeAndValidateEmail(in); err == nil {
			t.Fatalf("expected error for invalid email %q", in)
		}
	}
}

func TestValidatePassword(t *testing.T) {
	if err := ValidatePassword("CorrectHorse1!"); err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if err := ValidatePassword("short7!"); err == nil {
		t.Fatal("expected error for short password")
	}
	if err := ValidatePassword(strings.Repeat("a", 129)); err == nil {
		t.Fatal("expected error for >128 byte password")
	}
	if err := ValidatePassword("validpass\x00123"); err == nil {
		t.Fatal("expected error for null byte password")
	}
}

func TestValidateAvatarURL(t *testing.T) {
	if got, err := ValidateAvatarURL(""); err != nil || got != "" {
		t.Fatalf("empty avatar_url should be allowed: got=%q err=%v", got, err)
	}
	if got, err := ValidateAvatarURL("https://cdn.example.com/a.png"); err != nil || got != "https://cdn.example.com/a.png" {
		t.Fatalf("valid https avatar_url failed: got=%q err=%v", got, err)
	}

	invalid := []string{
		"http://cdn.example.com/a.png",
		"javascript:alert(1)",
		"https://",
		"https://user:pass@cdn.example.com/a.png",
		"https://cdn.example.com/\nfoo",
		"https://cdn.example.com/" + strings.Repeat("a", 2048),
	}
	for _, in := range invalid {
		if _, err := ValidateAvatarURL(in); err == nil {
			t.Fatalf("expected error for invalid avatar_url %q", in)
		}
	}
}

func TestSanitizeUserAgentUTF8Safe(t *testing.T) {
	// 511 ASCII bytes + 3-byte Chinese rune => must not split multi-byte UTF-8
	raw := strings.Repeat("a", 511) + "中" + "tail"
	got := SanitizeUserAgent(raw)
	if len(got) > MaxUserAgentBytes {
		t.Fatalf("exceeded max bytes: %d", len(got))
	}
	if !utf8.ValidString(got) {
		t.Fatal("SanitizeUserAgent produced invalid UTF-8")
	}
	if len(got) != 511 {
		t.Fatalf("expected 511 bytes before 3-byte rune, got %d", len(got))
	}

	withCtrl := "Mozilla/5.0\x00\r\nTest"
	if cleaned := SanitizeUserAgent(withCtrl); cleaned != "Mozilla/5.0Test" {
		t.Fatalf("unexpected cleaned UA: %q", cleaned)
	}
}
