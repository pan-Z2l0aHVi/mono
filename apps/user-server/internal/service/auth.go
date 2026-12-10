package service

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/domain"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/repository"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/service/internal/token"
)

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

func (c *Core) Register(ctx context.Context, in RegisterInput) (AuthTokens, error) {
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

	credHash, err := c.hasher.Hash(ctx, in.Password)
	if err != nil {
		return AuthTokens{}, err
	}
	rawRefresh, refreshHash, err := token.GenerateRefreshToken()
	if err != nil {
		return AuthTokens{}, err
	}

	res, err := c.store.CreateUserWithPassword(ctx, repository.CreateUserWithPasswordParams{
		Email:            email,
		DisplayName:      displayName,
		CredentialHash:   credHash,
		Client:           sanitizeClient(in.Client),
		RefreshTokenHash: refreshHash,
		RefreshTokenTTL:  c.refreshTokenTTL,
	})
	if err != nil {
		return AuthTokens{}, err
	}

	return c.issueAccessToken(res, rawRefresh)
}

func (c *Core) Login(ctx context.Context, in LoginInput) (AuthTokens, error) {
	email, err := domain.NormalizeAndValidateEmail(in.Email)
	if err != nil {
		return AuthTokens{}, domain.ErrInvalidCredentials
	}
	if err := domain.ValidatePassword(in.Password); err != nil {
		return AuthTokens{}, domain.ErrInvalidCredentials
	}

	rec, err := c.store.GetUserWithPasswordByEmail(ctx, email)
	if errors.Is(err, domain.ErrUserNotFound) {
		if dummyErr := c.hasher.VerifyDummy(ctx, in.Password); dummyErr != nil {
			return AuthTokens{}, dummyErr
		}
		return AuthTokens{}, domain.ErrInvalidCredentials
	}
	if err != nil {
		return AuthTokens{}, err
	}

	ok, err := c.hasher.Verify(ctx, in.Password, rec.CredentialHash)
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

	res, err := c.store.CreateSessionForVerifiedLogin(ctx, repository.CreateSessionForVerifiedLoginParams{
		UserID:            rec.User.ID,
		ExpectedCredHash:  rec.CredentialHash,
		Client:            sanitizeClient(in.Client),
		RefreshTokenHash:  refreshHash,
		RefreshTokenTTL:   c.refreshTokenTTL,
		MaxActiveSessions: c.maxActiveSessionsPerUser,
	})
	if err != nil {
		return AuthTokens{}, err
	}

	return c.issueAccessToken(res, rawRefresh)
}

func (c *Core) Refresh(ctx context.Context, in RefreshInput) (AuthTokens, error) {
	if in.RefreshToken == "" || len(in.RefreshToken) > 256 {
		return AuthTokens{}, domain.ErrInvalidRefreshToken
	}

	newRawRefresh, newRefreshHash, err := token.GenerateRefreshToken()
	if err != nil {
		return AuthTokens{}, err
	}

	client := sanitizeClient(in.Client)
	res, err := c.store.RotateRefreshToken(ctx, repository.RotateRefreshTokenParams{
		CurrentTokenHash:   token.HashRefreshToken(in.RefreshToken),
		NewTokenHash:       newRefreshHash,
		Client:             client,
		RefreshTokenTTL:    c.refreshTokenTTL,
		SessionMaxLifetime: c.sessionMaxLifetime,
	})
	if err != nil {
		var reusedErr *domain.TokenReusedError
		if errors.As(err, &reusedErr) {
			c.logger.Warn("refresh token reuse detected; session revoked",
				"session_id", reusedErr.Info.SessionID.String(),
				"user_id", reusedErr.Info.UserID.String(),
				"elapsed_since_rotation_ms", time.Since(reusedErr.Info.RotatedAt).Milliseconds(),
				"ip_changed", reusedErr.Info.PreviousIPAddress != client.IPAddress,
				"ua_changed", reusedErr.Info.PreviousUserAgent != client.UserAgent,
			)
		}
		return AuthTokens{}, err
	}

	return c.issueAccessToken(res, newRawRefresh)
}

func (c *Core) VerifyAccessToken(ctx context.Context, rawToken string) (domain.SessionWithUser, error) {
	claims, err := c.tokens.VerifyAccessToken(rawToken)
	if err != nil {
		return domain.SessionWithUser{}, domain.ErrUnauthenticated
	}
	return c.store.GetActiveSessionWithUser(ctx, claims.SessionID, claims.UserID)
}

func (c *Core) Logout(ctx context.Context, sessionID, userID uuid.UUID) error {
	return c.store.RevokeSession(ctx, sessionID, userID)
}

func (c *Core) LogoutAll(ctx context.Context, userID uuid.UUID) error {
	return c.store.RevokeAllUserSessions(ctx, userID)
}

func (c *Core) ChangePassword(ctx context.Context, in ChangePasswordInput) error {
	if err := domain.ValidatePassword(in.OldPassword); err != nil {
		return domain.ErrInvalidCredentials
	}
	if err := domain.ValidatePassword(in.NewPassword); err != nil {
		return err
	}

	rec, err := c.store.GetUserWithPasswordByID(ctx, in.UserID)
	if errors.Is(err, domain.ErrUserNotFound) {
		return domain.ErrUnauthenticated
	}
	if err != nil {
		return err
	}

	ok, err := c.hasher.Verify(ctx, in.OldPassword, rec.CredentialHash)
	if err != nil {
		return err
	}
	if !ok {
		return domain.ErrInvalidCredentials
	}

	newHash, err := c.hasher.Hash(ctx, in.NewPassword)
	if err != nil {
		return err
	}

	return c.store.ChangePasswordAndRevokeOthers(ctx, repository.ChangePasswordParams{
		UserID:           in.UserID,
		CurrentSessionID: in.CurrentSessionID,
		ExpectedOldHash:  rec.CredentialHash,
		NewCredHash:      newHash,
	})
}

func (c *Core) issueAccessToken(res repository.AuthSessionResult, rawRefresh string) (AuthTokens, error) {
	accessToken, _, err := c.tokens.SignAccessToken(res.User.ID, res.Session.ID)
	if err != nil {
		return AuthTokens{}, err
	}
	return AuthTokens{
		User:         res.User,
		Session:      res.Session,
		AccessToken:  accessToken,
		RefreshToken: rawRefresh,
		ExpiresIn:    int64(c.tokens.AccessTokenTTL().Seconds()),
	}, nil
}
