package repository

import (
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/domain"
)

type CreateUserWithPasswordParams struct {
	Email            string
	DisplayName      string
	CredentialHash   string
	Client           domain.ClientMeta
	RefreshTokenHash []byte
	RefreshTokenTTL  time.Duration
}

type AuthSessionResult struct {
	User    domain.User
	Session domain.Session
}

type UserWithPassword struct {
	User              domain.User
	CredentialHash    string
	IdentityUpdatedAt time.Time
}

type CreateSessionForVerifiedLoginParams struct {
	UserID            uuid.UUID
	ExpectedCredHash  string
	Client            domain.ClientMeta
	RefreshTokenHash  []byte
	RefreshTokenTTL   time.Duration
	MaxActiveSessions int
}

type RotateRefreshTokenParams struct {
	CurrentTokenHash   []byte
	NewTokenHash       []byte
	Client             domain.ClientMeta
	RefreshTokenTTL    time.Duration
	SessionMaxLifetime time.Duration
}

type ChangePasswordParams struct {
	UserID           uuid.UUID
	CurrentSessionID uuid.UUID
	ExpectedOldHash  string
	NewCredHash      string
}

type UpdateUserProfileParams struct {
	UserID      uuid.UUID
	DisplayName *string
	AvatarURL   *string
}

type CleanupStats struct {
	AcquiredLock          bool
	DeletedRefreshTokens  int64
	DeletedUserSessions   int64
	BatchesExecuted       int
	HitBatchLimitPerTable bool
}

// Store defines coarse-grained, domain-atomic persistence operations.
// Generic transaction handles are intentionally not exposed to the service layer.
type Store interface {
	CreateUserWithPassword(ctx context.Context, params CreateUserWithPasswordParams) (AuthSessionResult, error)
	GetUserWithPasswordByEmail(ctx context.Context, normalizedEmail string) (UserWithPassword, error)
	GetUserWithPasswordByID(ctx context.Context, userID uuid.UUID) (UserWithPassword, error)
	CreateSessionForVerifiedLogin(ctx context.Context, params CreateSessionForVerifiedLoginParams) (AuthSessionResult, error)
	RotateRefreshToken(ctx context.Context, params RotateRefreshTokenParams) (AuthSessionResult, error)
	GetActiveSessionWithUser(ctx context.Context, sessionID, userID uuid.UUID) (domain.SessionWithUser, error)
	RevokeSession(ctx context.Context, sessionID, userID uuid.UUID) error
	RevokeAllUserSessions(ctx context.Context, userID uuid.UUID) error
	ChangePasswordAndRevokeOthers(ctx context.Context, params ChangePasswordParams) error
	ListActiveSessions(ctx context.Context, userID uuid.UUID) ([]domain.Session, error)
	UpdateUserProfile(ctx context.Context, params UpdateUserProfileParams) (domain.User, error)
	GetUserByID(ctx context.Context, userID uuid.UUID) (domain.User, error)
	BatchGetUsersByIDs(ctx context.Context, userIDs []uuid.UUID) ([]domain.User, error)
	CleanupExpired(ctx context.Context, retention time.Duration, batchSize int, maxBatches int) (CleanupStats, error)
}
