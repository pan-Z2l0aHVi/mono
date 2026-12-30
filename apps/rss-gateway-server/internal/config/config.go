package config

import (
	"fmt"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

const (
	DefaultAppEnv                         = "production"
	DefaultLogLevel                       = "info"
	DefaultLogFormat                      = "json"
	DefaultHTTPAddr                       = ":8086"
	DefaultFeedProxyAddr                  = ":8087"
	DefaultUpstreamTimeout                = 60 * time.Second
	DefaultMaxUpstreamBodyBytes     int64 = 8 << 20 // 8 MiB
	DefaultMaxConcurrentSource            = 2
	DefaultMaxResponseBytes         int64 = 10 << 20 // 10 MiB
	DefaultMaxConcurrentRequests          = 32
	DefaultResponseMemoryBudget     int64 = 48 << 20 // 48 MiB
	DefaultMaxConcurrentL2                = 2
	DefaultFeedProxyTimeout               = 20 * time.Second
	DefaultFeedProxyMaxBodyBytes    int64 = 8 << 20 // 8 MiB
	DefaultFeedProxyMaxConns              = 2
	DefaultCacheTTL                       = 45 * time.Second
	DefaultCacheMaxEntries                = 256
	DefaultCacheMaxBytes            int64 = 32 << 20 // 32 MiB
	DefaultRedisKeyPrefix                 = "rss-gateway:"
	DefaultRedisTimeout                   = 500 * time.Millisecond
	DefaultRedisFailureThreshold          = 3
	DefaultRedisCooldown                  = 30 * time.Second
	DefaultSourceBlockedPrefixes          = "/transform,/rsshub/transform"
	DefaultShutdownDrainDelay             = time.Duration(0)
	DefaultShutdownTimeout                = 15 * time.Second
	DefaultCatalogRefreshInterval         = 6 * time.Hour
	DefaultCatalogNamespaceMaxBytes int64 = 16 << 20 // 16 MiB
	MaxCatalogNamespaceMaxBytes     int64 = 24 << 20 // 24 MiB
	DefaultCatalogNamespaceTimeout        = 15 * time.Second
)

// Config holds validated runtime configuration for rss-gateway-server.
// Secret fields are never included in Summary() or error messages.
type Config struct {
	AppEnv             string
	LogLevel           string
	LogFormat          string
	HTTPAddr           string
	FeedProxyAddr      string
	HTTPTrustedProxies []string

	MinifluxBaseURL       string
	MinifluxPublicBaseURL string
	MinifluxAPIToken      string
	RSSHubBaseURL         string
	RSSHubAccessKey       string
	FeedProxyBaseURL      string
	FeedProxyToken        string
	GatewayToken          string
	PublicBaseURL         string

	UpstreamTimeout             time.Duration
	MaxUpstreamBodyBytes        int64
	MaxConcurrentSourceRequests int
	MaxResponseBytes            int64
	MaxConcurrentRequests       int
	ResponseMemoryBudget        int64
	MaxConcurrentL2Requests     int
	FeedProxyTimeout            time.Duration
	FeedProxyMaxBodyBytes       int64
	FeedProxyMaxConcurrency     int

	CacheTTL        time.Duration
	CacheMaxEntries int
	CacheMaxBytes   int64

	RedisURL              string
	RedisKeyPrefix        string
	RedisTimeout          time.Duration
	RedisFailureThreshold int
	RedisCooldown         time.Duration

	SourceBlockedPrefixes []string
	ShutdownDrainDelay    time.Duration
	ShutdownTimeout       time.Duration

	CatalogSeedDir           string
	CatalogRefreshInterval   time.Duration
	CatalogNamespaceMaxBytes int64
	CatalogNamespaceTimeout  time.Duration
}

// Summary returns an allowlisted, secret-free summary safe for structured startup logs.
func (c Config) Summary() map[string]any {
	return map[string]any{
		"app_env":                        c.AppEnv,
		"log_level":                      c.LogLevel,
		"log_format":                     c.LogFormat,
		"http_addr":                      c.HTTPAddr,
		"feed_proxy_addr":                c.FeedProxyAddr,
		"trusted_proxies_count":          len(c.HTTPTrustedProxies),
		"upstream_timeout":               c.UpstreamTimeout.String(),
		"max_upstream_body_bytes":        c.MaxUpstreamBodyBytes,
		"max_concurrent_source_requests": c.MaxConcurrentSourceRequests,
		"max_response_bytes":             c.MaxResponseBytes,
		"max_concurrent_requests":        c.MaxConcurrentRequests,
		"response_memory_budget":         c.ResponseMemoryBudget,
		"max_concurrent_l2_requests":     c.MaxConcurrentL2Requests,
		"feed_proxy_timeout":             c.FeedProxyTimeout.String(),
		"feed_proxy_max_body_bytes":      c.FeedProxyMaxBodyBytes,
		"feed_proxy_max_concurrency":     c.FeedProxyMaxConcurrency,
		"cache_ttl":                      c.CacheTTL.String(),
		"cache_max_entries":              c.CacheMaxEntries,
		"cache_max_bytes":                c.CacheMaxBytes,
		"redis_enabled":                  c.RedisURL != "",
		"redis_timeout":                  c.RedisTimeout.String(),
		"redis_failure_threshold":        c.RedisFailureThreshold,
		"redis_cooldown":                 c.RedisCooldown.String(),
		"source_blocked_prefixes_count":  len(c.SourceBlockedPrefixes),
		"shutdown_drain_delay":           c.ShutdownDrainDelay.String(),
		"shutdown_timeout":               c.ShutdownTimeout.String(),
		"catalog_seed_dir_configured":    c.CatalogSeedDir != "",
		"catalog_refresh_interval":       c.CatalogRefreshInterval.String(),
		"catalog_namespace_max_bytes":    c.CatalogNamespaceMaxBytes,
		"catalog_namespace_timeout":      c.CatalogNamespaceTimeout.String(),
	}
}

// LoadFromEnv reads and validates configuration from process environment variables.
func LoadFromEnv() (Config, error) {
	return Load(os.LookupEnv)
}

// Load reads and validates configuration using the supplied lookup function.
// Error messages reference only variable names and validation rules, never raw values.
func Load(lookup func(string) (string, bool)) (Config, error) {
	var cfg Config
	var err error

	cfg.AppEnv = stringOrDefault(lookup, "APP_ENV", DefaultAppEnv)
	cfg.LogLevel = strings.ToLower(stringOrDefault(lookup, "LOG_LEVEL", DefaultLogLevel))
	if !isOneOf(cfg.LogLevel, "debug", "info", "warn", "warning", "error") {
		return Config{}, fmt.Errorf("LOG_LEVEL must be one of debug, info, warn, error")
	}

	cfg.LogFormat = strings.ToLower(stringOrDefault(lookup, "LOG_FORMAT", DefaultLogFormat))
	if !isOneOf(cfg.LogFormat, "json", "pretty") {
		return Config{}, fmt.Errorf("LOG_FORMAT must be json or pretty")
	}

	cfg.HTTPAddr = stringOrDefault(lookup, "HTTP_ADDR", DefaultHTTPAddr)
	if _, _, err = net.SplitHostPort(cfg.HTTPAddr); err != nil {
		return Config{}, fmt.Errorf("HTTP_ADDR must be a valid host:port")
	}

	cfg.FeedProxyAddr = stringOrDefault(lookup, "FEED_PROXY_ADDR", DefaultFeedProxyAddr)
	if _, _, err = net.SplitHostPort(cfg.FeedProxyAddr); err != nil {
		return Config{}, fmt.Errorf("FEED_PROXY_ADDR must be a valid host:port")
	}

	if rawProxies, ok := lookup("HTTP_TRUSTED_PROXIES"); ok && strings.TrimSpace(rawProxies) != "" {
		cfg.HTTPTrustedProxies, err = parseTrustedProxies(rawProxies)
		if err != nil {
			return Config{}, err
		}
	}

	if cfg.MinifluxBaseURL, err = requiredOriginURL(lookup, "MINIFLUX_BASE_URL"); err != nil {
		return Config{}, err
	}
	if cfg.MinifluxPublicBaseURL, err = requiredOriginURL(lookup, "MINIFLUX_PUBLIC_BASE_URL"); err != nil {
		return Config{}, err
	}
	if cfg.RSSHubBaseURL, err = requiredOriginURL(lookup, "RSSHUB_BASE_URL"); err != nil {
		return Config{}, err
	}
	if cfg.FeedProxyBaseURL, err = requiredOriginURL(lookup, "FEED_PROXY_BASE_URL"); err != nil {
		return Config{}, err
	}
	if cfg.PublicBaseURL, err = requiredOriginURL(lookup, "PUBLIC_BASE_URL"); err != nil {
		return Config{}, err
	}

	if cfg.MinifluxAPIToken, err = requiredNonEmpty(lookup, "MINIFLUX_API_TOKEN"); err != nil {
		return Config{}, err
	}
	if cfg.RSSHubAccessKey, err = requiredNonEmpty(lookup, "RSSHUB_ACCESS_KEY"); err != nil {
		return Config{}, err
	}
	if cfg.GatewayToken, err = requiredNonEmpty(lookup, "GATEWAY_TOKEN"); err != nil {
		return Config{}, err
	}
	if len(cfg.GatewayToken) < 16 {
		return Config{}, fmt.Errorf("GATEWAY_TOKEN must be at least 16 bytes")
	}
	if cfg.FeedProxyToken, err = requiredNonEmpty(lookup, "FEED_PROXY_TOKEN"); err != nil {
		return Config{}, err
	}
	if len(cfg.FeedProxyToken) < 32 {
		return Config{}, fmt.Errorf("FEED_PROXY_TOKEN must be at least 32 bytes")
	}
	if cfg.FeedProxyToken == cfg.GatewayToken {
		return Config{}, fmt.Errorf("FEED_PROXY_TOKEN must differ from GATEWAY_TOKEN")
	}

	if cfg.UpstreamTimeout, err = durationPositive(lookup, "UPSTREAM_TIMEOUT", DefaultUpstreamTimeout); err != nil {
		return Config{}, err
	}
	if cfg.MaxUpstreamBodyBytes, err = int64Positive(lookup, "MAX_UPSTREAM_BODY_BYTES", DefaultMaxUpstreamBodyBytes); err != nil {
		return Config{}, err
	}
	if cfg.MaxConcurrentSourceRequests, err = intPositive(lookup, "MAX_CONCURRENT_SOURCE_REQUESTS", DefaultMaxConcurrentSource); err != nil {
		return Config{}, err
	}
	if cfg.MaxResponseBytes, err = int64Positive(lookup, "MAX_RESPONSE_BYTES", DefaultMaxResponseBytes); err != nil {
		return Config{}, err
	}
	if cfg.MaxConcurrentRequests, err = intPositive(lookup, "MAX_CONCURRENT_REQUESTS", DefaultMaxConcurrentRequests); err != nil {
		return Config{}, err
	}
	if cfg.ResponseMemoryBudget, err = int64Positive(lookup, "RESPONSE_MEMORY_BUDGET", DefaultResponseMemoryBudget); err != nil {
		return Config{}, err
	}
	if cfg.MaxConcurrentL2Requests, err = intPositive(lookup, "MAX_CONCURRENT_L2_REQUESTS", DefaultMaxConcurrentL2); err != nil {
		return Config{}, err
	}

	if cfg.FeedProxyTimeout, err = durationPositive(lookup, "FEED_PROXY_TIMEOUT", DefaultFeedProxyTimeout); err != nil {
		return Config{}, err
	}
	if cfg.FeedProxyTimeout > cfg.UpstreamTimeout {
		return Config{}, fmt.Errorf("FEED_PROXY_TIMEOUT must be less than or equal to UPSTREAM_TIMEOUT")
	}
	if cfg.FeedProxyMaxBodyBytes, err = int64Positive(lookup, "FEED_PROXY_MAX_BODY_BYTES", DefaultFeedProxyMaxBodyBytes); err != nil {
		return Config{}, err
	}
	if cfg.FeedProxyMaxConcurrency, err = intPositive(lookup, "FEED_PROXY_MAX_CONCURRENCY", DefaultFeedProxyMaxConns); err != nil {
		return Config{}, err
	}

	if cfg.CacheTTL, err = durationPositive(lookup, "CACHE_TTL", DefaultCacheTTL); err != nil {
		return Config{}, err
	}
	if cfg.CacheTTL < time.Second || cfg.CacheTTL > 10*time.Minute {
		return Config{}, fmt.Errorf("CACHE_TTL must be between 1s and 10m")
	}
	if cfg.CacheMaxEntries, err = intPositive(lookup, "CACHE_MAX_ENTRIES", DefaultCacheMaxEntries); err != nil {
		return Config{}, err
	}
	if cfg.CacheMaxBytes, err = int64Positive(lookup, "CACHE_MAX_BYTES", DefaultCacheMaxBytes); err != nil {
		return Config{}, err
	}

	if rawRedis, ok := lookup("REDIS_URL"); ok && strings.TrimSpace(rawRedis) != "" {
		trimmed := strings.TrimSpace(rawRedis)
		if err = validateRedisURL(trimmed); err != nil {
			return Config{}, err
		}
		cfg.RedisURL = trimmed
	}
	cfg.RedisKeyPrefix = stringOrDefault(lookup, "REDIS_KEY_PREFIX", DefaultRedisKeyPrefix)
	if cfg.RedisTimeout, err = durationPositive(lookup, "REDIS_TIMEOUT", DefaultRedisTimeout); err != nil {
		return Config{}, err
	}
	if cfg.RedisTimeout > 5*time.Second {
		return Config{}, fmt.Errorf("REDIS_TIMEOUT must be at most 5s")
	}
	if cfg.RedisFailureThreshold, err = intPositive(lookup, "REDIS_FAILURE_THRESHOLD", DefaultRedisFailureThreshold); err != nil {
		return Config{}, err
	}
	if cfg.RedisCooldown, err = durationPositive(lookup, "REDIS_COOLDOWN", DefaultRedisCooldown); err != nil {
		return Config{}, err
	}

	rawBlocked := DefaultSourceBlockedPrefixes
	if v, ok := lookup("SOURCE_BLOCKED_PREFIXES"); ok {
		rawBlocked = v
	}
	if cfg.SourceBlockedPrefixes, err = parseBlockedPrefixes(rawBlocked); err != nil {
		return Config{}, err
	}

	if cfg.ShutdownDrainDelay, err = durationNonNegative(lookup, "SHUTDOWN_DRAIN_DELAY", DefaultShutdownDrainDelay); err != nil {
		return Config{}, err
	}
	if cfg.ShutdownTimeout, err = durationPositive(lookup, "SHUTDOWN_TIMEOUT", DefaultShutdownTimeout); err != nil {
		return Config{}, err
	}

	if rawSeedDir, ok := lookup("CATALOG_SEED_DIR"); ok && strings.TrimSpace(rawSeedDir) != "" {
		trimmed := strings.TrimSpace(rawSeedDir)
		if containsControl(trimmed) {
			return Config{}, fmt.Errorf("CATALOG_SEED_DIR must not contain control characters")
		}
		if !filepath.IsAbs(trimmed) {
			return Config{}, fmt.Errorf("CATALOG_SEED_DIR must be an absolute path")
		}
		info, statErr := os.Stat(trimmed)
		if statErr != nil || !info.IsDir() {
			return Config{}, fmt.Errorf("CATALOG_SEED_DIR must be an existing readable directory")
		}
		cfg.CatalogSeedDir = trimmed
	}
	if cfg.CatalogRefreshInterval, err = durationPositive(lookup, "CATALOG_REFRESH_INTERVAL", DefaultCatalogRefreshInterval); err != nil {
		return Config{}, err
	}
	if cfg.CatalogRefreshInterval < time.Minute {
		return Config{}, fmt.Errorf("CATALOG_REFRESH_INTERVAL must be at least 1m")
	}
	if cfg.CatalogNamespaceMaxBytes, err = int64Positive(lookup, "CATALOG_NAMESPACE_MAX_BYTES", DefaultCatalogNamespaceMaxBytes); err != nil {
		return Config{}, err
	}
	if cfg.CatalogNamespaceMaxBytes > MaxCatalogNamespaceMaxBytes {
		return Config{}, fmt.Errorf("CATALOG_NAMESPACE_MAX_BYTES must be at most %d", MaxCatalogNamespaceMaxBytes)
	}
	if cfg.CatalogNamespaceTimeout, err = durationPositive(lookup, "CATALOG_NAMESPACE_TIMEOUT", DefaultCatalogNamespaceTimeout); err != nil {
		return Config{}, err
	}
	if cfg.CatalogNamespaceTimeout < time.Second || cfg.CatalogNamespaceTimeout > 60*time.Second {
		return Config{}, fmt.Errorf("CATALOG_NAMESPACE_TIMEOUT must be between 1s and 60s")
	}

	return cfg, nil
}

// SecretValues returns all configured secret strings for response/log reflection guards.
func (c Config) SecretValues() []string {
	out := make([]string, 0, 4)
	for _, s := range []string{c.GatewayToken, c.FeedProxyToken, c.MinifluxAPIToken, c.RSSHubAccessKey} {
		if s != "" {
			out = append(out, s)
		}
	}
	return out
}

func stringOrDefault(lookup func(string) (string, bool), key, def string) string {
	v, ok := lookup(key)
	if !ok {
		return def
	}
	trimmed := strings.TrimSpace(v)
	if trimmed == "" {
		return def
	}
	return trimmed
}

func requiredNonEmpty(lookup func(string) (string, bool), key string) (string, error) {
	v, ok := lookup(key)
	if !ok {
		return "", fmt.Errorf("%s is required", key)
	}
	trimmed := strings.TrimSpace(v)
	if trimmed == "" {
		return "", fmt.Errorf("%s must not be empty", key)
	}
	if containsControl(trimmed) {
		return "", fmt.Errorf("%s must not contain control characters", key)
	}
	return trimmed, nil
}

func requiredOriginURL(lookup func(string) (string, bool), key string) (string, error) {
	raw, err := requiredNonEmpty(lookup, key)
	if err != nil {
		return "", err
	}
	u, err := url.Parse(raw)
	if err != nil || u.Opaque != "" {
		return "", fmt.Errorf("%s must be a valid origin-only http/https URL", key)
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return "", fmt.Errorf("%s must use http or https scheme", key)
	}
	if u.Host == "" || u.Hostname() == "" {
		return "", fmt.Errorf("%s must include a host", key)
	}
	if u.User != nil {
		return "", fmt.Errorf("%s must not contain userinfo", key)
	}
	if u.Path != "" && u.Path != "/" {
		return "", fmt.Errorf("%s must be origin-only without a path", key)
	}
	if u.RawQuery != "" || u.ForceQuery || u.Fragment != "" {
		return "", fmt.Errorf("%s must be origin-only without query or fragment", key)
	}
	if port := u.Port(); port != "" {
		p, err := strconv.Atoi(port)
		if err != nil || p < 1 || p > 65535 {
			return "", fmt.Errorf("%s contains an invalid port", key)
		}
	}
	host := strings.ToLower(u.Hostname())
	if strings.Contains(host, ":") {
		host = "[" + host + "]"
	}
	port := u.Port()
	if (scheme == "http" && port == "80") || (scheme == "https" && port == "443") {
		port = ""
	}
	if port != "" {
		host = host + ":" + port
	}
	return (&url.URL{Scheme: scheme, Host: host}).String(), nil
}

func validateRedisURL(raw string) error {
	if containsControl(raw) {
		return fmt.Errorf("REDIS_URL must not contain control characters")
	}
	u, err := url.Parse(raw)
	if err != nil || u.Opaque != "" {
		return fmt.Errorf("REDIS_URL must be a valid redis:// or rediss:// URL")
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "redis" && scheme != "rediss" {
		return fmt.Errorf("REDIS_URL must use redis or rediss scheme")
	}
	if u.Host == "" || u.Hostname() == "" {
		return fmt.Errorf("REDIS_URL must include a host")
	}
	return nil
}

func parseTrustedProxies(raw string) ([]string, error) {
	parts := strings.Split(raw, ",")
	out := make([]string, 0, len(parts))
	for _, part := range parts {
		p := strings.TrimSpace(part)
		if p == "" {
			continue
		}
		if strings.Contains(p, "/") {
			if _, _, err := net.ParseCIDR(p); err != nil {
				return nil, fmt.Errorf("HTTP_TRUSTED_PROXIES contains an invalid CIDR entry")
			}
		} else if net.ParseIP(p) == nil {
			return nil, fmt.Errorf("HTTP_TRUSTED_PROXIES contains an invalid IP entry")
		}
		out = append(out, p)
	}
	return out, nil
}

func parseBlockedPrefixes(raw string) ([]string, error) {
	if strings.TrimSpace(raw) == "" {
		return nil, nil
	}
	parts := strings.Split(raw, ",")
	out := make([]string, 0, len(parts))
	for _, part := range parts {
		p := strings.TrimSpace(part)
		if p == "" {
			continue
		}
		if containsControl(p) || !strings.HasPrefix(p, "/") || strings.ContainsAny(p, "?#\\") {
			return nil, fmt.Errorf("SOURCE_BLOCKED_PREFIXES entries must be absolute path prefixes starting with /")
		}
		trimmed := strings.TrimRight(p, "/")
		if trimmed == "" {
			return nil, fmt.Errorf("SOURCE_BLOCKED_PREFIXES must not block root path /")
		}
		out = append(out, strings.ToLower(trimmed))
	}
	return out, nil
}

func durationPositive(lookup func(string) (string, bool), key string, def time.Duration) (time.Duration, error) {
	v, ok := lookup(key)
	if !ok || strings.TrimSpace(v) == "" {
		return def, nil
	}
	d, err := time.ParseDuration(strings.TrimSpace(v))
	if err != nil || d <= 0 {
		return 0, fmt.Errorf("%s must be a positive duration", key)
	}
	return d, nil
}

func durationNonNegative(lookup func(string) (string, bool), key string, def time.Duration) (time.Duration, error) {
	v, ok := lookup(key)
	if !ok || strings.TrimSpace(v) == "" {
		return def, nil
	}
	d, err := time.ParseDuration(strings.TrimSpace(v))
	if err != nil || d < 0 {
		return 0, fmt.Errorf("%s must be a non-negative duration", key)
	}
	return d, nil
}

func intPositive(lookup func(string) (string, bool), key string, def int) (int, error) {
	v, ok := lookup(key)
	if !ok || strings.TrimSpace(v) == "" {
		return def, nil
	}
	n, err := strconv.Atoi(strings.TrimSpace(v))
	if err != nil || n <= 0 {
		return 0, fmt.Errorf("%s must be a positive integer", key)
	}
	return n, nil
}

func int64Positive(lookup func(string) (string, bool), key string, def int64) (int64, error) {
	v, ok := lookup(key)
	if !ok || strings.TrimSpace(v) == "" {
		return def, nil
	}
	n, err := strconv.ParseInt(strings.TrimSpace(v), 10, 64)
	if err != nil || n <= 0 {
		return 0, fmt.Errorf("%s must be a positive integer", key)
	}
	return n, nil
}

func containsControl(s string) bool {
	for i := 0; i < len(s); i++ {
		if s[i] < 0x20 || s[i] == 0x7f {
			return true
		}
	}
	return false
}

func isOneOf(v string, allowed ...string) bool {
	for _, a := range allowed {
		if v == a {
			return true
		}
	}
	return false
}
