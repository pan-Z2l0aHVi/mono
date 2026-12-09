package postgres

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/db/migrations"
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

	if err := migrations.RunUp(ctx, dsn, 5*time.Second); err != nil {
		t.Fatalf("migrations.RunUp failed: %v", err)
	}

	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatalf("pgxpool.New failed: %v", err)
	}
	defer pool.Close()

	storetest.RunSuite(t, func(t *testing.T) (repository.Store, func(uuid.UUID, domain.UserStatus) error) {
		s := NewStore(pool, 5*time.Second)
		setStatus := func(userID uuid.UUID, status domain.UserStatus) error {
			_, err := pool.Exec(context.Background(), `UPDATE users SET status = $2, updated_at = NOW() WHERE id = $1`, userID, status)
			return err
		}
		return s, setStatus
	})

	t.Run("CleanupExpiredAdvisoryLockAndBatching", func(t *testing.T) {
		s := NewStore(pool, 5*time.Second)
		stats, err := s.CleanupExpired(context.Background(), 7*24*time.Hour, 1000, 50)
		if err != nil {
			t.Fatalf("CleanupExpired failed: %v", err)
		}
		if !stats.AcquiredLock {
			t.Fatal("expected CleanupExpired to acquire advisory lock")
		}
	})
}
