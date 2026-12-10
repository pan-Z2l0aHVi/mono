package service

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/domain"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/repository/memory"
)

func newTestCore(t *testing.T) (*Core, *memory.Store) {
	t.Helper()
	store := memory.NewStore()
	core, err := NewCore(store, CoreConfig{
		JWTSecret:                "0123456789abcdef0123456789abcdef",
		JWTIssuer:                "user-server",
		AccessTokenTTL:           15 * time.Minute,
		RefreshTokenTTL:          7 * 24 * time.Hour,
		SessionMaxLifetime:       30 * 24 * time.Hour,
		MaxActiveSessionsPerUser: 10,
		Argon2MaxConcurrency:     4,
		Argon2QueueTimeout:       time.Second,
		PasswordParams: &PasswordParams{
			MemoryKiB:   1024,
			Iterations:  1,
			Parallelism: 1,
			SaltLength:  16,
			KeyLength:   32,
		},
	}, nil)
	if err != nil {
		t.Fatalf("NewCore failed: %v", err)
	}
	return core, store
}

func TestAuthLifecycleAndDisabledEnumerationProtection(t *testing.T) {
	core, store := newTestCore(t)
	ctx := context.Background()

	reg, err := core.Register(ctx, RegisterInput{
		Email:       "Alice@Example.com",
		Password:    "StrongPass123!",
		DisplayName: "Alice",
		Client:      domain.ClientMeta{UserAgent: "TestAgent/1.0", IPAddress: "127.0.0.1"},
	})
	if err != nil {
		t.Fatalf("Register failed: %v", err)
	}

	verified, err := core.VerifyAccessToken(ctx, reg.AccessToken)
	if err != nil || verified.User.ID != reg.User.ID || verified.Session.ID != reg.Session.ID {
		t.Fatalf("VerifyAccessToken failed: got=%+v err=%v", verified, err)
	}

	// Disable user: wrong password must STILL return ErrInvalidCredentials (no enumeration)
	if err := store.SetUserStatus(reg.User.ID, domain.UserStatusDisabled); err != nil {
		t.Fatalf("SetUserStatus failed: %v", err)
	}
	if _, err := core.Login(ctx, LoginInput{
		Email:    "alice@example.com",
		Password: "WrongPassword!",
	}); !errors.Is(err, domain.ErrInvalidCredentials) {
		t.Fatalf("expected ErrInvalidCredentials for disabled user with wrong password, got %v", err)
	}
	// Correct password on disabled user returns ErrUserDisabled
	if _, err := core.Login(ctx, LoginInput{
		Email:    "alice@example.com",
		Password: "StrongPass123!",
	}); !errors.Is(err, domain.ErrUserDisabled) {
		t.Fatalf("expected ErrUserDisabled for disabled user with right password, got %v", err)
	}
}
