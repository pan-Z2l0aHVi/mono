package server

import (
	"context"
	"crypto/sha256"
	"io"
	"log/slog"
	"net"
	"testing"

	"github.com/google/uuid"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/domain"
	userv1 "github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/gen/user/v1"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/repository/memory"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/service"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/credentials/insecure"
	healthpb "google.golang.org/grpc/health/grpc_health_v1"
	"google.golang.org/grpc/metadata"
	"google.golang.org/grpc/status"
	"google.golang.org/grpc/test/bufconn"
)

const testInternalToken = "fedcba9876543210fedcba9876543210"

func setupGRPCTest(t *testing.T) (userv1.AuthServiceClient, userv1.UserServiceClient, healthpb.HealthClient, *service.Core, *memory.Store) {
	t.Helper()
	store, core := newTestCore(t)

	srv, _, err := NewGRPCServer(GRPCOptions{
		Core:          core,
		InternalToken: testInternalToken,
	})
	if err != nil {
		t.Fatalf("NewGRPCServer failed: %v", err)
	}
	lis := bufconn.Listen(1024 * 1024)
	go func() {
		_ = srv.Serve(lis)
	}()
	t.Cleanup(func() {
		srv.Stop()
		_ = lis.Close()
	})

	conn, err := grpc.NewClient("passthrough:///bufnet",
		grpc.WithContextDialer(func(ctx context.Context, _ string) (net.Conn, error) {
			return lis.DialContext(ctx)
		}),
		grpc.WithTransportCredentials(insecure.NewCredentials()),
	)
	if err != nil {
		t.Fatalf("grpc.NewClient failed: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })

	return userv1.NewAuthServiceClient(conn), userv1.NewUserServiceClient(conn), healthpb.NewHealthClient(conn), core, store
}

func withInternalAuth(ctx context.Context, tok string) context.Context {
	return metadata.NewOutgoingContext(ctx, metadata.Pairs("authorization", "Bearer "+tok))
}

func TestGRPCAuthInterceptorAndHealthBypass(t *testing.T) {
	authClient, userClient, healthClient, core, store := setupGRPCTest(t)
	ctx := context.Background()

	// Health Check bypasses internal token auth
	hResp, err := healthClient.Check(ctx, &healthpb.HealthCheckRequest{})
	if err != nil || hResp.GetStatus() != healthpb.HealthCheckResponse_SERVING {
		t.Fatalf("expected SERVING health without auth, got resp=%v err=%v", hResp, err)
	}

	// Missing metadata -> Unauthenticated
	if _, err := authClient.VerifyToken(ctx, &userv1.VerifyTokenRequest{AccessToken: "abc"}); status.Code(err) != codes.Unauthenticated {
		t.Fatalf("expected Unauthenticated without metadata, got %v", err)
	}

	// Multiple authorization headers -> Unauthenticated
	dupMD := metadata.NewOutgoingContext(ctx, metadata.Pairs(
		"authorization", "Bearer "+testInternalToken,
		"authorization", "Bearer "+testInternalToken,
	))
	if _, err := authClient.VerifyToken(dupMD, &userv1.VerifyTokenRequest{AccessToken: "abc"}); status.Code(err) != codes.Unauthenticated {
		t.Fatalf("expected Unauthenticated for multiple authorization headers, got %v", err)
	}

	// Register a user and verify via gRPC
	reg, err := core.Register(ctx, service.RegisterInput{
		Email:       "grpc@example.com",
		Password:    "StrongPass123!",
		DisplayName: "GRPC User",
	})
	if err != nil {
		t.Fatalf("Register failed: %v", err)
	}

	authedCtx := withInternalAuth(ctx, testInternalToken)
	vtResp, err := authClient.VerifyToken(authedCtx, &userv1.VerifyTokenRequest{AccessToken: reg.AccessToken})
	if err != nil || vtResp.GetUser().GetId() != reg.User.ID.String() || vtResp.GetSessionId() != reg.Session.ID.String() {
		t.Fatalf("VerifyToken failed: resp=%v err=%v", vtResp, err)
	}

	// GetUser & BatchGetUsers
	guResp, err := userClient.GetUser(authedCtx, &userv1.GetUserRequest{UserId: reg.User.ID.String()})
	if err != nil || guResp.GetUser().GetEmail() != "grpc@example.com" {
		t.Fatalf("GetUser failed: resp=%v err=%v", guResp, err)
	}
	if _, err := userClient.GetUser(authedCtx, &userv1.GetUserRequest{UserId: "not-a-uuid"}); status.Code(err) != codes.InvalidArgument {
		t.Fatalf("expected InvalidArgument for bad UUID, got %v", err)
	}

	// Empty BatchGetUsers returns empty without error
	emptyBatch, err := userClient.BatchGetUsers(authedCtx, &userv1.BatchGetUsersRequest{})
	if err != nil || len(emptyBatch.GetUsers()) != 0 {
		t.Fatalf("expected empty batch result, got %v err=%v", emptyBatch, err)
	}

	// Oversized BatchGetUsers returns InvalidArgument via service.Core
	tooMany := make([]string, service.MaxBatchGetUsers+1)
	for i := range tooMany {
		tooMany[i] = uuid.NewString()
	}
	if _, err := userClient.BatchGetUsers(authedCtx, &userv1.BatchGetUsersRequest{UserIds: tooMany}); status.Code(err) != codes.InvalidArgument {
		t.Fatalf("expected InvalidArgument for oversized batch, got %v", err)
	}

	// Disable user: VerifyToken -> PermissionDenied, GetUser/BatchGetUsers still return disabled user
	if err := store.SetUserStatus(reg.User.ID, domain.UserStatusDisabled); err != nil {
		t.Fatalf("SetUserStatus failed: %v", err)
	}
	if _, err := authClient.VerifyToken(authedCtx, &userv1.VerifyTokenRequest{AccessToken: reg.AccessToken}); status.Code(err) != codes.PermissionDenied {
		t.Fatalf("expected PermissionDenied for disabled user VerifyToken, got %v", err)
	}
	guDisabled, err := userClient.GetUser(authedCtx, &userv1.GetUserRequest{UserId: reg.User.ID.String()})
	if err != nil || guDisabled.GetUser().GetStatus() != userv1.UserStatus_USER_STATUS_DISABLED {
		t.Fatalf("expected disabled user from GetUser, got %v err=%v", guDisabled, err)
	}
	batchResp, err := userClient.BatchGetUsers(authedCtx, &userv1.BatchGetUsersRequest{
		UserIds: []string{reg.User.ID.String(), reg.User.ID.String(), uuid.NewString()},
	})
	if err != nil || len(batchResp.GetUsers()) != 1 || batchResp.GetUsers()[0].GetStatus() != userv1.UserStatus_USER_STATUS_DISABLED {
		t.Fatalf("unexpected BatchGetUsers response: %v err=%v", batchResp, err)
	}
}

func TestNewGRPCServerRejectsShortToken(t *testing.T) {
	_, core := newTestCore(t)
	if _, _, err := NewGRPCServer(GRPCOptions{
		Core:          core,
		InternalToken: "",
	}); err == nil {
		t.Fatal("expected NewGRPCServer to reject empty InternalToken")
	}
	if _, _, err := NewGRPCServer(GRPCOptions{
		Core:          core,
		InternalToken: "too-short",
	}); err == nil {
		t.Fatal("expected NewGRPCServer to reject short InternalToken")
	}
}

type stubServerStream struct {
	grpc.ServerStream
	ctx context.Context
}

func (s *stubServerStream) Context() context.Context {
	return s.ctx
}

func TestGRPCPanicRecoveryInterceptors(t *testing.T) {
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	expectedHash := sha256.Sum256([]byte(testInternalToken))
	authedCtx := metadata.NewIncomingContext(context.Background(), metadata.Pairs("authorization", "Bearer "+testInternalToken))

	unary := unaryInternalAuthAndLog(expectedHash, logger)
	resp, err := unary(authedCtx, nil, &grpc.UnaryServerInfo{FullMethod: "/user.v1.UserService/GetUser"}, func(context.Context, any) (any, error) {
		panic("boom unary")
	})
	if resp != nil {
		t.Fatalf("expected nil response on unary panic, got %v", resp)
	}
	if status.Code(err) != codes.Internal {
		t.Fatalf("expected codes.Internal on unary panic, got %v", err)
	}

	stream := streamInternalAuthAndLog(expectedHash, logger)
	err = stream(nil, &stubServerStream{ctx: authedCtx}, &grpc.StreamServerInfo{FullMethod: "/user.v1.UserService/Stream"}, func(any, grpc.ServerStream) error {
		panic("boom stream")
	})
	if status.Code(err) != codes.Internal {
		t.Fatalf("expected codes.Internal on stream panic, got %v", err)
	}
}
