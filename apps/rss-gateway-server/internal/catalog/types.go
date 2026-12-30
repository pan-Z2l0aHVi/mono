package catalog

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"net/url"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/source"
)

const (
	MaxQueryRunes       = 128
	MaxQueryTokens      = 16
	maxDescriptionRunes = 240
	maxSourcesRespBytes = 2 << 20 // 2 MiB cap for /v1/sources responses
)

var (
	ErrInvalidQuery  = errors.New("invalid search query")
	ErrUpstreamError = errors.New("catalog response failed safety checks")
)

// SearchRequest represents validated query parameters for GET /v1/sources.
type SearchRequest struct {
	Query  string
	Limit  int
	Offset int
}

// SearchResult holds the pre-serialized JSON payload and strong ETag.
type SearchResult struct {
	Payload []byte
	ETag    string
}

// SourceCard is the strict public wire representation of a discoverable source.
// Internal metadata such as origin, archived, feed_url, and feed_id are omitted.
type SourceCard struct {
	Source      string `json:"source"`
	Title       string `json:"title"`
	Description string `json:"description,omitempty"`
	Platform    string `json:"platform"`
	SiteURL     string `json:"site_url,omitempty"`
}

type sourcesResponse struct {
	Sources []SourceCard `json:"sources"`
	Total   int          `json:"total"`
	Limit   int          `json:"limit"`
	Offset  int          `json:"offset"`
	HasMore bool         `json:"has_more"`
}

// ActiveSource represents an enabled canonical Miniflux feed exported by the service layer.
type ActiveSource struct {
	Source      string
	Title       string
	Description string
	SiteURL     string
	Platform    string
}

// ActiveSourcesProvider returns current active Miniflux sources and their snapshot generation.
type ActiveSourcesProvider func(ctx context.Context) ([]ActiveSource, uint64)

type sourceTier int

const (
	tierRSSHub   sourceTier = 1
	tierMiniflux sourceTier = 2
	tierSeed     sourceTier = 3
)

type rawEntry struct {
	Source      string
	Title       string
	Description string
	Platform    string
	SiteURL     string
	Aliases     []string
	Weight      int
	Tier        sourceTier
}

type indexedEntry struct {
	card          SourceCard
	tier          sourceTier
	weight        int
	baseScore     int
	titleLower    string
	platformLower string
	sourceLower   string
	descLower     string
	aliasesLower  []string
	compactText   string
}

func computeETag(payload []byte) string {
	sum := sha256.Sum256(payload)
	return `"` + hex.EncodeToString(sum[:16]) + `"`
}

func normalizeDescription(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	collapsed := strings.Join(strings.Fields(trimmed), " ")
	if utf8.RuneCountInString(collapsed) <= maxDescriptionRunes {
		return collapsed
	}
	runes := []rune(collapsed)
	return strings.TrimSpace(string(runes[:maxDescriptionRunes]))
}

func normalizePlatform(raw, canonicalPath string) string {
	p := strings.ToLower(strings.TrimSpace(raw))
	if p != "" {
		return p
	}
	pathOnly, _, _ := strings.Cut(canonicalPath, "?")
	trimmed := strings.TrimPrefix(pathOnly, "/")
	seg, _, _ := strings.Cut(trimmed, "/")
	return strings.ToLower(seg)
}

func normalizeSiteURL(raw string, normalizer *source.Normalizer, secretsRaw []string, secretForms [][]byte) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || containsControlOrSpace(trimmed) {
		return ""
	}

	var candidate string
	if strings.Contains(trimmed, "://") {
		candidate = trimmed
	} else {
		if strings.HasPrefix(trimmed, "//") || strings.Contains(trimmed, ":") {
			return ""
		}
		candidate = "https://" + trimmed
	}

	parsed, err := url.Parse(candidate)
	if err != nil || parsed.Opaque != "" || parsed.User != nil {
		return ""
	}
	scheme := strings.ToLower(parsed.Scheme)
	if scheme != "http" && scheme != "https" {
		return ""
	}
	host := parsed.Hostname()
	if host == "" || !strings.Contains(host, ".") {
		return ""
	}
	normalized := parsed.String()
	if normalizer != nil {
		if normalizer.ShouldOmitSiteURL(normalized, secretsRaw) {
			return ""
		}
		if normalizer.ContainsMinifluxOrigin(normalized) {
			return ""
		}
	}
	if source.ContainsAnySecretString(normalized, secretForms) {
		return ""
	}
	return normalized
}

func isSafeEntryFields(e rawEntry, normalizer *source.Normalizer, secretForms [][]byte) bool {
	fields := make([]string, 0, 4+len(e.Aliases))
	fields = append(fields, e.Source, e.Title, e.Description, e.Platform)
	fields = append(fields, e.Aliases...)
	for _, f := range fields {
		if f == "" {
			continue
		}
		if source.ContainsAnySecretString(f, secretForms) {
			return false
		}
		if normalizer != nil && normalizer.ContainsMinifluxOrigin(f) {
			return false
		}
	}
	return true
}

func containsControlOrSpace(s string) bool {
	for i := 0; i < len(s); i++ {
		if s[i] <= 0x20 || s[i] == 0x7f {
			return true
		}
	}
	return false
}

func containsControlRune(s string) bool {
	for _, r := range s {
		if unicode.IsControl(r) {
			return true
		}
	}
	return false
}

func compactSearchText(parts ...string) string {
	var b strings.Builder
	for _, p := range parts {
		for _, r := range strings.ToLower(p) {
			if unicode.IsSpace(r) {
				continue
			}
			switch r {
			case '·', '-', '_', '/', '|', ':', '：', '.', ',', '，', '、', '(', ')', '（', '）':
				continue
			default:
				b.WriteRune(r)
			}
		}
	}
	return b.String()
}

// ParseQuery validates and tokenizes the optional `q` parameter.
// Empty or whitespace-only input returns (nil, nil).
func ParseQuery(raw string) ([]string, error) {
	if !utf8.ValidString(raw) || containsControlRune(raw) {
		return nil, ErrInvalidQuery
	}
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil, nil
	}
	if utf8.RuneCountInString(trimmed) > MaxQueryRunes {
		return nil, ErrInvalidQuery
	}
	fields := strings.Fields(strings.ToLower(trimmed))
	if len(fields) == 0 {
		return nil, nil
	}
	seen := make(map[string]struct{}, len(fields))
	tokens := make([]string, 0, len(fields))
	for _, f := range fields {
		if _, ok := seen[f]; ok {
			continue
		}
		seen[f] = struct{}{}
		tokens = append(tokens, f)
		if len(tokens) > MaxQueryTokens {
			return nil, ErrInvalidQuery
		}
	}
	return tokens, nil
}
