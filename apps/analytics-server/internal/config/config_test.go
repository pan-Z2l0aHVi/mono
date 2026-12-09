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
		"MEMORY_SINK_CAPACITY", "STORAGE_DRIVER", "DATABASE_URL",
		"DB_MAX_CONNS", "DB_MIN_CONNS", "MIGRATE_ON_START",
		"PARTITION_LOOKBACK_MONTHS", "PARTITION_LOOKAHEAD_MONTHS",
		"RUN_MODE", "WORKER_POLL_INTERVAL", "WORKER_BATCH_SIZE",
		"WORKER_SHUTDOWN_TIMEOUT", "CLOCK_SKEW_FUTURE_MAX", "CLOCK_SKEW_PAST_MAX",
		"QUERY_API_TOKEN",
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
	if cfg.StorageDriver != StorageDriverMemory || cfg.DatabaseURL != "" {
		t.Fatalf("unexpected storage defaults: driver=%q url=%q", cfg.StorageDriver, cfg.DatabaseURL)
	}
	if cfg.DBMaxConns != 16 || cfg.DBMinConns != 2 || cfg.MigrateOnStart {
		t.Fatalf("unexpected DB defaults: max=%d min=%d migrate=%v", cfg.DBMaxConns, cfg.DBMinConns, cfg.MigrateOnStart)
	}
	if cfg.PartitionLookbackMonths != 1 || cfg.PartitionLookaheadMonths != 2 {
		t.Fatalf("unexpected partition defaults: lookback=%d lookahead=%d", cfg.PartitionLookbackMonths, cfg.PartitionLookaheadMonths)
	}
	if cfg.RunMode != RunModeAll || cfg.WorkerPollInterval != 500*time.Millisecond || cfg.WorkerBatchSize != 1000 || cfg.WorkerShutdownTimeout != 15*time.Second {
		t.Fatalf("unexpected worker defaults: %+v", cfg)
	}
	if cfg.ClockSkewFutureMax != 5*time.Minute || cfg.ClockSkewPastMax != 24*time.Hour {
		t.Fatalf("unexpected clock skew defaults: future=%v past=%v", cfg.ClockSkewFutureMax, cfg.ClockSkewPastMax)
	}
	if cfg.QueryAPIToken != "" {
		t.Fatalf("QueryAPIToken = %q, want empty", cfg.QueryAPIToken)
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

func TestLoadPostgresConfig(t *testing.T) {
	t.Setenv("STORAGE_DRIVER", "postgres")
	t.Setenv("DATABASE_URL", "postgres://user:pass@localhost:5432/analytics?sslmode=disable")
	t.Setenv("DB_MAX_CONNS", "8")
	t.Setenv("DB_MIN_CONNS", "1")
	t.Setenv("MIGRATE_ON_START", "true")
	t.Setenv("PARTITION_LOOKBACK_MONTHS", "0")
	t.Setenv("PARTITION_LOOKAHEAD_MONTHS", "3")
	t.Setenv("RUN_MODE", "worker")
	t.Setenv("WORKER_POLL_INTERVAL", "250ms")
	t.Setenv("WORKER_BATCH_SIZE", "500")
	t.Setenv("WORKER_SHUTDOWN_TIMEOUT", "10s")
	t.Setenv("CLOCK_SKEW_FUTURE_MAX", "2m")
	t.Setenv("CLOCK_SKEW_PAST_MAX", "12h")
	t.Setenv("QUERY_API_TOKEN", "  secret-token-123  ")

	cfg, err := Load()
	if err != nil {
		t.Fatalf("Load() unexpected error: %v", err)
	}
	if cfg.StorageDriver != StorageDriverPostgres || cfg.DBMaxConns != 8 || cfg.DBMinConns != 1 || !cfg.MigrateOnStart {
		t.Fatalf("unexpected postgres config: %+v", cfg)
	}
	if cfg.PartitionLookbackMonths != 0 || cfg.PartitionLookaheadMonths != 3 {
		t.Fatalf("unexpected partition window: %d / %d", cfg.PartitionLookbackMonths, cfg.PartitionLookaheadMonths)
	}
	if cfg.RunMode != RunModeWorker || cfg.WorkerPollInterval != 250*time.Millisecond || cfg.WorkerBatchSize != 500 || cfg.WorkerShutdownTimeout != 10*time.Second {
		t.Fatalf("unexpected worker config: %+v", cfg)
	}
	if cfg.ClockSkewFutureMax != 2*time.Minute || cfg.ClockSkewPastMax != 12*time.Hour {
		t.Fatalf("unexpected clock skew: %v / %v", cfg.ClockSkewFutureMax, cfg.ClockSkewPastMax)
	}
	if cfg.QueryAPIToken != "secret-token-123" {
		t.Fatalf("QueryAPIToken = %q, want secret-token-123", cfg.QueryAPIToken)
	}
	if err := cfg.ValidateForCommand("migrate"); err != nil {
		t.Fatalf("ValidateForCommand(migrate) unexpected error: %v", err)
	}
	if err := cfg.ValidateForCommand("replay"); err != nil {
		t.Fatalf("ValidateForCommand(replay) unexpected error: %v", err)
	}
	if err := cfg.ValidateForCommand("rebuild-rollups"); err != nil {
		t.Fatalf("ValidateForCommand(rebuild-rollups) unexpected error: %v", err)
	}
}

func TestValidateForCommand(t *testing.T) {
	cfg := Config{StorageDriver: StorageDriverMemory}
	if err := cfg.ValidateForCommand("migrate"); err == nil {
		t.Fatal("expected error for migrate with memory driver")
	}
	if err := cfg.ValidateForCommand("replay"); err == nil {
		t.Fatal("expected error for replay with memory driver")
	}
	if err := cfg.ValidateForCommand("rebuild-rollups"); err == nil {
		t.Fatal("expected error for rebuild-rollups with memory driver")
	}
	if err := cfg.ValidateForCommand("unknown"); err == nil {
		t.Fatal("expected error for unknown command")
	}
	if err := cfg.ValidateForCommand("serve"); err != nil {
		t.Fatalf("unexpected error for serve: %v", err)
	}

	memWorker := Config{StorageDriver: StorageDriverMemory, RunMode: RunModeWorker}
	if err := memWorker.ValidateForCommand("serve"); err == nil {
		t.Fatal("expected error for serve with memory + RUN_MODE=worker")
	}

	// One-shot CLI commands (migrate/replay/rebuild-rollups) remain valid even with DB_MAX_CONNS=2, while serve enforces pool minimums.
	pgLowPool := Config{
		StorageDriver: StorageDriverPostgres,
		DatabaseURL:   "postgres://u:p@localhost/db",
		RunMode:       RunModeAll,
		DBMinConns:    1,
		DBMaxConns:    2,
	}
	if err := pgLowPool.ValidateForCommand("migrate"); err != nil {
		t.Fatalf("migrate should allow DB_MAX_CONNS=2: %v", err)
	}
	if err := pgLowPool.ValidateForCommand("replay"); err != nil {
		t.Fatalf("replay should allow DB_MAX_CONNS=2: %v", err)
	}
	if err := pgLowPool.ValidateForCommand("rebuild-rollups"); err != nil {
		t.Fatalf("rebuild-rollups should allow DB_MAX_CONNS=2: %v", err)
	}
	if err := pgLowPool.ValidateForCommand("serve"); err == nil {
		t.Fatal("expected serve to reject DB_MAX_CONNS=2 in RUN_MODE=all")
	}

	pgLowWorker := Config{
		StorageDriver: StorageDriverPostgres,
		DatabaseURL:   "postgres://u:p@localhost/db",
		RunMode:       RunModeWorker,
		DBMinConns:    1,
		DBMaxConns:    2,
	}
	if err := pgLowWorker.ValidateForCommand("serve"); err == nil {
		t.Fatal("expected serve to reject DB_MAX_CONNS=2 in RUN_MODE=worker")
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
		{name: "invalid STORAGE_DRIVER", env: map[string]string{"STORAGE_DRIVER": "sqlite"}},
		{name: "postgres missing DATABASE_URL", env: map[string]string{"STORAGE_DRIVER": "postgres", "DATABASE_URL": ""}},
		{name: "DB_MAX_CONNS less than DB_MIN_CONNS", env: map[string]string{"DB_MAX_CONNS": "1", "DB_MIN_CONNS": "2"}},
		{name: "non-positive DB_MIN_CONNS", env: map[string]string{"DB_MIN_CONNS": "0"}},
		{name: "invalid MIGRATE_ON_START", env: map[string]string{"MIGRATE_ON_START": "not_a_bool"}},
		{name: "negative PARTITION_LOOKBACK_MONTHS", env: map[string]string{"PARTITION_LOOKBACK_MONTHS": "-1"}},
		{name: "negative PARTITION_LOOKAHEAD_MONTHS", env: map[string]string{"PARTITION_LOOKAHEAD_MONTHS": "-1"}},
		{name: "invalid RUN_MODE", env: map[string]string{"RUN_MODE": "batch"}},
		{name: "zero WORKER_POLL_INTERVAL", env: map[string]string{"WORKER_POLL_INTERVAL": "0s"}},
		{name: "WORKER_BATCH_SIZE > 5000", env: map[string]string{"WORKER_BATCH_SIZE": "5001"}},
		{name: "zero WORKER_SHUTDOWN_TIMEOUT", env: map[string]string{"WORKER_SHUTDOWN_TIMEOUT": "0s"}},
		{name: "negative CLOCK_SKEW_FUTURE_MAX", env: map[string]string{"CLOCK_SKEW_FUTURE_MAX": "-1m"}},
		{name: "negative CLOCK_SKEW_PAST_MAX", env: map[string]string{"CLOCK_SKEW_PAST_MAX": "-1h"}},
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
