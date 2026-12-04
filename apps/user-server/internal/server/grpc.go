package server

import (
	"context"
	"strings"

	userv1 "github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/gen/user/v1"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/service"
	"google.golang.org/grpc"
	"google.golang.org/grpc/health"
	healthpb "google.golang.org/grpc/health/grpc_health_v1"
)

const grpcHealthMethodPrefix = "/grpc.health.v1.Health/"

// GRPCOptions exposes authentication integration points without choosing an identity provider.
// Injected authentication interceptors apply to business RPCs; standard health RPCs remain public to probes.
type GRPCOptions struct {
	AuthUnaryInterceptor  grpc.UnaryServerInterceptor
	AuthStreamInterceptor grpc.StreamServerInterceptor
}

func NewGRPCServer(items *service.ItemService, options GRPCOptions, serverOptions ...grpc.ServerOption) (*grpc.Server, *health.Server) {
	if options.AuthUnaryInterceptor != nil {
		serverOptions = append(serverOptions, grpc.UnaryInterceptor(withHealthCheckBypassUnary(options.AuthUnaryInterceptor)))
	}
	if options.AuthStreamInterceptor != nil {
		serverOptions = append(serverOptions, grpc.StreamInterceptor(withHealthCheckBypassStream(options.AuthStreamInterceptor)))
	}
	grpcServer := grpc.NewServer(serverOptions...)
	healthServer := health.NewServer()
	healthServer.SetServingStatus("", healthpb.HealthCheckResponse_SERVING)
	healthServer.SetServingStatus("user.v1.ItemService", healthpb.HealthCheckResponse_SERVING)
	userv1.RegisterItemServiceServer(grpcServer, newItemGRPCServer(items))
	healthpb.RegisterHealthServer(grpcServer, healthServer)
	return grpcServer, healthServer
}

func withHealthCheckBypassUnary(auth grpc.UnaryServerInterceptor) grpc.UnaryServerInterceptor {
	return func(ctx context.Context, request any, info *grpc.UnaryServerInfo, handler grpc.UnaryHandler) (any, error) {
		if strings.HasPrefix(info.FullMethod, grpcHealthMethodPrefix) {
			return handler(ctx, request)
		}
		return auth(ctx, request, info, handler)
	}
}

func withHealthCheckBypassStream(auth grpc.StreamServerInterceptor) grpc.StreamServerInterceptor {
	return func(server any, stream grpc.ServerStream, info *grpc.StreamServerInfo, handler grpc.StreamHandler) error {
		if strings.HasPrefix(info.FullMethod, grpcHealthMethodPrefix) {
			return handler(server, stream)
		}
		return auth(server, stream, info, handler)
	}
}
