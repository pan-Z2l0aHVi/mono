package memory

import (
	"context"
	"encoding/hex"
	"sort"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/domain"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/repository"
)

type refreshTokenRecord struct {
	id        uuid.UUID
	sessionID uuid.UUID
	tokenHash []byte
	rotatedAt *time.Time
	expiresAt time.Time
	createdAt time.Time
}

type Store struct {
	mu           sync.Mutex
	users        map[uuid.UUID]domain.User
	emailIndex   map[string]uuid.UUID
	identities   map[uuid.UUID]domain.UserIdentity // keyed by userID for provider='password'
	sessions     map[uuid.UUID]domain.Session
	tokensByHash map[string]refreshTokenRecord
	now          func() time.Time
}

func NewStore() *Store {
	return &Store{
		users:        make(map[uuid.UUID]domain.User),
		emailIndex:   make(map[string]uuid.UUID),
		identities:   make(map[uuid.UUID]domain.UserIdentity),
		sessions:     make(map[uuid.UUID]domain.Session),
		tokensByHash: make(map[string]refreshTokenRecord),
		now:          func() time.Time { return time.Now().UTC() },
	}
}

// SetNow overrides the clock for deterministic unit tests.
func (s *Store) SetNow(fn func() time.Time) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.now = fn
}

// SetUserStatus is a test helper for exercising disabled-account paths.
func (s *Store) SetUserStatus(userID uuid.UUID, status domain.UserStatus) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	u, ok := s.users[userID]
	if !ok {
		return domain.ErrUserNotFound
	}
	u.Status = status
	u.UpdatedAt = s.now()
	s.users[userID] = u
	return nil
}

func (s *Store) CreateUserWithPassword(_ context.Context, params repository.CreateUserWithPasswordParams) (repository.AuthSessionResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if _, exists := s.emailIndex[params.Email]; exists {
		return repository.AuthSessionResult{}, domain.ErrEmailTaken
	}

	now := s.now()
	userID := uuid.New()
	user := domain.User{
		ID:          userID,
		Email:       params.Email,
		DisplayName: params.DisplayName,
		AvatarURL:   "",
		Status:      domain.UserStatusActive,
		CreatedAt:   now,
		UpdatedAt:   now,
	}
	identity := domain.UserIdentity{
		ID:              uuid.New(),
		UserID:          userID,
		Provider:        domain.ProviderPassword,
		ProviderSubject: userID.String(),
		CredentialHash:  params.CredentialHash,
		CreatedAt:       now,
		UpdatedAt:       now,
	}
	session := domain.Session{
		ID:         uuid.New(),
		UserID:     userID,
		UserAgent:  params.Client.UserAgent,
		IPAddress:  params.Client.IPAddress,
		LastUsedAt: now,
		ExpiresAt:  now.Add(params.RefreshTokenTTL),
		CreatedAt:  now,
	}
	tok := refreshTokenRecord{
		id:        uuid.New(),
		sessionID: session.ID,
		tokenHash: append([]byte(nil), params.RefreshTokenHash...),
		expiresAt: session.ExpiresAt,
		createdAt: now,
	}

	s.users[userID] = user
	s.emailIndex[params.Email] = userID
	s.identities[userID] = identity
	s.sessions[session.ID] = session
	s.tokensByHash[hex.EncodeToString(params.RefreshTokenHash)] = tok

	return repository.AuthSessionResult{User: user, Session: session}, nil
}

func (s *Store) GetUserWithPasswordByEmail(_ context.Context, normalizedEmail string) (repository.UserWithPassword, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	userID, ok := s.emailIndex[normalizedEmail]
	if !ok {
		return repository.UserWithPassword{}, domain.ErrUserNotFound
	}
	return s.getUserWithPasswordLocked(userID)
}

func (s *Store) GetUserWithPasswordByID(_ context.Context, userID uuid.UUID) (repository.UserWithPassword, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	return s.getUserWithPasswordLocked(userID)
}

func (s *Store) getUserWithPasswordLocked(userID uuid.UUID) (repository.UserWithPassword, error) {
	user, ok := s.users[userID]
	if !ok {
		return repository.UserWithPassword{}, domain.ErrUserNotFound
	}
	ident, ok := s.identities[userID]
	if !ok {
		return repository.UserWithPassword{}, domain.ErrUserNotFound
	}
	return repository.UserWithPassword{
		User:              user,
		CredentialHash:    ident.CredentialHash,
		IdentityUpdatedAt: ident.UpdatedAt,
	}, nil
}

func (s *Store) CreateSessionForVerifiedLogin(_ context.Context, params repository.CreateSessionForVerifiedLoginParams) (repository.AuthSessionResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	user, ok := s.users[params.UserID]
	if !ok {
		return repository.AuthSessionResult{}, domain.ErrInvalidCredentials
	}
	if user.Status != domain.UserStatusActive {
		return repository.AuthSessionResult{}, domain.ErrUserDisabled
	}
	ident, ok := s.identities[params.UserID]
	if !ok || ident.CredentialHash != params.ExpectedCredHash {
		return repository.AuthSessionResult{}, domain.ErrInvalidCredentials
	}

	now := s.now()
	active := make([]domain.Session, 0)
	for _, session := range s.sessions {
		if session.UserID == params.UserID && session.RevokedAt == nil && session.ExpiresAt.After(now) {
			active = append(active, session)
		}
	}
	if params.MaxActiveSessions > 0 && len(active) >= params.MaxActiveSessions {
		sort.Slice(active, func(i, j int) bool {
			if !active[i].LastUsedAt.Equal(active[j].LastUsedAt) {
				return active[i].LastUsedAt.Before(active[j].LastUsedAt)
			}
			if !active[i].CreatedAt.Equal(active[j].CreatedAt) {
				return active[i].CreatedAt.Before(active[j].CreatedAt)
			}
			return active[i].ID.String() < active[j].ID.String()
		})
		toEvict := len(active) - params.MaxActiveSessions + 1
		for i := 0; i < toEvict; i++ {
			evicted := active[i]
			revoked := now
			evicted.RevokedAt = &revoked
			s.sessions[evicted.ID] = evicted
		}
	}

	session := domain.Session{
		ID:         uuid.New(),
		UserID:     user.ID,
		UserAgent:  params.Client.UserAgent,
		IPAddress:  params.Client.IPAddress,
		LastUsedAt: now,
		ExpiresAt:  now.Add(params.RefreshTokenTTL),
		CreatedAt:  now,
	}
	tok := refreshTokenRecord{
		id:        uuid.New(),
		sessionID: session.ID,
		tokenHash: append([]byte(nil), params.RefreshTokenHash...),
		expiresAt: session.ExpiresAt,
		createdAt: now,
	}

	s.sessions[session.ID] = session
	s.tokensByHash[hex.EncodeToString(params.RefreshTokenHash)] = tok
	return repository.AuthSessionResult{User: user, Session: session}, nil
}

func (s *Store) RotateRefreshToken(_ context.Context, params repository.RotateRefreshTokenParams) (repository.AuthSessionResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	key := hex.EncodeToString(params.CurrentTokenHash)
	tok, ok := s.tokensByHash[key]
	if !ok {
		return repository.AuthSessionResult{}, domain.ErrInvalidRefreshToken
	}
	session, ok := s.sessions[tok.sessionID]
	if !ok {
		return repository.AuthSessionResult{}, domain.ErrInvalidRefreshToken
	}

	now := s.now()
	if session.RevokedAt != nil {
		return repository.AuthSessionResult{}, domain.ErrInvalidRefreshToken
	}
	if tok.rotatedAt != nil {
		revoked := now
		session.RevokedAt = &revoked
		s.sessions[session.ID] = session
		return repository.AuthSessionResult{}, &domain.TokenReusedError{
			Info: domain.TokenReuseInfo{
				SessionID:         session.ID,
				UserID:            session.UserID,
				RotatedAt:         *tok.rotatedAt,
				PreviousIPAddress: session.IPAddress,
				PreviousUserAgent: session.UserAgent,
			},
		}
	}
	if !session.ExpiresAt.After(now) || !tok.expiresAt.After(now) {
		return repository.AuthSessionResult{}, domain.ErrInvalidRefreshToken
	}
	user, ok := s.users[session.UserID]
	if !ok {
		return repository.AuthSessionResult{}, domain.ErrInvalidRefreshToken
	}
	if user.Status != domain.UserStatusActive {
		return repository.AuthSessionResult{}, domain.ErrUserDisabled
	}

	newExpires := now.Add(params.RefreshTokenTTL)
	maxExpires := session.CreatedAt.Add(params.SessionMaxLifetime)
	if maxExpires.Before(newExpires) {
		newExpires = maxExpires
	}
	if !newExpires.After(now) {
		return repository.AuthSessionResult{}, domain.ErrInvalidRefreshToken
	}

	rotated := now
	tok.rotatedAt = &rotated
	s.tokensByHash[key] = tok

	newTok := refreshTokenRecord{
		id:        uuid.New(),
		sessionID: session.ID,
		tokenHash: append([]byte(nil), params.NewTokenHash...),
		expiresAt: newExpires,
		createdAt: now,
	}
	s.tokensByHash[hex.EncodeToString(params.NewTokenHash)] = newTok

	session.LastUsedAt = now
	session.ExpiresAt = newExpires
	session.IPAddress = params.Client.IPAddress
	session.UserAgent = params.Client.UserAgent
	s.sessions[session.ID] = session

	return repository.AuthSessionResult{User: user, Session: session}, nil
}

func (s *Store) GetActiveSessionWithUser(_ context.Context, sessionID, userID uuid.UUID) (domain.SessionWithUser, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	now := s.now()
	session, ok := s.sessions[sessionID]
	if !ok || session.UserID != userID || session.RevokedAt != nil || !session.ExpiresAt.After(now) {
		return domain.SessionWithUser{}, domain.ErrUnauthenticated
	}
	user, ok := s.users[userID]
	if !ok {
		return domain.SessionWithUser{}, domain.ErrUnauthenticated
	}
	if user.Status != domain.UserStatusActive {
		return domain.SessionWithUser{}, domain.ErrUserDisabled
	}
	return domain.SessionWithUser{Session: session, User: user}, nil
}

func (s *Store) RevokeSession(_ context.Context, sessionID, userID uuid.UUID) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	session, ok := s.sessions[sessionID]
	if !ok || session.UserID != userID {
		return domain.ErrSessionNotFound
	}
	if session.RevokedAt != nil {
		return nil
	}
	now := s.now()
	session.RevokedAt = &now
	s.sessions[sessionID] = session
	return nil
}

func (s *Store) RevokeAllUserSessions(_ context.Context, userID uuid.UUID) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	now := s.now()
	for id, session := range s.sessions {
		if session.UserID == userID && session.RevokedAt == nil {
			revoked := now
			session.RevokedAt = &revoked
			s.sessions[id] = session
		}
	}
	return nil
}

func (s *Store) ChangePasswordAndRevokeOthers(_ context.Context, params repository.ChangePasswordParams) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	user, ok := s.users[params.UserID]
	if !ok {
		return domain.ErrUnauthenticated
	}
	if user.Status != domain.UserStatusActive {
		return domain.ErrUserDisabled
	}
	ident, ok := s.identities[params.UserID]
	if !ok || ident.CredentialHash != params.ExpectedOldHash {
		return domain.ErrInvalidCredentials
	}

	now := s.now()
	currentSess, ok := s.sessions[params.CurrentSessionID]
	if !ok || currentSess.UserID != params.UserID || currentSess.RevokedAt != nil || !currentSess.ExpiresAt.After(now) {
		return domain.ErrUnauthenticated
	}

	ident.CredentialHash = params.NewCredHash
	ident.UpdatedAt = now
	s.identities[params.UserID] = ident

	for id, session := range s.sessions {
		if session.UserID == params.UserID && id != params.CurrentSessionID && session.RevokedAt == nil {
			revoked := now
			session.RevokedAt = &revoked
			s.sessions[id] = session
		}
	}
	return nil
}

func (s *Store) ListActiveSessions(_ context.Context, userID uuid.UUID) ([]domain.Session, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	now := s.now()
	out := make([]domain.Session, 0)
	for _, session := range s.sessions {
		if session.UserID == userID && session.RevokedAt == nil && session.ExpiresAt.After(now) {
			out = append(out, session)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if !out[i].LastUsedAt.Equal(out[j].LastUsedAt) {
			return out[i].LastUsedAt.After(out[j].LastUsedAt)
		}
		if !out[i].CreatedAt.Equal(out[j].CreatedAt) {
			return out[i].CreatedAt.After(out[j].CreatedAt)
		}
		return out[i].ID.String() < out[j].ID.String()
	})
	return out, nil
}

func (s *Store) UpdateUserProfile(_ context.Context, params repository.UpdateUserProfileParams) (domain.User, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	user, ok := s.users[params.UserID]
	if !ok {
		return domain.User{}, domain.ErrUserNotFound
	}
	if params.DisplayName != nil {
		user.DisplayName = *params.DisplayName
	}
	if params.AvatarURL != nil {
		user.AvatarURL = *params.AvatarURL
	}
	user.UpdatedAt = s.now()
	s.users[params.UserID] = user
	return user, nil
}

func (s *Store) GetUserByID(_ context.Context, userID uuid.UUID) (domain.User, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	user, ok := s.users[userID]
	if !ok {
		return domain.User{}, domain.ErrUserNotFound
	}
	return user, nil
}

func (s *Store) BatchGetUsersByIDs(_ context.Context, userIDs []uuid.UUID) ([]domain.User, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	out := make([]domain.User, 0, len(userIDs))
	seen := make(map[uuid.UUID]struct{}, len(userIDs))
	for _, id := range userIDs {
		if _, dup := seen[id]; dup {
			continue
		}
		seen[id] = struct{}{}
		if user, ok := s.users[id]; ok {
			out = append(out, user)
		}
	}
	return out, nil
}

func (s *Store) CleanupExpired(_ context.Context, retention time.Duration, batchSize int, maxBatches int) (repository.CleanupStats, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if batchSize <= 0 {
		batchSize = 1000
	}
	if maxBatches <= 0 {
		maxBatches = 50
	}

	cutoff := s.now().Add(-retention)
	stats := repository.CleanupStats{AcquiredLock: true}
	limit := batchSize * maxBatches

	for key, tok := range s.tokensByHash {
		if int(stats.DeletedRefreshTokens) >= limit {
			stats.HitBatchLimitPerTable = true
			break
		}
		if tok.expiresAt.Before(cutoff) {
			delete(s.tokensByHash, key)
			stats.DeletedRefreshTokens++
		}
	}
	for id, session := range s.sessions {
		if int(stats.DeletedUserSessions) >= limit {
			stats.HitBatchLimitPerTable = true
			break
		}
		if session.ExpiresAt.Before(cutoff) {
			delete(s.sessions, id)
			stats.DeletedUserSessions++
		}
	}
	if stats.DeletedRefreshTokens > 0 {
		stats.BatchesExecuted += int((stats.DeletedRefreshTokens + int64(batchSize) - 1) / int64(batchSize))
	}
	if stats.DeletedUserSessions > 0 {
		stats.BatchesExecuted += int((stats.DeletedUserSessions + int64(batchSize) - 1) / int64(batchSize))
	}
	return stats, nil
}
