package server

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/service"
	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials"
	"google.golang.org/grpc/health"
)

const (
	httpReadHeaderTimeout   = 5 * time.Second
	httpReadTimeout         = 10 * time.Second
	httpWriteTimeout        = 15 * time.Second
	httpIdleTimeout         = 60 * time.Second
	httpMaxHeaderBytes      = 16384
	grpcHealthProbeInterval = 5 * time.Second
)

// RuntimeOptions configures the dual-protocol HTTP + gRPC server runtime.
type RuntimeOptions struct {
	Core               *service.Core
	HTTPAddr           string
	HTTPTrustedProxies []string
	GRPCAddr           string
	GRPCInternalToken  string
	GRPCTLSCertFile    string
	GRPCTLSKeyFile     string
	ReadyCheck         func(ctx context.Context) error
	ShutdownDrainDelay time.Duration
	ShutdownTimeout    time.Duration
	BackgroundTasks    []func(ctx context.Context)
	Logger             *slog.Logger
}

// Runtime owns the HTTP and optional gRPC listeners, readiness/draining state,
// background tasks, and ADR-0017 graceful shutdown sequence.
type Runtime struct {
	httpServer         *http.Server
	httpListener       net.Listener
	grpcServer         *grpc.Server
	grpcListener       net.Listener
	grpcHealth         *health.Server
	draining           *atomic.Bool
	readyCheck         func(ctx context.Context) error
	backgroundTasks    []func(ctx context.Context)
	shutdownDrainDelay time.Duration
	shutdownTimeout    time.Duration
	logger             *slog.Logger
}

func NewRuntime(opts RuntimeOptions) (*Runtime, error) {
	logger := opts.Logger
	if logger == nil {
		logger = slog.Default()
	}

	draining := &atomic.Bool{}
	router, err := NewRouter(RouterOptions{
		Core:           opts.Core,
		TrustedProxies: opts.HTTPTrustedProxies,
		Draining:       draining,
		ReadyCheck:     opts.ReadyCheck,
		Logger:         logger,
	})
	if err != nil {
		return nil, fmt.Errorf("init HTTP router: %w", err)
	}

	httpListener, err := net.Listen("tcp", opts.HTTPAddr)
	if err != nil {
		return nil, fmt.Errorf("listen HTTP %s: %w", opts.HTTPAddr, err)
	}

	httpServer := &http.Server{
		Addr:              opts.HTTPAddr,
		Handler:           router,
		ReadHeaderTimeout: httpReadHeaderTimeout,
		ReadTimeout:       httpReadTimeout,
		WriteTimeout:      httpWriteTimeout,
		IdleTimeout:       httpIdleTimeout,
		MaxHeaderBytes:    httpMaxHeaderBytes,
	}

	var (
		grpcServer   *grpc.Server
		grpcHealth   *health.Server
		grpcListener net.Listener
	)
	if opts.GRPCAddr != "" {
		var grpcServerOpts []grpc.ServerOption
		if opts.GRPCTLSCertFile != "" && opts.GRPCTLSKeyFile != "" {
			creds, err := credentials.NewServerTLSFromFile(opts.GRPCTLSCertFile, opts.GRPCTLSKeyFile)
			if err != nil {
				_ = httpListener.Close()
				return nil, fmt.Errorf("load gRPC TLS credentials: %w", err)
			}
			grpcServerOpts = append(grpcServerOpts, grpc.Creds(creds))
		} else if isNonLoopbackAddr(opts.GRPCAddr) {
			logger.Warn("gRPC server listening on non-loopback address without TLS", "grpc_addr", opts.GRPCAddr)
		}

		grpcListener, err = net.Listen("tcp", opts.GRPCAddr)
		if err != nil {
			_ = httpListener.Close()
			return nil, fmt.Errorf("listen gRPC %s: %w", opts.GRPCAddr, err)
		}
		grpcServer, grpcHealth, err = NewGRPCServer(GRPCOptions{
			Core:          opts.Core,
			InternalToken: opts.GRPCInternalToken,
			Logger:        logger,
			ServerOptions: grpcServerOpts,
		})
		if err != nil {
			_ = grpcListener.Close()
			_ = httpListener.Close()
			return nil, fmt.Errorf("init gRPC server: %w", err)
		}
	}

	shutdownTimeout := opts.ShutdownTimeout
	if shutdownTimeout <= 0 {
		shutdownTimeout = 10 * time.Second
	}

	return &Runtime{
		httpServer:         httpServer,
		httpListener:       httpListener,
		grpcServer:         grpcServer,
		grpcListener:       grpcListener,
		grpcHealth:         grpcHealth,
		draining:           draining,
		readyCheck:         opts.ReadyCheck,
		backgroundTasks:    opts.BackgroundTasks,
		shutdownDrainDelay: opts.ShutdownDrainDelay,
		shutdownTimeout:    shutdownTimeout,
		logger:             logger,
	}, nil
}

func (r *Runtime) HTTPAddr() string {
	if r.httpListener == nil {
		return ""
	}
	return r.httpListener.Addr().String()
}

func (r *Runtime) GRPCAddr() string {
	if r.grpcListener == nil {
		return ""
	}
	return r.grpcListener.Addr().String()
}

func (r *Runtime) Draining() bool {
	return r.draining.Load()
}

// Run starts background tasks and HTTP/gRPC listeners, waits until ctx is
// canceled or a listener fails, and executes the ADR-0017 graceful shutdown.
func (r *Runtime) Run(ctx context.Context) error {
	bgCtx, bgCancel := context.WithCancel(context.Background())
	var bgWG sync.WaitGroup

	if r.grpcHealth != nil && r.readyCheck != nil {
		bgWG.Add(1)
		go func() {
			defer bgWG.Done()
			RunGRPCHealthProbe(bgCtx, r.grpcHealth, r.readyCheck, grpcHealthProbeInterval, r.logger)
		}()
	}
	for _, task := range r.backgroundTasks {
		if task == nil {
			continue
		}
		t := task
		bgWG.Add(1)
		go func() {
			defer bgWG.Done()
			t(bgCtx)
		}()
	}

	errCh := make(chan error, 2)
	go func() {
		r.logger.Info("HTTP server listening", "addr", r.httpListener.Addr().String())
		if err := r.httpServer.Serve(r.httpListener); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- fmt.Errorf("HTTP server error: %w", err)
		}
	}()

	if r.grpcServer != nil && r.grpcListener != nil {
		go func() {
			r.logger.Info("gRPC server listening", "addr", r.grpcListener.Addr().String())
			if err := r.grpcServer.Serve(r.grpcListener); err != nil {
				errCh <- fmt.Errorf("gRPC server error: %w", err)
			}
		}()
	}

	var runErr error
	select {
	case <-ctx.Done():
		r.logger.Info("shutdown signal received")
	case err := <-errCh:
		runErr = err
		r.logger.Error("fatal server error, initiating shutdown", "err", err)
	}

	r.shutdown(bgCancel, &bgWG, runErr == nil)
	return runErr
}

func (r *Runtime) shutdown(bgCancel context.CancelFunc, bgWG *sync.WaitGroup, allowDrainDelay bool) {
	// Step 1: mark draining, fail gRPC health, cancel background workers immediately, optional drain delay.
	r.draining.Store(true)
	if r.grpcHealth != nil {
		r.grpcHealth.Shutdown()
	}
	bgCancel()

	if allowDrainDelay && r.shutdownDrainDelay > 0 {
		r.logger.Info("waiting shutdown drain delay", "delay", r.shutdownDrainDelay)
		time.Sleep(r.shutdownDrainDelay)
	}

	// Step 2: concurrently stop HTTP and gRPC servers within SHUTDOWN_TIMEOUT.
	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), r.shutdownTimeout)
	defer shutdownCancel()

	var stopWG sync.WaitGroup
	stopWG.Add(1)
	go func() {
		defer stopWG.Done()
		if err := r.httpServer.Shutdown(shutdownCtx); err != nil {
			r.logger.Error("HTTP graceful shutdown error", "err", err)
			_ = r.httpServer.Close()
		}
	}()

	if r.grpcServer != nil {
		stopWG.Add(1)
		go func() {
			defer stopWG.Done()
			done := make(chan struct{})
			go func() {
				r.grpcServer.GracefulStop()
				close(done)
			}()
			select {
			case <-done:
			case <-shutdownCtx.Done():
				r.logger.Warn("gRPC graceful stop timed out; forcing Stop()")
				r.grpcServer.Stop()
			}
		}()
	}
	stopWG.Wait()

	// Step 3: wait for background probe & cleanup goroutines to finish cleanly.
	bgWG.Wait()

	// Step 4: database pool closes in caller via defer store.Close().
	r.logger.Info("user-server shutdown complete")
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
