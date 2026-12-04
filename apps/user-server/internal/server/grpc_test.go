package server

import (
	"context"
	"net"
	"sync/atomic"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/gen/user/v1"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/repository"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/service"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/credentials/insecure"
	healthpb "google.golang.org/grpc/health/grpc_health_v1"
	"google.golang.org/grpc/status"
	"google.golang.org/grpc/test/bufconn"
)

func TestGRPCHealthAndItemService(t *testing.T) {
	listener := bufconn.Listen(1024 * 1024)
	items := service.NewItemService(repository.NewItemMemory())
	var intercepted atomic.Int32
	grpcServer, _ := NewGRPCServer(items, GRPCOptions{AuthUnaryInterceptor: func(ctx context.Context, request any, info *grpc.UnaryServerInfo, handler grpc.UnaryHandler) (any, error) {
		intercepted.Add(1)
		return handler(ctx, request)
	}})
	go func() { _ = grpcServer.Serve(listener) }()
	t.Cleanup(func() { grpcServer.Stop(); _ = listener.Close() })

	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	connection, err := grpc.NewClient("passthrough:///bufnet",
		grpc.WithContextDialer(func(context.Context, string) (net.Conn, error) { return listener.Dial() }),
		grpc.WithTransportCredentials(insecure.NewCredentials()),
	)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = connection.Close() })

	health, err := healthpb.NewHealthClient(connection).Check(ctx, &healthpb.HealthCheckRequest{})
	if err != nil {
		t.Fatal(err)
	}
	if health.GetStatus() != healthpb.HealthCheckResponse_SERVING {
		t.Fatalf("expected serving health status, got %s", health.GetStatus())
	}
	namedHealth, err := healthpb.NewHealthClient(connection).Check(ctx, &healthpb.HealthCheckRequest{Service: "user.v1.ItemService"})
	if err != nil {
		t.Fatalf("service-specific health check failed: %v", err)
	}
	if namedHealth.GetStatus() != healthpb.HealthCheckResponse_SERVING {
		t.Fatalf("expected item service serving status, got %s", namedHealth.GetStatus())
	}

	client := userv1.NewItemServiceClient(connection)
	created, err := client.CreateItem(ctx, &userv1.CreateItemRequest{Id: "grpc-one", Name: "  sample  "})
	if err != nil {
		t.Fatal(err)
	}
	if created.GetName() != "sample" {
		t.Fatalf("expected normalized name, got %q", created.GetName())
	}
	_, err = client.GetItem(ctx, &userv1.GetItemRequest{Id: "missing"})
	if status.Code(err) != codes.NotFound {
		t.Fatalf("expected NotFound, got %v", err)
	}
	if intercepted.Load() != 2 {
		t.Fatalf("expected only the two business RPCs to reach the auth interceptor, saw %d calls", intercepted.Load())
	}
}

func TestGRPCHealthBypassesRejectingAuthInterceptors(t *testing.T) {
	listener := bufconn.Listen(1024 * 1024)
	items := service.NewItemService(repository.NewItemMemory())
	var rejected atomic.Int32
	reject := func() {
		rejected.Add(1)
	}
	grpcServer, _ := NewGRPCServer(items, GRPCOptions{
		AuthUnaryInterceptor: func(context.Context, any, *grpc.UnaryServerInfo, grpc.UnaryHandler) (any, error) {
			reject()
			return nil, status.Error(codes.Unauthenticated, "authentication required")
		},
		AuthStreamInterceptor: func(any, grpc.ServerStream, *grpc.StreamServerInfo, grpc.StreamHandler) error {
			reject()
			return status.Error(codes.Unauthenticated, "authentication required")
		},
	})
	go func() { _ = grpcServer.Serve(listener) }()
	t.Cleanup(func() { grpcServer.Stop(); _ = listener.Close() })

	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	connection, err := grpc.NewClient("passthrough:///bufnet",
		grpc.WithContextDialer(func(context.Context, string) (net.Conn, error) { return listener.Dial() }),
		grpc.WithTransportCredentials(insecure.NewCredentials()),
	)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = connection.Close() })

	healthClient := healthpb.NewHealthClient(connection)
	check, err := healthClient.Check(ctx, &healthpb.HealthCheckRequest{})
	if err != nil {
		t.Fatalf("unauthenticated health Check failed: %v", err)
	}
	if check.GetStatus() != healthpb.HealthCheckResponse_SERVING {
		t.Fatalf("expected health Check to report serving, got %s", check.GetStatus())
	}

	watch, err := healthClient.Watch(ctx, &healthpb.HealthCheckRequest{})
	if err != nil {
		t.Fatalf("unauthenticated health Watch failed: %v", err)
	}
	watchResponse, err := watch.Recv()
	if err != nil {
		t.Fatalf("unauthenticated health Watch could not receive status: %v", err)
	}
	if watchResponse.GetStatus() != healthpb.HealthCheckResponse_SERVING {
		t.Fatalf("expected health Watch to report serving, got %s", watchResponse.GetStatus())
	}

	_, err = userv1.NewItemServiceClient(connection).GetItem(ctx, &userv1.GetItemRequest{Id: "missing"})
	if status.Code(err) != codes.Unauthenticated {
		t.Fatalf("expected business RPC to remain protected, got %v", err)
	}
	if rejected.Load() != 1 {
		t.Fatalf("expected only the business RPC to reach auth interceptors, got %d calls", rejected.Load())
	}
}
