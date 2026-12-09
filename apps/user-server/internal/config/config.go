package config

import (
	"fmt"
	"log/slog"
	"os"
	"runtime"
	"strconv"
	"strings"
	"time"
)

const (
	minSecretBytes = 32
	redactedValue  = "[REDACTED]"
)

type Config struct {
	AppName            string
	AppEnv             string
	LogLevel           string
	HTTPAddr           string
	HTTPTrustedProxies []string

	GRPCAddr          string
	GRPCInternalToken string
	GRPCTLSCertFile   string
	GRPCTLSKeyFile    string

	DatabaseURL        string
	DBConnectTimeout   time.Duration
	DBMigrateTimeout   time.Duration
	DBQueryTimeout     time.Duration
	DBLockTimeout      time.Duration
	DBMaxConns         int32
	DBMinConns         int32
	DBMaxConnLifetime  time.Duration
	DBMaxConnIdleTime  time.Duration
	DBHealthCheckEvery time.Duration

	JWTSecret          string
	JWTIssuer          string
	AccessTokenTTL     time.Duration
	RefreshTokenTTL    time.Duration
	SessionMaxLifetime time.Duration

	MaxActiveSessionsPerUser int
	Argon2MaxConcurrency     int
	Argon2QueueTimeout       time.Duration

	CleanupInterval    time.Duration
	ShutdownTimeout    time.Duration
	ShutdownDrainDelay time.Duration
}

func defaultArgon2Concurrency() int {
	cpuLimit := runtime.GOMAXPROCS(0)
	if cpuLimit <= 0 {
		return 1
	}
	if cpuLimit > 4 {
		return 4
	}
	return cpuLimit
}

func LoadFromEnv() (Config, error) {
	return Load(os.Getenv)
}

func Load(getenv func(string) string) (Config, error) {
	cfg := Config{
		AppName:                  defaultString(getenv("APP_NAME"), "user-server"),
		AppEnv:                   defaultString(getenv("APP_ENV"), "development"),
		LogLevel:                 strings.ToLower(defaultString(getenv("LOG_LEVEL"), "info")),
		HTTPAddr:                 defaultString(getenv("HTTP_ADDR"), ":8080"),
		HTTPTrustedProxies:       parseCSV(getenv("HTTP_TRUSTED_PROXIES")),
		GRPCAddr:                 strings.TrimSpace(getenv("GRPC_ADDR")),
		GRPCInternalToken:        getenv("GRPC_INTERNAL_TOKEN"),
		GRPCTLSCertFile:          strings.TrimSpace(getenv("GRPC_TLS_CERT_FILE")),
		GRPCTLSKeyFile:           strings.TrimSpace(getenv("GRPC_TLS_KEY_FILE")),
		DatabaseURL:              strings.TrimSpace(getenv("DATABASE_URL")),
		DBConnectTimeout:         5 * time.Second,
		DBMigrateTimeout:         30 * time.Second,
		DBQueryTimeout:           5 * time.Second,
		DBLockTimeout:            3 * time.Second,
		DBMaxConns:               20,
		DBMinConns:               2,
		DBMaxConnLifetime:        30 * time.Minute,
		DBMaxConnIdleTime:        5 * time.Minute,
		DBHealthCheckEvery:       30 * time.Second,
		JWTSecret:                getenv("JWT_SECRET"),
		JWTIssuer:                defaultString(getenv("JWT_ISSUER"), "user-server"),
		AccessTokenTTL:           15 * time.Minute,
		RefreshTokenTTL:          168 * time.Hour,
		SessionMaxLifetime:       720 * time.Hour,
		MaxActiveSessionsPerUser: 10,
		Argon2MaxConcurrency:     defaultArgon2Concurrency(),
		Argon2QueueTimeout:       2 * time.Second,
		CleanupInterval:          1 * time.Hour,
		ShutdownTimeout:          15 * time.Second,
		ShutdownDrainDelay:       0,
	}

	var err error
	if cfg.DBConnectTimeout, err = parseDurationEnv(getenv, "DB_CONNECT_TIMEOUT", cfg.DBConnectTimeout); err != nil {
		return Config{}, err
	}
	if cfg.DBMigrateTimeout, err = parseDurationEnv(getenv, "DB_MIGRATE_TIMEOUT", cfg.DBMigrateTimeout); err != nil {
		return Config{}, err
	}
	if cfg.DBQueryTimeout, err = parseDurationEnv(getenv, "DB_QUERY_TIMEOUT", cfg.DBQueryTimeout); err != nil {
		return Config{}, err
	}
	if cfg.DBLockTimeout, err = parseDurationEnv(getenv, "DB_LOCK_TIMEOUT", cfg.DBLockTimeout); err != nil {
		return Config{}, err
	}
	if cfg.DBMaxConns, err = parseInt32Env(getenv, "DB_MAX_CONNS", cfg.DBMaxConns); err != nil {
		return Config{}, err
	}
	if cfg.DBMinConns, err = parseInt32Env(getenv, "DB_MIN_CONNS", cfg.DBMinConns); err != nil {
		return Config{}, err
	}
	if cfg.DBMaxConnLifetime, err = parseDurationEnv(getenv, "DB_MAX_CONN_LIFETIME", cfg.DBMaxConnLifetime); err != nil {
		return Config{}, err
	}
	if cfg.DBMaxConnIdleTime, err = parseDurationEnv(getenv, "DB_MAX_CONN_IDLE_TIME", cfg.DBMaxConnIdleTime); err != nil {
		return Config{}, err
	}
	if cfg.DBHealthCheckEvery, err = parseDurationEnv(getenv, "DB_HEALTH_CHECK_PERIOD", cfg.DBHealthCheckEvery); err != nil {
		return Config{}, err
	}
	if cfg.AccessTokenTTL, err = parseDurationEnv(getenv, "ACCESS_TOKEN_TTL", cfg.AccessTokenTTL); err != nil {
		return Config{}, err
	}
	if cfg.RefreshTokenTTL, err = parseDurationEnv(getenv, "REFRESH_TOKEN_TTL", cfg.RefreshTokenTTL); err != nil {
		return Config{}, err
	}
	if cfg.SessionMaxLifetime, err = parseDurationEnv(getenv, "SESSION_MAX_LIFETIME", cfg.SessionMaxLifetime); err != nil {
		return Config{}, err
	}
	if cfg.MaxActiveSessionsPerUser, err = parseIntEnv(getenv, "MAX_ACTIVE_SESSIONS_PER_USER", cfg.MaxActiveSessionsPerUser); err != nil {
		return Config{}, err
	}
	if cfg.Argon2MaxConcurrency, err = parseIntEnv(getenv, "ARGON2_MAX_CONCURRENCY", cfg.Argon2MaxConcurrency); err != nil {
		return Config{}, err
	}
	if cfg.Argon2QueueTimeout, err = parseDurationEnv(getenv, "ARGON2_QUEUE_TIMEOUT", cfg.Argon2QueueTimeout); err != nil {
		return Config{}, err
	}
	if cfg.CleanupInterval, err = parseDurationEnv(getenv, "CLEANUP_INTERVAL", cfg.CleanupInterval); err != nil {
		return Config{}, err
	}
	if cfg.ShutdownTimeout, err = parseDurationEnv(getenv, "SHUTDOWN_TIMEOUT", cfg.ShutdownTimeout); err != nil {
		return Config{}, err
	}
	if cfg.ShutdownDrainDelay, err = parseDurationEnv(getenv, "SHUTDOWN_DRAIN_DELAY", cfg.ShutdownDrainDelay); err != nil {
		return Config{}, err
	}

	if err := cfg.Validate(); err != nil {
		return Config{}, err
	}
	return cfg, nil
}

func (c Config) Validate() error {
	if strings.TrimSpace(c.HTTPAddr) == "" {
		return fmt.Errorf("HTTP_ADDR must not be empty")
	}
	if strings.TrimSpace(c.DatabaseURL) == "" {
		return fmt.Errorf("DATABASE_URL is required")
	}
	if len(c.JWTSecret) < minSecretBytes {
		return fmt.Errorf("JWT_SECRET must be at least %d bytes", minSecretBytes)
	}
	if strings.TrimSpace(c.JWTIssuer) == "" {
		return fmt.Errorf("JWT_ISSUER must not be empty")
	}

	if c.GRPCAddr != "" {
		if len(c.GRPCInternalToken) < minSecretBytes {
			return fmt.Errorf("GRPC_INTERNAL_TOKEN must be at least %d bytes when GRPC_ADDR is enabled", minSecretBytes)
		}
		if c.GRPCInternalToken == c.JWTSecret {
			return fmt.Errorf("GRPC_INTERNAL_TOKEN must not equal JWT_SECRET")
		}
	}

	hasCert := c.GRPCTLSCertFile != ""
	hasKey := c.GRPCTLSKeyFile != ""
	if hasCert != hasKey {
		return fmt.Errorf("GRPC_TLS_CERT_FILE and GRPC_TLS_KEY_FILE must both be set or both be empty")
	}

	if c.DBMaxConns < 2 {
		return fmt.Errorf("DB_MAX_CONNS must be >= 2")
	}
	if c.DBMinConns < 0 || c.DBMinConns > c.DBMaxConns {
		return fmt.Errorf("DB_MIN_CONNS must be between 0 and DB_MAX_CONNS")
	}
	if c.DBConnectTimeout <= 0 || c.DBMigrateTimeout <= 0 || c.DBQueryTimeout <= 0 || c.DBLockTimeout <= 0 {
		return fmt.Errorf("DB timeout settings must be positive durations")
	}
	if c.DBMaxConnLifetime <= 0 || c.DBMaxConnIdleTime <= 0 || c.DBHealthCheckEvery <= 0 {
		return fmt.Errorf("DB pool duration settings must be positive")
	}

	if c.AccessTokenTTL <= 0 {
		return fmt.Errorf("ACCESS_TOKEN_TTL must be positive")
	}
	if c.RefreshTokenTTL < c.AccessTokenTTL {
		return fmt.Errorf("REFRESH_TOKEN_TTL must be >= ACCESS_TOKEN_TTL")
	}
	if c.SessionMaxLifetime < c.RefreshTokenTTL {
		return fmt.Errorf("SESSION_MAX_LIFETIME must be >= REFRESH_TOKEN_TTL")
	}

	if c.MaxActiveSessionsPerUser < 1 {
		return fmt.Errorf("MAX_ACTIVE_SESSIONS_PER_USER must be >= 1")
	}
	if c.Argon2MaxConcurrency < 1 {
		return fmt.Errorf("ARGON2_MAX_CONCURRENCY must be >= 1")
	}
	if c.Argon2QueueTimeout <= 0 {
		return fmt.Errorf("ARGON2_QUEUE_TIMEOUT must be positive")
	}
	if c.CleanupInterval < 0 {
		return fmt.Errorf("CLEANUP_INTERVAL must be >= 0")
	}
	if c.ShutdownTimeout <= 0 {
		return fmt.Errorf("SHUTDOWN_TIMEOUT must be positive")
	}
	if c.ShutdownDrainDelay < 0 {
		return fmt.Errorf("SHUTDOWN_DRAIN_DELAY must be >= 0")
	}
	return nil
}

func (c Config) LogValue() slog.Value {
	return slog.GroupValue(
		slog.String("app_name", c.AppName),
		slog.String("app_env", c.AppEnv),
		slog.String("log_level", c.LogLevel),
		slog.String("http_addr", c.HTTPAddr),
		slog.String("grpc_addr", c.GRPCAddr),
		slog.Bool("grpc_tls_enabled", c.GRPCTLSCertFile != "" && c.GRPCTLSKeyFile != ""),
		slog.String("database_url", redact(c.DatabaseURL)),
		slog.String("jwt_secret", redact(c.JWTSecret)),
		slog.String("grpc_internal_token", redact(c.GRPCInternalToken)),
		slog.String("jwt_issuer", c.JWTIssuer),
		slog.Duration("access_token_ttl", c.AccessTokenTTL),
		slog.Duration("refresh_token_ttl", c.RefreshTokenTTL),
		slog.Duration("session_max_lifetime", c.SessionMaxLifetime),
		slog.Int("max_active_sessions_per_user", c.MaxActiveSessionsPerUser),
		slog.Int("argon2_max_concurrency", c.Argon2MaxConcurrency),
		slog.Int("db_max_conns", int(c.DBMaxConns)),
		slog.Int("db_min_conns", int(c.DBMinConns)),
		slog.Duration("cleanup_interval", c.CleanupInterval),
		slog.Duration("shutdown_timeout", c.ShutdownTimeout),
		slog.Duration("shutdown_drain_delay", c.ShutdownDrainDelay),
	)
}

func (c Config) String() string {
	return fmt.Sprintf(
		"Config{AppName:%q, AppEnv:%q, HTTPAddr:%q, GRPCAddr:%q, DatabaseURL:%q, JWTSecret:%q, GRPCInternalToken:%q}",
		c.AppName, c.AppEnv, c.HTTPAddr, c.GRPCAddr,
		redact(c.DatabaseURL), redact(c.JWTSecret), redact(c.GRPCInternalToken),
	)
}

func redact(v string) string {
	if v == "" {
		return ""
	}
	return redactedValue
}

func defaultString(value, fallback string) string {
	if strings.TrimSpace(value) == "" {
		return fallback
	}
	return strings.TrimSpace(value)
}

func parseCSV(raw string) []string {
	if strings.TrimSpace(raw) == "" {
		return nil
	}
	parts := strings.Split(raw, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if trimmed := strings.TrimSpace(p); trimmed != "" {
			out = append(out, trimmed)
		}
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

func parseDurationEnv(getenv func(string) string, key string, fallback time.Duration) (time.Duration, error) {
	raw := strings.TrimSpace(getenv(key))
	if raw == "" {
		return fallback, nil
	}
	d, err := time.ParseDuration(raw)
	if err != nil {
		return 0, fmt.Errorf("%s must be a valid duration: %w", key, err)
	}
	return d, nil
}

func parseIntEnv(getenv func(string) string, key string, fallback int) (int, error) {
	raw := strings.TrimSpace(getenv(key))
	if raw == "" {
		return fallback, nil
	}
	n, err := strconv.Atoi(raw)
	if err != nil {
		return 0, fmt.Errorf("%s must be a valid integer: %w", key, err)
	}
	return n, nil
}

func parseInt32Env(getenv func(string) string, key string, fallback int32) (int32, error) {
	raw := strings.TrimSpace(getenv(key))
	if raw == "" {
		return fallback, nil
	}
	n, err := strconv.ParseInt(raw, 10, 32)
	if err != nil {
		return 0, fmt.Errorf("%s must be a valid int32: %w", key, err)
	}
	return int32(n), nil
}
