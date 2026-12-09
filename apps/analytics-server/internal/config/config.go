package config

import (
	"fmt"
	"log/slog"
	"net"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	HTTPAddr            string
	LogFormat           string
	LogLevel            slog.Level
	ShutdownTimeout     time.Duration
	ShutdownDrainDelay  time.Duration
	StoreWriteTimeout   time.Duration
	MaxBodyBytes        int64
	MaxBatchSize        int
	MaxInflightRequests int
	CORSAllowAll        bool
	CORSAllowedOrigins  []string
	MemorySinkCapacity  int
}

func Load() (Config, error) {
	cfg := Config{
		HTTPAddr:            env("HTTP_ADDR", ":8081"),
		LogFormat:           env("LOG_FORMAT", "json"),
		LogLevel:            slog.LevelInfo,
		ShutdownTimeout:     20 * time.Second,
		ShutdownDrainDelay:  0,
		StoreWriteTimeout:   5 * time.Second,
		MaxBodyBytes:        131072,
		MaxBatchSize:        2000,
		MaxInflightRequests: 256,
		CORSAllowAll:        true,
		MemorySinkCapacity:  4000,
	}

	if _, port, err := net.SplitHostPort(cfg.HTTPAddr); err != nil || port == "" {
		return Config{}, fmt.Errorf("HTTP_ADDR must be a valid host:port address")
	}

	if cfg.LogFormat != "json" && cfg.LogFormat != "pretty" {
		return Config{}, fmt.Errorf("LOG_FORMAT must be json or pretty")
	}

	level, err := parseLogLevel(env("LOG_LEVEL", "info"))
	if err != nil {
		return Config{}, err
	}
	cfg.LogLevel = level

	if err := loadEnv("SHUTDOWN_TIMEOUT", parsePositiveDuration, &cfg.ShutdownTimeout); err != nil {
		return Config{}, err
	}
	if err := loadEnv("SHUTDOWN_DRAIN_DELAY", parseNonNegativeDuration, &cfg.ShutdownDrainDelay); err != nil {
		return Config{}, err
	}
	if err := loadEnv("STORE_WRITE_TIMEOUT", parsePositiveDuration, &cfg.StoreWriteTimeout); err != nil {
		return Config{}, err
	}
	if err := loadEnv("MAX_BODY_BYTES", parsePositiveInt64, &cfg.MaxBodyBytes); err != nil {
		return Config{}, err
	}
	if err := loadEnv("MAX_BATCH_SIZE", parsePositiveInt, &cfg.MaxBatchSize); err != nil {
		return Config{}, err
	}
	if err := loadEnv("MAX_INFLIGHT_REQUESTS", parsePositiveInt, &cfg.MaxInflightRequests); err != nil {
		return Config{}, err
	}
	if err := loadEnv("MEMORY_SINK_CAPACITY", parsePositiveInt, &cfg.MemorySinkCapacity); err != nil {
		return Config{}, err
	}

	allowAll, origins, err := parseCORSOrigins(env("CORS_ALLOWED_ORIGINS", "*"))
	if err != nil {
		return Config{}, err
	}
	cfg.CORSAllowAll = allowAll
	cfg.CORSAllowedOrigins = origins

	return cfg, nil
}

func loadEnv[T any](key string, parse func(string, string) (T, error), target *T) error {
	value, ok := os.LookupEnv(key)
	if !ok || value == "" {
		return nil
	}
	parsed, err := parse(key, value)
	if err != nil {
		return err
	}
	*target = parsed
	return nil
}

func env(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}

func parseLogLevel(raw string) (slog.Level, error) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "debug":
		return slog.LevelDebug, nil
	case "info":
		return slog.LevelInfo, nil
	case "warn":
		return slog.LevelWarn, nil
	case "error":
		return slog.LevelError, nil
	default:
		return 0, fmt.Errorf("LOG_LEVEL must be debug, info, warn, or error")
	}
}

func parsePositiveDuration(name, raw string) (time.Duration, error) {
	duration, err := time.ParseDuration(raw)
	if err != nil || duration <= 0 {
		return 0, fmt.Errorf("%s must be a positive duration", name)
	}
	return duration, nil
}

func parseNonNegativeDuration(name, raw string) (time.Duration, error) {
	duration, err := time.ParseDuration(raw)
	if err != nil || duration < 0 {
		return 0, fmt.Errorf("%s must be a non-negative duration", name)
	}
	return duration, nil
}

func parsePositiveInt(name, raw string) (int, error) {
	n, err := strconv.Atoi(raw)
	if err != nil || n <= 0 {
		return 0, fmt.Errorf("%s must be a positive integer", name)
	}
	return n, nil
}

func parsePositiveInt64(name, raw string) (int64, error) {
	n, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || n <= 0 {
		return 0, fmt.Errorf("%s must be a positive integer", name)
	}
	return n, nil
}

func parseCORSOrigins(raw string) (bool, []string, error) {
	parts := strings.Split(raw, ",")
	origins := make([]string, 0, len(parts))
	seen := make(map[string]struct{}, len(parts))
	hasWildcard := false

	for _, part := range parts {
		origin := strings.TrimSpace(part)
		if origin == "" {
			return false, nil, fmt.Errorf("CORS_ALLOWED_ORIGINS contains an empty origin")
		}
		if origin == "*" {
			hasWildcard = true
			continue
		}
		parsed, err := url.Parse(origin)
		if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" || parsed.Path != "" || parsed.RawQuery != "" || parsed.Fragment != "" {
			return false, nil, fmt.Errorf("CORS_ALLOWED_ORIGINS contains invalid origin %q", origin)
		}
		if _, dup := seen[origin]; !dup {
			seen[origin] = struct{}{}
			origins = append(origins, origin)
		}
	}

	if hasWildcard {
		if len(origins) > 0 {
			return false, nil, fmt.Errorf("CORS_ALLOWED_ORIGINS cannot mix '*' with explicit origins")
		}
		return true, nil, nil
	}
	if len(origins) == 0 {
		return false, nil, fmt.Errorf("CORS_ALLOWED_ORIGINS must not be empty")
	}
	return false, origins, nil
}
