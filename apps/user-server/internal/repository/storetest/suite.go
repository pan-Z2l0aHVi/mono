package storetest

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/domain"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/repository"
)

type Factory func(t *testing.T) (store repository.Store, setUserStatus func(userID uuid.UUID, status domain.UserStatus) error)

func hashOf(label string) []byte {
	sum := sha256.Sum256([]byte(label + "-" + uuid.NewString()))
	return sum[:]
}

func RunSuite(t *testing.T, factory Factory) {
	t.Run("RegisterAndDuplicateEmail", func(t *testing.T) {
		store, _ := factory(t)
		ctx := context.Background()
		email := fmt.Sprintf("alice-%s@example.com", uuid.NewString())

		res, err := store.CreateUserWithPassword(ctx, repository.CreateUserWithPasswordParams{
			Email:            email,
			DisplayName:      "Alice",
			CredentialHash:   "hash-1",
			Client:           domain.ClientMeta{UserAgent: "ua-1", IPAddress: "127.0.0.1"},
			RefreshTokenHash: hashOf("tok-1"),
			RefreshTokenTTL:  time.Hour,
		})
		if err != nil {
			t.Fatalf("CreateUserWithPassword failed: %v", err)
		}
		if res.User.Email != email || res.User.Status != domain.UserStatusActive {
			t.Fatalf("unexpected user: %+v", res.User)
		}

		_, err = store.CreateUserWithPassword(ctx, repository.CreateUserWithPasswordParams{
			Email:            email,
			DisplayName:      "Alice 2",
			CredentialHash:   "hash-2",
			RefreshTokenHash: hashOf("tok-2"),
			RefreshTokenTTL:  time.Hour,
		})
		if !errors.Is(err, domain.ErrEmailTaken) {
			t.Fatalf("expected ErrEmailTaken, got %v", err)
		}
	})

	t.Run("LoginSessionCapAndConcurrentLogins", func(t *testing.T) {
		store, _ := factory(t)
		ctx := context.Background()
		email := fmt.Sprintf("bob-%s@example.com", uuid.NewString())
		res, err := store.CreateUserWithPassword(ctx, repository.CreateUserWithPasswordParams{
			Email:            email,
			DisplayName:      "Bob",
			CredentialHash:   "hash-bob",
			RefreshTokenHash: hashOf("init"),
			RefreshTokenTTL:  time.Hour,
		})
		if err != nil {
			t.Fatalf("register failed: %v", err)
		}

		const capLimit = 3
		const workers = 6
		var wg sync.WaitGroup
		errCh := make(chan error, workers)
		for i := 0; i < workers; i++ {
			wg.Add(1)
			go func(idx int) {
				defer wg.Done()
				_, err := store.CreateSessionForVerifiedLogin(ctx, repository.CreateSessionForVerifiedLoginParams{
					UserID:            res.User.ID,
					ExpectedCredHash:  "hash-bob",
					Client:            domain.ClientMeta{UserAgent: fmt.Sprintf("ua-%d", idx), IPAddress: "127.0.0.1"},
					RefreshTokenHash:  hashOf(fmt.Sprintf("login-%d", idx)),
					RefreshTokenTTL:   time.Hour,
					MaxActiveSessions: capLimit,
				})
				if err != nil {
					errCh <- err
				}
			}(i)
		}
		wg.Wait()
		close(errCh)
		for err := range errCh {
			t.Fatalf("concurrent login error: %v", err)
		}

		active, err := store.ListActiveSessions(ctx, res.User.ID)
		if err != nil {
			t.Fatalf("ListActiveSessions failed: %v", err)
		}
		if len(active) != capLimit {
			t.Fatalf("expected exactly %d active sessions after cap eviction, got %d", capLimit, len(active))
		}
	})

	t.Run("RefreshRotationAndReplayRevokesSession", func(t *testing.T) {
		store, _ := factory(t)
		ctx := context.Background()
		tok1 := hashOf("rt-1")
		res, err := store.CreateUserWithPassword(ctx, repository.CreateUserWithPasswordParams{
			Email:            fmt.Sprintf("carol-%s@example.com", uuid.NewString()),
			DisplayName:      "Carol",
			CredentialHash:   "hash-carol",
			Client:           domain.ClientMeta{UserAgent: "ua-old", IPAddress: "10.0.0.1"},
			RefreshTokenHash: tok1,
			RefreshTokenTTL:  time.Hour,
		})
		if err != nil {
			t.Fatalf("register failed: %v", err)
		}

		tok2 := hashOf("rt-2")
		rotated, err := store.RotateRefreshToken(ctx, repository.RotateRefreshTokenParams{
			CurrentTokenHash:   tok1,
			NewTokenHash:       tok2,
			Client:             domain.ClientMeta{UserAgent: "ua-new", IPAddress: "10.0.0.2"},
			RefreshTokenTTL:    time.Hour,
			SessionMaxLifetime: 24 * time.Hour,
		})
		if err != nil {
			t.Fatalf("first RotateRefreshToken failed: %v", err)
		}
		if rotated.Session.ID != res.Session.ID {
			t.Fatalf("expected same session ID after rotation")
		}

		// Replay tok1 -> must revoke session AND persist revocation before returning TokenReusedError
		tok3 := hashOf("rt-3")
		_, err = store.RotateRefreshToken(ctx, repository.RotateRefreshTokenParams{
			CurrentTokenHash:   tok1,
			NewTokenHash:       tok3,
			Client:             domain.ClientMeta{UserAgent: "attacker-ua", IPAddress: "198.51.100.9"},
			RefreshTokenTTL:    time.Hour,
			SessionMaxLifetime: 24 * time.Hour,
		})
		var reusedErr *domain.TokenReusedError
		if !errors.As(err, &reusedErr) || !errors.Is(err, domain.ErrTokenReused) {
			t.Fatalf("expected TokenReusedError on replay, got %v", err)
		}
		if reusedErr.Info.SessionID != res.Session.ID || reusedErr.Info.UserID != res.User.ID {
			t.Fatalf("unexpected replay forensic info: %+v", reusedErr.Info)
		}

		// Session must now be revoked, so tok2 and Access Token check both fail.
		if _, err := store.GetActiveSessionWithUser(ctx, res.Session.ID, res.User.ID); !errors.Is(err, domain.ErrUnauthenticated) {
			t.Fatalf("expected session to be revoked after replay, got %v", err)
		}
		if _, err := store.RotateRefreshToken(ctx, repository.RotateRefreshTokenParams{
			CurrentTokenHash:   tok2,
			NewTokenHash:       hashOf("rt-4"),
			RefreshTokenTTL:    time.Hour,
			SessionMaxLifetime: 24 * time.Hour,
		}); !errors.Is(err, domain.ErrInvalidRefreshToken) {
			t.Fatalf("expected ErrInvalidRefreshToken for revoked session, got %v", err)
		}
	})

	t.Run("ChangePasswordCASAndRevokeOthersAndDeadCurrentSession", func(t *testing.T) {
		store, _ := factory(t)
		ctx := context.Background()
		reg, err := store.CreateUserWithPassword(ctx, repository.CreateUserWithPasswordParams{
			Email:            fmt.Sprintf("dave-%s@example.com", uuid.NewString()),
			DisplayName:      "Dave",
			CredentialHash:   "old-hash",
			RefreshTokenHash: hashOf("s1"),
			RefreshTokenTTL:  time.Hour,
		})
		if err != nil {
			t.Fatalf("register failed: %v", err)
		}
		beforeIdent, err := store.GetUserWithPasswordByID(ctx, reg.User.ID)
		if err != nil {
			t.Fatalf("GetUserWithPasswordByID failed: %v", err)
		}
		login2, err := store.CreateSessionForVerifiedLogin(ctx, repository.CreateSessionForVerifiedLoginParams{
			UserID:            reg.User.ID,
			ExpectedCredHash:  "old-hash",
			RefreshTokenHash:  hashOf("s2"),
			RefreshTokenTTL:   time.Hour,
			MaxActiveSessions: 10,
		})
		if err != nil {
			t.Fatalf("second login failed: %v", err)
		}

		// Wrong CAS hash rejected
		if err := store.ChangePasswordAndRevokeOthers(ctx, repository.ChangePasswordParams{
			UserID:           reg.User.ID,
			CurrentSessionID: reg.Session.ID,
			ExpectedOldHash:  "wrong-hash",
			NewCredHash:      "new-hash",
		}); !errors.Is(err, domain.ErrInvalidCredentials) {
			t.Fatalf("expected ErrInvalidCredentials on CAS mismatch, got %v", err)
		}

		// Valid change password revokes login2, keeps reg.Session active, and advances user_identities.updated_at
		time.Sleep(2 * time.Millisecond)
		if err := store.ChangePasswordAndRevokeOthers(ctx, repository.ChangePasswordParams{
			UserID:           reg.User.ID,
			CurrentSessionID: reg.Session.ID,
			ExpectedOldHash:  "old-hash",
			NewCredHash:      "new-hash",
		}); err != nil {
			t.Fatalf("ChangePasswordAndRevokeOthers failed: %v", err)
		}

		afterIdent, err := store.GetUserWithPasswordByID(ctx, reg.User.ID)
		if err != nil {
			t.Fatalf("GetUserWithPasswordByID after change failed: %v", err)
		}
		if afterIdent.CredentialHash != "new-hash" || !afterIdent.IdentityUpdatedAt.After(beforeIdent.IdentityUpdatedAt) {
			t.Fatalf("expected user_identities.updated_at to advance: before=%v after=%v", beforeIdent.IdentityUpdatedAt, afterIdent.IdentityUpdatedAt)
		}

		if _, err := store.GetActiveSessionWithUser(ctx, reg.Session.ID, reg.User.ID); err != nil {
			t.Fatalf("expected current session to remain active, got %v", err)
		}
		if _, err := store.GetActiveSessionWithUser(ctx, login2.Session.ID, reg.User.ID); !errors.Is(err, domain.ErrUnauthenticated) {
			t.Fatalf("expected other session to be revoked, got %v", err)
		}

		// Revoked current session cannot change password (TOCTOU closed)
		if err := store.ChangePasswordAndRevokeOthers(ctx, repository.ChangePasswordParams{
			UserID:           reg.User.ID,
			CurrentSessionID: login2.Session.ID,
			ExpectedOldHash:  "new-hash",
			NewCredHash:      "evil-hash",
		}); !errors.Is(err, domain.ErrUnauthenticated) {
			t.Fatalf("expected ErrUnauthenticated for revoked session change-password, got %v", err)
		}
	})

	t.Run("DisabledUserAndProfileUpdateAndBatchGet", func(t *testing.T) {
		store, setStatus := factory(t)
		ctx := context.Background()
		u1, err := store.CreateUserWithPassword(ctx, repository.CreateUserWithPasswordParams{
			Email:            fmt.Sprintf("eve-%s@example.com", uuid.NewString()),
			DisplayName:      "Eve",
			CredentialHash:   "hash-eve",
			RefreshTokenHash: hashOf("e1"),
			RefreshTokenTTL:  time.Hour,
		})
		if err != nil {
			t.Fatalf("register u1 failed: %v", err)
		}

		// Update profile advances updated_at
		time.Sleep(2 * time.Millisecond)
		newName := "Eve Updated"
		updated, err := store.UpdateUserProfile(ctx, repository.UpdateUserProfileParams{
			UserID:      u1.User.ID,
			DisplayName: &newName,
		})
		if err != nil {
			t.Fatalf("UpdateUserProfile failed: %v", err)
		}
		if updated.DisplayName != newName || !updated.UpdatedAt.After(u1.User.UpdatedAt) {
			t.Fatalf("expected display_name and updated_at updated: before=%v after=%v", u1.User.UpdatedAt, updated.UpdatedAt)
		}

		// Disable user
		if err := setStatus(u1.User.ID, domain.UserStatusDisabled); err != nil {
			t.Fatalf("setStatus failed: %v", err)
		}
		if _, err := store.GetActiveSessionWithUser(ctx, u1.Session.ID, u1.User.ID); !errors.Is(err, domain.ErrUserDisabled) {
			t.Fatalf("expected ErrUserDisabled on active session check, got %v", err)
		}

		// GetUserByID and BatchGetUsersByIDs still return disabled users
		got, err := store.GetUserByID(ctx, u1.User.ID)
		if err != nil || got.Status != domain.UserStatusDisabled {
			t.Fatalf("expected GetUserByID to return disabled user, got user=%+v err=%v", got, err)
		}
		batch, err := store.BatchGetUsersByIDs(ctx, []uuid.UUID{u1.User.ID, u1.User.ID, uuid.New()})
		if err != nil || len(batch) != 1 || batch[0].ID != u1.User.ID {
			t.Fatalf("unexpected BatchGetUsersByIDs result: %+v err=%v", batch, err)
		}

		// Cross-user revoke -> ErrSessionNotFound; own revoke -> idempotent nil
		if err := store.RevokeSession(ctx, u1.Session.ID, uuid.New()); !errors.Is(err, domain.ErrSessionNotFound) {
			t.Fatalf("expected ErrSessionNotFound for cross-user revoke, got %v", err)
		}
		if err := store.RevokeSession(ctx, u1.Session.ID, u1.User.ID); err != nil {
			t.Fatalf("expected first RevokeSession nil, got %v", err)
		}
		if err := store.RevokeSession(ctx, u1.Session.ID, u1.User.ID); err != nil {
			t.Fatalf("expected second RevokeSession idempotent nil, got %v", err)
		}
	})

	t.Run("RevokeAllUserSessionsRevokesEveryActiveSession", func(t *testing.T) {
		store, _ := factory(t)
		ctx := context.Background()
		u1, err := store.CreateUserWithPassword(ctx, repository.CreateUserWithPasswordParams{
			Email:            fmt.Sprintf("frank-%s@example.com", uuid.NewString()),
			DisplayName:      "Frank",
			CredentialHash:   "hash-frank",
			RefreshTokenHash: hashOf("f-init"),
			RefreshTokenTTL:  time.Hour,
		})
		if err != nil {
			t.Fatalf("register failed: %v", err)
		}
		for i := 0; i < 2; i++ {
			if _, err := store.CreateSessionForVerifiedLogin(ctx, repository.CreateSessionForVerifiedLoginParams{
				UserID:            u1.User.ID,
				ExpectedCredHash:  "hash-frank",
				RefreshTokenHash:  hashOf(fmt.Sprintf("f-login-%d", i)),
				RefreshTokenTTL:   time.Hour,
				MaxActiveSessions: 10,
			}); err != nil {
				t.Fatalf("login %d failed: %v", i, err)
			}
		}

		active, err := store.ListActiveSessions(ctx, u1.User.ID)
		if err != nil || len(active) != 3 {
			t.Fatalf("expected 3 active sessions before revoke-all, got %d err=%v", len(active), err)
		}
		if err := store.RevokeAllUserSessions(ctx, u1.User.ID); err != nil {
			t.Fatalf("RevokeAllUserSessions failed: %v", err)
		}
		active, err = store.ListActiveSessions(ctx, u1.User.ID)
		if err != nil || len(active) != 0 {
			t.Fatalf("expected 0 active sessions after revoke-all, got %d err=%v", len(active), err)
		}
	})

	t.Run("CleanupExpiredKeepsRetentionAndReportsStats", func(t *testing.T) {
		store, _ := factory(t)
		ctx := context.Background()

		// Create 3 expired sessions (TTL 1ms) and 1 long-lived active session (TTL 1h).
		u, err := store.CreateUserWithPassword(ctx, repository.CreateUserWithPasswordParams{
			Email:            fmt.Sprintf("grace-%s@example.com", uuid.NewString()),
			DisplayName:      "Grace",
			CredentialHash:   "hash-grace",
			RefreshTokenHash: hashOf("g-keep"),
			RefreshTokenTTL:  time.Hour,
		})
		if err != nil {
			t.Fatalf("register failed: %v", err)
		}
		for i := 0; i < 3; i++ {
			if _, err := store.CreateSessionForVerifiedLogin(ctx, repository.CreateSessionForVerifiedLoginParams{
				UserID:            u.User.ID,
				ExpectedCredHash:  "hash-grace",
				RefreshTokenHash:  hashOf(fmt.Sprintf("g-exp-%d", i)),
				RefreshTokenTTL:   2 * time.Millisecond,
				MaxActiveSessions: 10,
			}); err != nil {
				t.Fatalf("create short-lived session %d failed: %v", i, err)
			}
		}
		time.Sleep(15 * time.Millisecond)

		// With large retention window, nothing should be deleted.
		statsKeep, err := store.CleanupExpired(ctx, time.Hour, 2, 10)
		if err != nil {
			t.Fatalf("CleanupExpired(retention=1h) failed: %v", err)
		}
		if !statsKeep.AcquiredLock || statsKeep.DeletedRefreshTokens != 0 || statsKeep.DeletedUserSessions != 0 {
			t.Fatalf("expected lock acquired and 0 deletions within retention window, got %+v", statsKeep)
		}

		// With retention=0 and batchSize=2, maxBatches=1 -> hits batch limit on the 3 expired items.
		statsBounded, err := store.CleanupExpired(ctx, 0, 2, 1)
		if err != nil {
			t.Fatalf("CleanupExpired(bounded) failed: %v", err)
		}
		if !statsBounded.AcquiredLock || !statsBounded.HitBatchLimitPerTable ||
			statsBounded.DeletedRefreshTokens != 2 || statsBounded.DeletedUserSessions != 2 || statsBounded.BatchesExecuted != 2 {
			t.Fatalf("expected batch limit hit with 2 deleted per table and 2 batches, got %+v", statsBounded)
		}

		// Drain remaining expired items with higher maxBatches.
		statsDrain, err := store.CleanupExpired(ctx, 0, 10, 10)
		if err != nil {
			t.Fatalf("CleanupExpired(drain) failed: %v", err)
		}
		if !statsDrain.AcquiredLock || statsDrain.HitBatchLimitPerTable ||
			statsDrain.DeletedRefreshTokens != 1 || statsDrain.DeletedUserSessions != 1 || statsDrain.BatchesExecuted != 2 {
			t.Fatalf("expected clean drain of remaining 1 item per table in 2 batches, got %+v", statsDrain)
		}

		// Long-lived session remains intact.
		active, err := store.ListActiveSessions(ctx, u.User.ID)
		if err != nil || len(active) != 1 || active[0].ID != u.Session.ID {
			t.Fatalf("expected initial long-lived session intact, got %+v err=%v", active, err)
		}
	})
}
