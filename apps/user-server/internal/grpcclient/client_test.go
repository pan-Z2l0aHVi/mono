package grpcclient

import (
	"context"
	"net"
	"testing"
	"time"

	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	health "google.golang.org/grpc/health"
	healthpb "google.golang.org/grpc/health/grpc_health_v1"
	"google.golang.org/grpc/status"
)

func TestNewFromEnvRequiresTarget(t *testing.T) {
	t.Setenv("GRPC_CLIENT_TARGET", "")
	t.Setenv("GRPC_CLIENT_TIMEOUT", "3s")
	t.Setenv("GRPC_CLIENT_CA_FILE", "")

	connection, err := NewFromEnv()
	if err == nil {
		t.Fatal("expected missing GRPC_CLIENT_TARGET to return an error")
	}
	if connection != nil {
		t.Fatal("expected no connection when GRPC_CLIENT_TARGET is missing")
	}
}

func TestClientAddsDeadlineWhenCallerHasNone(t *testing.T) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	server := grpc.NewServer(grpc.UnaryInterceptor(func(ctx context.Context, request any, info *grpc.UnaryServerInfo, handler grpc.UnaryHandler) (any, error) {
		<-ctx.Done()
		return nil, status.Error(codes.DeadlineExceeded, "deadline reached")
	}))
	healthpb.RegisterHealthServer(server, health.NewServer())
	go func() { _ = server.Serve(listener) }()
	t.Cleanup(func() { server.Stop(); _ = listener.Close() })

	connection, err := New(listener.Addr().String(), 20*time.Millisecond, "")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = connection.Close() })
	_, err = healthpb.NewHealthClient(connection).Check(context.Background(), &healthpb.HealthCheckRequest{})
	if status.Code(err) != codes.DeadlineExceeded {
		t.Fatalf("expected enforced deadline, got %v", err)
	}
}
