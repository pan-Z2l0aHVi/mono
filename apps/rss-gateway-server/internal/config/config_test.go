package config

import (
	"strings"
	"testing"
	"time"
)

func validEnv() map[string]string {
	return map[string]string{
		"MINIFLUX_BASE_URL":        "http://miniflux:8080",
		"MINIFLUX_PUBLIC_BASE_URL": "https://read.greypan.com",
		"MINIFLUX_API_TOKEN":       "mf-api-token-secret-value",
		"RSSHUB_BASE_URL":          "http://rsshub:1200",
		"RSSHUB_ACCESS_KEY":        "rsshub-access-key-secret",
		"FEED_PROXY_BASE_URL":      "http://gateway:8087",
		"FEED_PROXY_TOKEN":         "feed-proxy-token-at-least-32-bytes-long",
		"GATEWAY_TOKEN":            "gateway-token-16b",
		"PUBLIC_BASE_URL":          "https://rss.greypan.com",
	}
}

func mapLookup(m map[string]string) func(string) (string, bool) {
	return func(k string) (string, bool) {
		v, ok := m[k]
		return v, ok
	}
}

func TestLoadValidDefaultsAndSummaryRedaction(t *testing.T) {
	env := validEnv()
	cfg, err := Load(mapLookup(env))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	if cfg.AppEnv != "production" || cfg.HTTPAddr != ":8086" || cfg.FeedProxyAddr != ":8087" {
		t.Fatalf("unexpected runtime defaults: %+v", cfg.Summary())
	}
	if cfg.UpstreamTimeout != 60*time.Second || cfg.FeedProxyTimeout != 20*time.Second {
		t.Fatalf("unexpected timeout defaults: %+v", cfg.Summary())
	}
	if cfg.MaxConcurrentSourceRequests != 2 || cfg.MaxConcurrentRequests != 32 || cfg.MaxConcurrentL2Requests != 2 {
		t.Fatalf("unexpected concurrency defaults: %+v", cfg.Summary())
	}
	if len(cfg.SourceBlockedPrefixes) != 2 || cfg.SourceBlockedPrefixes[0] != "/transform" || cfg.SourceBlockedPrefixes[1] != "/rsshub/transform" {
		t.Fatalf("unexpected blocked prefixes: %v", cfg.SourceBlockedPrefixes)
	}

	summary := cfg.Summary()
	for _, secret := range []string{
		env["MINIFLUX_API_TOKEN"],
		env["RSSHUB_ACCESS_KEY"],
		env["FEED_PROXY_TOKEN"],
		env["GATEWAY_TOKEN"],
		env["MINIFLUX_BASE_URL"],
		env["RSSHUB_BASE_URL"],
		env["PUBLIC_BASE_URL"],
	} {
		for k, v := range summary {
			if s, ok := v.(string); ok && strings.Contains(s, secret) {
				t.Fatalf("summary key %q leaked sensitive value", k)
			}
		}
	}
}

func TestLoadRejectsInvalidValuesWithoutLeakingInputs(t *testing.T) {
	cases := []struct {
		name     string
		mutate   func(map[string]string)
		mustName string
		secret   string
	}{
		{
			name:     "missing MINIFLUX_BASE_URL",
			mutate:   func(m map[string]string) { delete(m, "MINIFLUX_BASE_URL") },
			mustName: "MINIFLUX_BASE_URL",
		},
		{
			name:     "base URL with path rejected",
			mutate:   func(m map[string]string) { m["RSSHUB_BASE_URL"] = "http://rsshub:1200/subpath" },
			mustName: "RSSHUB_BASE_URL",
			secret:   "subpath",
		},
		{
			name:     "base URL with userinfo rejected",
			mutate:   func(m map[string]string) { m["PUBLIC_BASE_URL"] = "https://user:pass@rss.greypan.com" },
			mustName: "PUBLIC_BASE_URL",
			secret:   "pass",
		},
		{
			name:     "short GATEWAY_TOKEN rejected",
			mutate:   func(m map[string]string) { m["GATEWAY_TOKEN"] = "short-secret-1" },
			mustName: "GATEWAY_TOKEN",
			secret:   "short-secret-1",
		},
		{
			name:     "short FEED_PROXY_TOKEN rejected",
			mutate:   func(m map[string]string) { m["FEED_PROXY_TOKEN"] = "too-short-proxy-token" },
			mustName: "FEED_PROXY_TOKEN",
			secret:   "too-short-proxy-token",
		},
		{
			name:     "identical gateway and feed proxy tokens rejected",
			mutate:   func(m map[string]string) { m["GATEWAY_TOKEN"] = m["FEED_PROXY_TOKEN"] },
			mustName: "FEED_PROXY_TOKEN",
			secret:   "feed-proxy-token-at-least-32-bytes-long",
		},
		{
			name:     "FEED_PROXY_TIMEOUT exceeding UPSTREAM_TIMEOUT rejected",
			mutate:   func(m map[string]string) { m["FEED_PROXY_TIMEOUT"] = "61s"; m["UPSTREAM_TIMEOUT"] = "60s" },
			mustName: "FEED_PROXY_TIMEOUT",
		},
		{
			name:     "CACHE_TTL out of bounds rejected",
			mutate:   func(m map[string]string) { m["CACHE_TTL"] = "500ms" },
			mustName: "CACHE_TTL",
		},
		{
			name:     "invalid REDIS_URL scheme rejected without leaking creds",
			mutate:   func(m map[string]string) { m["REDIS_URL"] = "http://user:supersecret@redis:6379/0" },
			mustName: "REDIS_URL",
			secret:   "supersecret",
		},
		{
			name:     "REDIS_TIMEOUT above 5s rejected",
			mutate:   func(m map[string]string) { m["REDIS_TIMEOUT"] = "6s" },
			mustName: "REDIS_TIMEOUT",
		},
		{
			name:     "invalid LOG_FORMAT rejected",
			mutate:   func(m map[string]string) { m["LOG_FORMAT"] = "xml-secret" },
			mustName: "LOG_FORMAT",
			secret:   "xml-secret",
		},
		{
			name:     "root blocked prefix rejected",
			mutate:   func(m map[string]string) { m["SOURCE_BLOCKED_PREFIXES"] = "/" },
			mustName: "SOURCE_BLOCKED_PREFIXES",
		},
		{
			name:     "invalid trusted proxy rejected",
			mutate:   func(m map[string]string) { m["HTTP_TRUSTED_PROXIES"] = "not-an-ip-secret" },
			mustName: "HTTP_TRUSTED_PROXIES",
			secret:   "not-an-ip-secret",
		},
		{
			name:     "negative shutdown drain delay rejected",
			mutate:   func(m map[string]string) { m["SHUTDOWN_DRAIN_DELAY"] = "-1s" },
			mustName: "SHUTDOWN_DRAIN_DELAY",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			env := validEnv()
			tc.mutate(env)
			_, err := Load(mapLookup(env))
			if err == nil {
				t.Fatalf("expected error for %s, got nil", tc.name)
			}
			msg := err.Error()
			if !strings.Contains(msg, tc.mustName) {
				t.Fatalf("error %q does not mention %s", msg, tc.mustName)
			}
			if tc.secret != "" && strings.Contains(msg, tc.secret) {
				t.Fatalf("error %q leaked sensitive input", msg)
			}
		})
	}
}

func TestLoadEmptyBlockedPrefixesAllowsClearingDefaults(t *testing.T) {
	env := validEnv()
	env["SOURCE_BLOCKED_PREFIXES"] = ""
	cfg, err := Load(mapLookup(env))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(cfg.SourceBlockedPrefixes) != 0 {
		t.Fatalf("expected empty blocked prefixes, got %v", cfg.SourceBlockedPrefixes)
	}
}

func TestLoadValidRedisURLNormalized(t *testing.T) {
	env := validEnv()
	env["REDIS_URL"] = "rediss://default:pwd@cache.internal:6380/0"
	cfg, err := Load(mapLookup(env))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if cfg.RedisURL == "" {
		t.Fatalf("expected RedisURL to be populated")
	}
	if enabled, _ := cfg.Summary()["redis_enabled"].(bool); !enabled {
		t.Fatalf("expected redis_enabled=true in summary")
	}
}

func TestLoadCatalogConfig(t *testing.T) {
	seedDir := t.TempDir()
	env := validEnv()
	env["UPSTREAM_TIMEOUT"] = "10s"
	env["FEED_PROXY_TIMEOUT"] = "10s"
	env["CATALOG_SEED_DIR"] = seedDir
	env["CATALOG_REFRESH_INTERVAL"] = "2h"
	env["CATALOG_NAMESPACE_MAX_BYTES"] = "8388608"
	env["CATALOG_NAMESPACE_TIMEOUT"] = "15s"

	cfg, err := Load(mapLookup(env))
	if err != nil {
		t.Fatalf("unexpected error with valid catalog config (even when UPSTREAM_TIMEOUT=10s): %v", err)
	}
	if cfg.CatalogSeedDir != seedDir || cfg.CatalogRefreshInterval != 2*time.Hour || cfg.CatalogNamespaceMaxBytes != 8388608 || cfg.CatalogNamespaceTimeout != 15*time.Second {
		t.Fatalf("unexpected catalog config: %+v", cfg.Summary())
	}
	summary := cfg.Summary()
	if summary["catalog_seed_dir_configured"] != true {
		t.Fatalf("expected catalog_seed_dir_configured=true, got %v", summary["catalog_seed_dir_configured"])
	}
	for k, v := range summary {
		if str, ok := v.(string); ok && strings.Contains(str, seedDir) {
			t.Fatalf("summary key %q leaked raw CATALOG_SEED_DIR path", k)
		}
	}

	invalidCases := []struct {
		name     string
		mutate   func(map[string]string)
		mustName string
	}{
		{
			name:     "relative CATALOG_SEED_DIR rejected",
			mutate:   func(m map[string]string) { m["CATALOG_SEED_DIR"] = "relative/seeds" },
			mustName: "CATALOG_SEED_DIR",
		},
		{
			name:     "nonexistent CATALOG_SEED_DIR rejected",
			mutate:   func(m map[string]string) { m["CATALOG_SEED_DIR"] = "/nonexistent/rss-gateway-seeds-dir" },
			mustName: "CATALOG_SEED_DIR",
		},
		{
			name:     "CATALOG_REFRESH_INTERVAL below 1m rejected",
			mutate:   func(m map[string]string) { m["CATALOG_REFRESH_INTERVAL"] = "30s" },
			mustName: "CATALOG_REFRESH_INTERVAL",
		},
		{
			name:     "CATALOG_NAMESPACE_MAX_BYTES above 24MiB rejected",
			mutate:   func(m map[string]string) { m["CATALOG_NAMESPACE_MAX_BYTES"] = "33554432" },
			mustName: "CATALOG_NAMESPACE_MAX_BYTES",
		},
		{
			name:     "CATALOG_NAMESPACE_TIMEOUT above 60s rejected",
			mutate:   func(m map[string]string) { m["CATALOG_NAMESPACE_TIMEOUT"] = "61s" },
			mustName: "CATALOG_NAMESPACE_TIMEOUT",
		},
	}
	for _, tc := range invalidCases {
		t.Run(tc.name, func(t *testing.T) {
			e := validEnv()
			tc.mutate(e)
			if _, err := Load(mapLookup(e)); err == nil || !strings.Contains(err.Error(), tc.mustName) {
				t.Fatalf("expected error mentioning %s, got %v", tc.mustName, err)
			}
		})
	}
}
