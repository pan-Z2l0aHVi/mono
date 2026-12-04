package main

import (
	"context"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials"
	"google.golang.org/grpc/health"
	healthpb "google.golang.org/grpc/health/grpc_health_v1"

	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/config"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/repository"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/server"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/service"
)

func main() {
	cfg, err := config.Load()
	if err != nil {
		slog.Error("load configuration", "error", err)
		os.Exit(1)
	}
	logger := newLogger(cfg.LogFormat)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, cfg, logger); err != nil {
		logger.Error("server stopped with error", "error", err)
		os.Exit(1)
	}
}

func run(ctx context.Context, cfg config.Config, logger *slog.Logger) error {
	items := service.NewItemService(repository.NewItemMemory())
	var httpServer *http.Server
	if cfg.HTTPAddr != "" {
		httpServer = &http.Server{
			Addr: cfg.HTTPAddr, Handler: server.NewRouter(logger, items, server.HTTPOptions{}),
			ReadHeaderTimeout: 5 * time.Second,
		}
	}

	var grpcServer *grpc.Server
	var grpcListener net.Listener
	var healthServer *health.Server
	if cfg.GRPCAddr != "" {
		listener, err := net.Listen("tcp", cfg.GRPCAddr)
		if err != nil {
			return err
		}
		grpcListener = listener
		options := []grpc.ServerOption{}
		if cfg.TLSCertFile != "" {
			creds, err := credentials.NewServerTLSFromFile(cfg.TLSCertFile, cfg.TLSKeyFile)
			if err != nil {
				_ = listener.Close()
				return err
			}
			options = append(options, grpc.Creds(creds))
		}
		grpcServer, healthServer = server.NewGRPCServer(items, server.GRPCOptions{}, options...)
	}

	errCh := make(chan error, 2)
	var serveErr error
	if httpServer != nil {
		logger.Info("HTTP server listening", "addr", cfg.HTTPAddr)
		go func() {
			if err := httpServer.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
				errCh <- err
			}
		}()
	}
	if grpcServer != nil {
		logger.Info("gRPC server listening", "addr", cfg.GRPCAddr)
		go func() { errCh <- grpcServer.Serve(grpcListener) }()
	}
	if httpServer == nil && grpcServer == nil {
		return errors.New("at least one of HTTP_ADDR or GRPC_ADDR must be configured")
	}

	select {
	case <-ctx.Done():
	case err := <-errCh:
		if err != nil {
			serveErr = err
			logger.Error("listener failed", "error", err)
		}
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), cfg.ShutdownTimeout)
	defer cancel()
	if healthServer != nil {
		healthServer.SetServingStatus("", healthpb.HealthCheckResponse_NOT_SERVING)
		healthServer.SetServingStatus("user.v1.ItemService", healthpb.HealthCheckResponse_NOT_SERVING)
	}
	shutdownResults := make(chan error, 2)
	shutdownCount := 0
	if httpServer != nil {
		shutdownCount++
		go func() {
			err := httpServer.Shutdown(shutdownCtx)
			if err != nil {
				_ = httpServer.Close()
			}
			shutdownResults <- err
		}()
	}
	if grpcServer != nil {
		shutdownCount++
		go func() {
			stopped := make(chan struct{})
			go func() { grpcServer.GracefulStop(); close(stopped) }()
			select {
			case <-stopped:
				shutdownResults <- nil
			case <-shutdownCtx.Done():
				grpcServer.Stop()
				<-stopped
				shutdownResults <- shutdownCtx.Err()
			}
		}()
	}
	shutdownErrors := make([]error, 0, shutdownCount+1)
	if serveErr != nil {
		shutdownErrors = append(shutdownErrors, serveErr)
	}
	for range shutdownCount {
		if err := <-shutdownResults; err != nil {
			shutdownErrors = append(shutdownErrors, err)
		}
	}
	return errors.Join(shutdownErrors...)
}

func newLogger(format string) *slog.Logger {
	if format == "pretty" {
		return slog.New(slog.NewTextHandler(os.Stdout, nil))
	}
	return slog.New(slog.NewJSONHandler(os.Stdout, nil))
}
