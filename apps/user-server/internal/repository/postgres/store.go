package postgres

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/domain"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/repository"
)

const (
	pgUniqueViolationCode  = "23505"
	cleanupAdvisoryLockKey = int64(0x757365725f636c6e) // "user_cln"
)

type Store struct {
	pool         *pgxpool.Pool
	queryTimeout time.Duration
}

func NewStore(pool *pgxpool.Pool, queryTimeout time.Duration) *Store {
	if queryTimeout <= 0 {
		queryTimeout = 5 * time.Second
	}
	return &Store{
		pool:         pool,
		queryTimeout: queryTimeout,
	}
}

func (s *Store) withQueryTimeout(ctx context.Context) (context.Context, context.CancelFunc) {
	if deadline, ok := ctx.Deadline(); ok && time.Until(deadline) <= s.queryTimeout {
		return context.WithCancel(ctx)
	}
	return context.WithTimeout(ctx, s.queryTimeout)
}

func (s *Store) CreateUserWithPassword(ctx context.Context, params repository.CreateUserWithPasswordParams) (repository.AuthSessionResult, error) {
	ctx, cancel := s.withQueryTimeout(ctx)
	defer cancel()

	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return repository.AuthSessionResult{}, fmt.Errorf("begin register tx: %w", err)
	}
	defer tx.Rollback(ctx)

	var now time.Time
	if err := tx.QueryRow(ctx, `SELECT NOW()`).Scan(&now); err != nil {
		return repository.AuthSessionResult{}, fmt.Errorf("select db now: %w", err)
	}
	now = now.UTC()

	userID := uuid.New()
	user, err := scanUser(tx.QueryRow(ctx, `
		INSERT INTO users (id, email, display_name, avatar_url, status, created_at, updated_at)
		VALUES ($1, $2, $3, '', 'active', $4, $4)
		RETURNING id, email, display_name, avatar_url, status, email_verified_at, created_at, updated_at
	`, userID, params.Email, params.DisplayName, now))
	if err != nil {
		if isUniqueViolation(err) {
			return repository.AuthSessionResult{}, domain.ErrEmailTaken
		}
		return repository.AuthSessionResult{}, fmt.Errorf("insert user: %w", err)
	}

	if _, err := tx.Exec(ctx, `
		INSERT INTO user_identities (id, user_id, provider, provider_subject, credential_hash, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $6)
	`, uuid.New(), user.ID, domain.ProviderPassword, user.ID.String(), params.CredentialHash, now); err != nil {
		return repository.AuthSessionResult{}, fmt.Errorf("insert password identity: %w", err)
	}

	expiresAt := now.Add(params.RefreshTokenTTL)
	sessionID := uuid.New()
	session, err := scanSession(tx.QueryRow(ctx, `
		INSERT INTO user_sessions (id, user_id, user_agent, ip_address, last_used_at, expires_at, created_at)
		VALUES ($1, $2, $3, $4, $5, $6, $5)
		RETURNING id, user_id, user_agent, ip_address, last_used_at, expires_at, revoked_at, created_at
	`, sessionID, user.ID, params.Client.UserAgent, params.Client.IPAddress, now, expiresAt))
	if err != nil {
		return repository.AuthSessionResult{}, fmt.Errorf("insert initial session: %w", err)
	}

	if _, err := tx.Exec(ctx, `
		INSERT INTO refresh_tokens (id, session_id, token_hash, expires_at, created_at)
		VALUES ($1, $2, $3, $4, $5)
	`, uuid.New(), session.ID, params.RefreshTokenHash, expiresAt, now); err != nil {
		return repository.AuthSessionResult{}, fmt.Errorf("insert initial refresh token: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return repository.AuthSessionResult{}, fmt.Errorf("commit register tx: %w", err)
	}
	return repository.AuthSessionResult{User: user, Session: session}, nil
}

func (s *Store) GetUserWithPasswordByEmail(ctx context.Context, normalizedEmail string) (repository.UserWithPassword, error) {
	return s.getUserWithPasswordWhere(ctx, "u.email = $1", normalizedEmail)
}

func (s *Store) GetUserWithPasswordByID(ctx context.Context, userID uuid.UUID) (repository.UserWithPassword, error) {
	return s.getUserWithPasswordWhere(ctx, "u.id = $1", userID)
}

func (s *Store) getUserWithPasswordWhere(ctx context.Context, whereClause string, arg any) (repository.UserWithPassword, error) {
	ctx, cancel := s.withQueryTimeout(ctx)
	defer cancel()

	var out repository.UserWithPassword
	err := s.pool.QueryRow(ctx, `
		SELECT u.id, u.email, u.display_name, u.avatar_url, u.status, u.email_verified_at, u.created_at, u.updated_at,
		       ui.credential_hash, ui.updated_at
		FROM users u
		JOIN user_identities ui ON ui.user_id = u.id AND ui.provider = $2
		WHERE `+whereClause, arg, domain.ProviderPassword).Scan(
		&out.User.ID, &out.User.Email, &out.User.DisplayName, &out.User.AvatarURL,
		&out.User.Status, &out.User.EmailVerifiedAt, &out.User.CreatedAt, &out.User.UpdatedAt,
		&out.CredentialHash, &out.IdentityUpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return repository.UserWithPassword{}, domain.ErrUserNotFound
	}
	if err != nil {
		return repository.UserWithPassword{}, fmt.Errorf("get user with password: %w", err)
	}
	return out, nil
}

func (s *Store) CreateSessionForVerifiedLogin(ctx context.Context, params repository.CreateSessionForVerifiedLoginParams) (repository.AuthSessionResult, error) {
	ctx, cancel := s.withQueryTimeout(ctx)
	defer cancel()

	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return repository.AuthSessionResult{}, fmt.Errorf("begin login session tx: %w", err)
	}
	defer tx.Rollback(ctx)

	// Canonical lock order step 1: lock users row FOR NO KEY UPDATE to serialize
	// concurrent logins and prevent active-session-cap phantom inserts or status TOCTOU.
	user, err := scanUser(tx.QueryRow(ctx, `
		SELECT id, email, display_name, avatar_url, status, email_verified_at, created_at, updated_at
		FROM users
		WHERE id = $1
		FOR NO KEY UPDATE
	`, params.UserID))
	if errors.Is(err, pgx.ErrNoRows) {
		return repository.AuthSessionResult{}, domain.ErrInvalidCredentials
	}
	if err != nil {
		return repository.AuthSessionResult{}, fmt.Errorf("lock user for login: %w", err)
	}
	if user.Status != domain.UserStatusActive {
		return repository.AuthSessionResult{}, domain.ErrUserDisabled
	}

	// Step 2: lock user_identities FOR SHARE and verify credential_hash unchanged.
	var currentHash string
	err = tx.QueryRow(ctx, `
		SELECT credential_hash
		FROM user_identities
		WHERE user_id = $1 AND provider = $2
		FOR SHARE
	`, params.UserID, domain.ProviderPassword).Scan(&currentHash)
	if errors.Is(err, pgx.ErrNoRows) {
		return repository.AuthSessionResult{}, domain.ErrInvalidCredentials
	}
	if err != nil {
		return repository.AuthSessionResult{}, fmt.Errorf("recheck password identity: %w", err)
	}
	if currentHash != params.ExpectedCredHash {
		return repository.AuthSessionResult{}, domain.ErrInvalidCredentials
	}

	var now time.Time
	if err := tx.QueryRow(ctx, `SELECT NOW()`).Scan(&now); err != nil {
		return repository.AuthSessionResult{}, fmt.Errorf("select db now: %w", err)
	}
	now = now.UTC()

	// Step 3: lock active user_sessions ordered by id ASC to enforce cap cleanly.
	rows, err := tx.Query(ctx, `
		SELECT id, last_used_at, created_at
		FROM user_sessions
		WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > $2
		ORDER BY id ASC
		FOR UPDATE
	`, params.UserID, now)
	if err != nil {
		return repository.AuthSessionResult{}, fmt.Errorf("lock active sessions: %w", err)
	}
	type sessionMeta struct {
		id         uuid.UUID
		lastUsedAt time.Time
		createdAt  time.Time
	}
	var active []sessionMeta
	for rows.Next() {
		var m sessionMeta
		if err := rows.Scan(&m.id, &m.lastUsedAt, &m.createdAt); err != nil {
			rows.Close()
			return repository.AuthSessionResult{}, fmt.Errorf("scan active session: %w", err)
		}
		active = append(active, m)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return repository.AuthSessionResult{}, fmt.Errorf("iterate active sessions: %w", err)
	}

	if params.MaxActiveSessions > 0 && len(active) >= params.MaxActiveSessions {
		sort.Slice(active, func(i, j int) bool {
			if !active[i].lastUsedAt.Equal(active[j].lastUsedAt) {
				return active[i].lastUsedAt.Before(active[j].lastUsedAt)
			}
			if !active[i].createdAt.Equal(active[j].createdAt) {
				return active[i].createdAt.Before(active[j].createdAt)
			}
			return active[i].id.String() < active[j].id.String()
		})
		evictCount := len(active) - params.MaxActiveSessions + 1
		evictIDs := make([]uuid.UUID, 0, evictCount)
		for i := 0; i < evictCount; i++ {
			evictIDs = append(evictIDs, active[i].id)
		}
		if _, err := tx.Exec(ctx, `
			UPDATE user_sessions
			SET revoked_at = $2
			WHERE id = ANY($1) AND revoked_at IS NULL
		`, evictIDs, now); err != nil {
			return repository.AuthSessionResult{}, fmt.Errorf("evict oldest sessions: %w", err)
		}
	}

	expiresAt := now.Add(params.RefreshTokenTTL)
	session, err := scanSession(tx.QueryRow(ctx, `
		INSERT INTO user_sessions (id, user_id, user_agent, ip_address, last_used_at, expires_at, created_at)
		VALUES ($1, $2, $3, $4, $5, $6, $5)
		RETURNING id, user_id, user_agent, ip_address, last_used_at, expires_at, revoked_at, created_at
	`, uuid.New(), user.ID, params.Client.UserAgent, params.Client.IPAddress, now, expiresAt))
	if err != nil {
		return repository.AuthSessionResult{}, fmt.Errorf("insert login session: %w", err)
	}

	if _, err := tx.Exec(ctx, `
		INSERT INTO refresh_tokens (id, session_id, token_hash, expires_at, created_at)
		VALUES ($1, $2, $3, $4, $5)
	`, uuid.New(), session.ID, params.RefreshTokenHash, expiresAt, now); err != nil {
		return repository.AuthSessionResult{}, fmt.Errorf("insert login refresh token: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return repository.AuthSessionResult{}, fmt.Errorf("commit login session tx: %w", err)
	}
	return repository.AuthSessionResult{User: user, Session: session}, nil
}

func (s *Store) RotateRefreshToken(ctx context.Context, params repository.RotateRefreshTokenParams) (repository.AuthSessionResult, error) {
	ctx, cancel := s.withQueryTimeout(ctx)
	defer cancel()

	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return repository.AuthSessionResult{}, fmt.Errorf("begin rotate tx: %w", err)
	}
	defer tx.Rollback(ctx)

	// Step 1: unlocked lookup of session_id by token_hash.
	var sessionID uuid.UUID
	err = tx.QueryRow(ctx, `
		SELECT session_id FROM refresh_tokens WHERE token_hash = $1
	`, params.CurrentTokenHash).Scan(&sessionID)
	if errors.Is(err, pgx.ErrNoRows) {
		return repository.AuthSessionResult{}, domain.ErrInvalidRefreshToken
	}
	if err != nil {
		return repository.AuthSessionResult{}, fmt.Errorf("lookup refresh token session: %w", err)
	}

	// Step 2: lock user_sessions FIRST (canonical lock order: user_sessions -> refresh_tokens).
	session, err := scanSession(tx.QueryRow(ctx, `
		SELECT id, user_id, user_agent, ip_address, last_used_at, expires_at, revoked_at, created_at
		FROM user_sessions
		WHERE id = $1
		FOR UPDATE
	`, sessionID))
	if errors.Is(err, pgx.ErrNoRows) {
		return repository.AuthSessionResult{}, domain.ErrInvalidRefreshToken
	}
	if err != nil {
		return repository.AuthSessionResult{}, fmt.Errorf("lock session for refresh: %w", err)
	}

	// Step 3: lock refresh_tokens SECOND.
	var tokenID uuid.UUID
	var rotatedAt *time.Time
	var tokenExpiresAt time.Time
	err = tx.QueryRow(ctx, `
		SELECT id, rotated_at, expires_at
		FROM refresh_tokens
		WHERE token_hash = $1
		FOR UPDATE
	`, params.CurrentTokenHash).Scan(&tokenID, &rotatedAt, &tokenExpiresAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return repository.AuthSessionResult{}, domain.ErrInvalidRefreshToken
	}
	if err != nil {
		return repository.AuthSessionResult{}, fmt.Errorf("lock refresh token: %w", err)
	}

	var now time.Time
	if err := tx.QueryRow(ctx, `SELECT NOW()`).Scan(&now); err != nil {
		return repository.AuthSessionResult{}, fmt.Errorf("select db now: %w", err)
	}
	now = now.UTC()

	// Decision priority:
	// 1) Already revoked session -> ErrInvalidRefreshToken.
	if session.RevokedAt != nil {
		return repository.AuthSessionResult{}, domain.ErrInvalidRefreshToken
	}
	// 2) Already rotated token -> replay detected! Revoke session, COMMIT, then return TokenReusedError.
	if rotatedAt != nil {
		if _, err := tx.Exec(ctx, `
			UPDATE user_sessions SET revoked_at = $2 WHERE id = $1 AND revoked_at IS NULL
		`, session.ID, now); err != nil {
			return repository.AuthSessionResult{}, fmt.Errorf("revoke replayed session: %w", err)
		}
		if err := tx.Commit(ctx); err != nil {
			return repository.AuthSessionResult{}, fmt.Errorf("commit replay revocation: %w", err)
		}
		return repository.AuthSessionResult{}, &domain.TokenReusedError{
			Info: domain.TokenReuseInfo{
				SessionID:         session.ID,
				UserID:            session.UserID,
				RotatedAt:         *rotatedAt,
				PreviousIPAddress: session.IPAddress,
				PreviousUserAgent: session.UserAgent,
			},
		}
	}
	// 3) Expired session or token.
	if !session.ExpiresAt.After(now) || !tokenExpiresAt.After(now) {
		return repository.AuthSessionResult{}, domain.ErrInvalidRefreshToken
	}

	// 4) Snapshot check user status (no lock on users -> no cycle with users -> user_sessions).
	user, err := scanUser(tx.QueryRow(ctx, `
		SELECT id, email, display_name, avatar_url, status, email_verified_at, created_at, updated_at
		FROM users
		WHERE id = $1
	`, session.UserID))
	if errors.Is(err, pgx.ErrNoRows) {
		return repository.AuthSessionResult{}, domain.ErrInvalidRefreshToken
	}
	if err != nil {
		return repository.AuthSessionResult{}, fmt.Errorf("query user for refresh: %w", err)
	}
	if user.Status != domain.UserStatusActive {
		return repository.AuthSessionResult{}, domain.ErrUserDisabled
	}

	// 5) Compute sliding expiry capped by absolute session lifetime using DB clock.
	newExpiresAt := now.Add(params.RefreshTokenTTL)
	maxExpiresAt := session.CreatedAt.UTC().Add(params.SessionMaxLifetime)
	if maxExpiresAt.Before(newExpiresAt) {
		newExpiresAt = maxExpiresAt
	}
	if !newExpiresAt.After(now) {
		return repository.AuthSessionResult{}, domain.ErrInvalidRefreshToken
	}

	if _, err := tx.Exec(ctx, `
		UPDATE refresh_tokens SET rotated_at = $2 WHERE id = $1 AND rotated_at IS NULL
	`, tokenID, now); err != nil {
		return repository.AuthSessionResult{}, fmt.Errorf("mark refresh token rotated: %w", err)
	}

	if _, err := tx.Exec(ctx, `
		INSERT INTO refresh_tokens (id, session_id, token_hash, expires_at, created_at)
		VALUES ($1, $2, $3, $4, $5)
	`, uuid.New(), session.ID, params.NewTokenHash, newExpiresAt, now); err != nil {
		return repository.AuthSessionResult{}, fmt.Errorf("insert rotated refresh token: %w", err)
	}

	session, err = scanSession(tx.QueryRow(ctx, `
		UPDATE user_sessions
		SET last_used_at = $2, expires_at = $3, ip_address = $4, user_agent = $5
		WHERE id = $1
		RETURNING id, user_id, user_agent, ip_address, last_used_at, expires_at, revoked_at, created_at
	`, session.ID, now, newExpiresAt, params.Client.IPAddress, params.Client.UserAgent))
	if err != nil {
		return repository.AuthSessionResult{}, fmt.Errorf("update refreshed session: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return repository.AuthSessionResult{}, fmt.Errorf("commit rotate tx: %w", err)
	}
	return repository.AuthSessionResult{User: user, Session: session}, nil
}

func (s *Store) GetActiveSessionWithUser(ctx context.Context, sessionID, userID uuid.UUID) (domain.SessionWithUser, error) {
	ctx, cancel := s.withQueryTimeout(ctx)
	defer cancel()

	var out domain.SessionWithUser
	err := s.pool.QueryRow(ctx, `
		SELECT s.id, s.user_id, s.user_agent, s.ip_address, s.last_used_at, s.expires_at, s.revoked_at, s.created_at,
		       u.id, u.email, u.display_name, u.avatar_url, u.status, u.email_verified_at, u.created_at, u.updated_at
		FROM user_sessions s
		JOIN users u ON u.id = s.user_id
		WHERE s.id = $1 AND s.user_id = $2 AND s.revoked_at IS NULL AND s.expires_at > NOW()
	`, sessionID, userID).Scan(
		&out.Session.ID, &out.Session.UserID, &out.Session.UserAgent, &out.Session.IPAddress,
		&out.Session.LastUsedAt, &out.Session.ExpiresAt, &out.Session.RevokedAt, &out.Session.CreatedAt,
		&out.User.ID, &out.User.Email, &out.User.DisplayName, &out.User.AvatarURL,
		&out.User.Status, &out.User.EmailVerifiedAt, &out.User.CreatedAt, &out.User.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.SessionWithUser{}, domain.ErrUnauthenticated
	}
	if err != nil {
		return domain.SessionWithUser{}, fmt.Errorf("get active session with user: %w", err)
	}
	if out.User.Status != domain.UserStatusActive {
		return domain.SessionWithUser{}, domain.ErrUserDisabled
	}
	return out, nil
}

func (s *Store) RevokeSession(ctx context.Context, sessionID, userID uuid.UUID) error {
	ctx, cancel := s.withQueryTimeout(ctx)
	defer cancel()

	var exists bool
	err := s.pool.QueryRow(ctx, `
		WITH target AS (
			SELECT id FROM user_sessions WHERE id = $1 AND user_id = $2 FOR UPDATE
		),
		upd AS (
			UPDATE user_sessions
			SET revoked_at = COALESCE(revoked_at, NOW())
			WHERE id IN (SELECT id FROM target)
		)
		SELECT EXISTS(SELECT 1 FROM target)
	`, sessionID, userID).Scan(&exists)
	if err != nil {
		return fmt.Errorf("revoke session: %w", err)
	}
	if !exists {
		return domain.ErrSessionNotFound
	}
	return nil
}

func (s *Store) RevokeAllUserSessions(ctx context.Context, userID uuid.UUID) error {
	ctx, cancel := s.withQueryTimeout(ctx)
	defer cancel()

	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return fmt.Errorf("begin revoke all sessions tx: %w", err)
	}
	defer tx.Rollback(ctx)

	if _, err := tx.Exec(ctx, `
		WITH locked AS (
			SELECT id FROM user_sessions
			WHERE user_id = $1 AND revoked_at IS NULL
			ORDER BY id ASC
			FOR UPDATE
		)
		UPDATE user_sessions
		SET revoked_at = NOW()
		WHERE id IN (SELECT id FROM locked)
	`, userID); err != nil {
		return fmt.Errorf("revoke all user sessions: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit revoke all sessions tx: %w", err)
	}
	return nil
}

func (s *Store) ChangePasswordAndRevokeOthers(ctx context.Context, params repository.ChangePasswordParams) error {
	ctx, cancel := s.withQueryTimeout(ctx)
	defer cancel()

	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return fmt.Errorf("begin change password tx: %w", err)
	}
	defer tx.Rollback(ctx)

	// Step 1: lock users FOR SHARE and assert active.
	var status domain.UserStatus
	err = tx.QueryRow(ctx, `SELECT status FROM users WHERE id = $1 FOR SHARE`, params.UserID).Scan(&status)
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.ErrUnauthenticated
	}
	if err != nil {
		return fmt.Errorf("lock user for change password: %w", err)
	}
	if status != domain.UserStatusActive {
		return domain.ErrUserDisabled
	}

	// Step 2: lock user_identities FOR UPDATE and CAS credential_hash.
	var identID uuid.UUID
	var currentHash string
	err = tx.QueryRow(ctx, `
		SELECT id, credential_hash
		FROM user_identities
		WHERE user_id = $1 AND provider = $2
		FOR UPDATE
	`, params.UserID, domain.ProviderPassword).Scan(&identID, &currentHash)
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.ErrInvalidCredentials
	}
	if err != nil {
		return fmt.Errorf("lock password identity: %w", err)
	}
	if currentHash != params.ExpectedOldHash {
		return domain.ErrInvalidCredentials
	}

	// Step 3: lock all active user_sessions ordered by id ASC and verify current_session_id is still active.
	rows, err := tx.Query(ctx, `
		SELECT id
		FROM user_sessions
		WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > NOW()
		ORDER BY id ASC
		FOR UPDATE
	`, params.UserID)
	if err != nil {
		return fmt.Errorf("lock active sessions for change password: %w", err)
	}
	currentAlive := false
	var otherIDs []uuid.UUID
	for rows.Next() {
		var sid uuid.UUID
		if err := rows.Scan(&sid); err != nil {
			rows.Close()
			return fmt.Errorf("scan session id: %w", err)
		}
		if sid == params.CurrentSessionID {
			currentAlive = true
		} else {
			otherIDs = append(otherIDs, sid)
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return fmt.Errorf("iterate session ids: %w", err)
	}
	if !currentAlive {
		return domain.ErrUnauthenticated
	}

	if _, err := tx.Exec(ctx, `
		UPDATE user_identities
		SET credential_hash = $2, updated_at = NOW()
		WHERE id = $1
	`, identID, params.NewCredHash); err != nil {
		return fmt.Errorf("update password identity: %w", err)
	}

	if len(otherIDs) > 0 {
		if _, err := tx.Exec(ctx, `
			UPDATE user_sessions
			SET revoked_at = NOW()
			WHERE id = ANY($1) AND revoked_at IS NULL
		`, otherIDs); err != nil {
			return fmt.Errorf("revoke other sessions: %w", err)
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit change password tx: %w", err)
	}
	return nil
}

func (s *Store) ListActiveSessions(ctx context.Context, userID uuid.UUID) ([]domain.Session, error) {
	ctx, cancel := s.withQueryTimeout(ctx)
	defer cancel()

	rows, err := s.pool.Query(ctx, `
		SELECT id, user_id, user_agent, ip_address, last_used_at, expires_at, revoked_at, created_at
		FROM user_sessions
		WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > NOW()
		ORDER BY last_used_at DESC, created_at DESC, id ASC
	`, userID)
	if err != nil {
		return nil, fmt.Errorf("list active sessions: %w", err)
	}
	defer rows.Close()

	sessions := make([]domain.Session, 0)
	for rows.Next() {
		session, err := scanSession(rows)
		if err != nil {
			return nil, fmt.Errorf("scan active session: %w", err)
		}
		sessions = append(sessions, session)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate active sessions: %w", err)
	}
	return sessions, nil
}

func (s *Store) UpdateUserProfile(ctx context.Context, params repository.UpdateUserProfileParams) (domain.User, error) {
	ctx, cancel := s.withQueryTimeout(ctx)
	defer cancel()

	user, err := scanUser(s.pool.QueryRow(ctx, `
		UPDATE users
		SET display_name = COALESCE($2, display_name),
		    avatar_url = COALESCE($3, avatar_url),
		    updated_at = NOW()
		WHERE id = $1
		RETURNING id, email, display_name, avatar_url, status, email_verified_at, created_at, updated_at
	`, params.UserID, params.DisplayName, params.AvatarURL))
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.User{}, domain.ErrUserNotFound
	}
	if err != nil {
		return domain.User{}, fmt.Errorf("update user profile: %w", err)
	}
	return user, nil
}

func (s *Store) GetUserByID(ctx context.Context, userID uuid.UUID) (domain.User, error) {
	ctx, cancel := s.withQueryTimeout(ctx)
	defer cancel()

	user, err := scanUser(s.pool.QueryRow(ctx, `
		SELECT id, email, display_name, avatar_url, status, email_verified_at, created_at, updated_at
		FROM users
		WHERE id = $1
	`, userID))
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.User{}, domain.ErrUserNotFound
	}
	if err != nil {
		return domain.User{}, fmt.Errorf("get user by id: %w", err)
	}
	return user, nil
}

func (s *Store) BatchGetUsersByIDs(ctx context.Context, userIDs []uuid.UUID) ([]domain.User, error) {
	if len(userIDs) == 0 {
		return []domain.User{}, nil
	}
	ctx, cancel := s.withQueryTimeout(ctx)
	defer cancel()

	rows, err := s.pool.Query(ctx, `
		SELECT id, email, display_name, avatar_url, status, email_verified_at, created_at, updated_at
		FROM users
		WHERE id = ANY($1)
	`, userIDs)
	if err != nil {
		return nil, fmt.Errorf("batch get users: %w", err)
	}
	defer rows.Close()

	byID := make(map[uuid.UUID]domain.User, len(userIDs))
	for rows.Next() {
		u, err := scanUser(rows)
		if err != nil {
			return nil, fmt.Errorf("scan batch user: %w", err)
		}
		byID[u.ID] = u
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate batch users: %w", err)
	}

	out := make([]domain.User, 0, len(byID))
	seen := make(map[uuid.UUID]struct{}, len(userIDs))
	for _, id := range userIDs {
		if _, dup := seen[id]; dup {
			continue
		}
		seen[id] = struct{}{}
		if u, ok := byID[id]; ok {
			out = append(out, u)
		}
	}
	return out, nil
}

// CleanupExpired acquires a single dedicated connection, guards multi-replica
// execution with pg_try_advisory_lock, deletes expired refresh_tokens then
// user_sessions in bounded short transactions using FOR UPDATE SKIP LOCKED, and
// guarantees unlocking (or closing the underlying conn before conn.Release() so
// the pool destroys the conn and reclaims the slot).
func (s *Store) CleanupExpired(ctx context.Context, retention time.Duration, batchSize int, maxBatches int) (repository.CleanupStats, error) {
	if batchSize <= 0 {
		batchSize = 1000
	}
	if maxBatches <= 0 {
		maxBatches = 50
	}

	conn, err := s.pool.Acquire(ctx)
	if err != nil {
		return repository.CleanupStats{}, fmt.Errorf("acquire cleanup connection: %w", err)
	}
	// Always release back to pgxpool so pool semaphore slots are never leaked;
	// if conn.Conn().Close() ran below, pgxpool destroys the closed connection.
	defer conn.Release()

	var acquired bool
	if err := conn.QueryRow(ctx, `SELECT pg_try_advisory_lock($1)`, cleanupAdvisoryLockKey).Scan(&acquired); err != nil {
		return repository.CleanupStats{}, fmt.Errorf("try advisory lock: %w", err)
	}
	if !acquired {
		return repository.CleanupStats{AcquiredLock: false}, nil
	}

	defer func() {
		unlockCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
		defer cancel()
		var unlocked bool
		if err := conn.QueryRow(unlockCtx, `SELECT pg_advisory_unlock($1)`, cleanupAdvisoryLockKey).Scan(&unlocked); err != nil || !unlocked {
			// Close underlying physical conn before outer defer conn.Release() destroys it.
			_ = conn.Conn().Close(unlockCtx)
		}
	}()

	stats := repository.CleanupStats{AcquiredLock: true}
	retentionSeconds := int64(retention / time.Second)
	if retentionSeconds < 0 {
		retentionSeconds = 0
	}

	deletedTokens, tokenBatches, hitTokensLimit, err := cleanupTableBatches(ctx, conn, `
		WITH batch AS (
			SELECT id FROM refresh_tokens
			WHERE expires_at < NOW() - make_interval(secs => $1)
			ORDER BY id ASC
			LIMIT $2
			FOR UPDATE SKIP LOCKED
		)
		DELETE FROM refresh_tokens WHERE id IN (SELECT id FROM batch)
	`, retentionSeconds, batchSize, maxBatches)
	stats.DeletedRefreshTokens = deletedTokens
	stats.BatchesExecuted += tokenBatches
	stats.HitBatchLimitPerTable = stats.HitBatchLimitPerTable || hitTokensLimit
	if err != nil {
		return stats, fmt.Errorf("cleanup refresh_tokens batch: %w", err)
	}

	deletedSessions, sessionBatches, hitSessionsLimit, err := cleanupTableBatches(ctx, conn, `
		WITH batch AS (
			SELECT id FROM user_sessions
			WHERE expires_at < NOW() - make_interval(secs => $1)
			ORDER BY id ASC
			LIMIT $2
			FOR UPDATE SKIP LOCKED
		)
		DELETE FROM user_sessions WHERE id IN (SELECT id FROM batch)
	`, retentionSeconds, batchSize, maxBatches)
	stats.DeletedUserSessions = deletedSessions
	stats.BatchesExecuted += sessionBatches
	stats.HitBatchLimitPerTable = stats.HitBatchLimitPerTable || hitSessionsLimit
	if err != nil {
		return stats, fmt.Errorf("cleanup user_sessions batch: %w", err)
	}

	return stats, nil
}

func cleanupTableBatches(ctx context.Context, conn *pgxpool.Conn, query string, retentionSeconds int64, batchSize, maxBatches int) (totalDeleted int64, batches int, hitLimit bool, err error) {
	for i := 0; i < maxBatches; i++ {
		if err := ctx.Err(); err != nil {
			return totalDeleted, batches, hitLimit, err
		}
		deleted, err := deleteExpiredBatch(ctx, conn, query, retentionSeconds, batchSize)
		if err != nil {
			return totalDeleted, batches, hitLimit, err
		}
		if deleted == 0 {
			break
		}
		totalDeleted += deleted
		batches++
		if int(deleted) < batchSize {
			break
		}
		if i == maxBatches-1 {
			hitLimit = true
		}
	}
	return totalDeleted, batches, hitLimit, nil
}

func deleteExpiredBatch(ctx context.Context, conn *pgxpool.Conn, query string, retentionSeconds int64, batchSize int) (int64, error) {
	tx, err := conn.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return 0, err
	}
	defer tx.Rollback(ctx)

	tag, err := tx.Exec(ctx, query, retentionSeconds, batchSize)
	if err != nil {
		return 0, err
	}
	if err := tx.Commit(ctx); err != nil {
		return 0, err
	}
	return tag.RowsAffected(), nil
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == pgUniqueViolationCode
}

type rowScanner interface {
	Scan(dest ...any) error
}

func scanUser(row rowScanner) (domain.User, error) {
	var u domain.User
	err := row.Scan(
		&u.ID, &u.Email, &u.DisplayName, &u.AvatarURL,
		&u.Status, &u.EmailVerifiedAt, &u.CreatedAt, &u.UpdatedAt,
	)
	return u, err
}

func scanSession(row rowScanner) (domain.Session, error) {
	var s domain.Session
	err := row.Scan(
		&s.ID, &s.UserID, &s.UserAgent, &s.IPAddress,
		&s.LastUsedAt, &s.ExpiresAt, &s.RevokedAt, &s.CreatedAt,
	)
	return s, err
}
