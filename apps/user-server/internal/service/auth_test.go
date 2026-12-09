package service

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/domain"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/password"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/repository/memory"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/token"
)

func newTestServices(t *testing.T) (*AuthService, *UserService, *memory.Store) {
	t.Helper()
	store := memory.NewStore()
	hasher, err := password.NewHasher(password.Params{
		MemoryKiB:   1024,
		Iterations:  1,
		Parallelism: 1,
		SaltLength:  16,
		KeyLength:   32,
	}, 4, time.Second, nil)
	if err != nil {
		t.Fatalf("NewHasher failed: %v", err)
	}
	mgr, err := token.NewManager("0123456789abcdef0123456789abcdef", "user-server", 15*time.Minute)
	if err != nil {
		t.Fatalf("NewManager failed: %v", err)
	}
	authSvc := NewAuthService(store, hasher, mgr, AuthOptions{
		RefreshTokenTTL:          7 * 24 * time.Hour,
		SessionMaxLifetime:       30 * 24 * time.Hour,
		MaxActiveSessionsPerUser: 10,
	}, nil)
	userSvc := NewUserService(store)
	return authSvc, userSvc, store
}

func TestAuthLifecycleAndDisabledEnumerationProtection(t *testing.T) {
	authSvc, _, store := newTestServices(t)
	ctx := context.Background()

	reg, err := authSvc.Register(ctx, RegisterInput{
		Email:       "Alice@Example.com",
		Password:    "StrongPass123!",
		DisplayName: "Alice",
		Client:      domain.ClientMeta{UserAgent: "TestAgent/1.0", IPAddress: "127.0.0.1"},
	})
	if err != nil {
		t.Fatalf("Register failed: %v", err)
	}

	verified, err := authSvc.VerifyAccessToken(ctx, reg.AccessToken)
	if err != nil || verified.User.ID != reg.User.ID || verified.Session.ID != reg.Session.ID {
		t.Fatalf("VerifyAccessToken failed: got=%+v err=%v", verified, err)
	}

	// Disable user: wrong password must STILL return ErrInvalidCredentials (no enumeration)
	if err := store.SetUserStatus(reg.User.ID, domain.UserStatusDisabled); err != nil {
		t.Fatalf("SetUserStatus failed: %v", err)
	}
	if _, err := authSvc.Login(ctx, LoginInput{
		Email:    "alice@example.com",
		Password: "WrongPassword!",
	}); !errors.Is(err, domain.ErrInvalidCredentials) {
		t.Fatalf("expected ErrInvalidCredentials for disabled user with wrong password, got %v", err)
	}
	// Correct password on disabled user returns ErrUserDisabled
	if _, err := authSvc.Login(ctx, LoginInput{
		Email:    "alice@example.com",
		Password: "StrongPass123!",
	}); !errors.Is(err, domain.ErrUserDisabled) {
		t.Fatalf("expected ErrUserDisabled for disabled user with right password, got %v", err)
	}
}
