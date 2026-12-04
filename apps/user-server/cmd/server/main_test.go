package main

import (
	"context"
	"io"
	"log/slog"
	"net"
	"net/http"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/config"
	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials/insecure"
	healthpb "google.golang.org/grpc/health/grpc_health_v1"
)

func TestRunGracefullyStopsBothListeners(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	httpAddr, grpcAddr := freeAddresses(t)
	cfg := config.Config{
		HTTPAddr: httpAddr, GRPCAddr: grpcAddr, ShutdownTimeout: time.Second,
	}
	done := make(chan error, 1)
	go func() { done <- run(ctx, cfg, logger) }()

	deadline := time.After(3 * time.Second)
	ticker := time.NewTicker(10 * time.Millisecond)
	defer ticker.Stop()
	for {
		requestCtx, requestCancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
		request, _ := http.NewRequestWithContext(requestCtx, http.MethodGet, "http://"+cfg.HTTPAddr+"/health/live", nil)
		response, err := http.DefaultClient.Do(request)
		requestCancel()
		if err == nil {
			response.Body.Close()
			if response.StatusCode != http.StatusOK {
				t.Fatalf("unexpected HTTP health status %d", response.StatusCode)
			}
			break
		}
		select {
		case err := <-done:
			t.Fatalf("servers stopped before becoming ready: %v", err)
		case <-deadline:
			t.Fatalf("HTTP server did not become ready: %v", err)
		case <-ticker.C:
		}
	}

	connection, err := grpc.NewClient(cfg.GRPCAddr, grpc.WithTransportCredentials(insecure.NewCredentials()))
	if err != nil {
		t.Fatal(err)
	}
	checkCtx, checkCancel := context.WithTimeout(context.Background(), time.Second)
	defer checkCancel()
	if _, err := healthpb.NewHealthClient(connection).Check(checkCtx, &healthpb.HealthCheckRequest{}); err != nil {
		t.Fatalf("gRPC health check failed: %v", err)
	}
	_ = connection.Close()

	cancel()
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("expected graceful shutdown, got %v", err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("servers did not shut down before the test deadline")
	}
}

func freeAddresses(t *testing.T) (string, string) {
	t.Helper()
	httpListener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	grpcListener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		_ = httpListener.Close()
		t.Fatal(err)
	}
	httpAddress, grpcAddress := httpListener.Addr().String(), grpcListener.Addr().String()
	if err := httpListener.Close(); err != nil {
		t.Fatal(err)
	}
	if err := grpcListener.Close(); err != nil {
		t.Fatal(err)
	}
	return httpAddress, grpcAddress
}
