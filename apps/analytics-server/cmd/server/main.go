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
	"sync/atomic"
	"syscall"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/config"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/repository"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/repository/migrations"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/server"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/service"
)

const (
	httpReadHeaderTimeout = 5 * time.Second
	httpReadTimeout       = 10 * time.Second
	httpWriteTimeout      = 15 * time.Second
	httpIdleTimeout       = 60 * time.Second
	httpMaxHeaderBytes    = 16384
	storeCloseTimeout     = 5 * time.Second
	dbConnectTimeout      = 10 * time.Second
)

func main() {
	cfg, err := config.Load()
	if err != nil {
		slog.Error("load configuration", "error", err)
		os.Exit(1)
	}
	logger := newLogger(cfg.LogFormat, cfg.LogLevel)

	cmd := "serve"
	if len(os.Args) > 1 {
		cmd = os.Args[1]
	}
	if err := cfg.ValidateForCommand(cmd); err != nil {
		logger.Error("invalid command configuration", "command", cmd, "error", err)
		os.Exit(1)
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	switch cmd {
	case "migrate":
		if err := migrations.RunUp(ctx, cfg.DatabaseURL, dbConnectTimeout, cfg.PartitionLookbackMonths, cfg.PartitionLookaheadMonths, logger); err != nil {
			logger.Error("database migration failed", "error", err)
			os.Exit(1)
		}
		logger.Info("database migration completed")
	case "", "serve":
		gin.SetMode(gin.ReleaseMode)
		if err := run(ctx, cfg, logger, nil); err != nil {
			logger.Error("server stopped with error", "error", err)
			os.Exit(1)
		}
	default:
		logger.Error("unknown command", "command", cmd)
		os.Exit(1)
	}
}

func openRawStore(ctx context.Context, cfg config.Config, logger *slog.Logger) (repository.RawEventStore, error) {
	driver := cfg.StorageDriver
	if driver == "" {
		driver = config.StorageDriverMemory
	}

	switch driver {
	case config.StorageDriverMemory:
		return repository.NewMemoryRawStore(cfg.MemorySinkCapacity), nil
	case config.StorageDriverPostgres:
		if cfg.MigrateOnStart {
			if err := migrations.RunUp(ctx, cfg.DatabaseURL, dbConnectTimeout, cfg.PartitionLookbackMonths, cfg.PartitionLookaheadMonths, logger); err != nil {
				return nil, fmt.Errorf("migrate on start: %w", err)
			}
		}
		pool, err := repository.NewPGPool(ctx, repository.PGPoolConfig{
			DatabaseURL:    cfg.DatabaseURL,
			MaxConns:       cfg.DBMaxConns,
			MinConns:       cfg.DBMinConns,
			ConnectTimeout: dbConnectTimeout,
		})
		if err != nil {
			return nil, err
		}
		return repository.NewPgRawStore(pool), nil
	default:
		return nil, fmt.Errorf("unsupported storage driver %q", driver)
	}
}

func run(ctx context.Context, cfg config.Config, logger *slog.Logger, onListen func(addr string)) error {
	store, err := openRawStore(ctx, cfg, logger)
	if err != nil {
		return err
	}
	ingestSvc := service.NewIngestService(store, cfg.MaxBatchSize, cfg.StoreWriteTimeout)

	var ready atomic.Bool
	ready.Store(true)

	router := server.NewRouter(server.RouterDeps{
		Logger:  logger,
		Config:  cfg,
		Store:   store,
		Service: ingestSvc,
		Ready:   &ready,
	})

	listener, err := net.Listen("tcp", cfg.HTTPAddr)
	if err != nil {
		_ = store.Close(context.Background())
		return err
	}

	httpServer := &http.Server{
		Addr:              cfg.HTTPAddr,
		Handler:           router,
		ReadHeaderTimeout: httpReadHeaderTimeout,
		ReadTimeout:       httpReadTimeout,
		WriteTimeout:      httpWriteTimeout,
		IdleTimeout:       httpIdleTimeout,
		MaxHeaderBytes:    httpMaxHeaderBytes,
	}

	errCh := make(chan error, 1)
	logger.Info("HTTP server listening", "addr", listener.Addr().String(), "storage_driver", cfg.StorageDriver)
	if onListen != nil {
		onListen(listener.Addr().String())
	}
	go func() {
		if err := httpServer.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
	}()

	var serveErr error
	select {
	case <-ctx.Done():
	case err := <-errCh:
		serveErr = err
		logger.Error("HTTP listener failed", "error", err)
	}

	// Stage 1: mark readiness probe 503 and wait for optional load balancer drain delay.
	ready.Store(false)
	if cfg.ShutdownDrainDelay > 0 && serveErr == nil {
		timer := time.NewTimer(cfg.ShutdownDrainDelay)
		<-timer.C
	}

	// Stage 2: drain in-flight HTTP requests within ShutdownTimeout, force-closing on expiry.
	shutdownCtx, cancelShutdown := context.WithTimeout(context.Background(), cfg.ShutdownTimeout)
	defer cancelShutdown()
	httpShutdownErr := httpServer.Shutdown(shutdownCtx)
	if httpShutdownErr != nil {
		_ = httpServer.Close()
	}

	// Stage 3: close store with an independent timeout budget so HTTP timeout cannot starve cleanup.
	closeCtx, cancelClose := context.WithTimeout(context.Background(), storeCloseTimeout)
	defer cancelClose()
	storeCloseErr := store.Close(closeCtx)

	return errors.Join(serveErr, httpShutdownErr, storeCloseErr)
}

func newLogger(format string, level slog.Level) *slog.Logger {
	opts := &slog.HandlerOptions{Level: level}
	if format == "pretty" {
		return slog.New(slog.NewTextHandler(os.Stdout, opts))
	}
	return slog.New(slog.NewJSONHandler(os.Stdout, opts))
}
