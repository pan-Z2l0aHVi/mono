package server

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"sync"
	"sync/atomic"
	"time"
)

type RuntimeOptions struct {
	PublicAddr         string
	PublicHandler      http.Handler
	FeedProxyAddr      string
	FeedProxyHandler   http.Handler
	FeedProxyTimeout   time.Duration
	ShutdownDrainDelay time.Duration
	ShutdownTimeout    time.Duration
	Draining           *atomic.Bool
	BeginShutdown      func()
	CancelInFlight     func()
	WaitShutdown       func(ctx context.Context) bool
	CloseL2            func() error
	Logger             *slog.Logger
}

type Runtime struct {
	opts            RuntimeOptions
	publicServer    *http.Server
	feedProxyServer *http.Server
	publicAddr      atomic.Value
	feedProxyAddr   atomic.Value
	logger          *slog.Logger
}

func NewRuntime(opts RuntimeOptions) (*Runtime, error) {
	if opts.PublicAddr == "" || opts.PublicHandler == nil {
		return nil, errors.New("public server address and handler are required")
	}
	if opts.FeedProxyAddr == "" || opts.FeedProxyHandler == nil {
		return nil, errors.New("feed proxy address and handler are required")
	}
	if opts.FeedProxyTimeout <= 0 {
		opts.FeedProxyTimeout = 20 * time.Second
	}
	if opts.ShutdownTimeout <= 0 {
		opts.ShutdownTimeout = 15 * time.Second
	}
	if opts.Draining == nil {
		opts.Draining = &atomic.Bool{}
	}
	logger := opts.Logger
	if logger == nil {
		logger = slog.Default()
	}

	publicServer := &http.Server{
		Addr:              opts.PublicAddr,
		Handler:           opts.PublicHandler,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      80 * time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    16384,
	}

	feedProxyServer := &http.Server{
		Addr:              opts.FeedProxyAddr,
		Handler:           opts.FeedProxyHandler,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      opts.FeedProxyTimeout + 10*time.Second,
		IdleTimeout:       30 * time.Second,
		MaxHeaderBytes:    8192,
	}

	return &Runtime{
		opts:            opts,
		publicServer:    publicServer,
		feedProxyServer: feedProxyServer,
		logger:          logger,
	}, nil
}

func (r *Runtime) Run(ctx context.Context) error {
	pubLn, err := net.Listen("tcp", r.opts.PublicAddr)
	if err != nil {
		return fmt.Errorf("listen public server: %w", err)
	}
	fpLn, err := net.Listen("tcp", r.opts.FeedProxyAddr)
	if err != nil {
		_ = pubLn.Close()
		return fmt.Errorf("listen feed proxy server: %w", err)
	}

	r.publicAddr.Store(pubLn.Addr().String())
	r.feedProxyAddr.Store(fpLn.Addr().String())

	errCh := make(chan error, 2)
	go func() {
		r.logger.Info("public_server_listening", "addr", pubLn.Addr().String())
		if sErr := r.publicServer.Serve(pubLn); sErr != nil && !errors.Is(sErr, http.ErrServerClosed) {
			errCh <- fmt.Errorf("public server: %w", sErr)
		}
	}()
	go func() {
		r.logger.Info("feed_proxy_listening", "addr", fpLn.Addr().String())
		if sErr := r.feedProxyServer.Serve(fpLn); sErr != nil && !errors.Is(sErr, http.ErrServerClosed) {
			errCh <- fmt.Errorf("feed proxy server: %w", sErr)
		}
	}()

	var serveErr error
	select {
	case serveErr = <-errCh:
	case <-ctx.Done():
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), r.opts.ShutdownTimeout)
	defer cancel()

	// 1. Enter draining mode so readiness and feed proxy reject new traffic.
	r.opts.Draining.Store(true)

	// 2. Optional drain delay before closing listeners.
	if serveErr == nil && r.opts.ShutdownDrainDelay > 0 {
		timer := time.NewTimer(r.opts.ShutdownDrainDelay)
		select {
		case <-timer.C:
		case <-shutdownCtx.Done():
			timer.Stop()
		}
	}

	// 3. Stop accepting new shared singleflight tasks.
	if r.opts.BeginShutdown != nil {
		r.opts.BeginShutdown()
	}

	// Reserve a tail window inside ShutdownTimeout so in-flight shared tasks can be
	// canceled and drained before closing Redis L2.
	tailReserve := 2 * time.Second
	if r.opts.ShutdownTimeout/4 < tailReserve {
		tailReserve = r.opts.ShutdownTimeout / 4
	}
	httpShutdownBudget := r.opts.ShutdownTimeout - tailReserve
	if httpShutdownBudget < time.Millisecond {
		httpShutdownBudget = r.opts.ShutdownTimeout
	}
	httpShutdownCtx, httpShutdownCancel := context.WithTimeout(shutdownCtx, httpShutdownBudget)
	defer httpShutdownCancel()

	// 4. Concurrently shut down both HTTP servers.
	var wg sync.WaitGroup
	wg.Add(2)
	go func() {
		defer wg.Done()
		if err := r.publicServer.Shutdown(httpShutdownCtx); err != nil {
			r.logger.Warn("public_server_shutdown_error")
		}
	}()
	go func() {
		defer wg.Done()
		if err := r.feedProxyServer.Shutdown(httpShutdownCtx); err != nil {
			r.logger.Warn("feed_proxy_shutdown_error")
		}
	}()
	wg.Wait()

	// 5. Cancel remaining in-flight shared upstream work and wait within remaining deadline.
	if r.opts.CancelInFlight != nil {
		r.opts.CancelInFlight()
	}
	waitCtx := shutdownCtx
	var waitCancel context.CancelFunc
	if waitCtx.Err() != nil {
		waitCtx, waitCancel = context.WithTimeout(context.Background(), tailReserve)
		defer waitCancel()
	}
	if r.opts.WaitShutdown != nil {
		if !r.opts.WaitShutdown(waitCtx) {
			r.logger.Warn("shared_tasks_shutdown_timeout")
		}
	}

	// 6. Close optional Redis L2 client.
	if r.opts.CloseL2 != nil {
		if err := r.opts.CloseL2(); err != nil {
			r.logger.Warn("l2_close_error")
		}
	}

	return serveErr
}
