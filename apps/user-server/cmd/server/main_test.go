package main

import (
	"context"
	"io"
	"log/slog"
	"net"
	"net/http"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/config"
	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials/insecure"
	"google.golang.org/grpc/health"
	healthpb "google.golang.org/grpc/health/grpc_health_v1"
)

func TestIsNonLoopbackAddr(t *testing.T) {
	cases := []struct {
		addr        string
		nonLoopback bool
	}{
		{"127.0.0.1:9090", false},
		{"localhost:9090", false},
		{"[::1]:9090", false},
		{":9090", true},
		{"0.0.0.0:9090", true},
		{"[::]:9090", true},
		{"10.0.0.5:9090", true},
	}
	for _, tc := range cases {
		if got := isNonLoopbackAddr(tc.addr); got != tc.nonLoopback {
			t.Fatalf("isNonLoopbackAddr(%q) = %v, want %v", tc.addr, got, tc.nonLoopback)
		}
	}
}

func TestGracefulShutdownNormalAndDrainDelay(t *testing.T) {
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))

	httpLn, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen http: %v", err)
	}
	httpServer := &http.Server{Handler: http.NewServeMux()}
	httpDone := make(chan error, 1)
	go func() {
		httpDone <- httpServer.Serve(httpLn)
	}()

	grpcLn, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen grpc: %v", err)
	}
	grpcServer := grpc.NewServer()
	grpcHealth := health.NewServer()
	grpcHealth.SetServingStatus("", healthpb.HealthCheckResponse_SERVING)
	healthpb.RegisterHealthServer(grpcServer, grpcHealth)
	grpcDone := make(chan error, 1)
	go func() {
		grpcDone <- grpcServer.Serve(grpcLn)
	}()

	draining := &atomic.Bool{}
	bgCtx, bgCancel := context.WithCancel(context.Background())
	var bgWG sync.WaitGroup
	var workerExited atomic.Bool
	bgWG.Add(1)
	go func() {
		defer bgWG.Done()
		<-bgCtx.Done()
		time.Sleep(15 * time.Millisecond)
		workerExited.Store(true)
	}()

	cfg := config.Config{
		ShutdownDrainDelay: 35 * time.Millisecond,
		ShutdownTimeout:    2 * time.Second,
	}

	started := time.Now()
	gracefulShutdown(cfg, draining, httpServer, grpcServer, grpcHealth, bgCancel, &bgWG, logger)
	elapsed := time.Since(started)

	if !draining.Load() {
		t.Fatalf("expected draining flag to be true")
	}
	if !workerExited.Load() {
		t.Fatalf("expected gracefulShutdown to wait for background worker exit")
	}
	if elapsed < cfg.ShutdownDrainDelay {
		t.Fatalf("expected shutdown to wait at least drain delay %v, elapsed=%v", cfg.ShutdownDrainDelay, elapsed)
	}
	if resp, err := grpcHealth.Check(context.Background(), &healthpb.HealthCheckRequest{}); err == nil && resp.Status == healthpb.HealthCheckResponse_SERVING {
		t.Fatalf("expected gRPC health to stop serving after Shutdown()")
	}
	if err := <-httpDone; err != http.ErrServerClosed {
		t.Fatalf("expected http ErrServerClosed, got %v", err)
	}
	if err := <-grpcDone; err != nil {
		t.Fatalf("expected clean grpc Serve exit, got %v", err)
	}
}

func TestGracefulShutdownTimeoutForcesGRPCStop(t *testing.T) {
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))

	httpLn, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen http: %v", err)
	}
	httpServer := &http.Server{Handler: http.NewServeMux()}
	go func() { _ = httpServer.Serve(httpLn) }()

	grpcLn, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen grpc: %v", err)
	}
	grpcServer := grpc.NewServer()
	grpcHealth := health.NewServer()
	grpcHealth.SetServingStatus("", healthpb.HealthCheckResponse_SERVING)
	healthpb.RegisterHealthServer(grpcServer, grpcHealth)
	grpcDone := make(chan error, 1)
	go func() {
		grpcDone <- grpcServer.Serve(grpcLn)
	}()

	// Open an active server-streaming Watch RPC so GracefulStop blocks until Stop() is forced.
	conn, err := grpc.NewClient(grpcLn.Addr().String(), grpc.WithTransportCredentials(insecure.NewCredentials()))
	if err != nil {
		t.Fatalf("dial grpc: %v", err)
	}
	defer conn.Close()

	watchCtx, watchCancel := context.WithCancel(context.Background())
	defer watchCancel()
	stream, err := healthpb.NewHealthClient(conn).Watch(watchCtx, &healthpb.HealthCheckRequest{})
	if err != nil {
		t.Fatalf("start health Watch stream: %v", err)
	}
	if _, err := stream.Recv(); err != nil {
		t.Fatalf("receive initial Watch status: %v", err)
	}

	draining := &atomic.Bool{}
	_, bgCancel := context.WithCancel(context.Background())
	var bgWG sync.WaitGroup

	cfg := config.Config{
		ShutdownDrainDelay: 0,
		ShutdownTimeout:    50 * time.Millisecond,
	}

	started := time.Now()
	gracefulShutdown(cfg, draining, httpServer, grpcServer, grpcHealth, bgCancel, &bgWG, logger)
	elapsed := time.Since(started)

	if elapsed < cfg.ShutdownTimeout {
		t.Fatalf("expected shutdown to hit timeout %v, elapsed=%v", cfg.ShutdownTimeout, elapsed)
	}
	if elapsed > time.Second {
		t.Fatalf("expected Stop() to abort blocked stream promptly, took %v", elapsed)
	}
	select {
	case <-grpcDone:
	case <-time.After(time.Second):
		t.Fatalf("grpc Serve did not exit after forced Stop()")
	}
}
