package config

import (
	"bytes"
	"log/slog"
	"strings"
	"testing"
)

func validEnv() map[string]string {
	return map[string]string{
		"DATABASE_URL":        "postgres://user:supersecretpass@localhost:15432/user_server?sslmode=disable",
		"JWT_SECRET":          "0123456789abcdef0123456789abcdef",
		"GRPC_ADDR":           ":9090",
		"GRPC_INTERNAL_TOKEN": "fedcba9876543210fedcba9876543210",
	}
}

func mapGetenv(m map[string]string) func(string) string {
	return func(k string) string { return m[k] }
}

func TestLoadValidAndRedaction(t *testing.T) {
	env := validEnv()
	cfg, err := Load(mapGetenv(env))
	if err != nil {
		t.Fatalf("expected valid config, got error: %v", err)
	}

	if strings.Contains(cfg.String(), "supersecretpass") ||
		strings.Contains(cfg.String(), env["JWT_SECRET"]) ||
		strings.Contains(cfg.String(), env["GRPC_INTERNAL_TOKEN"]) {
		t.Fatalf("Config.String() leaked secret: %s", cfg.String())
	}

	var buf bytes.Buffer
	logger := slog.New(slog.NewJSONHandler(&buf, nil))
	logger.Info("startup", "config", cfg)
	logged := buf.String()
	if strings.Contains(logged, "supersecretpass") ||
		strings.Contains(logged, env["JWT_SECRET"]) ||
		strings.Contains(logged, env["GRPC_INTERNAL_TOKEN"]) {
		t.Fatalf("slog output leaked secret: %s", logged)
	}
	if !strings.Contains(logged, redactedValue) {
		t.Fatalf("expected redacted placeholder in slog output: %s", logged)
	}
}

func TestValidationErrors(t *testing.T) {
	cases := []struct {
		name   string
		mutate func(map[string]string)
	}{
		{"missing database url", func(m map[string]string) { delete(m, "DATABASE_URL") }},
		{"short jwt secret", func(m map[string]string) { m["JWT_SECRET"] = "too-short" }},
		{"missing grpc token when grpc enabled", func(m map[string]string) { delete(m, "GRPC_INTERNAL_TOKEN") }},
		{"short grpc token", func(m map[string]string) { m["GRPC_INTERNAL_TOKEN"] = "short" }},
		{"reused jwt and grpc token", func(m map[string]string) { m["GRPC_INTERNAL_TOKEN"] = m["JWT_SECRET"] }},
		{"unpaired tls cert", func(m map[string]string) { m["GRPC_TLS_CERT_FILE"] = "/tmp/cert.pem" }},
		{"unpaired tls key", func(m map[string]string) { m["GRPC_TLS_KEY_FILE"] = "/tmp/key.pem" }},
		{"db max conns < 2", func(m map[string]string) { m["DB_MAX_CONNS"] = "1" }},
		{"db min > max", func(m map[string]string) { m["DB_MAX_CONNS"] = "4"; m["DB_MIN_CONNS"] = "5" }},
		{"refresh ttl < access ttl", func(m map[string]string) { m["ACCESS_TOKEN_TTL"] = "2h"; m["REFRESH_TOKEN_TTL"] = "1h" }},
		{"session max < refresh ttl", func(m map[string]string) { m["REFRESH_TOKEN_TTL"] = "48h"; m["SESSION_MAX_LIFETIME"] = "24h" }},
		{"negative cleanup interval", func(m map[string]string) { m["CLEANUP_INTERVAL"] = "-1m" }},
		{"negative drain delay", func(m map[string]string) { m["SHUTDOWN_DRAIN_DELAY"] = "-1s" }},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			env := validEnv()
			tc.mutate(env)
			if _, err := Load(mapGetenv(env)); err == nil {
				t.Fatalf("expected error for %s, got nil", tc.name)
			}
		})
	}
}

func TestCleanupDisabledAllowed(t *testing.T) {
	env := validEnv()
	env["CLEANUP_INTERVAL"] = "0s"
	env["GRPC_ADDR"] = ""
	delete(env, "GRPC_INTERNAL_TOKEN")
	cfg, err := Load(mapGetenv(env))
	if err != nil {
		t.Fatalf("expected valid config with cleanup=0 and grpc disabled, got: %v", err)
	}
	if cfg.CleanupInterval != 0 {
		t.Fatalf("expected CleanupInterval=0, got %v", cfg.CleanupInterval)
	}
}
