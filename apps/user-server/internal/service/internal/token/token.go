package token

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/domain"
)

const (
	RefreshTokenRawBytes = 32
	jwtLeeway            = 5 * time.Second
)

type AccessClaims struct {
	SessionID string `json:"sid"`
	jwt.RegisteredClaims
}

type VerifiedAccessToken struct {
	UserID    uuid.UUID
	SessionID uuid.UUID
	TokenID   string
	ExpiresAt time.Time
}

type Manager struct {
	secret         []byte
	issuer         string
	accessTokenTTL time.Duration
	now            func() time.Time
}

func NewManager(secret, issuer string, accessTokenTTL time.Duration) (*Manager, error) {
	return NewManagerWithClock(secret, issuer, accessTokenTTL, nil)
}

func NewManagerWithClock(secret, issuer string, accessTokenTTL time.Duration, now func() time.Time) (*Manager, error) {
	if len(secret) < 32 {
		return nil, fmt.Errorf("jwt secret must be at least 32 bytes")
	}
	if issuer == "" {
		return nil, fmt.Errorf("jwt issuer must not be empty")
	}
	if accessTokenTTL <= 0 {
		return nil, fmt.Errorf("accessTokenTTL must be positive")
	}
	if now == nil {
		now = time.Now
	}
	return &Manager{
		secret:         []byte(secret),
		issuer:         issuer,
		accessTokenTTL: accessTokenTTL,
		now:            now,
	}, nil
}

func (m *Manager) AccessTokenTTL() time.Duration {
	return m.accessTokenTTL
}

func (m *Manager) SignAccessToken(userID, sessionID uuid.UUID) (string, time.Time, error) {
	now := m.now().UTC()
	exp := now.Add(m.accessTokenTTL)
	claims := AccessClaims{
		SessionID: sessionID.String(),
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   userID.String(),
			Issuer:    m.issuer,
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(exp),
			ID:        uuid.NewString(),
		},
	}
	tok := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	signed, err := tok.SignedString(m.secret)
	if err != nil {
		return "", time.Time{}, fmt.Errorf("sign access token: %w", err)
	}
	return signed, exp, nil
}

func (m *Manager) VerifyAccessToken(raw string) (VerifiedAccessToken, error) {
	if raw == "" {
		return VerifiedAccessToken{}, domain.ErrUnauthenticated
	}
	var claims AccessClaims
	parsed, err := jwt.ParseWithClaims(
		raw,
		&claims,
		func(t *jwt.Token) (any, error) {
			return m.secret, nil
		},
		jwt.WithValidMethods([]string{jwt.SigningMethodHS256.Alg()}),
		jwt.WithIssuer(m.issuer),
		jwt.WithExpirationRequired(),
		jwt.WithLeeway(jwtLeeway),
		jwt.WithTimeFunc(m.now),
	)
	if err != nil || parsed == nil || !parsed.Valid {
		return VerifiedAccessToken{}, domain.ErrUnauthenticated
	}
	userID, err := uuid.Parse(claims.Subject)
	if err != nil {
		return VerifiedAccessToken{}, domain.ErrUnauthenticated
	}
	sessionID, err := uuid.Parse(claims.SessionID)
	if err != nil {
		return VerifiedAccessToken{}, domain.ErrUnauthenticated
	}
	if claims.ExpiresAt == nil {
		return VerifiedAccessToken{}, domain.ErrUnauthenticated
	}
	return VerifiedAccessToken{
		UserID:    userID,
		SessionID: sessionID,
		TokenID:   claims.ID,
		ExpiresAt: claims.ExpiresAt.Time,
	}, nil
}

func GenerateRefreshToken() (raw string, hash []byte, err error) {
	buf := make([]byte, RefreshTokenRawBytes)
	if _, err := rand.Read(buf); err != nil {
		return "", nil, fmt.Errorf("generate refresh token: %w", err)
	}
	raw = base64.RawURLEncoding.EncodeToString(buf)
	return raw, HashRefreshToken(raw), nil
}

func HashRefreshToken(raw string) []byte {
	sum := sha256.Sum256([]byte(raw))
	return sum[:]
}
