package domain

import (
	"net/mail"
	"net/url"
	"strings"
	"unicode/utf8"
)

const (
	MaxEmailBytes       = 254
	MinPasswordRunes    = 8
	MaxPasswordBytes    = 128
	MaxDisplayNameRunes = 100
	MaxAvatarURLBytes   = 2048
	MaxUserAgentBytes   = 512
)

func containsNullByte(s string) bool {
	return strings.IndexByte(s, 0) >= 0
}

func containsASCIIControl(s string) bool {
	for i := 0; i < len(s); i++ {
		b := s[i]
		if b < 0x20 || b == 0x7f {
			return true
		}
	}
	return false
}

func NormalizeAndValidateEmail(raw string) (string, error) {
	if containsNullByte(raw) {
		return "", NewValidationError("email contains invalid characters")
	}
	normalized := strings.ToLower(strings.TrimSpace(raw))
	if normalized == "" || len(normalized) > MaxEmailBytes {
		return "", NewValidationError("email must be between 1 and 254 characters")
	}
	if containsASCIIControl(normalized) || strings.ContainsAny(normalized, " \t\r\n") {
		return "", NewValidationError("email format is invalid")
	}
	addr, err := mail.ParseAddress(normalized)
	if err != nil || addr.Address != normalized || addr.Name != "" {
		return "", NewValidationError("email format is invalid")
	}
	at := strings.LastIndexByte(normalized, '@')
	if at <= 0 || at >= len(normalized)-1 || !strings.Contains(normalized[at+1:], ".") {
		return "", NewValidationError("email format is invalid")
	}
	return normalized, nil
}

func ValidatePassword(password string) error {
	if containsNullByte(password) {
		return NewValidationError("password contains invalid characters")
	}
	if !utf8.ValidString(password) {
		return NewValidationError("password must be valid UTF-8")
	}
	if len(password) > MaxPasswordBytes {
		return NewValidationError("password must be at most 128 bytes")
	}
	if utf8.RuneCountInString(password) < MinPasswordRunes {
		return NewValidationError("password must be at least 8 characters")
	}
	return nil
}

func NormalizeAndValidateDisplayName(raw string) (string, error) {
	if containsNullByte(raw) || !utf8.ValidString(raw) {
		return "", NewValidationError("display_name contains invalid characters")
	}
	trimmed := strings.TrimSpace(raw)
	if containsASCIIControl(trimmed) {
		return "", NewValidationError("display_name must not contain control characters")
	}
	if utf8.RuneCountInString(trimmed) > MaxDisplayNameRunes {
		return "", NewValidationError("display_name must be at most 100 characters")
	}
	return trimmed, nil
}

func ValidateAvatarURL(raw string) (string, error) {
	if containsNullByte(raw) || !utf8.ValidString(raw) {
		return "", NewValidationError("avatar_url contains invalid characters")
	}
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", nil
	}
	if len(trimmed) > MaxAvatarURLBytes || containsASCIIControl(trimmed) {
		return "", NewValidationError("avatar_url is invalid")
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || parsed.Scheme != "https" || parsed.Host == "" || parsed.User != nil {
		return "", NewValidationError("avatar_url must be a valid https URL without credentials")
	}
	return trimmed, nil
}

// SanitizeUserAgent strips null bytes and ASCII control characters, repairs
// invalid UTF-8, and truncates cleanly along UTF-8 rune boundaries to <= 512 bytes.
func SanitizeUserAgent(raw string) string {
	valid := strings.ToValidUTF8(raw, "")
	var b strings.Builder
	b.Grow(min(len(valid), MaxUserAgentBytes))
	for _, r := range valid {
		if r == 0 || (r >= 0 && r < 0x20) || r == 0x7f {
			continue
		}
		rLen := utf8.RuneLen(r)
		if rLen < 0 {
			continue
		}
		if b.Len()+rLen > MaxUserAgentBytes {
			break
		}
		b.WriteRune(r)
	}
	return b.String()
}
