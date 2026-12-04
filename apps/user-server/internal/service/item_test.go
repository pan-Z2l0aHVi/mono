package service

import (
	"errors"
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/repository"
)

func TestItemServiceUpdateRequiresExistingItem(t *testing.T) {
	items := NewItemService(repository.NewItemMemory())
	created, err := items.Save(repository.Item{ID: "item-one", Name: "original"})
	if err != nil {
		t.Fatal(err)
	}

	updated, err := items.Update(repository.Item{ID: created.ID, Name: "  revised  "})
	if err != nil {
		t.Fatal(err)
	}
	if updated.ID != created.ID || updated.Name != "revised" {
		t.Fatalf("expected normalized update for %q, got %+v", created.ID, updated)
	}

	_, err = items.Update(repository.Item{ID: "missing", Name: "new"})
	if !errors.Is(err, repository.ErrNotFound) {
		t.Fatalf("expected update of missing item to return not found, got %v", err)
	}
}
