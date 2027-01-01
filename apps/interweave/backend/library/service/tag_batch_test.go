package service_test

import (
	"context"
	"testing"
)

func TestTagServiceBatchAddAndRemoveDTOs(t *testing.T) {
	resService, _, tagService, _, cleanup := newTestServices(t)
	defer cleanup()
	ctx := context.Background()

	// Empty input returns non-nil slices.
	emptyRes, err := tagService.BatchAddTagsToResources(ctx, nil, nil)
	if err != nil {
		t.Fatalf("empty BatchAddTagsToResources failed: %v", err)
	}
	if emptyRes.UpdatedResources == nil || emptyRes.FailedIDs == nil || emptyRes.FailedItems == nil ||
		emptyRes.SkippedUnavailableIDs == nil || emptyRes.SkippedProtectedTags == nil {
		t.Fatalf("expected all DTO slices to be non-nil, got %+v", emptyRes)
	}

	r1, err := addFileResource(ctx, resService, tempFile(t, "svc-batch-1-*.txt"))
	if err != nil {
		t.Fatalf("AddFileResource r1: %v", err)
	}
	r2, err := addFileResource(ctx, resService, tempFile(t, "svc-batch-2-*.txt"))
	if err != nil {
		t.Fatalf("AddFileResource r2: %v", err)
	}

	addRes, err := tagService.BatchAddTagsToResources(ctx, []string{r1.ID, r2.ID, "missing"}, []string{"Design", "UI"})
	if err != nil {
		t.Fatalf("BatchAddTagsToResources: %v", err)
	}
	if len(addRes.UpdatedResources) != 2 {
		t.Fatalf("UpdatedResources len = %d, want 2", len(addRes.UpdatedResources))
	}
	if len(addRes.FailedIDs) != 1 || addRes.FailedIDs[0] != "missing" || len(addRes.FailedItems) != 1 || addRes.FailedItems[0].ID != "missing" {
		t.Fatalf("unexpected failed fields: ids=%v items=%+v", addRes.FailedIDs, addRes.FailedItems)
	}

	remRes, err := tagService.BatchRemoveTagsFromResources(ctx, []string{r1.ID, r2.ID}, []string{"UI"})
	if err != nil {
		t.Fatalf("BatchRemoveTagsFromResources: %v", err)
	}
	if len(remRes.UpdatedResources) != 2 {
		t.Fatalf("UpdatedResources len = %d, want 2", len(remRes.UpdatedResources))
	}
	for _, dto := range remRes.UpdatedResources {
		if len(dto.Tags) != 1 || dto.Tags[0].Name != "Design" {
			t.Fatalf("expected remaining tag [Design] on %s, got %+v", dto.ID, dto.Tags)
		}
	}
}
