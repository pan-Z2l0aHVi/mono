package server

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"errors"
	"fmt"
	"log/slog"
	"runtime/debug"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/config"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/domain"
	userv1 "github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/gen/user/v1"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/service"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/health"
	healthpb "google.golang.org/grpc/health/grpc_health_v1"
	"google.golang.org/grpc/metadata"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/types/known/timestamppb"
)

const (
	grpcHealthCheckMethod = "/grpc.health.v1.Health/Check"
	grpcHealthWatchMethod = "/grpc.health.v1.Health/Watch"
	grpcAuthServiceName   = "user.v1.AuthService"
	grpcUserServiceName   = "user.v1.UserService"
	grpcMaxRecvMsgBytes   = 1 << 20
)

type GRPCOptions struct {
	Core          *service.Core
	InternalToken string
	Logger        *slog.Logger
	ServerOptions []grpc.ServerOption
}

func NewGRPCServer(opts GRPCOptions) (*grpc.Server, *health.Server, error) {
	if len(opts.InternalToken) < config.MinSecretBytes {
		return nil, nil, fmt.Errorf("internal token must be at least %d bytes", config.MinSecretBytes)
	}
	if opts.Logger == nil {
		opts.Logger = slog.Default()
	}

	expectedHash := sha256.Sum256([]byte(opts.InternalToken))

	serverOpts := make([]grpc.ServerOption, 0, len(opts.ServerOptions)+3)
	serverOpts = append(serverOpts,
		grpc.MaxRecvMsgSize(grpcMaxRecvMsgBytes),
		grpc.UnaryInterceptor(unaryInternalAuthAndLog(expectedHash, opts.Logger)),
		grpc.StreamInterceptor(streamInternalAuthAndLog(expectedHash, opts.Logger)),
	)
	serverOpts = append(serverOpts, opts.ServerOptions...)

	grpcServer := grpc.NewServer(serverOpts...)
	healthServer := health.NewServer()
	SetGRPCHealthServing(healthServer, true)

	healthpb.RegisterHealthServer(grpcServer, healthServer)
	userv1.RegisterAuthServiceServer(grpcServer, &grpcAuthServer{core: opts.Core})
	userv1.RegisterUserServiceServer(grpcServer, &grpcUserServer{core: opts.Core})

	return grpcServer, healthServer, nil
}

func SetGRPCHealthServing(healthServer *health.Server, serving bool) {
	st := healthpb.HealthCheckResponse_NOT_SERVING
	if serving {
		st = healthpb.HealthCheckResponse_SERVING
	}
	healthServer.SetServingStatus("", st)
	healthServer.SetServingStatus(grpcAuthServiceName, st)
	healthServer.SetServingStatus(grpcUserServiceName, st)
}

// RunGRPCHealthProbe periodically checks DB readiness and updates gRPC Health
// serving status, logging only on SERVING <-> NOT_SERVING transitions.
func RunGRPCHealthProbe(ctx context.Context, healthServer *health.Server, checkFn func(context.Context) error, interval time.Duration, logger *slog.Logger) {
	if healthServer == nil || checkFn == nil || interval <= 0 {
		return
	}
	if logger == nil {
		logger = slog.Default()
	}

	ticker := time.NewTicker(interval)
	defer ticker.Stop()

	lastServing := true
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			probeCtx, cancel := context.WithTimeout(ctx, ReadyCheckTimeout)
			err := checkFn(probeCtx)
			cancel()

			if ctx.Err() != nil {
				return
			}
			serving := err == nil
			if serving != lastServing {
				SetGRPCHealthServing(healthServer, serving)
				lastServing = serving
				if serving {
					logger.Info("gRPC health transitioned to SERVING")
				} else {
					logger.Warn("gRPC health transitioned to NOT_SERVING", "err", err)
				}
			}
		}
	}
}

func isHealthMethod(fullMethod string) bool {
	return fullMethod == grpcHealthCheckMethod || fullMethod == grpcHealthWatchMethod
}

func authorizeInternalMetadata(ctx context.Context, expectedTokenHash [32]byte) error {
	md, ok := metadata.FromIncomingContext(ctx)
	if !ok {
		return status.Error(codes.Unauthenticated, "missing authorization metadata")
	}
	vals := md.Get("authorization")
	if len(vals) != 1 || !strings.HasPrefix(vals[0], "Bearer ") {
		return status.Error(codes.Unauthenticated, "invalid authorization metadata")
	}
	presented := strings.TrimPrefix(vals[0], "Bearer ")
	presentedHash := sha256.Sum256([]byte(presented))
	if subtle.ConstantTimeCompare(presentedHash[:], expectedTokenHash[:]) != 1 {
		return status.Error(codes.Unauthenticated, "invalid internal token")
	}
	return nil
}

func unaryInternalAuthAndLog(expectedTokenHash [32]byte, logger *slog.Logger) grpc.UnaryServerInterceptor {
	return func(ctx context.Context, req any, info *grpc.UnaryServerInfo, handler grpc.UnaryHandler) (resp any, err error) {
		started := time.Now()
		defer func() {
			if rec := recover(); rec != nil {
				logger.Error("gRPC unary panic recovered",
					"method", info.FullMethod,
					"panic", rec,
					"stack", string(debug.Stack()),
					"latency_ms", time.Since(started).Milliseconds(),
				)
				resp = nil
				err = status.Error(codes.Internal, "internal server error")
			}
		}()
		if !isHealthMethod(info.FullMethod) {
			if authErr := authorizeInternalMetadata(ctx, expectedTokenHash); authErr != nil {
				logger.Warn("gRPC request rejected",
					"method", info.FullMethod,
					"code", status.Code(authErr).String(),
					"latency_ms", time.Since(started).Milliseconds(),
				)
				return nil, authErr
			}
		}
		resp, err = handler(ctx, req)
		if !isHealthMethod(info.FullMethod) {
			logger.Info("gRPC request",
				"method", info.FullMethod,
				"code", status.Code(err).String(),
				"latency_ms", time.Since(started).Milliseconds(),
			)
		}
		return resp, err
	}
}

func streamInternalAuthAndLog(expectedTokenHash [32]byte, logger *slog.Logger) grpc.StreamServerInterceptor {
	return func(srv any, ss grpc.ServerStream, info *grpc.StreamServerInfo, handler grpc.StreamHandler) (err error) {
		started := time.Now()
		defer func() {
			if rec := recover(); rec != nil {
				logger.Error("gRPC stream panic recovered",
					"method", info.FullMethod,
					"panic", rec,
					"stack", string(debug.Stack()),
					"latency_ms", time.Since(started).Milliseconds(),
				)
				err = status.Error(codes.Internal, "internal server error")
			}
		}()
		if !isHealthMethod(info.FullMethod) {
			if authErr := authorizeInternalMetadata(ss.Context(), expectedTokenHash); authErr != nil {
				logger.Warn("gRPC stream rejected",
					"method", info.FullMethod,
					"code", status.Code(authErr).String(),
					"latency_ms", time.Since(started).Milliseconds(),
				)
				return authErr
			}
		}
		return handler(srv, ss)
	}
}

type grpcAuthServer struct {
	userv1.UnimplementedAuthServiceServer
	core *service.Core
}

func (s *grpcAuthServer) VerifyToken(ctx context.Context, req *userv1.VerifyTokenRequest) (*userv1.VerifyTokenResponse, error) {
	if req == nil || strings.TrimSpace(req.GetAccessToken()) == "" {
		return nil, status.Error(codes.Unauthenticated, "access_token is required")
	}
	authCtx, err := s.core.VerifyAccessToken(ctx, req.GetAccessToken())
	if err != nil {
		return nil, mapGRPCError(err)
	}
	return &userv1.VerifyTokenResponse{
		User:      toProtoUser(authCtx.User),
		SessionId: authCtx.Session.ID.String(),
	}, nil
}

type grpcUserServer struct {
	userv1.UnimplementedUserServiceServer
	core *service.Core
}

func (s *grpcUserServer) GetUser(ctx context.Context, req *userv1.GetUserRequest) (*userv1.GetUserResponse, error) {
	if req == nil {
		return nil, status.Error(codes.InvalidArgument, "user_id is required")
	}
	uid, err := uuid.Parse(req.GetUserId())
	if err != nil {
		return nil, status.Error(codes.InvalidArgument, "user_id must be a valid UUID")
	}
	user, err := s.core.GetUser(ctx, uid)
	if err != nil {
		return nil, mapGRPCError(err)
	}
	return &userv1.GetUserResponse{User: toProtoUser(user)}, nil
}

func (s *grpcUserServer) BatchGetUsers(ctx context.Context, req *userv1.BatchGetUsersRequest) (*userv1.BatchGetUsersResponse, error) {
	if req == nil || len(req.GetUserIds()) == 0 {
		return &userv1.BatchGetUsersResponse{Users: []*userv1.User{}}, nil
	}
	rawIDs := req.GetUserIds()
	ids := make([]uuid.UUID, 0, len(rawIDs))
	for _, raw := range rawIDs {
		uid, err := uuid.Parse(raw)
		if err != nil {
			return nil, status.Error(codes.InvalidArgument, "user_ids must contain valid UUIDs")
		}
		ids = append(ids, uid)
	}
	users, err := s.core.BatchGetUsers(ctx, ids)
	if err != nil {
		return nil, mapGRPCError(err)
	}
	out := make([]*userv1.User, 0, len(users))
	for _, u := range users {
		out = append(out, toProtoUser(u))
	}
	return &userv1.BatchGetUsersResponse{Users: out}, nil
}

func toProtoUser(u domain.User) *userv1.User {
	st := userv1.UserStatus_USER_STATUS_UNSPECIFIED
	switch u.Status {
	case domain.UserStatusActive:
		st = userv1.UserStatus_USER_STATUS_ACTIVE
	case domain.UserStatusDisabled:
		st = userv1.UserStatus_USER_STATUS_DISABLED
	}
	return &userv1.User{
		Id:          u.ID.String(),
		Email:       u.Email,
		DisplayName: u.DisplayName,
		AvatarUrl:   u.AvatarURL,
		Status:      st,
		CreatedAt:   timestamppb.New(u.CreatedAt.UTC()),
		UpdatedAt:   timestamppb.New(u.UpdatedAt.UTC()),
	}
}

func mapGRPCError(err error) error {
	switch {
	case errors.Is(err, domain.ErrValidation):
		return status.Error(codes.InvalidArgument, err.Error())
	case errors.Is(err, domain.ErrUnauthenticated):
		return status.Error(codes.Unauthenticated, "unauthenticated")
	case errors.Is(err, domain.ErrUserDisabled):
		return status.Error(codes.PermissionDenied, "user account is disabled")
	case errors.Is(err, domain.ErrUserNotFound):
		return status.Error(codes.NotFound, "user not found")
	default:
		return status.Error(codes.Internal, "internal server error")
	}
}
