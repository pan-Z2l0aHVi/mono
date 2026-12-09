package service

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/google/uuid"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/domain"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/password"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/repository"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/token"
)

type AuthOptions struct {
	RefreshTokenTTL          time.Duration
	SessionMaxLifetime       time.Duration
	MaxActiveSessionsPerUser int
}

type AuthService struct {
	store  repository.Store
	hasher *password.Hasher
	tokens *token.Manager
	opts   AuthOptions
	logger *slog.Logger
}

func NewAuthService(store repository.Store, hasher *password.Hasher, tokens *token.Manager, opts AuthOptions, logger *slog.Logger) *AuthService {
	if logger == nil {
		logger = slog.Default()
	}
	return &AuthService{
		store:  store,
		hasher: hasher,
		tokens: tokens,
		opts:   opts,
		logger: logger,
	}
}

type RegisterInput struct {
	Email       string
	Password    string
	DisplayName string
	Client      domain.ClientMeta
}

type LoginInput struct {
	Email    string
	Password string
	Client   domain.ClientMeta
}

type RefreshInput struct {
	RefreshToken string
	Client       domain.ClientMeta
}

type ChangePasswordInput struct {
	UserID           uuid.UUID
	CurrentSessionID uuid.UUID
	OldPassword      string
	NewPassword      string
}

type AuthTokens struct {
	User         domain.User
	Session      domain.Session
	AccessToken  string
	RefreshToken string
	ExpiresIn    int64
}

func sanitizeClient(c domain.ClientMeta) domain.ClientMeta {
	return domain.ClientMeta{
		UserAgent: domain.SanitizeUserAgent(c.UserAgent),
		IPAddress: c.IPAddress,
	}
}

func (s *AuthService) Register(ctx context.Context, in RegisterInput) (AuthTokens, error) {
	email, err := domain.NormalizeAndValidateEmail(in.Email)
	if err != nil {
		return AuthTokens{}, err
	}
	if err := domain.ValidatePassword(in.Password); err != nil {
		return AuthTokens{}, err
	}
	displayName, err := domain.NormalizeAndValidateDisplayName(in.DisplayName)
	if err != nil {
		return AuthTokens{}, err
	}

	credHash, err := s.hasher.Hash(ctx, in.Password)
	if err != nil {
		return AuthTokens{}, err
	}
	rawRefresh, refreshHash, err := token.GenerateRefreshToken()
	if err != nil {
		return AuthTokens{}, err
	}

	res, err := s.store.CreateUserWithPassword(ctx, repository.CreateUserWithPasswordParams{
		Email:            email,
		DisplayName:      displayName,
		CredentialHash:   credHash,
		Client:           sanitizeClient(in.Client),
		RefreshTokenHash: refreshHash,
		RefreshTokenTTL:  s.opts.RefreshTokenTTL,
	})
	if err != nil {
		return AuthTokens{}, err
	}

	return s.issueAccessToken(res, rawRefresh)
}

func (s *AuthService) Login(ctx context.Context, in LoginInput) (AuthTokens, error) {
	email, err := domain.NormalizeAndValidateEmail(in.Email)
	if err != nil {
		return AuthTokens{}, domain.ErrInvalidCredentials
	}
	if err := domain.ValidatePassword(in.Password); err != nil {
		return AuthTokens{}, domain.ErrInvalidCredentials
	}

	rec, err := s.store.GetUserWithPasswordByEmail(ctx, email)
	if errors.Is(err, domain.ErrUserNotFound) {
		if dummyErr := s.hasher.VerifyDummy(ctx, in.Password); dummyErr != nil {
			return AuthTokens{}, dummyErr
		}
		return AuthTokens{}, domain.ErrInvalidCredentials
	}
	if err != nil {
		return AuthTokens{}, err
	}

	ok, err := s.hasher.Verify(ctx, in.Password, rec.CredentialHash)
	if err != nil {
		return AuthTokens{}, err
	}
	if !ok {
		return AuthTokens{}, domain.ErrInvalidCredentials
	}
	// Only reveal disabled status AFTER password verification succeeds.
	if rec.User.Status != domain.UserStatusActive {
		return AuthTokens{}, domain.ErrUserDisabled
	}

	rawRefresh, refreshHash, err := token.GenerateRefreshToken()
	if err != nil {
		return AuthTokens{}, err
	}

	res, err := s.store.CreateSessionForVerifiedLogin(ctx, repository.CreateSessionForVerifiedLoginParams{
		UserID:            rec.User.ID,
		ExpectedCredHash:  rec.CredentialHash,
		Client:            sanitizeClient(in.Client),
		RefreshTokenHash:  refreshHash,
		RefreshTokenTTL:   s.opts.RefreshTokenTTL,
		MaxActiveSessions: s.opts.MaxActiveSessionsPerUser,
	})
	if err != nil {
		return AuthTokens{}, err
	}

	return s.issueAccessToken(res, rawRefresh)
}

func (s *AuthService) Refresh(ctx context.Context, in RefreshInput) (AuthTokens, error) {
	if in.RefreshToken == "" || len(in.RefreshToken) > 256 {
		return AuthTokens{}, domain.ErrInvalidRefreshToken
	}

	newRawRefresh, newRefreshHash, err := token.GenerateRefreshToken()
	if err != nil {
		return AuthTokens{}, err
	}

	client := sanitizeClient(in.Client)
	res, err := s.store.RotateRefreshToken(ctx, repository.RotateRefreshTokenParams{
		CurrentTokenHash:   token.HashRefreshToken(in.RefreshToken),
		NewTokenHash:       newRefreshHash,
		Client:             client,
		RefreshTokenTTL:    s.opts.RefreshTokenTTL,
		SessionMaxLifetime: s.opts.SessionMaxLifetime,
	})
	if err != nil {
		var reusedErr *domain.TokenReusedError
		if errors.As(err, &reusedErr) {
			s.logger.Warn("refresh token reuse detected; session revoked",
				"session_id", reusedErr.Info.SessionID.String(),
				"user_id", reusedErr.Info.UserID.String(),
				"elapsed_since_rotation_ms", time.Since(reusedErr.Info.RotatedAt).Milliseconds(),
				"ip_changed", reusedErr.Info.PreviousIPAddress != client.IPAddress,
				"ua_changed", reusedErr.Info.PreviousUserAgent != client.UserAgent,
			)
		}
		return AuthTokens{}, err
	}

	return s.issueAccessToken(res, newRawRefresh)
}

func (s *AuthService) VerifyAccessToken(ctx context.Context, rawToken string) (domain.SessionWithUser, error) {
	claims, err := s.tokens.VerifyAccessToken(rawToken)
	if err != nil {
		return domain.SessionWithUser{}, domain.ErrUnauthenticated
	}
	return s.store.GetActiveSessionWithUser(ctx, claims.SessionID, claims.UserID)
}

func (s *AuthService) Logout(ctx context.Context, sessionID, userID uuid.UUID) error {
	return s.store.RevokeSession(ctx, sessionID, userID)
}

func (s *AuthService) LogoutAll(ctx context.Context, userID uuid.UUID) error {
	return s.store.RevokeAllUserSessions(ctx, userID)
}

func (s *AuthService) ChangePassword(ctx context.Context, in ChangePasswordInput) error {
	if err := domain.ValidatePassword(in.OldPassword); err != nil {
		return domain.ErrInvalidCredentials
	}
	if err := domain.ValidatePassword(in.NewPassword); err != nil {
		return err
	}

	rec, err := s.store.GetUserWithPasswordByID(ctx, in.UserID)
	if errors.Is(err, domain.ErrUserNotFound) {
		return domain.ErrUnauthenticated
	}
	if err != nil {
		return err
	}

	ok, err := s.hasher.Verify(ctx, in.OldPassword, rec.CredentialHash)
	if err != nil {
		return err
	}
	if !ok {
		return domain.ErrInvalidCredentials
	}

	newHash, err := s.hasher.Hash(ctx, in.NewPassword)
	if err != nil {
		return err
	}

	return s.store.ChangePasswordAndRevokeOthers(ctx, repository.ChangePasswordParams{
		UserID:           in.UserID,
		CurrentSessionID: in.CurrentSessionID,
		ExpectedOldHash:  rec.CredentialHash,
		NewCredHash:      newHash,
	})
}

func (s *AuthService) issueAccessToken(res repository.AuthSessionResult, rawRefresh string) (AuthTokens, error) {
	accessToken, _, err := s.tokens.SignAccessToken(res.User.ID, res.Session.ID)
	if err != nil {
		return AuthTokens{}, err
	}
	return AuthTokens{
		User:         res.User,
		Session:      res.Session,
		AccessToken:  accessToken,
		RefreshToken: rawRefresh,
		ExpiresIn:    int64(s.tokens.AccessTokenTTL().Seconds()),
	}, nil
}
