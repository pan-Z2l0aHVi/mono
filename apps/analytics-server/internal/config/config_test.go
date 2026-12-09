package config

import (
	"log/slog"
	"testing"
	"time"
)

func TestLoadDefaults(t *testing.T) {
	for _, key := range []string{
		"HTTP_ADDR", "LOG_FORMAT", "LOG_LEVEL", "SHUTDOWN_TIMEOUT",
		"SHUTDOWN_DRAIN_DELAY", "STORE_WRITE_TIMEOUT", "MAX_BODY_BYTES",
		"MAX_BATCH_SIZE", "MAX_INFLIGHT_REQUESTS", "CORS_ALLOWED_ORIGINS",
		"MEMORY_SINK_CAPACITY",
	} {
		t.Setenv(key, "")
	}

	cfg, err := Load()
	if err != nil {
		t.Fatalf("Load() unexpected error: %v", err)
	}
	if cfg.HTTPAddr != ":8081" {
		t.Fatalf("HTTPAddr = %q, want :8081", cfg.HTTPAddr)
	}
	if cfg.LogFormat != "json" || cfg.LogLevel != slog.LevelInfo {
		t.Fatalf("Log config = (%q, %v), want (json, info)", cfg.LogFormat, cfg.LogLevel)
	}
	if cfg.ShutdownTimeout != 20*time.Second || cfg.ShutdownDrainDelay != 0 || cfg.StoreWriteTimeout != 5*time.Second {
		t.Fatalf("unexpected timeouts: %+v", cfg)
	}
	if cfg.MaxBodyBytes != 131072 || cfg.MaxBatchSize != 2000 || cfg.MaxInflightRequests != 256 || cfg.MemorySinkCapacity != 4000 {
		t.Fatalf("unexpected limits: %+v", cfg)
	}
	if !cfg.CORSAllowAll || len(cfg.CORSAllowedOrigins) != 0 {
		t.Fatalf("unexpected CORS defaults: allowAll=%v origins=%v", cfg.CORSAllowAll, cfg.CORSAllowedOrigins)
	}
}

func TestLoadAllowlistCORS(t *testing.T) {
	t.Setenv("CORS_ALLOWED_ORIGINS", "https://a.example.com, https://b.example.com:8443")
	t.Setenv("LOG_LEVEL", "debug")
	t.Setenv("SHUTDOWN_DRAIN_DELAY", "3s")

	cfg, err := Load()
	if err != nil {
		t.Fatalf("Load() unexpected error: %v", err)
	}
	if cfg.CORSAllowAll {
		t.Fatal("expected CORSAllowAll=false")
	}
	if len(cfg.CORSAllowedOrigins) != 2 || cfg.CORSAllowedOrigins[0] != "https://a.example.com" || cfg.CORSAllowedOrigins[1] != "https://b.example.com:8443" {
		t.Fatalf("unexpected origins: %v", cfg.CORSAllowedOrigins)
	}
	if cfg.LogLevel != slog.LevelDebug || cfg.ShutdownDrainDelay != 3*time.Second {
		t.Fatalf("unexpected level/drain: %v / %v", cfg.LogLevel, cfg.ShutdownDrainDelay)
	}
}

func TestLoadValidationErrors(t *testing.T) {
	cases := []struct {
		name string
		env  map[string]string
	}{
		{name: "invalid HTTP_ADDR", env: map[string]string{"HTTP_ADDR": "not-an-addr"}},
		{name: "invalid LOG_FORMAT", env: map[string]string{"LOG_FORMAT": "xml"}},
		{name: "invalid LOG_LEVEL", env: map[string]string{"LOG_LEVEL": "trace"}},
		{name: "zero SHUTDOWN_TIMEOUT", env: map[string]string{"SHUTDOWN_TIMEOUT": "0s"}},
		{name: "negative SHUTDOWN_DRAIN_DELAY", env: map[string]string{"SHUTDOWN_DRAIN_DELAY": "-1s"}},
		{name: "zero STORE_WRITE_TIMEOUT", env: map[string]string{"STORE_WRITE_TIMEOUT": "0s"}},
		{name: "non-positive MAX_BODY_BYTES", env: map[string]string{"MAX_BODY_BYTES": "0"}},
		{name: "non-positive MAX_BATCH_SIZE", env: map[string]string{"MAX_BATCH_SIZE": "-5"}},
		{name: "non-positive MAX_INFLIGHT_REQUESTS", env: map[string]string{"MAX_INFLIGHT_REQUESTS": "0"}},
		{name: "non-positive MEMORY_SINK_CAPACITY", env: map[string]string{"MEMORY_SINK_CAPACITY": "0"}},
		{name: "mixed wildcard and explicit CORS", env: map[string]string{"CORS_ALLOWED_ORIGINS": "*,https://a.example.com"}},
		{name: "invalid CORS origin with path", env: map[string]string{"CORS_ALLOWED_ORIGINS": "https://a.example.com/path"}},
		{name: "empty CORS segment", env: map[string]string{"CORS_ALLOWED_ORIGINS": "https://a.example.com,"}},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			for k, v := range tc.env {
				t.Setenv(k, v)
			}
			if _, err := Load(); err == nil {
				t.Fatalf("expected error for %s, got nil", tc.name)
			}
		})
	}
}
