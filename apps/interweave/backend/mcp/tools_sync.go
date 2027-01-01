package mcp

import (
	"context"
	"errors"
	"strings"

	mcpSDK "github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

func toSyncFolderDTO(v core.SyncFolderView) SyncFolderDTO {
	exclusions := make([]SyncExclusionDTO, len(v.Exclusions))
	for i, ex := range v.Exclusions {
		exclusions[i] = SyncExclusionDTO{
			ExclusionID: ex.ID,
			Kind:        string(ex.Kind),
			Pattern:     ex.Pattern,
			CreatedAt:   ex.CreatedAt,
		}
	}
	scanState := "idle"
	switch v.Status {
	case storage.SyncFolderStatusPausedRootMissing, storage.SyncFolderStatusPausedMassDelete:
		scanState = "error"
	default:
		if v.LastError != "" {
			scanState = "error"
		}
	}
	return SyncFolderDTO{
		FolderID:               v.ID,
		RootPath:               v.RootPath,
		Enabled:                v.Enabled,
		Status:                 string(v.Status),
		ScanState:              scanState,
		LastSyncedAt:           v.LastSyncedAt,
		LastError:              v.LastError,
		SyncedResourceCount:    v.SyncedCount,
		PendingMassDeleteCount: v.BreakerMissingCount,
		RecoveryGeneration:     v.BreakerGeneration,
		Exclusions:             exclusions,
		CreatedAt:              v.CreatedAt,
	}
}

func parseExclusionKind(raw string) (storage.SyncExclusionKind, bool) {
	switch storage.SyncExclusionKind(strings.TrimSpace(raw)) {
	case storage.SyncExclusionKindDir:
		return storage.SyncExclusionKindDir, true
	case storage.SyncExclusionKindFile:
		return storage.SyncExclusionKindFile, true
	case storage.SyncExclusionKindGlob:
		return storage.SyncExclusionKindGlob, true
	default:
		return "", false
	}
}

func registerSyncTools(
	srv *mcpSDK.Server,
	syncCoord SyncCoordinator,
	heavySem chan struct{},
	logf func(format string, args ...any),
) {
	if syncCoord == nil {
		return
	}

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "sync_list_folders",
		Description: "List all configured local auto-sync folders with status, scanState, exclusions (including exclusionId), recoveryGeneration, and pendingMassDeleteCount.",
		Annotations: readOnlyAnnotations("List Sync Folders"),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, _ SyncListFoldersInput) (*mcpSDK.CallToolResult, SyncListFoldersOutput, error) {
		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		views, err := syncCoord.ListSyncFolders(callCtx)
		if err != nil {
			return mapToolError[SyncListFoldersOutput](err, logf)
		}
		folders := make([]SyncFolderDTO, len(views))
		for i, v := range views {
			folders[i] = toSyncFolderDTO(v)
		}
		return nil, SyncListFoldersOutput{Folders: folders}, nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "sync_prescan_folder",
		Description: "Statelessly prescan a candidate local directory to validate path eligibility and count importable files and top-level subdirectories.",
		Annotations: readOnlyAnnotations("Prescan Sync Folder"),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in SyncPrescanFolderInput) (*mcpSDK.CallToolResult, SyncPrescanFolderOutput, error) {
		if strings.TrimSpace(in.RootPath) == "" {
			return toolErrorResult("invalid_argument", "rootPath is required", nil), SyncPrescanFolderOutput{}, nil
		}
		exclusions := make([]storage.SyncExclusionModel, 0, len(in.Exclusions))
		for _, ex := range in.Exclusions {
			kind, valid := parseExclusionKind(ex.Kind)
			if !valid {
				return toolErrorResult("invalid_argument", "exclusion kind must be 'dir', 'file', or 'glob'", nil), SyncPrescanFolderOutput{}, nil
			}
			if strings.TrimSpace(ex.Pattern) == "" {
				return toolErrorResult("invalid_argument", "exclusion pattern must not be empty", nil), SyncPrescanFolderOutput{}, nil
			}
			exclusions = append(exclusions, storage.SyncExclusionModel{
				Kind:    kind,
				Pattern: ex.Pattern,
			})
		}

		release, ok := acquireHeavySem(heavySem)
		if !ok {
			return toolErrorResult("overloaded", "too many concurrent heavy operations; retry shortly", nil), SyncPrescanFolderOutput{}, nil
		}
		defer release()

		callCtx, cancel := context.WithTimeout(ctx, longToolCallTimeout)
		defer cancel()

		res, err := syncCoord.PrescanSyncFolder(callCtx, in.RootPath, exclusions)
		if err != nil {
			return mapToolError[SyncPrescanFolderOutput](err, logf)
		}
		subdirs := make([]SyncSubdirCountDTO, len(res.Subdirs))
		for i, sd := range res.Subdirs {
			subdirs[i] = SyncSubdirCountDTO{
				RelPath:   sd.RelPath,
				Name:      sd.Name,
				FileCount: sd.FileCount,
			}
		}
		return nil, SyncPrescanFolderOutput{
			RootPath:   res.RootPath,
			TotalFiles: res.TotalFiles,
			Subdirs:    subdirs,
		}, nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "sync_add_folder",
		Description: "Add a local directory for one-way automatic import and watching. Persists configuration and starts the initial scan asynchronously; returns folderId and current status immediately.",
		Annotations: makeAnnotations("Add Sync Folder", false, false, false, false),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in SyncAddFolderInput) (*mcpSDK.CallToolResult, SyncFolderDTO, error) {
		if strings.TrimSpace(in.RootPath) == "" {
			return toolErrorResult("invalid_argument", "rootPath is required", nil), SyncFolderDTO{}, nil
		}
		exclusions := make([]core.SyncExclusionInput, 0, len(in.Exclusions))
		for _, ex := range in.Exclusions {
			kind, valid := parseExclusionKind(ex.Kind)
			if !valid {
				return toolErrorResult("invalid_argument", "exclusion kind must be 'dir', 'file', or 'glob'", nil), SyncFolderDTO{}, nil
			}
			if strings.TrimSpace(ex.Pattern) == "" {
				return toolErrorResult("invalid_argument", "exclusion pattern must not be empty", nil), SyncFolderDTO{}, nil
			}
			exclusions = append(exclusions, core.SyncExclusionInput{
				Kind:    kind,
				Pattern: ex.Pattern,
			})
		}

		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		view, err := syncCoord.AddSyncFolder(callCtx, core.AddSyncFolderInput{
			RootPath:   in.RootPath,
			Exclusions: exclusions,
		})
		if err != nil {
			return mapToolError[SyncFolderDTO](err, logf)
		}
		return nil, toSyncFolderDTO(view), nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "sync_set_folder_enabled",
		Description: "Enable or disable watching and reconciliation for a sync folder. Idempotent when already in the requested state.",
		Annotations: makeAnnotations("Set Sync Folder Enabled", false, false, true, false),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in SyncSetFolderEnabledInput) (*mcpSDK.CallToolResult, SyncFolderDTO, error) {
		folderID := strings.TrimSpace(in.FolderID)
		if folderID == "" {
			return toolErrorResult("invalid_argument", "folderId is required", nil), SyncFolderDTO{}, nil
		}
		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		view, err := syncCoord.SetSyncFolderEnabled(callCtx, folderID, in.Enabled)
		if err != nil {
			return mapToolError[SyncFolderDTO](err, logf)
		}
		return nil, toSyncFolderDTO(view), nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "sync_retry_folder",
		Description: "Trigger an asynchronous retry/rescan for a sync folder (e.g. after recovering a missing root directory) and return its current folder status.",
		Annotations: makeAnnotations("Retry Sync Folder", false, false, true, false),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in SyncRetryFolderInput) (*mcpSDK.CallToolResult, SyncFolderDTO, error) {
		folderID := strings.TrimSpace(in.FolderID)
		if folderID == "" {
			return toolErrorResult("invalid_argument", "folderId is required", nil), SyncFolderDTO{}, nil
		}
		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		if _, err := syncCoord.RetrySyncFolder(callCtx, folderID); err != nil {
			return mapToolError[SyncFolderDTO](err, logf)
		}
		view, err := syncCoord.GetSyncFolder(callCtx, folderID)
		if err != nil {
			return mapToolError[SyncFolderDTO](err, logf)
		}
		return nil, toSyncFolderDTO(view), nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "sync_remove_folder",
		Description: "Remove a sync folder configuration. By default (removeUnedited=false) existing linked resources are kept as manual resources; setting removeUnedited=true removes unedited auto-synced resources currently linked to the folder (edited resources and resources previously detached by exclusions are kept as manual). Returns both removedResourceIds and keptResourceIds.",
		Annotations: makeAnnotations("Remove Sync Folder", false, true, false, false),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in SyncRemoveFolderInput) (*mcpSDK.CallToolResult, SyncRemoveFolderOutput, error) {
		folderID := strings.TrimSpace(in.FolderID)
		if folderID == "" {
			return toolErrorResult("invalid_argument", "folderId is required", nil), SyncRemoveFolderOutput{}, nil
		}
		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		var removedIDs, keptIDs []string
		var err error
		if detailed, ok := syncCoord.(interface {
			RemoveSyncFolderDetailed(ctx context.Context, folderID string, removeUnedited bool) ([]string, []string, error)
		}); ok {
			removedIDs, keptIDs, err = detailed.RemoveSyncFolderDetailed(callCtx, folderID, in.RemoveUnedited)
		} else {
			removedIDs, err = syncCoord.RemoveSyncFolder(callCtx, folderID, in.RemoveUnedited)
		}
		if err != nil {
			return mapToolError[SyncRemoveFolderOutput](err, logf)
		}
		if removedIDs == nil {
			removedIDs = []string{}
		}
		if keptIDs == nil {
			keptIDs = []string{}
		}
		return nil, SyncRemoveFolderOutput{
			FolderID:           folderID,
			RemovedResourceIDs: removedIDs,
			KeptResourceIDs:    keptIDs,
		}, nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "sync_add_exclusion",
		Description: "Add a 'dir', 'file', or 'glob' exclusion rule to a sync folder. Idempotent if the rule already exists. Any already-imported auto-synced resources matching the new rule are detached from the folder and kept as manual resources (so subsequent sync_remove_folder with removeUnedited=true will not delete them).",
		Annotations: makeAnnotations("Add Sync Exclusion", false, false, true, false),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in SyncAddExclusionInput) (*mcpSDK.CallToolResult, SyncFolderDTO, error) {
		folderID := strings.TrimSpace(in.FolderID)
		if folderID == "" {
			return toolErrorResult("invalid_argument", "folderId is required", nil), SyncFolderDTO{}, nil
		}
		kind, valid := parseExclusionKind(in.Kind)
		if !valid {
			return toolErrorResult("invalid_argument", "kind must be 'dir', 'file', or 'glob'", nil), SyncFolderDTO{}, nil
		}
		if strings.TrimSpace(in.Pattern) == "" {
			return toolErrorResult("invalid_argument", "pattern is required", nil), SyncFolderDTO{}, nil
		}
		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		view, err := syncCoord.AddSyncExclusion(callCtx, folderID, kind, in.Pattern)
		if err != nil {
			return mapToolError[SyncFolderDTO](err, logf)
		}
		return nil, toSyncFolderDTO(view), nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "sync_remove_exclusion",
		Description: "Remove a single exclusion rule by exclusionId (from sync_list_folders) and trigger reconciliation.",
		Annotations: makeAnnotations("Remove Sync Exclusion", false, true, false, false),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in SyncRemoveExclusionInput) (*mcpSDK.CallToolResult, SyncFolderDTO, error) {
		exclusionID := strings.TrimSpace(in.ExclusionID)
		if exclusionID == "" {
			return toolErrorResult("invalid_argument", "exclusionId is required", nil), SyncFolderDTO{}, nil
		}
		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		view, err := syncCoord.RemoveSyncExclusion(callCtx, exclusionID)
		if err != nil {
			return mapToolError[SyncFolderDTO](err, logf)
		}
		return nil, toSyncFolderDTO(view), nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "sync_clear_deleted_file_exclusions",
		Description: "Clear all auto-generated deleted_file exclusions for a sync folder so previously deleted files can be re-imported on reconciliation.",
		Annotations: makeAnnotations("Clear Deleted File Exclusions", false, true, true, false),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in SyncClearDeletedFileExclusionsInput) (*mcpSDK.CallToolResult, SyncFolderDTO, error) {
		folderID := strings.TrimSpace(in.FolderID)
		if folderID == "" {
			return toolErrorResult("invalid_argument", "folderId is required", nil), SyncFolderDTO{}, nil
		}
		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		view, err := syncCoord.ClearDeletedFileExclusions(callCtx, folderID)
		if err != nil {
			return mapToolError[SyncFolderDTO](err, logf)
		}
		return nil, toSyncFolderDTO(view), nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "sync_confirm_folder_mass_delete",
		Description: "Confirm a paused mass-delete snapshot for a sync folder using the latest recoveryGeneration from sync_list_folders. Returns conflict with updated recoveryGeneration and pendingMassDeleteCount if stale.",
		Annotations: makeAnnotations("Confirm Sync Folder Mass Delete", false, true, false, false),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in SyncConfirmFolderMassDeleteInput) (*mcpSDK.CallToolResult, SyncConfirmFolderMassDeleteOutput, error) {
		folderID := strings.TrimSpace(in.FolderID)
		if folderID == "" {
			return toolErrorResult("invalid_argument", "folderId is required", nil), SyncConfirmFolderMassDeleteOutput{}, nil
		}
		if in.RecoveryGeneration <= 0 {
			return toolErrorResult("invalid_argument", "recoveryGeneration must be > 0", nil), SyncConfirmFolderMassDeleteOutput{}, nil
		}
		callCtx, cancel := context.WithTimeout(ctx, longToolCallTimeout)
		defer cancel()

		res, err := syncCoord.ConfirmSyncFolderMassDelete(callCtx, folderID, in.RecoveryGeneration)
		if err != nil {
			if errors.Is(err, core.ErrSyncRecoveryGenerationStale) {
				details := map[string]any{"folderId": folderID}
				if latest, gErr := syncCoord.GetSyncFolder(callCtx, folderID); gErr == nil {
					details["recoveryGeneration"] = latest.BreakerGeneration
					details["pendingMassDeleteCount"] = latest.BreakerMissingCount
				}
				return toolErrorResult("conflict", err.Error(), details), SyncConfirmFolderMassDeleteOutput{}, nil
			}
			return mapToolError[SyncConfirmFolderMassDeleteOutput](err, logf)
		}
		return nil, SyncConfirmFolderMassDeleteOutput{
			FolderID:     folderID,
			AddedCount:   len(res.AddedIDs),
			UpdatedCount: len(res.UpdatedIDs),
			RemovedCount: len(res.RemovedIDs),
			TrippedState: string(res.TrippedState),
		}, nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "sync_batch_add_exclusion_paths",
		Description: "Batch-add up to 200 local file or subdirectory paths inside a sync folder as manual exclusion rules (auto-classified as dir or file). Paths outside the root or missing on disk are skipped and counted.",
		Annotations: makeAnnotations("Batch Add Sync Exclusion Paths", false, false, true, false),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in SyncBatchAddExclusionPathsInput) (*mcpSDK.CallToolResult, SyncBatchAddExclusionPathsOutput, error) {
		folderID := strings.TrimSpace(in.FolderID)
		if folderID == "" {
			return toolErrorResult("invalid_argument", "folderId is required", nil), SyncBatchAddExclusionPathsOutput{}, nil
		}
		paths := dedupeTrimmedStrings(in.Paths)
		if len(paths) == 0 {
			return toolErrorResult("invalid_argument", "paths must contain at least one non-empty path", nil), SyncBatchAddExclusionPathsOutput{}, nil
		}
		if len(paths) > maxBatchExclusionPaths {
			return toolErrorResult("limit_exceeded", "paths exceeded maximum limit of 200 items", map[string]any{
				"limit":    maxBatchExclusionPaths,
				"provided": len(paths),
			}), SyncBatchAddExclusionPathsOutput{}, nil
		}
		release, ok := acquireHeavySem(heavySem)
		if !ok {
			return toolErrorResult("overloaded", "too many concurrent heavy operations; retry shortly", nil), SyncBatchAddExclusionPathsOutput{}, nil
		}
		defer release()

		callCtx, cancel := context.WithTimeout(ctx, longToolCallTimeout)
		defer cancel()

		res, err := syncCoord.AddSyncExclusionPaths(callCtx, folderID, paths)
		if err != nil {
			return mapToolError[SyncBatchAddExclusionPathsOutput](err, logf)
		}
		return nil, SyncBatchAddExclusionPathsOutput{
			Folder:              toSyncFolderDTO(res.Folder),
			AddedCount:          res.AddedCount,
			SkippedOutsideCount: res.SkippedOutsideCount,
			SkippedMissingCount: res.SkippedMissingCount,
		}, nil
	})
}
