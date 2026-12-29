package main

import (
	"context"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestRunHealthcheck(t *testing.T) {
	// 1. Healthy loopback server returns nil.
	okSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/health/live" {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer okSrv.Close()

	_, port, err := net.SplitHostPort(okSrv.Listener.Addr().String())
	if err != nil {
		t.Fatalf("SplitHostPort: %v", err)
	}
	t.Setenv("HTTP_ADDR", ":"+port)
	if err := runHealthcheck(); err != nil {
		t.Fatalf("expected nil from healthy server, got %v", err)
	}

	// 2. Non-200 status returns error.
	badSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusServiceUnavailable)
	}))
	defer badSrv.Close()

	_, badPort, _ := net.SplitHostPort(badSrv.Listener.Addr().String())
	t.Setenv("HTTP_ADDR", "0.0.0.0:"+badPort)
	if err := runHealthcheck(); err == nil || !strings.Contains(err.Error(), "unexpected status 503") {
		t.Fatalf("expected unexpected status 503 error, got %v", err)
	}

	// 3. Invalid HTTP_ADDR formats fail fast.
	for _, invalid := range []string{"invalid-no-port", ":0", ":70000", ":notaport"} {
		t.Setenv("HTTP_ADDR", invalid)
		if err := runHealthcheck(); err == nil {
			t.Fatalf("expected error for invalid HTTP_ADDR=%q", invalid)
		}
	}

	// 4. Closed loopback port returns request failed.
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("Listen: %v", err)
	}
	_, closedPort, _ := net.SplitHostPort(ln.Addr().String())
	_ = ln.Close()
	t.Setenv("HTTP_ADDR", ":"+closedPort)
	if err := runHealthcheck(); err == nil || !strings.Contains(err.Error(), "request failed") {
		t.Fatalf("expected request failed for closed port, got %v", err)
	}
}

func TestNewLogger(t *testing.T) {
	ctx := context.Background()

	cases := []struct {
		levelStr   string
		format     string
		wantLevel  slog.Level
		wantPretty bool
	}{
		{"debug", "json", slog.LevelDebug, false},
		{"warn", "json", slog.LevelWarn, false},
		{"warning", "pretty", slog.LevelWarn, true},
		{"error", "PRETTY", slog.LevelError, true},
		{"", "json", slog.LevelInfo, false},
		{"unknown", "other", slog.LevelInfo, false},
	}

	for _, tc := range cases {
		logger := newLogger(tc.levelStr, tc.format)
		if logger == nil {
			t.Fatalf("newLogger(%q, %q) returned nil", tc.levelStr, tc.format)
		}
		if !logger.Enabled(ctx, tc.wantLevel) {
			t.Fatalf("newLogger(%q, %q): expected level %v enabled", tc.levelStr, tc.format, tc.wantLevel)
		}
		if tc.wantLevel > slog.LevelDebug && logger.Enabled(ctx, tc.wantLevel-1) {
			t.Fatalf("newLogger(%q, %q): level below %v should be disabled", tc.levelStr, tc.format, tc.wantLevel)
		}
		_, isText := logger.Handler().(*slog.TextHandler)
		_, isJSON := logger.Handler().(*slog.JSONHandler)
		if tc.wantPretty && !isText {
			t.Fatalf("newLogger(%q, %q): expected TextHandler", tc.levelStr, tc.format)
		}
		if !tc.wantPretty && !isJSON {
			t.Fatalf("newLogger(%q, %q): expected JSONHandler", tc.levelStr, tc.format)
		}
	}
}
