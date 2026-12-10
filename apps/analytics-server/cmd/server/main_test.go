package main

import (
	"context"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/config"
)

func TestRunStartupIngestAndGracefulShutdown(t *testing.T) {
	gin.SetMode(gin.TestMode)

	cfg := config.Config{
		HTTPAddr:            "127.0.0.1:0",
		LogFormat:           "json",
		LogLevel:            slog.LevelError,
		ShutdownTimeout:     5 * time.Second,
		ShutdownDrainDelay:  150 * time.Millisecond,
		StoreWriteTimeout:   2 * time.Second,
		MaxBodyBytes:        131072,
		MaxBatchSize:        2000,
		MaxInflightRequests: 64,
		CORSAllowAll:        true,
		MemorySinkCapacity:  100,
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	addrCh := make(chan string, 1)
	doneCh := make(chan error, 1)

	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	go func() {
		doneCh <- run(ctx, cfg, logger, func(addr string) {
			addrCh <- addr
		})
	}()

	addr := <-addrCh
	baseURL := "http://" + addr
	client := &http.Client{Timeout: 2 * time.Second}

	// 1. Health probes pass.
	for _, path := range []string{"/health/live", "/health/ready"} {
		resp, err := client.Get(baseURL + path)
		if err != nil {
			t.Fatalf("GET %s failed: %v", path, err)
		}
		_ = resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("GET %s status=%d, want 200", path, resp.StatusCode)
		}
	}

	// 2. text/plain ingest succeeds with 202.
	resp, err := client.Post(baseURL+"/v1/ingest", "text/plain", strings.NewReader(`{"event":"pv","timestamp":1765274758000,"payload":{"app":"interweave"}}`))
	if err != nil {
		t.Fatalf("POST /v1/ingest failed: %v", err)
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusAccepted {
		t.Fatalf("POST /v1/ingest status=%d, want 202", resp.StatusCode)
	}

	// 3. Cancel context -> readiness flips to 503 during ShutdownDrainDelay, then clean exit.
	cancel()
	time.Sleep(30 * time.Millisecond)
	readyResp, err := client.Get(baseURL + "/health/ready")
	if err != nil {
		t.Fatalf("GET /health/ready during drain failed: %v", err)
	}
	_ = readyResp.Body.Close()
	if readyResp.StatusCode != http.StatusServiceUnavailable {
		t.Fatalf("GET /health/ready during drain status=%d, want 503", readyResp.StatusCode)
	}

	if err := <-doneCh; err != nil {
		t.Fatalf("run() returned error on graceful shutdown: %v", err)
	}
}

func TestOpenRawStoreFailFastOnUnreachablePostgres(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()

	_, _, err := openResources(ctx, config.Config{
		StorageDriver: config.StorageDriverPostgres,
		DatabaseURL:   "postgres://analytics:pass@127.0.0.1:1/analytics?sslmode=disable",
		DBMaxConns:    4,
		DBMinConns:    1,
	}, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err == nil {
		t.Fatal("expected error for unreachable postgres, got nil")
	}
}

func TestParseReplayFlags(t *testing.T) {
	opts, err := parseReplayFlags([]string{"--from-id=10", "--to-id=20", "--batch-size=500"}, 1000)
	if err != nil {
		t.Fatalf("parseReplayFlags unexpected error: %v", err)
	}
	if opts.FromID != 10 || opts.ToID != 20 || opts.BatchSize != 500 {
		t.Fatalf("unexpected opts: %+v", opts)
	}
	if _, err := parseReplayFlags([]string{"--from-id=0"}, 1000); err == nil {
		t.Fatal("expected error for --from-id=0")
	}
	if _, err := parseReplayFlags([]string{"--from-id=10", "extra"}, 1000); err == nil {
		t.Fatal("expected error for unexpected positional arg")
	}
}

func TestParseRebuildRollupsFlags(t *testing.T) {
	opts, err := parseRebuildRollupsFlags([]string{"--from=2026-12-01", "--to=2026-12-03"})
	if err != nil {
		t.Fatalf("parseRebuildRollupsFlags unexpected error: %v", err)
	}
	wantFrom := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	wantTo := time.Date(2026, 12, 3, 0, 0, 0, 0, time.UTC)
	if !opts.From.Equal(wantFrom) || !opts.To.Equal(wantTo) {
		t.Fatalf("unexpected opts: %+v", opts)
	}

	for _, badArgs := range [][]string{
		{},
		{"--from=2026-12-01"},
		{"--from=2026-12-03", "--to=2026-12-03"},
		{"--from=2026-12-04", "--to=2026-12-03"},
		{"--from=2026-12-01T00:00:00Z", "--to=2026-12-03"},
		{"--from=2026-12-01", "--to=2026-12-03", "extra"},
	} {
		if _, err := parseRebuildRollupsFlags(badArgs); err == nil {
			t.Fatalf("expected error for args %v, got nil", badArgs)
		}
	}
}

func TestResolveCapabilities(t *testing.T) {
	cases := []struct {
		name string
		cfg  config.Config
		want serverCapabilities
	}{
		{
			name: "memory default enables only ingest",
			cfg:  config.Config{StorageDriver: config.StorageDriverMemory, RunMode: config.RunModeAll, QueryAPIToken: "sec"},
			want: serverCapabilities{Ingest: true, Query: false, Worker: false},
		},
		{
			name: "postgres all without token enables ingest and worker",
			cfg:  config.Config{StorageDriver: config.StorageDriverPostgres, RunMode: config.RunModeAll},
			want: serverCapabilities{Ingest: true, Query: false, Worker: true},
		},
		{
			name: "postgres all with token enables ingest query and worker",
			cfg:  config.Config{StorageDriver: config.StorageDriverPostgres, RunMode: config.RunModeAll, QueryAPIToken: "sec"},
			want: serverCapabilities{Ingest: true, Query: true, Worker: true},
		},
		{
			name: "postgres ingest with token enables ingest and query only",
			cfg:  config.Config{StorageDriver: config.StorageDriverPostgres, RunMode: config.RunModeIngest, QueryAPIToken: "sec"},
			want: serverCapabilities{Ingest: true, Query: true, Worker: false},
		},
		{
			name: "postgres worker hides ingest and query even with token",
			cfg:  config.Config{StorageDriver: config.StorageDriverPostgres, RunMode: config.RunModeWorker, QueryAPIToken: "sec"},
			want: serverCapabilities{Ingest: false, Query: false, Worker: true},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := resolveCapabilities(tc.cfg); got != tc.want {
				t.Fatalf("resolveCapabilities() = %+v, want %+v", got, tc.want)
			}
		})
	}
}
