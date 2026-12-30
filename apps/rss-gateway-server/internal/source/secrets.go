package source

import (
	"bytes"
	"encoding/json"
	"html"
	"net/url"
	"strings"
)

// BuildSecretForms expands secret values into raw, URL-escaped, HTML-escaped,
// and JSON-escaped byte forms for fail-closed reflection guards.
func BuildSecretForms(secrets []string) [][]byte {
	seen := make(map[string]struct{}, len(secrets)*3)
	var out [][]byte
	add := func(s string) {
		if s == "" {
			return
		}
		if _, exists := seen[s]; exists {
			return
		}
		seen[s] = struct{}{}
		out = append(out, []byte(s))
	}
	for _, secret := range secrets {
		if secret == "" {
			continue
		}
		add(secret)
		add(url.QueryEscape(secret))
		add(url.PathEscape(secret))
		add(html.EscapeString(secret))
		if encoded, err := json.Marshal(secret); err == nil && len(encoded) >= 2 {
			add(string(encoded[1 : len(encoded)-1]))
		}
		var buf bytes.Buffer
		enc := json.NewEncoder(&buf)
		enc.SetEscapeHTML(true)
		if err := enc.Encode(secret); err == nil {
			trimmed := bytes.TrimSuffix(buf.Bytes(), []byte("\n"))
			if len(trimmed) >= 2 {
				add(string(trimmed[1 : len(trimmed)-1]))
			}
		}
	}
	return out
}

// ContainsAnySecret reports whether body contains any encoded secret form.
func ContainsAnySecret(body []byte, forms [][]byte) bool {
	for _, f := range forms {
		if bytes.Contains(body, f) {
			return true
		}
	}
	return false
}

// ContainsAnySecretString reports whether text contains any encoded secret form.
func ContainsAnySecretString(text string, forms [][]byte) bool {
	if text == "" {
		return false
	}
	for _, f := range forms {
		if strings.Contains(text, string(f)) {
			return true
		}
	}
	return false
}

// PlatformFromKey extracts the lowercased first path segment from a canonical
// RSSHub key or path (for example "/Zhihu/hot?limit=10" -> "zhihu").
func PlatformFromKey(key string) string {
	pathOnly, _, _ := strings.Cut(key, "?")
	trimmed := strings.TrimPrefix(pathOnly, "/")
	seg, _, _ := strings.Cut(trimmed, "/")
	return strings.ToLower(seg)
}
