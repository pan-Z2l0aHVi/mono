package memory

import (
	"testing"

	"github.com/google/uuid"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/domain"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/repository"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/repository/storetest"
)

func TestMemoryStoreContract(t *testing.T) {
	storetest.RunSuite(t, func(t *testing.T) (repository.Store, func(uuid.UUID, domain.UserStatus) error) {
		s := NewStore()
		return s, s.SetUserStatus
	})
}
