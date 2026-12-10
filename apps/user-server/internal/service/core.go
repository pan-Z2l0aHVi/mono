package service

import (
	"fmt"
	"log/slog"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/repository"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/service/internal/password"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/service/internal/token"
)

// PasswordParams configures Argon2id hashing parameters. When omitted in
// CoreConfig, ADR-0017 production defaults (m=65536, t=3, p=1) are used.
type PasswordParams struct {
	MemoryKiB   uint32
	Iterations  uint32
	Parallelism uint8
	SaltLength  uint32
	KeyLength   uint32
}

// CoreConfig configures the unified authentication and user service.
type CoreConfig struct {
	JWTSecret                string
	JWTIssuer                string
	AccessTokenTTL           time.Duration
	RefreshTokenTTL          time.Duration
	SessionMaxLifetime       time.Duration
	MaxActiveSessionsPerUser int
	Argon2MaxConcurrency     int
	Argon2QueueTimeout       time.Duration
	PasswordParams           *PasswordParams
	Now                      func() time.Time
}

// Core is the unified service boundary for authentication, session lifecycle,
// and user profile operations, encapsulating Argon2id hashing and JWT signing.
type Core struct {
	store                    repository.Store
	hasher                   *password.Hasher
	tokens                   *token.Manager
	refreshTokenTTL          time.Duration
	sessionMaxLifetime       time.Duration
	maxActiveSessionsPerUser int
	logger                   *slog.Logger
}

func NewCore(store repository.Store, cfg CoreConfig, logger *slog.Logger) (*Core, error) {
	if logger == nil {
		logger = slog.Default()
	}

	params := password.DefaultParams()
	if cfg.PasswordParams != nil {
		params = password.Params{
			MemoryKiB:   cfg.PasswordParams.MemoryKiB,
			Iterations:  cfg.PasswordParams.Iterations,
			Parallelism: cfg.PasswordParams.Parallelism,
			SaltLength:  cfg.PasswordParams.SaltLength,
			KeyLength:   cfg.PasswordParams.KeyLength,
		}
	}

	hasher, err := password.NewHasher(params, cfg.Argon2MaxConcurrency, cfg.Argon2QueueTimeout, logger)
	if err != nil {
		return nil, fmt.Errorf("init password hasher: %w", err)
	}
	tokenMgr, err := token.NewManagerWithClock(cfg.JWTSecret, cfg.JWTIssuer, cfg.AccessTokenTTL, cfg.Now)
	if err != nil {
		return nil, fmt.Errorf("init token manager: %w", err)
	}

	return &Core{
		store:                    store,
		hasher:                   hasher,
		tokens:                   tokenMgr,
		refreshTokenTTL:          cfg.RefreshTokenTTL,
		sessionMaxLifetime:       cfg.SessionMaxLifetime,
		maxActiveSessionsPerUser: cfg.MaxActiveSessionsPerUser,
		logger:                   logger,
	}, nil
}
