package server

import (
	userv1 "github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/gen/user/v1"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/service"
	"google.golang.org/grpc"
	"google.golang.org/grpc/health"
	healthpb "google.golang.org/grpc/health/grpc_health_v1"
)

// GRPCOptions exposes authentication integration points without choosing an identity provider.
type GRPCOptions struct {
	AuthUnaryInterceptor  grpc.UnaryServerInterceptor
	AuthStreamInterceptor grpc.StreamServerInterceptor
}

func NewGRPCServer(items *service.ItemService, options GRPCOptions, serverOptions ...grpc.ServerOption) (*grpc.Server, *health.Server) {
	if options.AuthUnaryInterceptor != nil {
		serverOptions = append(serverOptions, grpc.UnaryInterceptor(options.AuthUnaryInterceptor))
	}
	if options.AuthStreamInterceptor != nil {
		serverOptions = append(serverOptions, grpc.StreamInterceptor(options.AuthStreamInterceptor))
	}
	grpcServer := grpc.NewServer(serverOptions...)
	healthServer := health.NewServer()
	healthServer.SetServingStatus("", healthpb.HealthCheckResponse_SERVING)
	healthServer.SetServingStatus("user.v1.ItemService", healthpb.HealthCheckResponse_SERVING)
	userv1.RegisterItemServiceServer(grpcServer, newItemGRPCServer(items))
	healthpb.RegisterHealthServer(grpcServer, healthServer)
	return grpcServer, healthServer
}
