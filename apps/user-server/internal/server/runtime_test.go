package server

import (
	"context"
	"io"
	"log/slog"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials/insecure"
	healthpb "google.golang.org/grpc/health/grpc_health_v1"
)

func startTestRuntime(t *testing.T, rt *Runtime) (cancel context.CancelFunc, runDone <-chan error, markExited func()) {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	runDoneCh := make(chan error, 1)
	go func() {
		runDoneCh <- rt.Run(ctx)
	}()
	var once sync.Once
	t.Cleanup(func() {
		once.Do(func() {
			cancel()
			select {
			case <-runDoneCh:
			case <-time.After(2 * time.Second):
				t.Errorf("runtime did not exit within 2s during cleanup")
			}
		})
	})
	markExited = func() {
		once.Do(func() { cancel() })
	}
	return cancel, runDoneCh, markExited
}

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

func TestRuntimeGracefulShutdownNormalAndDrainDelay(t *testing.T) {
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))
	_, core := newTestCore(t)

	var workerExited atomic.Bool
	rt, err := NewRuntime(RuntimeOptions{
		Core:               core,
		HTTPAddr:           "127.0.0.1:0",
		GRPCAddr:           "127.0.0.1:0",
		GRPCInternalToken:  testInternalToken,
		ShutdownDrainDelay: 35 * time.Millisecond,
		ShutdownTimeout:    2 * time.Second,
		BackgroundTasks: []func(ctx context.Context){
			func(ctx context.Context) {
				<-ctx.Done()
				time.Sleep(15 * time.Millisecond)
				workerExited.Store(true)
			},
		},
		Logger: logger,
	})
	if err != nil {
		t.Fatalf("NewRuntime failed: %v", err)
	}

	cancel, runDone, markExited := startTestRuntime(t, rt)

	// Verify gRPC health is serving before shutdown.
	conn, err := grpc.NewClient(rt.GRPCAddr(), grpc.WithTransportCredentials(insecure.NewCredentials()))
	if err != nil {
		t.Fatalf("dial grpc: %v", err)
	}
	defer conn.Close()
	checkCtx, checkCancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer checkCancel()
	resp, err := healthpb.NewHealthClient(conn).Check(checkCtx, &healthpb.HealthCheckRequest{})
	if err != nil || resp.GetStatus() != healthpb.HealthCheckResponse_SERVING {
		t.Fatalf("expected SERVING before shutdown, got resp=%v err=%v", resp, err)
	}

	started := time.Now()
	cancel()
	err = <-runDone
	markExited()
	if err != nil {
		t.Fatalf("Run returned unexpected error: %v", err)
	}
	elapsed := time.Since(started)

	if !rt.Draining() {
		t.Fatalf("expected draining flag to be true")
	}
	if !workerExited.Load() {
		t.Fatalf("expected Run shutdown to wait for background task exit")
	}
	if elapsed < 35*time.Millisecond {
		t.Fatalf("expected shutdown to wait at least drain delay 35ms, elapsed=%v", elapsed)
	}
	if resp, err := rt.grpcHealth.Check(context.Background(), &healthpb.HealthCheckRequest{}); err == nil && resp.Status == healthpb.HealthCheckResponse_SERVING {
		t.Fatalf("expected gRPC health to stop serving after Shutdown()")
	}
}

func TestRuntimeGracefulShutdownTimeoutForcesGRPCStop(t *testing.T) {
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))
	_, core := newTestCore(t)

	rt, err := NewRuntime(RuntimeOptions{
		Core:               core,
		HTTPAddr:           "127.0.0.1:0",
		GRPCAddr:           "127.0.0.1:0",
		GRPCInternalToken:  testInternalToken,
		ShutdownDrainDelay: 0,
		ShutdownTimeout:    50 * time.Millisecond,
		Logger:             logger,
	})
	if err != nil {
		t.Fatalf("NewRuntime failed: %v", err)
	}

	cancel, runDone, markExited := startTestRuntime(t, rt)

	// Open an active server-streaming Watch RPC so GracefulStop blocks until Stop() is forced.
	conn, err := grpc.NewClient(rt.GRPCAddr(), grpc.WithTransportCredentials(insecure.NewCredentials()))
	if err != nil {
		t.Fatalf("dial grpc: %v", err)
	}
	defer conn.Close()

	watchCtx, watchCancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer watchCancel()
	stream, err := healthpb.NewHealthClient(conn).Watch(watchCtx, &healthpb.HealthCheckRequest{})
	if err != nil {
		t.Fatalf("start health Watch stream: %v", err)
	}
	if _, err := stream.Recv(); err != nil {
		t.Fatalf("receive initial Watch status: %v", err)
	}

	started := time.Now()
	cancel()
	select {
	case err := <-runDone:
		markExited()
		if err != nil {
			t.Fatalf("Run returned unexpected error: %v", err)
		}
	case <-time.After(time.Second):
		t.Fatalf("Run did not exit after forced gRPC Stop()")
	}
	elapsed := time.Since(started)

	if elapsed < 50*time.Millisecond {
		t.Fatalf("expected shutdown to hit timeout 50ms, elapsed=%v", elapsed)
	}
	if elapsed > time.Second {
		t.Fatalf("expected Stop() to abort blocked stream promptly, took %v", elapsed)
	}
}

func TestRuntimeFatalErrorSkipsDrainDelay(t *testing.T) {
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))
	_, core := newTestCore(t)

	rt, err := NewRuntime(RuntimeOptions{
		Core:               core,
		HTTPAddr:           "127.0.0.1:0",
		GRPCAddr:           "127.0.0.1:0",
		GRPCInternalToken:  testInternalToken,
		ShutdownDrainDelay: time.Second,
		ShutdownTimeout:    2 * time.Second,
		Logger:             logger,
	})
	if err != nil {
		t.Fatalf("NewRuntime failed: %v", err)
	}

	// Close the HTTP listener before Run so httpServer.Serve immediately fails with a fatal error.
	_ = rt.httpListener.Close()

	started := time.Now()
	runErr := rt.Run(context.Background())
	elapsed := time.Since(started)

	if runErr == nil {
		t.Fatalf("expected fatal runErr from closed listener, got nil")
	}
	if elapsed >= 500*time.Millisecond {
		t.Fatalf("expected fatal shutdown to skip 1s drain delay, elapsed=%v", elapsed)
	}
}
