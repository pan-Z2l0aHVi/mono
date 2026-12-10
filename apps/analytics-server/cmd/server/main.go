package main

import (
	"context"
	"errors"
	"flag"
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
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/cleaner"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/config"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/query"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/repository"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/repository/migrations"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/server"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/service"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/worker"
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
	case "replay":
		opts, err := parseReplayFlags(os.Args[2:], cfg.WorkerBatchSize)
		if err != nil {
			logger.Error("invalid replay flags", "error", err)
			os.Exit(1)
		}
		cln := cleaner.New(cleaner.Config{
			ClockSkewFutureMax: cfg.ClockSkewFutureMax,
			ClockSkewPastMax:   cfg.ClockSkewPastMax,
		})
		res, err := worker.ReplayWithURL(ctx, cfg.DatabaseURL, dbConnectTimeout, cln, opts, logger)
		if err != nil {
			logger.Error("replay failed", "error", err)
			os.Exit(1)
		}
		logger.Info("replay finished",
			"scanned", res.ScannedRows,
			"cleaned", res.CleanedRows,
			"inserted", res.InsertedRows,
			"dead_letters", res.DeadLetterRows,
			"cleared_dlq", res.ClearedDLQRows,
		)
	case "rebuild-rollups":
		opts, err := parseRebuildRollupsFlags(os.Args[2:])
		if err != nil {
			logger.Error("invalid rebuild-rollups flags", "error", err)
			os.Exit(1)
		}
		res, err := worker.RebuildRollupsWithURL(ctx, cfg.DatabaseURL, dbConnectTimeout, opts, logger)
		if err != nil {
			logger.Error("rebuild-rollups failed", "error", err)
			os.Exit(1)
		}
		logger.Info("rebuild-rollups finished",
			"days_processed", res.DaysProcessed,
			"daily_rows", res.DailyRows,
			"hourly_rows", res.HourlyRows,
		)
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

func parseReplayFlags(args []string, defaultBatchSize int) (worker.ReplayOptions, error) {
	fs := flag.NewFlagSet("replay", flag.ContinueOnError)
	var opts worker.ReplayOptions
	fs.Int64Var(&opts.FromID, "from-id", 0, "inclusive starting raw_events.id")
	fs.Int64Var(&opts.ToID, "to-id", 0, "optional inclusive ending raw_events.id (0 = unbounded)")
	fs.IntVar(&opts.BatchSize, "batch-size", defaultBatchSize, "number of raw rows per replay transaction")
	if err := fs.Parse(args); err != nil {
		return worker.ReplayOptions{}, err
	}
	if fs.NArg() > 0 {
		return worker.ReplayOptions{}, fmt.Errorf("unexpected positional arguments: %v", fs.Args())
	}
	if err := worker.ValidateReplayOptions(opts); err != nil {
		return worker.ReplayOptions{}, err
	}
	return opts, nil
}

func parseRebuildRollupsFlags(args []string) (worker.RebuildRollupsOptions, error) {
	fs := flag.NewFlagSet("rebuild-rollups", flag.ContinueOnError)
	var fromRaw, toRaw string
	fs.StringVar(&fromRaw, "from", "", "inclusive UTC start date (YYYY-MM-DD)")
	fs.StringVar(&toRaw, "to", "", "exclusive UTC end date (YYYY-MM-DD)")
	if err := fs.Parse(args); err != nil {
		return worker.RebuildRollupsOptions{}, err
	}
	if fs.NArg() > 0 {
		return worker.RebuildRollupsOptions{}, fmt.Errorf("unexpected positional arguments: %v", fs.Args())
	}
	if fromRaw == "" || toRaw == "" {
		return worker.RebuildRollupsOptions{}, fmt.Errorf("--from and --to are required in YYYY-MM-DD format")
	}
	from, err := time.Parse("2006-01-02", fromRaw)
	if err != nil {
		return worker.RebuildRollupsOptions{}, fmt.Errorf("invalid --from date %q: must be YYYY-MM-DD", fromRaw)
	}
	to, err := time.Parse("2006-01-02", toRaw)
	if err != nil {
		return worker.RebuildRollupsOptions{}, fmt.Errorf("invalid --to date %q: must be YYYY-MM-DD", toRaw)
	}
	opts := worker.RebuildRollupsOptions{
		From: from.UTC(),
		To:   to.UTC(),
	}
	if err := worker.ValidateRebuildRollupsOptions(opts); err != nil {
		return worker.RebuildRollupsOptions{}, err
	}
	return opts, nil
}

func openResources(ctx context.Context, cfg config.Config, logger *slog.Logger) (repository.RawEventStore, *pgxpool.Pool, error) {
	driver := cfg.StorageDriver
	if driver == "" {
		driver = config.StorageDriverMemory
	}

	switch driver {
	case config.StorageDriverMemory:
		return repository.NewMemoryRawStore(cfg.MemorySinkCapacity), nil, nil
	case config.StorageDriverPostgres:
		if cfg.MigrateOnStart {
			if err := migrations.RunUp(ctx, cfg.DatabaseURL, dbConnectTimeout, cfg.PartitionLookbackMonths, cfg.PartitionLookaheadMonths, logger); err != nil {
				return nil, nil, fmt.Errorf("migrate on start: %w", err)
			}
		}
		pool, err := repository.NewPGPool(ctx, repository.PGPoolConfig{
			DatabaseURL:    cfg.DatabaseURL,
			MaxConns:       cfg.DBMaxConns,
			MinConns:       cfg.DBMinConns,
			ConnectTimeout: dbConnectTimeout,
		})
		if err != nil {
			return nil, nil, err
		}
		return repository.NewPgRawStore(pool), pool, nil
	default:
		return nil, nil, fmt.Errorf("unsupported storage driver %q", driver)
	}
}

func run(ctx context.Context, cfg config.Config, logger *slog.Logger, onListen func(addr string)) error {
	store, pool, err := openResources(ctx, cfg, logger)
	if err != nil {
		return err
	}

	caps := resolveCapabilities(cfg)

	var ingestSvc *service.IngestService
	if caps.Ingest {
		ingestSvc = service.NewIngestService(store, cfg.MaxBatchSize, cfg.StoreWriteTimeout)
	}

	var queryCap *server.QueryCapability
	if caps.Query && pool != nil {
		queryCap = &server.QueryCapability{
			Service: query.NewPgService(pool),
			Token:   cfg.QueryAPIToken,
		}
	}

	var cleanWorker *worker.CleanWorker
	var workerStatus server.WorkerStatus
	var cancelWorker context.CancelFunc
	var workerDone chan error

	if caps.Worker && pool != nil {
		cln := cleaner.New(cleaner.Config{
			ClockSkewFutureMax: cfg.ClockSkewFutureMax,
			ClockSkewPastMax:   cfg.ClockSkewPastMax,
		})
		cleanWorker = worker.NewCleanWorker(pool, cln, worker.Config{
			PollInterval:             cfg.WorkerPollInterval,
			BatchSize:                cfg.WorkerBatchSize,
			PartitionLookbackMonths:  cfg.PartitionLookbackMonths,
			PartitionLookaheadMonths: cfg.PartitionLookaheadMonths,
		}, logger)
		workerStatus = cleanWorker
	}

	var ready atomic.Bool
	ready.Store(true)

	router := server.NewRouter(server.RouterDeps{
		Logger: logger,
		HTTP: server.HTTPConfig{
			CORSAllowAll:        cfg.CORSAllowAll,
			CORSAllowedOrigins:  cfg.CORSAllowedOrigins,
			MaxBodyBytes:        cfg.MaxBodyBytes,
			MaxInflightRequests: cfg.MaxInflightRequests,
		},
		StorePing: store.Ping,
		Ingest:    ingestSvc,
		Query:     queryCap,
		Ready:     &ready,
		Worker:    workerStatus,
	})

	listener, err := net.Listen("tcp", cfg.HTTPAddr)
	if err != nil {
		_ = store.Close(context.Background())
		return err
	}

	if cleanWorker != nil {
		var workerCtx context.Context
		workerCtx, cancelWorker = context.WithCancel(context.Background())
		workerDone = make(chan error, 1)
		go func() {
			workerDone <- cleanWorker.Run(workerCtx)
		}()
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
	logger.Info("HTTP server listening", "addr", listener.Addr().String(), "storage_driver", cfg.StorageDriver, "run_mode", cfg.RunMode, "version", version, "commit", commit)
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

	// Stage 3: stop CleanWorker and wait up to WorkerShutdownTimeout for active batch and lock release.
	var workerShutdownErr error
	if cancelWorker != nil {
		cancelWorker()
		timeout := cfg.WorkerShutdownTimeout
		if timeout <= 0 {
			timeout = 15 * time.Second
		}
		timer := time.NewTimer(timeout)
		select {
		case workerShutdownErr = <-workerDone:
			timer.Stop()
		case <-timer.C:
			workerShutdownErr = fmt.Errorf("clean worker shutdown timed out after %s", timeout)
		}
	}

	// Stage 4: close store with an independent timeout budget so HTTP/worker timeouts cannot starve cleanup.
	closeCtx, cancelClose := context.WithTimeout(context.Background(), storeCloseTimeout)
	defer cancelClose()
	storeCloseErr := store.Close(closeCtx)

	return errors.Join(serveErr, httpShutdownErr, workerShutdownErr, storeCloseErr)
}

func newLogger(format string, level slog.Level) *slog.Logger {
	opts := &slog.HandlerOptions{Level: level}
	if format == "pretty" {
		return slog.New(slog.NewTextHandler(os.Stdout, opts))
	}
	return slog.New(slog.NewJSONHandler(os.Stdout, opts))
}

type serverCapabilities struct {
	Ingest bool
	Query  bool
	Worker bool
}

func resolveCapabilities(cfg config.Config) serverCapabilities {
	driver := cfg.StorageDriver
	if driver == "" {
		driver = config.StorageDriverMemory
	}
	mode := cfg.RunMode
	if mode == "" {
		mode = config.RunModeAll
	}
	isPostgres := driver == config.StorageDriverPostgres
	return serverCapabilities{
		Ingest: mode != config.RunModeWorker,
		Query:  isPostgres && mode != config.RunModeWorker && cfg.QueryAPIToken != "",
		Worker: isPostgres && (mode == config.RunModeAll || mode == config.RunModeWorker),
	}
}
