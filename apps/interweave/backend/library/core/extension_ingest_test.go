package core_test

import (
	"context"
	"errors"
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

func mustGetExtOrigin(t *testing.T, db *storage.DB, resourceID string) (storage.ExtensionResourceOriginModel, bool) {
	t.Helper()
	var store storage.ExtensionStore
	origin, ok, err := store.GetOrigin(context.Background(), db.SqlDB(), resourceID)
	if err != nil {
		t.Fatalf("GetOrigin(%s) failed: %v", resourceID, err)
	}
	return origin, ok
}

func mustListExtScopesByResource(t *testing.T, db *storage.DB, resourceID string) []storage.ExtensionResourceScopeModel {
	t.Helper()
	var store storage.ExtensionStore
	scopes, err := store.ListScopesByResource(context.Background(), db.SqlDB(), resourceID)
	if err != nil {
		t.Fatalf("ListScopesByResource(%s) failed: %v", resourceID, err)
	}
	return scopes
}

func mustUpsertExtURL(t *testing.T, lib *core.Library, extID, scopeID, targetURL, title, note string, tags []string) core.ExtensionUpsertOutcome {
	t.Helper()
	out, err := lib.UpsertExtensionURLResource(context.Background(), core.ExtensionUpsertInput{
		ExtensionID:    extID,
		ScopeID:        scopeID,
		TargetURL:      targetURL,
		Title:          title,
		Note:           note,
		Tags:           tags,
		FallbackWidth:  800,
		FallbackHeight: 600,
		FallbackDurMs:  1200,
		SkipNotify:     true,
	})
	if err != nil {
		t.Fatalf("UpsertExtensionURLResource(%s) failed: %v", targetURL, err)
	}
	return out
}

func TestUpsertExtensionURLResourceCreateAndCollision(t *testing.T) {
	db, cleanup := setupTestDB(t)
	defer cleanup()

	lib := core.NewLibrary(db, remote.NewFetcher())
	ctx := context.Background()

	// 1. 新建资源：写入 origin/scope/tags/fallback media meta。
	created := mustUpsertExtURL(t, lib, "ext-a", "scope-1", "https://example.com/item/1", "Original Title", "Original Note", []string{"alpha"})
	if !created.Created || created.Updated {
		t.Fatalf("expected Created=true, Updated=false; got %+v", created)
	}
	view, err := lib.GetResource(ctx, created.ResourceID)
	if err != nil {
		t.Fatalf("GetResource failed: %v", err)
	}
	if view.Resource.Title != "Original Title" || view.Resource.Note != "Original Note" {
		t.Fatalf("unexpected title/note: %q / %q", view.Resource.Title, view.Resource.Note)
	}
	if len(view.Sources) != 1 || view.Sources[0].Width != 800 || view.Sources[0].Height != 600 || view.Sources[0].DurationMs != 1200 {
		t.Fatalf("expected fallback media meta on created source, got %+v", view.Sources)
	}
	origin, ok := mustGetExtOrigin(t, db, created.ResourceID)
	if !ok || origin.ExtensionID != "ext-a" || origin.UserEdited {
		t.Fatalf("unexpected origin: ok=%v %+v", ok, origin)
	}
	if scopes := mustListExtScopesByResource(t, db, created.ResourceID); len(scopes) != 1 || scopes[0].ScopeID != "scope-1" {
		t.Fatalf("unexpected scopes: %+v", scopes)
	}

	// 2. URL 撞车（含大小写归一化）：复用既有资源与 Source，不覆写标题/笔记/origin，仅追加 scope 与标签。
	collided := mustUpsertExtURL(t, lib, "ext-b", "scope-2", "https://EXAMPLE.COM/item/1", "New Title", "New Note", []string{"beta"})
	if collided.Created || !collided.Updated {
		t.Fatalf("expected Created=false, Updated=true; got %+v", collided)
	}
	if collided.ResourceID != created.ResourceID || collided.SourceID != created.SourceID {
		t.Fatalf("expected collision reuse, got %+v vs %+v", collided, created)
	}
	view, err = lib.GetResource(ctx, created.ResourceID)
	if err != nil {
		t.Fatalf("GetResource after collision failed: %v", err)
	}
	if view.Resource.Title != "Original Title" || view.Resource.Note != "Original Note" {
		t.Fatalf("collision must not overwrite title/note: %q / %q", view.Resource.Title, view.Resource.Note)
	}
	if len(view.Tags) != 2 {
		t.Fatalf("expected 2 tags after collision merge, got %+v", view.Tags)
	}
	origin, ok = mustGetExtOrigin(t, db, created.ResourceID)
	if !ok || origin.ExtensionID != "ext-a" || origin.UserEdited {
		t.Fatalf("collision must not overwrite origin: ok=%v %+v", ok, origin)
	}
	if scopes := mustListExtScopesByResource(t, db, created.ResourceID); len(scopes) != 2 {
		t.Fatalf("expected 2 scopes after collision, got %+v", scopes)
	}

	// 3. 撞车既有手动资源：不得写入 extension_resource_origins。
	manual, err := lib.CreateResource(ctx, core.CreateResourceInput{
		Kind:         storage.SourceTypeURL,
		Location:     "https://example.com/manual",
		InitialTitle: "Manual Item",
		Note:         "Manual Note",
	})
	if err != nil {
		t.Fatalf("CreateResource(manual) failed: %v", err)
	}
	manualHit := mustUpsertExtURL(t, lib, "ext-a", "scope-1", "https://example.com/manual", "Ext Title", "Ext Note", []string{"gamma"})
	if manualHit.Created || !manualHit.Updated || manualHit.ResourceID != manual.Resource.ID {
		t.Fatalf("expected manual collision reuse, got %+v", manualHit)
	}
	if _, hasOrigin := mustGetExtOrigin(t, db, manual.Resource.ID); hasOrigin {
		t.Fatalf("manual resource must not gain extension origin on collision")
	}
}

func TestExtensionEditPointsMarkUserEdited(t *testing.T) {
	ctx := context.Background()

	cases := []struct {
		name string
		edit func(t *testing.T, lib *core.Library, out core.ExtensionUpsertOutcome)
	}{
		{
			name: "UpdateResource",
			edit: func(t *testing.T, lib *core.Library, out core.ExtensionUpsertOutcome) {
				title := "Edited"
				if _, err := lib.UpdateResource(ctx, out.ResourceID, core.UpdateResourceInput{Title: &title}); err != nil {
					t.Fatalf("UpdateResource failed: %v", err)
				}
			},
		},
		{
			name: "AddSource_ingestAppendSource",
			edit: func(t *testing.T, lib *core.Library, out core.ExtensionUpsertOutcome) {
				// 回归验证 ingestAppendSource 修复：afterTx 必须执行并双写 MarkUserEditedIfExtension。
				if _, err := lib.AddSource(ctx, out.ResourceID, storage.SourceTypeFile, tempFile(t, "ext-append-*.txt")); err != nil {
					t.Fatalf("AddSource failed: %v", err)
				}
			},
		},
		{
			name: "ReplaceSource",
			edit: func(t *testing.T, lib *core.Library, out core.ExtensionUpsertOutcome) {
				if _, err := lib.ReplaceSourceWithOptions(ctx, out.SourceID, tempFile(t, "ext-replace-*.txt"), core.ReplaceSourceOptions{
					TargetType:          storage.SourceTypeFile,
					RequireServableFile: true,
				}); err != nil {
					t.Fatalf("ReplaceSourceWithOptions failed: %v", err)
				}
			},
		},
		{
			name: "AddTagToResource",
			edit: func(t *testing.T, lib *core.Library, out core.ExtensionUpsertOutcome) {
				if _, err := lib.AddTagToResource(ctx, out.ResourceID, "user-tag"); err != nil {
					t.Fatalf("AddTagToResource failed: %v", err)
				}
			},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			db, cleanup := setupTestDB(t)
			defer cleanup()
			lib := core.NewLibrary(db, remote.NewFetcher())
			out := mustUpsertExtURL(t, lib, "ext-edit", "scope-edit", "https://example.com/"+tc.name, "Init", "", nil)
			tc.edit(t, lib, out)
			origin, ok := mustGetExtOrigin(t, db, out.ResourceID)
			if !ok || !origin.UserEdited {
				t.Fatalf("%s: expected user_edited=true, got ok=%v %+v", tc.name, ok, origin)
			}
		})
	}
}

func TestExtensionEditPointsMarkUserEdited_Isolated(t *testing.T) {
	ctx := context.Background()

	resetEdited := func(t *testing.T, db *storage.DB, resourceID string) {
		t.Helper()
		if _, err := db.SqlDB().ExecContext(ctx, `UPDATE extension_resource_origins SET user_edited = 0 WHERE resource_id = ?`, resourceID); err != nil {
			t.Fatalf("reset user_edited failed: %v", err)
		}
	}

	t.Run("RemoveSource", func(t *testing.T) {
		db, cleanup := setupTestDB(t)
		defer cleanup()
		lib := core.NewLibrary(db, remote.NewFetcher())
		out := mustUpsertExtURL(t, lib, "ext-edit", "scope-edit", "https://example.com/rm-src", "Init", "", nil)
		if _, err := lib.AddSource(ctx, out.ResourceID, storage.SourceTypeFile, tempFile(t, "ext-keep-*.txt")); err != nil {
			t.Fatalf("AddSource failed: %v", err)
		}
		resetEdited(t, db, out.ResourceID)
		if _, err := lib.RemoveSource(ctx, out.SourceID); err != nil {
			t.Fatalf("RemoveSource failed: %v", err)
		}
		origin, ok := mustGetExtOrigin(t, db, out.ResourceID)
		if !ok || !origin.UserEdited {
			t.Fatalf("RemoveSource: expected user_edited=true, got ok=%v %+v", ok, origin)
		}
	})

	t.Run("RemoveTagFromResource", func(t *testing.T) {
		db, cleanup := setupTestDB(t)
		defer cleanup()
		lib := core.NewLibrary(db, remote.NewFetcher())
		out := mustUpsertExtURL(t, lib, "ext-edit", "scope-edit", "https://example.com/rm-tag", "Init", "", nil)
		tag, err := lib.AddTagToResource(ctx, out.ResourceID, "temp-tag")
		if err != nil {
			t.Fatalf("AddTagToResource failed: %v", err)
		}
		resetEdited(t, db, out.ResourceID)
		if err := lib.RemoveTagFromResource(ctx, out.ResourceID, tag.ID); err != nil {
			t.Fatalf("RemoveTagFromResource failed: %v", err)
		}
		origin, ok := mustGetExtOrigin(t, db, out.ResourceID)
		if !ok || !origin.UserEdited {
			t.Fatalf("RemoveTagFromResource: expected user_edited=true, got ok=%v %+v", ok, origin)
		}
	})

	t.Run("BatchAddTagsToResources", func(t *testing.T) {
		db, cleanup := setupTestDB(t)
		defer cleanup()
		lib := core.NewLibrary(db, remote.NewFetcher())
		out := mustUpsertExtURL(t, lib, "ext-edit", "scope-edit", "https://example.com/batch-add", "Init", "", nil)
		if _, err := lib.ReplaceSourceWithOptions(ctx, out.SourceID, tempFile(t, "ext-batch-add-*.txt"), core.ReplaceSourceOptions{
			TargetType:          storage.SourceTypeFile,
			RequireServableFile: true,
		}); err != nil {
			t.Fatalf("ReplaceSourceWithOptions failed: %v", err)
		}
		resetEdited(t, db, out.ResourceID)
		if _, err := lib.BatchAddTagsToResources(ctx, []string{out.ResourceID}, []string{"batch-tag"}); err != nil {
			t.Fatalf("BatchAddTagsToResources failed: %v", err)
		}
		origin, ok := mustGetExtOrigin(t, db, out.ResourceID)
		if !ok || !origin.UserEdited {
			t.Fatalf("BatchAddTagsToResources: expected user_edited=true, got ok=%v %+v", ok, origin)
		}
	})

	t.Run("BatchRemoveTagsFromResources", func(t *testing.T) {
		db, cleanup := setupTestDB(t)
		defer cleanup()
		lib := core.NewLibrary(db, remote.NewFetcher())
		out := mustUpsertExtURL(t, lib, "ext-edit", "scope-edit", "https://example.com/batch-rm", "Init", "", nil)
		if _, err := lib.ReplaceSourceWithOptions(ctx, out.SourceID, tempFile(t, "ext-batch-rm-*.txt"), core.ReplaceSourceOptions{
			TargetType:          storage.SourceTypeFile,
			RequireServableFile: true,
		}); err != nil {
			t.Fatalf("ReplaceSourceWithOptions failed: %v", err)
		}
		if _, err := lib.AddTagToResource(ctx, out.ResourceID, "batch-rm-tag"); err != nil {
			t.Fatalf("AddTagToResource failed: %v", err)
		}
		resetEdited(t, db, out.ResourceID)
		if _, err := lib.BatchRemoveTagsFromResources(ctx, []string{out.ResourceID}, []string{"batch-rm-tag"}); err != nil {
			t.Fatalf("BatchRemoveTagsFromResources failed: %v", err)
		}
		origin, ok := mustGetExtOrigin(t, db, out.ResourceID)
		if !ok || !origin.UserEdited {
			t.Fatalf("BatchRemoveTagsFromResources: expected user_edited=true, got ok=%v %+v", ok, origin)
		}
	})
}

func TestLifecycleHooksPostCommitAndUnregister(t *testing.T) {
	db, cleanup := setupTestDB(t)
	defer cleanup()

	lib := core.NewLibrary(db, remote.NewFetcher())
	ctx := context.Background()

	var deletedEvents []core.ResourceDeletedHookEvent
	var sourceEvents []core.SourceChangedHookEvent

	unregister := lib.RegisterLifecycleHooks(core.LifecycleHooks{
		OnResourceDeleted: func(ctx context.Context, ev core.ResourceDeletedHookEvent) {
			// 必须在事务提交后调用：此时 GetResource 必须已经找不到该资源。
			if _, err := lib.GetResource(ctx, ev.ResourceID); !errors.Is(err, core.ErrResourceNotFound) {
				t.Errorf("OnResourceDeleted invoked before commit: GetResource err=%v", err)
			}
			deletedEvents = append(deletedEvents, ev)
		},
		OnSourceChanged: func(ctx context.Context, ev core.SourceChangedHookEvent) {
			// 必须在事务提交后调用：此时旧作用域记录已经被清理。
			var store storage.ExtensionStore
			scopes, err := store.ListScopesBySource(ctx, db.SqlDB(), ev.SourceID)
			if err != nil {
				t.Errorf("ListScopesBySource in hook failed: %v", err)
			}
			if len(scopes) != 0 {
				t.Errorf("OnSourceChanged invoked before commit: remaining scopes=%+v", scopes)
			}
			sourceEvents = append(sourceEvents, ev)
		},
	})

	// 1. DeleteResource
	delRes := mustUpsertExtURL(t, lib, "ext-h", "scope-h", "https://example.com/hook-del", "Del", "", nil)
	if err := lib.DeleteResource(ctx, delRes.ResourceID); err != nil {
		t.Fatalf("DeleteResource failed: %v", err)
	}
	if len(deletedEvents) != 1 || deletedEvents[0].ResourceID != delRes.ResourceID || len(deletedEvents[0].Scopes) != 1 {
		t.Fatalf("unexpected deletedEvents: %+v", deletedEvents)
	}

	// 2. ReplaceSource
	repRes := mustUpsertExtURL(t, lib, "ext-h", "scope-h", "https://example.com/hook-rep", "Rep", "", nil)
	if _, err := lib.ReplaceSourceWithOptions(ctx, repRes.SourceID, tempFile(t, "hook-rep-*.txt"), core.ReplaceSourceOptions{
		TargetType:          storage.SourceTypeFile,
		RequireServableFile: true,
	}); err != nil {
		t.Fatalf("ReplaceSourceWithOptions failed: %v", err)
	}
	if len(sourceEvents) != 1 || sourceEvents[0].Action != "replaced" || sourceEvents[0].SourceID != repRes.SourceID {
		t.Fatalf("unexpected sourceEvents after replace: %+v", sourceEvents)
	}

	// 3. RemoveSource
	rmRes := mustUpsertExtURL(t, lib, "ext-h", "scope-h", "https://example.com/hook-rm", "Rm", "", nil)
	if _, err := lib.AddSource(ctx, rmRes.ResourceID, storage.SourceTypeFile, tempFile(t, "hook-rm-*.txt")); err != nil {
		t.Fatalf("AddSource failed: %v", err)
	}
	if _, err := lib.RemoveSource(ctx, rmRes.SourceID); err != nil {
		t.Fatalf("RemoveSource failed: %v", err)
	}
	if len(sourceEvents) != 2 || sourceEvents[1].Action != "removed" || sourceEvents[1].SourceID != rmRes.SourceID {
		t.Fatalf("unexpected sourceEvents after remove: %+v", sourceEvents)
	}

	// 4. 注销后幂等且不再收到事件。
	unregister()
	unregister()
	afterUnregister := mustUpsertExtURL(t, lib, "ext-h", "scope-h", "https://example.com/hook-after", "After", "", nil)
	if err := lib.DeleteResource(ctx, afterUnregister.ResourceID); err != nil {
		t.Fatalf("DeleteResource after unregister failed: %v", err)
	}
	if len(deletedEvents) != 1 {
		t.Fatalf("expected no further events after unregister, got %d", len(deletedEvents))
	}
}

func TestProtectTagForExtensionAndReconcile(t *testing.T) {
	db, cleanup := setupTestDB(t)
	defer cleanup()

	lib := core.NewLibrary(db, remote.NewFetcher())
	ctx := context.Background()

	var tagEvents []core.LibraryChangeEvent
	lib.SetLibraryChangedHandler(func(ev core.LibraryChangeEvent) {
		if ev.Scope == core.LibraryChangeScopeTags {
			tagEvents = append(tagEvents, ev)
		}
	})

	tag1, err := lib.ProtectTagForExtension(ctx, "ext-1", "scope-1", "ScopeOne")
	if err != nil {
		t.Fatalf("ProtectTagForExtension failed: %v", err)
	}
	if !tag1.Protected {
		t.Fatalf("expected tag1 to be protected")
	}
	if len(tagEvents) != 1 {
		t.Fatalf("expected 1 tag change event after ProtectTagForExtension, got %d", len(tagEvents))
	}

	// 同归属幂等返回，不重复发通知。
	tag1Again, err := lib.ProtectTagForExtension(ctx, "ext-1", "scope-1", "ScopeOne")
	if err != nil {
		t.Fatalf("idempotent ProtectTagForExtension failed: %v", err)
	}
	if tag1Again.ID != tag1.ID || !tag1Again.Protected {
		t.Fatalf("unexpected idempotent tag: %+v vs %+v", tag1Again, tag1)
	}
	if len(tagEvents) != 1 {
		t.Fatalf("expected no duplicate tag change event on idempotent call, got %d", len(tagEvents))
	}

	// 不同 scope / 不同 extension 冲突返回 ErrProtectedTag。
	if _, err := lib.ProtectTagForExtension(ctx, "ext-1", "scope-2", "ScopeOne"); !errors.Is(err, core.ErrProtectedTag) {
		t.Fatalf("different scope err = %v, want ErrProtectedTag", err)
	}
	if _, err := lib.ProtectTagForExtension(ctx, "ext-2", "scope-1", "ScopeOne"); !errors.Is(err, core.ErrProtectedTag) {
		t.Fatalf("different extension err = %v, want ErrProtectedTag", err)
	}

	// 与 RSS 保护标签冲突。
	if _, err := lib.CreateRSSFeed(ctx, "https://example.com/feed.xml", "Feed", "https://example.com", "RSSTag", 1800, 10); err != nil {
		t.Fatalf("CreateRSSFeed failed: %v", err)
	}
	if _, err := lib.ProtectTagForExtension(ctx, "ext-1", "scope-1", "RSSTag"); !errors.Is(err, core.ErrProtectedTag) {
		t.Fatalf("RSS tag collision err = %v, want ErrProtectedTag", err)
	}

	// ReconcileExtensionProtectedTags：保留 scope-1，清理 scope-stale。
	if _, err := lib.ProtectTagForExtension(ctx, "ext-1", "scope-stale", "StaleTag"); err != nil {
		t.Fatalf("ProtectTagForExtension(stale) failed: %v", err)
	}
	removed, err := lib.ReconcileExtensionProtectedTags(ctx, "ext-1", []string{"scope-1"})
	if err != nil {
		t.Fatalf("ReconcileExtensionProtectedTags failed: %v", err)
	}
	if removed != 1 {
		t.Fatalf("expected 1 unprotected tag, got %d", removed)
	}
	tagsList, err := lib.ListTags(ctx, core.ListTagsQuery{Limit: 50})
	if err != nil {
		t.Fatalf("ListTags failed: %v", err)
	}
	for _, item := range tagsList.Items {
		if item.Tag.Name == "StaleTag" {
			t.Fatalf("expected orphan StaleTag to be pruned after reconcile")
		}
	}

	// UnprotectAllTagsForExtension。
	if err := lib.UnprotectAllTagsForExtension(ctx, "ext-1"); err != nil {
		t.Fatalf("UnprotectAllTagsForExtension failed: %v", err)
	}
	tagsList, err = lib.ListTags(ctx, core.ListTagsQuery{Limit: 50})
	if err != nil {
		t.Fatalf("ListTags after unprotect all failed: %v", err)
	}
	for _, item := range tagsList.Items {
		if item.Tag.Name == "ScopeOne" {
			t.Fatalf("expected orphan ScopeOne to be pruned after UnprotectAllTagsForExtension")
		}
	}
}

func TestDeleteExtensionScopeResources(t *testing.T) {
	db, cleanup := setupTestDB(t)
	defer cleanup()

	lib := core.NewLibrary(db, remote.NewFetcher())
	ctx := context.Background()

	tagA, err := lib.ProtectTagForExtension(ctx, "ext-1", "scope-a", "ExtScopeA")
	if err != nil {
		t.Fatalf("ProtectTagForExtension failed: %v", err)
	}

	exclusive := mustUpsertExtURL(t, lib, "ext-1", "scope-a", "https://example.com/del-excl", "Exclusive", "", []string{tagA.Name})
	edited := mustUpsertExtURL(t, lib, "ext-1", "scope-a", "https://example.com/del-edited", "Edited", "", []string{tagA.Name})
	newTitle := "User Changed"
	if _, err := lib.UpdateResource(ctx, edited.ResourceID, core.UpdateResourceInput{Title: &newTitle}); err != nil {
		t.Fatalf("UpdateResource(edited) failed: %v", err)
	}
	shared := mustUpsertExtURL(t, lib, "ext-1", "scope-a", "https://example.com/del-shared", "Shared", "", []string{tagA.Name})
	mustUpsertExtURL(t, lib, "ext-1", "scope-b", "https://example.com/del-shared", "Shared", "", nil)

	// 先测 removeUnedited=false：不删资源，仅清 scope-a 关联并解除标签保护。
	tagKeep, err := lib.ProtectTagForExtension(ctx, "ext-1", "scope-keep", "ExtScopeKeep")
	if err != nil {
		t.Fatalf("ProtectTagForExtension(keep) failed: %v", err)
	}
	keepRes := mustUpsertExtURL(t, lib, "ext-1", "scope-keep", "https://example.com/keep", "Keep", "", []string{tagKeep.Name})
	removedKeep, err := lib.DeleteExtensionScopeResources(ctx, "ext-1", "scope-keep", false)
	if err != nil {
		t.Fatalf("DeleteExtensionScopeResources(false) failed: %v", err)
	}
	if len(removedKeep) != 0 {
		t.Fatalf("expected 0 removed when removeUnedited=false, got %+v", removedKeep)
	}
	if _, err := lib.GetResource(ctx, keepRes.ResourceID); err != nil {
		t.Fatalf("keepRes should still exist: %v", err)
	}
	if scopes := mustListExtScopesByResource(t, db, keepRes.ResourceID); len(scopes) != 0 {
		t.Fatalf("scope-keep links should be removed, got %+v", scopes)
	}

	// 再测 removeUnedited=true：仅删独占未编辑资源，保留已编辑与共享资源。
	removed, err := lib.DeleteExtensionScopeResources(ctx, "ext-1", "scope-a", true)
	if err != nil {
		t.Fatalf("DeleteExtensionScopeResources(true) failed: %v", err)
	}
	if len(removed) != 1 || removed[0] != exclusive.ResourceID {
		t.Fatalf("expected only exclusive resource deleted, got %+v (want %s)", removed, exclusive.ResourceID)
	}
	if _, err := lib.GetResource(ctx, exclusive.ResourceID); !errors.Is(err, core.ErrResourceNotFound) {
		t.Fatalf("exclusive resource should be deleted, err=%v", err)
	}
	if _, err := lib.GetResource(ctx, edited.ResourceID); err != nil {
		t.Fatalf("edited resource should be retained, err=%v", err)
	}
	if _, err := lib.GetResource(ctx, shared.ResourceID); err != nil {
		t.Fatalf("shared resource should be retained, err=%v", err)
	}
	if scopes := mustListExtScopesByResource(t, db, shared.ResourceID); len(scopes) != 1 || scopes[0].ScopeID != "scope-b" {
		t.Fatalf("shared resource should keep only scope-b, got %+v", scopes)
	}
	// tagA 已解除保护，但仍挂在 edited/shared 上因此仍存在且 Protected=false。
	var tagStore storage.TagStore
	reloadedTag, err := tagStore.Get(ctx, db.SqlDB(), tagA.ID)
	if err != nil {
		t.Fatalf("tagA should still exist while referenced: %v", err)
	}
	if reloadedTag.Protected {
		t.Fatalf("tagA protection should be removed after DeleteExtensionScopeResources")
	}
}
