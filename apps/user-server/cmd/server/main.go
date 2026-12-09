package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/config"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/db/migrations"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/password"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/repository/postgres"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/server"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/service"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/token"
	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials"
	"google.golang.org/grpc/health"
)

var (
	version = "dev"
	commit  = "none"
)

const (
	httpReadHeaderTimeout = 5 * time.Second
	httpReadTimeout       = 10 * time.Second
	httpWriteTimeout      = 15 * time.Second
	httpIdleTimeout       = 60 * time.Second

	grpcHealthProbeInterval = 5 * time.Second
	cleanupRetention        = 7 * 24 * time.Hour
	cleanupBatchSize        = 1000
	cleanupMaxBatches       = 50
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

	pool, err := initDatabase(context.Background(), cfg, logger)
	if err != nil {
		return err
	}
	defer pool.Close()

	store, authSvc, userSvc, err := buildServices(pool, cfg, logger)
	if err != nil {
		return err
	}

	draining := &atomic.Bool{}
	readyCheck := func(ctx context.Context) error {
		return pool.Ping(ctx)
	}

	httpServer, err := buildHTTPServer(cfg, authSvc, userSvc, draining, readyCheck, logger)
	if err != nil {
		return err
	}

	grpcServer, grpcHealth, grpcListener, err := buildGRPCServer(cfg, authSvc, userSvc, logger)
	if err != nil {
		return err
	}

	bgCtx, bgCancel := context.WithCancel(context.Background())
	var bgWG sync.WaitGroup
	startBackgroundWorkers(bgCtx, &bgWG, cfg, store, grpcHealth, readyCheck, logger)

	errCh := startServers(cfg, httpServer, grpcServer, grpcListener, logger)

	sigCtx, stopSig := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stopSig()

	var runErr error
	select {
	case <-sigCtx.Done():
		logger.Info("shutdown signal received")
	case err := <-errCh:
		runErr = err
		logger.Error("fatal server error, initiating shutdown", "err", err)
	}

	gracefulShutdown(cfg, draining, httpServer, grpcServer, grpcHealth, bgCancel, &bgWG, logger)
	return runErr
}

func initDatabase(ctx context.Context, cfg config.Config, logger *slog.Logger) (*pgxpool.Pool, error) {
	pool, err := connectPoolWithBackoff(ctx, cfg, logger)
	if err != nil {
		return nil, fmt.Errorf("connect database: %w", err)
	}

	migrateCtx, migrateCancel := context.WithTimeout(ctx, cfg.DBMigrateTimeout)
	err = migrations.RunUp(migrateCtx, cfg.DatabaseURL, cfg.DBConnectTimeout)
	migrateCancel()
	if err != nil {
		pool.Close()
		return nil, fmt.Errorf("run startup migrations: %w", err)
	}
	logger.Info("database migrations up to date")
	return pool, nil
}

func buildServices(pool *pgxpool.Pool, cfg config.Config, logger *slog.Logger) (*postgres.Store, *service.AuthService, *service.UserService, error) {
	store := postgres.NewStore(pool, cfg.DBQueryTimeout)
	hasher, err := password.NewHasher(password.DefaultParams(), cfg.Argon2MaxConcurrency, cfg.Argon2QueueTimeout, logger)
	if err != nil {
		return nil, nil, nil, fmt.Errorf("init password hasher: %w", err)
	}
	tokenMgr, err := token.NewManager(cfg.JWTSecret, cfg.JWTIssuer, cfg.AccessTokenTTL)
	if err != nil {
		return nil, nil, nil, fmt.Errorf("init token manager: %w", err)
	}

	authSvc := service.NewAuthService(store, hasher, tokenMgr, service.AuthOptions{
		RefreshTokenTTL:          cfg.RefreshTokenTTL,
		SessionMaxLifetime:       cfg.SessionMaxLifetime,
		MaxActiveSessionsPerUser: cfg.MaxActiveSessionsPerUser,
	}, logger)
	userSvc := service.NewUserService(store)
	return store, authSvc, userSvc, nil
}

func buildHTTPServer(
	cfg config.Config,
	authSvc *service.AuthService,
	userSvc *service.UserService,
	draining *atomic.Bool,
	readyCheck func(ctx context.Context) error,
	logger *slog.Logger,
) (*http.Server, error) {
	router, err := server.NewRouter(server.RouterOptions{
		AuthService:    authSvc,
		UserService:    userSvc,
		TrustedProxies: cfg.HTTPTrustedProxies,
		Draining:       draining,
		ReadyCheck:     readyCheck,
		Logger:         logger,
	})
	if err != nil {
		return nil, fmt.Errorf("init HTTP router: %w", err)
	}
	return &http.Server{
		Addr:              cfg.HTTPAddr,
		Handler:           router,
		ReadHeaderTimeout: httpReadHeaderTimeout,
		ReadTimeout:       httpReadTimeout,
		WriteTimeout:      httpWriteTimeout,
		IdleTimeout:       httpIdleTimeout,
	}, nil
}

func buildGRPCServer(
	cfg config.Config,
	authSvc *service.AuthService,
	userSvc *service.UserService,
	logger *slog.Logger,
) (*grpc.Server, *health.Server, net.Listener, error) {
	if cfg.GRPCAddr == "" {
		return nil, nil, nil, nil
	}

	var grpcServerOpts []grpc.ServerOption
	if cfg.GRPCTLSCertFile != "" && cfg.GRPCTLSKeyFile != "" {
		creds, err := credentials.NewServerTLSFromFile(cfg.GRPCTLSCertFile, cfg.GRPCTLSKeyFile)
		if err != nil {
			return nil, nil, nil, fmt.Errorf("load gRPC TLS credentials: %w", err)
		}
		grpcServerOpts = append(grpcServerOpts, grpc.Creds(creds))
	} else if isNonLoopbackAddr(cfg.GRPCAddr) {
		logger.Warn("gRPC server listening on non-loopback address without TLS", "grpc_addr", cfg.GRPCAddr)
	}

	grpcListener, err := net.Listen("tcp", cfg.GRPCAddr)
	if err != nil {
		return nil, nil, nil, fmt.Errorf("listen gRPC %s: %w", cfg.GRPCAddr, err)
	}
	grpcServer, grpcHealth, err := server.NewGRPCServer(server.GRPCOptions{
		AuthService:   authSvc,
		UserService:   userSvc,
		InternalToken: cfg.GRPCInternalToken,
		Logger:        logger,
		ServerOptions: grpcServerOpts,
	})
	if err != nil {
		_ = grpcListener.Close()
		return nil, nil, nil, fmt.Errorf("init gRPC server: %w", err)
	}
	return grpcServer, grpcHealth, grpcListener, nil
}

func startBackgroundWorkers(
	ctx context.Context,
	wg *sync.WaitGroup,
	cfg config.Config,
	store *postgres.Store,
	grpcHealth *health.Server,
	readyCheck func(ctx context.Context) error,
	logger *slog.Logger,
) {
	if grpcHealth != nil {
		wg.Add(1)
		go func() {
			defer wg.Done()
			server.RunGRPCHealthProbe(ctx, grpcHealth, readyCheck, grpcHealthProbeInterval, logger)
		}()
	}

	if cfg.CleanupInterval > 0 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			runCleanupLoop(ctx, store, cfg.CleanupInterval, logger)
		}()
	}
}

func startServers(
	cfg config.Config,
	httpServer *http.Server,
	grpcServer *grpc.Server,
	grpcListener net.Listener,
	logger *slog.Logger,
) <-chan error {
	errCh := make(chan error, 2)
	go func() {
		logger.Info("HTTP server listening", "addr", cfg.HTTPAddr)
		if err := httpServer.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- fmt.Errorf("HTTP server error: %w", err)
		}
	}()

	if grpcServer != nil && grpcListener != nil {
		go func() {
			logger.Info("gRPC server listening", "addr", cfg.GRPCAddr)
			if err := grpcServer.Serve(grpcListener); err != nil {
				errCh <- fmt.Errorf("gRPC server error: %w", err)
			}
		}()
	}
	return errCh
}

func gracefulShutdown(
	cfg config.Config,
	draining *atomic.Bool,
	httpServer *http.Server,
	grpcServer *grpc.Server,
	grpcHealth *health.Server,
	bgCancel context.CancelFunc,
	bgWG *sync.WaitGroup,
	logger *slog.Logger,
) {
	// Step 1: mark draining, fail gRPC health, cancel background workers immediately, optional drain delay.
	draining.Store(true)
	if grpcHealth != nil {
		grpcHealth.Shutdown()
	}
	bgCancel()

	if cfg.ShutdownDrainDelay > 0 {
		logger.Info("waiting shutdown drain delay", "delay", cfg.ShutdownDrainDelay)
		time.Sleep(cfg.ShutdownDrainDelay)
	}

	// Step 2: concurrently stop HTTP and gRPC servers within SHUTDOWN_TIMEOUT.
	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), cfg.ShutdownTimeout)
	defer shutdownCancel()

	var stopWG sync.WaitGroup
	stopWG.Add(1)
	go func() {
		defer stopWG.Done()
		if err := httpServer.Shutdown(shutdownCtx); err != nil {
			logger.Error("HTTP graceful shutdown error", "err", err)
		}
	}()

	if grpcServer != nil {
		stopWG.Add(1)
		go func() {
			defer stopWG.Done()
			done := make(chan struct{})
			go func() {
				grpcServer.GracefulStop()
				close(done)
			}()
			select {
			case <-done:
			case <-shutdownCtx.Done():
				logger.Warn("gRPC graceful stop timed out; forcing Stop()")
				grpcServer.Stop()
			}
		}()
	}
	stopWG.Wait()

	// Step 3: wait for background probe & cleanup goroutines to finish cleanly.
	bgWG.Wait()

	// Step 4: pool.Close() runs via defer in run().
	logger.Info("user-server shutdown complete")
}

func connectPoolWithBackoff(ctx context.Context, cfg config.Config, logger *slog.Logger) (*pgxpool.Pool, error) {
	poolCfg, err := pgxpool.ParseConfig(cfg.DatabaseURL)
	if err != nil {
		return nil, fmt.Errorf("parse DATABASE_URL: %w", err)
	}
	poolCfg.MaxConns = cfg.DBMaxConns
	poolCfg.MinConns = cfg.DBMinConns
	poolCfg.MaxConnLifetime = cfg.DBMaxConnLifetime
	poolCfg.MaxConnIdleTime = cfg.DBMaxConnIdleTime
	poolCfg.HealthCheckPeriod = cfg.DBHealthCheckEvery
	poolCfg.ConnConfig.ConnectTimeout = cfg.DBConnectTimeout
	if poolCfg.ConnConfig.RuntimeParams == nil {
		poolCfg.ConnConfig.RuntimeParams = make(map[string]string)
	}
	poolCfg.ConnConfig.RuntimeParams["lock_timeout"] = strconv.FormatInt(cfg.DBLockTimeout.Milliseconds(), 10)
	poolCfg.ConnConfig.RuntimeParams["statement_timeout"] = strconv.FormatInt(cfg.DBQueryTimeout.Milliseconds(), 10)

	connectCtx, cancel := context.WithTimeout(ctx, cfg.DBConnectTimeout)
	defer cancel()

	pool, err := pgxpool.NewWithConfig(connectCtx, poolCfg)
	if err != nil {
		return nil, err
	}

	backoff := 100 * time.Millisecond
	for {
		pingErr := pool.Ping(connectCtx)
		if pingErr == nil {
			return pool, nil
		}
		if connectCtx.Err() != nil {
			pool.Close()
			return nil, fmt.Errorf("ping database within %s: %w", cfg.DBConnectTimeout, pingErr)
		}
		logger.Warn("database ping failed during startup, retrying", "backoff", backoff, "err", pingErr)
		timer := time.NewTimer(backoff)
		select {
		case <-connectCtx.Done():
			timer.Stop()
			pool.Close()
			return nil, fmt.Errorf("ping database canceled: %w", pingErr)
		case <-timer.C:
		}
		backoff *= 2
		if backoff > time.Second {
			backoff = time.Second
		}
	}
}

func runCleanupLoop(ctx context.Context, store *postgres.Store, interval time.Duration, logger *slog.Logger) {
	ticker := time.NewTicker(interval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			started := time.Now()
			stats, err := store.CleanupExpired(ctx, cleanupRetention, cleanupBatchSize, cleanupMaxBatches)
			if err != nil {
				if ctx.Err() != nil {
					return
				}
				logger.Warn("expired token/session cleanup failed", "err", err, "latency_ms", time.Since(started).Milliseconds())
				continue
			}
			if !stats.AcquiredLock {
				continue
			}
			if stats.DeletedRefreshTokens > 0 || stats.DeletedUserSessions > 0 || stats.HitBatchLimitPerTable {
				logger.Info("expired token/session cleanup completed",
					"deleted_refresh_tokens", stats.DeletedRefreshTokens,
					"deleted_user_sessions", stats.DeletedUserSessions,
					"batches", stats.BatchesExecuted,
					"hit_batch_limit", stats.HitBatchLimitPerTable,
					"latency_ms", time.Since(started).Milliseconds(),
				)
			}
		}
	}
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

func isNonLoopbackAddr(addr string) bool {
	host, _, err := net.SplitHostPort(addr)
	if err != nil {
		return true
	}
	if host == "" || host == "0.0.0.0" || host == "::" {
		return true
	}
	if strings.EqualFold(host, "localhost") {
		return false
	}
	ip := net.ParseIP(host)
	return ip == nil || !ip.IsLoopback()
}
