// cspell:ignore nolint gosec
package main

import (
	"context"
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

	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/cache"
	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/catalog"
	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/config"
	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/feedproxy"
	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/miniflux"
	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/server"
	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/service"
	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/source"
)

var (
	version = "dev"
	commit  = "none"
)

func main() {
	if len(os.Args) > 1 && os.Args[1] == "healthcheck" {
		if err := runHealthcheck(); err != nil {
			fmt.Fprintf(os.Stderr, "healthcheck failed: %v\n", err)
			os.Exit(1)
		}
		return
	}

	if err := run(); err != nil {
		fmt.Fprintf(os.Stderr, "rss-gateway-server failed: %v\n", err)
		os.Exit(1)
	}
}

func runHealthcheck() error {
	addr := strings.TrimSpace(os.Getenv("HTTP_ADDR"))
	if addr == "" {
		addr = config.DefaultHTTPAddr
	}
	_, port, err := net.SplitHostPort(addr)
	if err != nil {
		return fmt.Errorf("invalid HTTP_ADDR")
	}
	portNum, err := strconv.Atoi(port)
	if err != nil || portNum < 1 || portNum > 65535 {
		return fmt.Errorf("invalid HTTP_ADDR port")
	}
	healthURL := fmt.Sprintf("http://127.0.0.1:%d/health/live", portNum)
	client := &http.Client{Timeout: 2 * time.Second}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, healthURL, nil) //nolint:gosec // G704: loopback health probe with validated numeric port.
	if err != nil {
		return err
	}
	resp, err := client.Do(req) //nolint:gosec // G704: loopback health probe with validated numeric port.
	if err != nil {
		return fmt.Errorf("request failed")
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("unexpected status %d", resp.StatusCode)
	}
	return nil
}

func run() error {
	cfg, err := config.LoadFromEnv()
	if err != nil {
		return fmt.Errorf("load config: %w", err)
	}

	logger := newLogger(cfg.LogLevel, cfg.LogFormat)
	slog.SetDefault(logger)

	if cfg.AppEnv == "production" {
		gin.SetMode(gin.ReleaseMode)
	}

	logger.Info("starting rss-gateway-server", "version", version, "commit", commit, "config", cfg.Summary())

	normalizer, err := source.NewNormalizer(source.Options{
		PublicBaseURL:         cfg.PublicBaseURL,
		RSSHubBaseURL:         cfg.RSSHubBaseURL,
		FeedProxyBaseURL:      cfg.FeedProxyBaseURL,
		MinifluxBaseURL:       cfg.MinifluxBaseURL,
		MinifluxPublicBaseURL: cfg.MinifluxPublicBaseURL,
		BlockedPrefixes:       cfg.SourceBlockedPrefixes,
	})
	if err != nil {
		return fmt.Errorf("init source normalizer: %w", err)
	}

	mfClient, err := miniflux.NewClient(miniflux.Options{
		BaseURL:        cfg.MinifluxBaseURL,
		APIToken:       cfg.MinifluxAPIToken,
		Timeout:        cfg.UpstreamTimeout,
		MaxBodyBytes:   cfg.MaxUpstreamBodyBytes,
		MaxConnections: cfg.MaxConcurrentSourceRequests,
	})
	if err != nil {
		return fmt.Errorf("init miniflux client: %w", err)
	}

	l1 := cache.NewL1(cfg.CacheTTL, cfg.CacheMaxEntries, cfg.CacheMaxBytes)

	var l2 cache.L2Cache
	var closeL2 func() error
	if cfg.RedisURL != "" {
		redisL2, rErr := cache.NewRedisL2(cache.RedisOptions{
			URL:              cfg.RedisURL,
			KeyPrefix:        cfg.RedisKeyPrefix,
			Timeout:          cfg.RedisTimeout,
			MaxPayloadBytes:  cfg.MaxResponseBytes,
			MaxConcurrency:   cfg.MaxConcurrentL2Requests,
			FailureThreshold: cfg.RedisFailureThreshold,
			Cooldown:         cfg.RedisCooldown,
			Logger:           logger,
		})
		if rErr != nil {
			return fmt.Errorf("init redis l2: %w", rErr)
		}
		pingCtx, pingCancel := context.WithTimeout(context.Background(), cfg.RedisTimeout)
		if pErr := redisL2.Ping(pingCtx); pErr != nil {
			logger.Warn("redis_l2_startup_ping_failed")
		}
		pingCancel()
		l2 = redisL2
		closeL2 = redisL2.Close
	}

	svc, err := service.New(service.Options{
		Normalizer:       normalizer,
		Miniflux:         mfClient,
		L1:               l1,
		L2:               l2,
		FeedProxyToken:   cfg.FeedProxyToken,
		Secrets:          cfg.SecretValues(),
		CacheTTL:         cfg.CacheTTL,
		UpstreamTimeout:  cfg.UpstreamTimeout,
		MaxResponseBytes: cfg.MaxResponseBytes,
		MaxConcurrency:   cfg.MaxConcurrentSourceRequests,
		Logger:           logger,
	})
	if err != nil {
		return fmt.Errorf("init service: %w", err)
	}

	catalogSvc, err := catalog.New(catalog.Options{
		Normalizer:       normalizer,
		RSSHubBaseURL:    cfg.RSSHubBaseURL,
		RSSHubAccessKey:  cfg.RSSHubAccessKey,
		SeedDir:          cfg.CatalogSeedDir,
		RefreshInterval:  cfg.CatalogRefreshInterval,
		NamespaceMaxByte: cfg.CatalogNamespaceMaxBytes,
		NamespaceTimeout: cfg.CatalogNamespaceTimeout,
		MaxResponseBytes: cfg.MaxResponseBytes,
		Secrets:          cfg.SecretValues(),
		ActiveSources: func(ctx context.Context) ([]catalog.ActiveSource, uint64) {
			active, gen := svc.ActiveSources(ctx)
			if len(active) == 0 {
				return nil, gen
			}
			out := make([]catalog.ActiveSource, len(active))
			for i, a := range active {
				out[i] = catalog.ActiveSource{
					Source:      a.Source,
					Title:       a.Title,
					Description: a.Description,
					SiteURL:     a.SiteURL,
					Platform:    a.Platform,
				}
			}
			return out, gen
		},
		Logger: logger,
	})
	if err != nil {
		return fmt.Errorf("init catalog: %w", err)
	}

	draining := &atomic.Bool{}

	proxyHandler, err := feedproxy.New(feedproxy.Options{
		Normalizer:     normalizer,
		RSSHubBaseURL:  cfg.RSSHubBaseURL,
		PublicBaseURL:  cfg.PublicBaseURL,
		AccessKey:      cfg.RSSHubAccessKey,
		BasicToken:     cfg.FeedProxyToken,
		Timeout:        cfg.FeedProxyTimeout,
		MaxBodyBytes:   cfg.FeedProxyMaxBodyBytes,
		MaxConcurrency: cfg.FeedProxyMaxConcurrency,
		Draining:       draining,
		Logger:         logger,
	})
	if err != nil {
		return fmt.Errorf("init feed proxy: %w", err)
	}

	router, err := server.NewRouter(server.RouterOptions{
		Normalizer:            normalizer,
		Service:               svc,
		Catalog:               catalogSvc,
		GatewayToken:          cfg.GatewayToken,
		CacheTTL:              cfg.CacheTTL,
		MaxConcurrentRequests: cfg.MaxConcurrentRequests,
		ResponseMemoryBudget:  cfg.ResponseMemoryBudget,
		TrustedProxies:        cfg.HTTPTrustedProxies,
		ReadyCheck:            mfClient.CheckReady,
		Draining:              draining,
		Logger:                logger,
	})
	if err != nil {
		return fmt.Errorf("init router: %w", err)
	}

	rt, err := server.NewRuntime(server.RuntimeOptions{
		PublicAddr:         cfg.HTTPAddr,
		PublicHandler:      router,
		FeedProxyAddr:      cfg.FeedProxyAddr,
		FeedProxyHandler:   proxyHandler,
		FeedProxyTimeout:   cfg.FeedProxyTimeout,
		ShutdownDrainDelay: cfg.ShutdownDrainDelay,
		ShutdownTimeout:    cfg.ShutdownTimeout,
		Draining:           draining,
		BeginShutdown:      svc.BeginShutdown,
		CancelInFlight: func() {
			svc.CancelInFlight()
			catalogSvc.CancelInFlight()
		},
		WaitShutdown: func(ctx context.Context) bool {
			var (
				wg  sync.WaitGroup
				ok1 bool
				ok2 bool
			)
			wg.Add(2)
			go func() {
				defer wg.Done()
				ok1 = svc.WaitShutdown(ctx)
			}()
			go func() {
				defer wg.Done()
				ok2 = catalogSvc.WaitShutdown(ctx)
			}()
			wg.Wait()
			return ok1 && ok2
		},
		CloseL2: closeL2,
		Logger:  logger,
	})
	if err != nil {
		return fmt.Errorf("init runtime: %w", err)
	}

	sigCtx, stopSig := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stopSig()

	catalogSvc.Start()
	return rt.Run(sigCtx)
}

func newLogger(levelStr, format string) *slog.Logger {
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
	opts := &slog.HandlerOptions{Level: level}
	if strings.EqualFold(format, "pretty") {
		return slog.New(slog.NewTextHandler(os.Stdout, opts))
	}
	return slog.New(slog.NewJSONHandler(os.Stdout, opts))
}
