package postgres

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/domain"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/repository"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/repository/storetest"
)

func TestPostgresStoreContract(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping PostgreSQL integration tests")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	s, err := Open(ctx, OpenConfig{
		DatabaseURL:    dsn,
		MaxConns:       4,
		MinConns:       1,
		ConnectTimeout: 5 * time.Second,
		MigrateTimeout: 15 * time.Second,
		LockTimeout:    2 * time.Second,
		QueryTimeout:   5 * time.Second,
	}, nil)
	if err != nil {
		t.Fatalf("postgres.Open failed: %v", err)
	}
	defer s.Close()

	if err := s.Ping(ctx); err != nil {
		t.Fatalf("Store.Ping failed: %v", err)
	}

	storetest.RunSuite(t, func(t *testing.T) (repository.Store, func(uuid.UUID, domain.UserStatus) error) {
		setStatus := func(userID uuid.UUID, status domain.UserStatus) error {
			_, err := s.pool.Exec(context.Background(), `UPDATE users SET status = $2, updated_at = NOW() WHERE id = $1`, userID, status)
			return err
		}
		return s, setStatus
	})

	t.Run("CleanupExpiredAdvisoryLockAndBatching", func(t *testing.T) {
		stats, err := s.CleanupExpired(context.Background(), 7*24*time.Hour, 1000, 50)
		if err != nil {
			t.Fatalf("CleanupExpired failed: %v", err)
		}
		if !stats.AcquiredLock {
			t.Fatal("expected CleanupExpired to acquire advisory lock")
		}
	})
}
