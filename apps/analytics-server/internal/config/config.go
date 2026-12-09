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

const (
	StorageDriverMemory   = "memory"
	StorageDriverPostgres = "postgres"

	RunModeAll    = "all"
	RunModeIngest = "ingest"
	RunModeWorker = "worker"

	MaxWorkerBatchSize = 5000
)

type Config struct {
	HTTPAddr                 string
	LogFormat                string
	LogLevel                 slog.Level
	ShutdownTimeout          time.Duration
	ShutdownDrainDelay       time.Duration
	StoreWriteTimeout        time.Duration
	MaxBodyBytes             int64
	MaxBatchSize             int
	MaxInflightRequests      int
	CORSAllowAll             bool
	CORSAllowedOrigins       []string
	MemorySinkCapacity       int
	StorageDriver            string
	DatabaseURL              string
	DBMaxConns               int32
	DBMinConns               int32
	MigrateOnStart           bool
	PartitionLookbackMonths  int
	PartitionLookaheadMonths int
	RunMode                  string
	WorkerPollInterval       time.Duration
	WorkerBatchSize          int
	WorkerShutdownTimeout    time.Duration
	ClockSkewFutureMax       time.Duration
	ClockSkewPastMax         time.Duration
	QueryAPIToken            string
}

func Load() (Config, error) {
	cfg := Config{
		HTTPAddr:                 env("HTTP_ADDR", ":8081"),
		LogFormat:                env("LOG_FORMAT", "json"),
		LogLevel:                 slog.LevelInfo,
		ShutdownTimeout:          20 * time.Second,
		ShutdownDrainDelay:       0,
		StoreWriteTimeout:        5 * time.Second,
		MaxBodyBytes:             131072,
		MaxBatchSize:             2000,
		MaxInflightRequests:      256,
		CORSAllowAll:             true,
		MemorySinkCapacity:       4000,
		StorageDriver:            strings.ToLower(strings.TrimSpace(env("STORAGE_DRIVER", StorageDriverMemory))),
		DatabaseURL:              strings.TrimSpace(os.Getenv("DATABASE_URL")),
		DBMaxConns:               16,
		DBMinConns:               2,
		MigrateOnStart:           false,
		PartitionLookbackMonths:  1,
		PartitionLookaheadMonths: 2,
		RunMode:                  strings.ToLower(strings.TrimSpace(env("RUN_MODE", RunModeAll))),
		WorkerPollInterval:       500 * time.Millisecond,
		WorkerBatchSize:          1000,
		WorkerShutdownTimeout:    15 * time.Second,
		ClockSkewFutureMax:       5 * time.Minute,
		ClockSkewPastMax:         24 * time.Hour,
		QueryAPIToken:            strings.TrimSpace(os.Getenv("QUERY_API_TOKEN")),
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

	if cfg.StorageDriver != StorageDriverMemory && cfg.StorageDriver != StorageDriverPostgres {
		return Config{}, fmt.Errorf("STORAGE_DRIVER must be %s or %s", StorageDriverMemory, StorageDriverPostgres)
	}
	if cfg.StorageDriver == StorageDriverPostgres && cfg.DatabaseURL == "" {
		return Config{}, fmt.Errorf("DATABASE_URL is required when STORAGE_DRIVER=postgres")
	}

	if err := loadEnv("DB_MAX_CONNS", parsePositiveInt32, &cfg.DBMaxConns); err != nil {
		return Config{}, err
	}
	if err := loadEnv("DB_MIN_CONNS", parsePositiveInt32, &cfg.DBMinConns); err != nil {
		return Config{}, err
	}
	if cfg.DBMaxConns < cfg.DBMinConns {
		return Config{}, fmt.Errorf("DB_MAX_CONNS (%d) must be >= DB_MIN_CONNS (%d)", cfg.DBMaxConns, cfg.DBMinConns)
	}

	if err := loadEnv("MIGRATE_ON_START", parseBool, &cfg.MigrateOnStart); err != nil {
		return Config{}, err
	}
	if err := loadEnv("PARTITION_LOOKBACK_MONTHS", parseNonNegativeInt, &cfg.PartitionLookbackMonths); err != nil {
		return Config{}, err
	}
	if err := loadEnv("PARTITION_LOOKAHEAD_MONTHS", parseNonNegativeInt, &cfg.PartitionLookaheadMonths); err != nil {
		return Config{}, err
	}

	if cfg.RunMode != RunModeAll && cfg.RunMode != RunModeIngest && cfg.RunMode != RunModeWorker {
		return Config{}, fmt.Errorf("RUN_MODE must be %s, %s, or %s", RunModeAll, RunModeIngest, RunModeWorker)
	}
	if err := loadEnv("WORKER_POLL_INTERVAL", parsePositiveDuration, &cfg.WorkerPollInterval); err != nil {
		return Config{}, err
	}
	if err := loadEnv("WORKER_BATCH_SIZE", parsePositiveInt, &cfg.WorkerBatchSize); err != nil {
		return Config{}, err
	}
	if cfg.WorkerBatchSize > MaxWorkerBatchSize {
		return Config{}, fmt.Errorf("WORKER_BATCH_SIZE (%d) must be <= %d", cfg.WorkerBatchSize, MaxWorkerBatchSize)
	}
	if err := loadEnv("WORKER_SHUTDOWN_TIMEOUT", parsePositiveDuration, &cfg.WorkerShutdownTimeout); err != nil {
		return Config{}, err
	}
	if err := loadEnv("CLOCK_SKEW_FUTURE_MAX", parseNonNegativeDuration, &cfg.ClockSkewFutureMax); err != nil {
		return Config{}, err
	}
	if err := loadEnv("CLOCK_SKEW_PAST_MAX", parseNonNegativeDuration, &cfg.ClockSkewPastMax); err != nil {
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

func (c Config) ValidateForCommand(cmd string) error {
	switch cmd {
	case "", "serve":
		if c.StorageDriver == StorageDriverMemory && c.RunMode == RunModeWorker {
			return fmt.Errorf("RUN_MODE=worker is not supported when STORAGE_DRIVER=memory")
		}
		if c.StorageDriver == StorageDriverPostgres {
			if c.RunMode == RunModeWorker && c.DBMaxConns < 3 {
				return fmt.Errorf("DB_MAX_CONNS (%d) must be >= 3 when RUN_MODE=worker", c.DBMaxConns)
			}
			if (c.RunMode == "" || c.RunMode == RunModeAll) && c.DBMaxConns < 4 {
				return fmt.Errorf("DB_MAX_CONNS (%d) must be >= 4 when RUN_MODE=all", c.DBMaxConns)
			}
		}
		return nil
	case "migrate", "replay", "rebuild-rollups":
		if c.StorageDriver != StorageDriverPostgres {
			return fmt.Errorf("%s command requires STORAGE_DRIVER=postgres", cmd)
		}
		if c.DatabaseURL == "" {
			return fmt.Errorf("DATABASE_URL is required when STORAGE_DRIVER=postgres")
		}
		return nil
	default:
		return fmt.Errorf("unknown command %q", cmd)
	}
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

func parseNonNegativeInt(name, raw string) (int, error) {
	n, err := strconv.Atoi(raw)
	if err != nil || n < 0 {
		return 0, fmt.Errorf("%s must be a non-negative integer", name)
	}
	return n, nil
}

func parsePositiveInt32(name, raw string) (int32, error) {
	n, err := strconv.ParseInt(raw, 10, 32)
	if err != nil || n <= 0 {
		return 0, fmt.Errorf("%s must be a positive integer", name)
	}
	return int32(n), nil
}

func parsePositiveInt64(name, raw string) (int64, error) {
	n, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || n <= 0 {
		return 0, fmt.Errorf("%s must be a positive integer", name)
	}
	return n, nil
}

func parseBool(name, raw string) (bool, error) {
	b, err := strconv.ParseBool(strings.TrimSpace(raw))
	if err != nil {
		return false, fmt.Errorf("%s must be a boolean", name)
	}
	return b, nil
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
