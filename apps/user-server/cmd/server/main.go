package main

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"os/signal"
	"strings"
	"syscall"

	"github.com/gin-gonic/gin"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/config"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/repository/postgres"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/server"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/service"
)

var (
	version = "dev"
	commit  = "none"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintf(os.Stderr, "user-server failed: %v\n", err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := config.LoadFromEnv()
	if err != nil {
		return fmt.Errorf("load config: %w", err)
	}

	logger := newLogger(cfg.LogLevel)
	slog.SetDefault(logger)

	if cfg.AppEnv == "production" {
		gin.SetMode(gin.ReleaseMode)
	}

	logger.Info("starting user-server", "version", version, "commit", commit, "config", cfg)

	store, err := postgres.Open(context.Background(), postgres.OpenConfig{
		DatabaseURL:      cfg.DatabaseURL,
		MaxConns:         cfg.DBMaxConns,
		MinConns:         cfg.DBMinConns,
		MaxConnLifetime:  cfg.DBMaxConnLifetime,
		MaxConnIdleTime:  cfg.DBMaxConnIdleTime,
		HealthCheckEvery: cfg.DBHealthCheckEvery,
		ConnectTimeout:   cfg.DBConnectTimeout,
		MigrateTimeout:   cfg.DBMigrateTimeout,
		LockTimeout:      cfg.DBLockTimeout,
		QueryTimeout:     cfg.DBQueryTimeout,
	}, logger)
	if err != nil {
		return err
	}
	defer store.Close()

	core, err := service.NewCore(store, service.CoreConfig{
		JWTSecret:                cfg.JWTSecret,
		JWTIssuer:                cfg.JWTIssuer,
		AccessTokenTTL:           cfg.AccessTokenTTL,
		RefreshTokenTTL:          cfg.RefreshTokenTTL,
		SessionMaxLifetime:       cfg.SessionMaxLifetime,
		MaxActiveSessionsPerUser: cfg.MaxActiveSessionsPerUser,
		Argon2MaxConcurrency:     cfg.Argon2MaxConcurrency,
		Argon2QueueTimeout:       cfg.Argon2QueueTimeout,
	}, logger)
	if err != nil {
		return err
	}

	var backgroundTasks []func(ctx context.Context)
	if cfg.CleanupInterval > 0 {
		backgroundTasks = append(backgroundTasks, func(ctx context.Context) {
			store.RunCleanupLoop(ctx, cfg.CleanupInterval, logger)
		})
	}

	rt, err := server.NewRuntime(server.RuntimeOptions{
		Core:               core,
		HTTPAddr:           cfg.HTTPAddr,
		HTTPTrustedProxies: cfg.HTTPTrustedProxies,
		GRPCAddr:           cfg.GRPCAddr,
		GRPCInternalToken:  cfg.GRPCInternalToken,
		GRPCTLSCertFile:    cfg.GRPCTLSCertFile,
		GRPCTLSKeyFile:     cfg.GRPCTLSKeyFile,
		ReadyCheck:         store.Ping,
		ShutdownDrainDelay: cfg.ShutdownDrainDelay,
		ShutdownTimeout:    cfg.ShutdownTimeout,
		BackgroundTasks:    backgroundTasks,
		Logger:             logger,
	})
	if err != nil {
		return err
	}

	sigCtx, stopSig := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stopSig()

	return rt.Run(sigCtx)
}

func newLogger(levelStr string) *slog.Logger {
	var level slog.Level
	switch strings.ToLower(strings.TrimSpace(levelStr)) {
	case "debug":
		level = slog.LevelDebug
	case "warn", "warning":
		level = slog.LevelWarn
	case "error":
		level = slog.LevelError
	default:
		level = slog.LevelInfo
	}
	return slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: level}))
}
