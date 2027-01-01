package mcp

import (
	"context"
	"strings"

	mcpSDK "github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

func acquireHeavySem(sem chan struct{}) (release func(), ok bool) {
	if sem == nil {
		return func() {}, true
	}
	select {
	case sem <- struct{}{}:
		return func() { <-sem }, true
	default:
		return nil, false
	}
}

func registerLibraryWriteTools(
	srv *mcpSDK.Server,
	lib LibraryMutator,
	heavySem chan struct{},
	logf func(format string, args ...any),
) {
	if lib == nil {
		return
	}

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "library_create_resource",
		Description: "Create a new resource in the local Interweave library from a local file path or http/https URL. Returns conflict with existingResourceId if the normalized location already exists.",
		Annotations: makeAnnotations("Create Library Resource", false, false, false, true),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in CreateResourceInput) (*mcpSDK.CallToolResult, ResourceDetailDTO, error) {
		srcType := storage.SourceType(strings.TrimSpace(in.SourceType))
		if srcType != storage.SourceTypeFile && srcType != storage.SourceTypeURL {
			return toolErrorResult("invalid_argument", "sourceType must be 'file' or 'url'", nil), ResourceDetailDTO{}, nil
		}
		if strings.TrimSpace(in.Location) == "" {
			return toolErrorResult("invalid_argument", "location is required", nil), ResourceDetailDTO{}, nil
		}

		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		view, err := lib.CreateResource(callCtx, core.CreateResourceInput{
			Kind:         srcType,
			Location:     in.Location,
			InitialTitle: in.Title,
			Note:         in.Note,
			Tags:         in.Tags,
		}, core.WithOrigin(core.MutationOriginMCP), core.WithUniqueLocation())
		if err != nil {
			return mapToolError[ResourceDetailDTO](err, logf)
		}
		return nil, toResourceDetailDTO(*view), nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "library_batch_create_resources",
		Description: "Batch-import local files (directories expanded recursively) and http/https URLs into the Interweave library using an array of {sourceType, location, title?, note?, tags?} item objects. Fails fast with limit_exceeded if expanded count exceeds 100. Non-existent file paths are created as unavailable placeholders (available=false); duplicate locations within the batch or library are reported in skipped. Partial item failures return isError=false with structured created/skipped/failed details.",
		Annotations: makeAnnotations("Batch Create Library Resources", false, false, false, true),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in BatchCreateResourcesInput) (*mcpSDK.CallToolResult, BatchCreateResourcesOutput, error) {
		if len(in.Items) == 0 {
			return toolErrorResult("invalid_argument", "items must not be empty", nil), BatchCreateResourcesOutput{}, nil
		}
		items := make([]core.CreateResourceInput, 0, len(in.Items))
		for _, item := range in.Items {
			srcType := storage.SourceType(strings.TrimSpace(item.SourceType))
			if srcType != storage.SourceTypeFile && srcType != storage.SourceTypeURL {
				return toolErrorResult("invalid_argument", "each item sourceType must be 'file' or 'url'", nil), BatchCreateResourcesOutput{}, nil
			}
			if strings.TrimSpace(item.Location) == "" {
				return toolErrorResult("invalid_argument", "each item location is required", nil), BatchCreateResourcesOutput{}, nil
			}
			items = append(items, core.CreateResourceInput{
				Kind:         srcType,
				Location:     item.Location,
				InitialTitle: item.Title,
				Note:         item.Note,
				Tags:         item.Tags,
			})
		}

		release, ok := acquireHeavySem(heavySem)
		if !ok {
			return toolErrorResult("overloaded", "too many concurrent heavy operations; retry shortly", nil), BatchCreateResourcesOutput{}, nil
		}
		defer release()

		callCtx, cancel := context.WithTimeout(ctx, longToolCallTimeout)
		defer cancel()

		summary, err := lib.CreateResourcesBounded(callCtx, items, maxBatchCreateItems, core.WithOrigin(core.MutationOriginMCP))
		if err != nil {
			return mapToolError[BatchCreateResourcesOutput](err, logf)
		}
		if summary.LimitExceeded {
			return toolErrorResult("limit_exceeded", "batch expansion exceeded maximum limit of 100 items", map[string]any{
				"limit":        maxBatchCreateItems,
				"atLeastCount": summary.ExpandedCount,
				"truncated":    true,
			}), BatchCreateResourcesOutput{}, nil
		}

		out := BatchCreateResourcesOutput{
			Created:       make([]BatchCreatedDTO, len(summary.Created)),
			Skipped:       make([]BatchSkippedDTO, len(summary.Skipped)),
			Failed:        make([]BatchFailedDTO, len(summary.Failed)),
			ExpandedCount: summary.ExpandedCount,
		}
		for i, c := range summary.Created {
			out.Created[i] = BatchCreatedDTO{
				Index:    c.Index,
				Location: redactLocationIfURL(c.Location),
				Resource: toResourceSummaryDTO(*c.View),
			}
		}
		for i, s := range summary.Skipped {
			out.Skipped[i] = BatchSkippedDTO{
				Index:              s.Index,
				Location:           redactLocationIfURL(s.Location),
				ExistingResourceID: s.ExistingResourceID,
				Reason:             s.Reason,
			}
		}
		for i, f := range summary.Failed {
			code, msg := classifyBatchFailedItem(f, logf)
			out.Failed[i] = BatchFailedDTO{
				Index:    f.Index,
				Location: redactLocationIfURL(f.Location),
				Code:     code,
				Message:  msg,
			}
		}
		return nil, out, nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "library_update_resource",
		Description: "Atomically update a resource's title, note, and/or semantic tags in a single transaction. Omitted or null fields stay unchanged; empty string clears note; empty array clears tags; empty title is rejected. Full tags replacement is mutually exclusive with addTags/removeTags.",
		Annotations: makeAnnotations("Update Library Resource", false, true, false, false),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in UpdateResourceInput) (*mcpSDK.CallToolResult, ResourceDetailDTO, error) {
		id := strings.TrimSpace(in.ID)
		if id == "" {
			return toolErrorResult("invalid_argument", "id is required", nil), ResourceDetailDTO{}, nil
		}
		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		view, err := lib.UpdateResource(callCtx, id, core.UpdateResourceInput{
			Title:      in.Title,
			Note:       in.Note,
			Tags:       in.Tags,
			AddTags:    in.AddTags,
			RemoveTags: in.RemoveTags,
		}, core.WithOrigin(core.MutationOriginMCP))
		if err != nil {
			return mapToolError[ResourceDetailDTO](err, logf)
		}
		return nil, toResourceDetailDTO(*view), nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "library_delete_resource",
		Description: "Delete a resource record from the Interweave library (does not delete external files on disk).",
		Annotations: makeAnnotations("Delete Library Resource", false, true, false, false),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in DeleteResourceInput) (*mcpSDK.CallToolResult, DeleteResourceOutput, error) {
		id := strings.TrimSpace(in.ID)
		if id == "" {
			return toolErrorResult("invalid_argument", "id is required", nil), DeleteResourceOutput{}, nil
		}
		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		if err := lib.DeleteResource(callCtx, id, core.WithOrigin(core.MutationOriginMCP)); err != nil {
			return mapToolError[DeleteResourceOutput](err, logf)
		}
		return nil, DeleteResourceOutput{DeletedID: id}, nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "library_add_source",
		Description: "Add a secondary local file or http/https URL source to an existing resource. Returns conflict with existingResourceId if the normalized location already exists.",
		Annotations: makeAnnotations("Add Resource Source", false, false, false, true),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in AddSourceInput) (*mcpSDK.CallToolResult, ResourceDetailDTO, error) {
		resourceID := strings.TrimSpace(in.ResourceID)
		if resourceID == "" {
			return toolErrorResult("invalid_argument", "resourceId is required", nil), ResourceDetailDTO{}, nil
		}
		srcType := storage.SourceType(strings.TrimSpace(in.SourceType))
		if srcType != storage.SourceTypeFile && srcType != storage.SourceTypeURL {
			return toolErrorResult("invalid_argument", "sourceType must be 'file' or 'url'", nil), ResourceDetailDTO{}, nil
		}
		if strings.TrimSpace(in.Location) == "" {
			return toolErrorResult("invalid_argument", "location is required", nil), ResourceDetailDTO{}, nil
		}
		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		view, err := lib.AddSource(callCtx, resourceID, srcType, in.Location, core.WithOrigin(core.MutationOriginMCP), core.WithUniqueLocation())
		if err != nil {
			return mapToolError[ResourceDetailDTO](err, logf)
		}
		return nil, toResourceDetailDTO(*view), nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "library_replace_source",
		Description: "Replace an existing source's location in-place while preserving its ID, order, and preferred status. Local files must exist and be readable; returns conflict if the normalized location is already used by another resource unless forceTakeover=true (which displaces the conflicting source on other resources and returns displacedResourceIds).",
		Annotations: makeAnnotations("Replace Resource Source", false, true, false, true),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in ReplaceSourceInput) (*mcpSDK.CallToolResult, ReplaceSourceOutput, error) {
		sourceID := strings.TrimSpace(in.SourceID)
		if sourceID == "" {
			return toolErrorResult("invalid_argument", "sourceId is required", nil), ReplaceSourceOutput{}, nil
		}
		if strings.TrimSpace(in.Location) == "" {
			return toolErrorResult("invalid_argument", "location is required", nil), ReplaceSourceOutput{}, nil
		}
		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		if !in.ForceTakeover {
			view, err := lib.ReplaceSource(callCtx, sourceID, in.Location, core.WithOrigin(core.MutationOriginMCP))
			if err != nil {
				return mapToolError[ReplaceSourceOutput](err, logf)
			}
			return nil, ReplaceSourceOutput{
				ResourceDetailDTO: toResourceDetailDTO(*view),
			}, nil
		}

		outcome, err := lib.ReplaceSourceWithOptions(callCtx, sourceID, in.Location, core.ReplaceSourceOptions{
			ForceTakeover:       true,
			RequireServableFile: true,
		}, core.WithOrigin(core.MutationOriginMCP))
		if err != nil {
			return mapToolError[ReplaceSourceOutput](err, logf)
		}
		var displaced []string
		for _, r := range outcome.DisplacedResources {
			if r != nil && r.Resource.ID != "" {
				displaced = append(displaced, r.Resource.ID)
			}
		}
		return nil, ReplaceSourceOutput{
			ResourceDetailDTO:    toResourceDetailDTO(*outcome.Resource),
			DisplacedResourceIDs: displaced,
		}, nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "library_set_preferred_source",
		Description: "Set the preferred source for a resource. Idempotent when the source is already preferred.",
		Annotations: makeAnnotations("Set Preferred Source", false, false, true, false),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in SetPreferredSourceInput) (*mcpSDK.CallToolResult, ResourceDetailDTO, error) {
		resourceID := strings.TrimSpace(in.ResourceID)
		sourceID := strings.TrimSpace(in.SourceID)
		if resourceID == "" || sourceID == "" {
			return toolErrorResult("invalid_argument", "resourceId and sourceId are required", nil), ResourceDetailDTO{}, nil
		}
		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		view, err := lib.SetPreferredSource(callCtx, resourceID, sourceID, core.WithOrigin(core.MutationOriginMCP))
		if err != nil {
			return mapToolError[ResourceDetailDTO](err, logf)
		}
		return nil, toResourceDetailDTO(*view), nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "library_remove_source",
		Description: "Remove a source from a resource. Forbidden if it is the last remaining source (returns constraint_violation). Automatically promotes the next source if the preferred source is removed and returns the updated resource.",
		Annotations: makeAnnotations("Remove Resource Source", false, true, false, false),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in RemoveSourceInput) (*mcpSDK.CallToolResult, ResourceDetailDTO, error) {
		sourceID := strings.TrimSpace(in.SourceID)
		if sourceID == "" {
			return toolErrorResult("invalid_argument", "sourceId is required", nil), ResourceDetailDTO{}, nil
		}
		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		view, err := lib.RemoveSource(callCtx, sourceID, core.WithOrigin(core.MutationOriginMCP))
		if err != nil {
			return mapToolError[ResourceDetailDTO](err, logf)
		}
		return nil, toResourceDetailDTO(*view), nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "library_refresh_source",
		Description: "Refresh availability and display metadata for a source. Automatically dispatches local file check or SSRF-safe URL probe based on the source type.",
		Annotations: makeAnnotations("Refresh Resource Source", false, false, true, true),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in RefreshSourceInput) (*mcpSDK.CallToolResult, RefreshSourceOutput, error) {
		sourceID := strings.TrimSpace(in.SourceID)
		if sourceID == "" {
			return toolErrorResult("invalid_argument", "sourceId is required", nil), RefreshSourceOutput{}, nil
		}
		release, ok := acquireHeavySem(heavySem)
		if !ok {
			return toolErrorResult("overloaded", "too many concurrent heavy operations; retry shortly", nil), RefreshSourceOutput{}, nil
		}
		defer release()

		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		res, err := lib.RefreshSource(callCtx, sourceID, core.WithOrigin(core.MutationOriginMCP))
		if err != nil {
			return mapToolError[RefreshSourceOutput](err, logf)
		}
		return nil, RefreshSourceOutput{
			SourceType: string(res.SourceType),
			Available:  res.Available,
			Outcome:    string(res.Outcome),
			Reason:     res.Reason,
			Resource:   toResourceDetailDTO(*res.Resource),
		}, nil
	})
	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "library_delete_tag",
		Description: "Delete a semantic tag by tagId. Returns conflict with resourceCount if the tag is still attached to resources unless force=true is passed.",
		Annotations: makeAnnotations("Delete Semantic Tag", false, true, false, false),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in DeleteTagInput) (*mcpSDK.CallToolResult, DeleteTagOutput, error) {
		tagID := strings.TrimSpace(in.TagID)
		if tagID == "" {
			return toolErrorResult("invalid_argument", "tagId is required", nil), DeleteTagOutput{}, nil
		}
		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		res, err := lib.DeleteTag(callCtx, tagID, in.Force, core.WithOrigin(core.MutationOriginMCP))
		if err != nil {
			return mapToolError[DeleteTagOutput](err, logf)
		}
		return nil, DeleteTagOutput{
			DeletedID:             res.DeletedID,
			DetachedResourceCount: res.DetachedResourceCount,
		}, nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "library_rename_tag",
		Description: "Rename a semantic tag in place by tagId, preserving its id, color, and createdAt. Returns conflict with existingTagId if another tag already has that normalized name.",
		Annotations: makeAnnotations("Rename Semantic Tag", false, false, true, false),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in RenameTagInput) (*mcpSDK.CallToolResult, TagDTO, error) {
		tagID := strings.TrimSpace(in.TagID)
		if tagID == "" {
			return toolErrorResult("invalid_argument", "tagId is required", nil), TagDTO{}, nil
		}
		if strings.TrimSpace(in.Name) == "" {
			return toolErrorResult("invalid_argument", "name is required", nil), TagDTO{}, nil
		}
		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		tag, err := lib.RenameTag(callCtx, tagID, in.Name, core.WithOrigin(core.MutationOriginMCP))
		if err != nil {
			return mapToolError[TagDTO](err, logf)
		}
		return nil, TagDTO{
			ID:        tag.ID,
			Name:      tag.Name,
			Color:     string(tag.Color),
			CreatedAt: tag.CreatedAt,
		}, nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "library_merge_tags",
		Description: "Atomically merge one or more source tags (sourceTagIds) into targetTagId, reassigning all resource associations and deleting the source tags.",
		Annotations: makeAnnotations("Merge Semantic Tags", false, true, false, false),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in MergeTagsInput) (*mcpSDK.CallToolResult, MergeTagsOutput, error) {
		targetID := strings.TrimSpace(in.TargetTagID)
		if targetID == "" {
			return toolErrorResult("invalid_argument", "targetTagId is required", nil), MergeTagsOutput{}, nil
		}
		if len(in.SourceTagIDs) == 0 {
			return toolErrorResult("invalid_argument", "sourceTagIds must not be empty", nil), MergeTagsOutput{}, nil
		}
		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		res, err := lib.MergeTags(callCtx, in.SourceTagIDs, targetID, core.WithOrigin(core.MutationOriginMCP))
		if err != nil {
			return mapToolError[MergeTagsOutput](err, logf)
		}
		return nil, MergeTagsOutput{
			TargetTag: TagDTO{
				ID:        res.TargetTag.ID,
				Name:      res.TargetTag.Name,
				Color:     string(res.TargetTag.Color),
				CreatedAt: res.TargetTag.CreatedAt,
			},
			MergedTagIDs:    res.MergedTagIDs,
			ReassignedCount: res.ReassignedCount,
		}, nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "library_batch_add_tags",
		Description: "Batch-add one or more semantic tags to up to 200 resources in a single transaction. Missing IDs are reported in failedItems and unavailable resources in skippedUnavailableIds without aborting the batch.",
		Annotations: makeAnnotations("Batch Add Tags to Resources", false, false, true, false),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in BatchTagMutationInput) (*mcpSDK.CallToolResult, BatchTagMutationOutput, error) {
		return executeBatchTagMutation(ctx, lib.BatchAddTagsToResources, in, heavySem, logf)
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "library_batch_remove_tags",
		Description: "Batch-remove one or more semantic tags from up to 200 resources in a single transaction. Protected tags are skipped and reported in skippedProtectedTags; unavailable resources are reported in skippedUnavailableIds.",
		Annotations: makeAnnotations("Batch Remove Tags from Resources", false, false, true, false),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in BatchTagMutationInput) (*mcpSDK.CallToolResult, BatchTagMutationOutput, error) {
		return executeBatchTagMutation(ctx, lib.BatchRemoveTagsFromResources, in, heavySem, logf)
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "library_batch_delete_resources",
		Description: "Batch-delete up to 200 resource records from the Interweave library (does not delete external files on disk). Missing IDs are treated as idempotent successes in deletedIds.",
		Annotations: makeAnnotations("Batch Delete Library Resources", false, true, true, false),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in BatchDeleteResourcesInput) (*mcpSDK.CallToolResult, BatchDeleteResourcesOutput, error) {
		ids := dedupeTrimmedStrings(in.ResourceIDs)
		if len(ids) == 0 {
			return toolErrorResult("invalid_argument", "resourceIds must contain at least one non-empty resource ID", nil), BatchDeleteResourcesOutput{}, nil
		}
		if len(ids) > maxBatchResourceIDs {
			return toolErrorResult("limit_exceeded", "resourceIds exceeded maximum limit of 200 items", map[string]any{
				"limit":    maxBatchResourceIDs,
				"provided": len(ids),
			}), BatchDeleteResourcesOutput{}, nil
		}
		release, ok := acquireHeavySem(heavySem)
		if !ok {
			return toolErrorResult("overloaded", "too many concurrent heavy operations; retry shortly", nil), BatchDeleteResourcesOutput{}, nil
		}
		defer release()

		callCtx, cancel := context.WithTimeout(ctx, longToolCallTimeout)
		defer cancel()

		res, err := lib.DeleteResources(callCtx, ids, core.WithOrigin(core.MutationOriginMCP))
		if err != nil {
			return mapToolError[BatchDeleteResourcesOutput](err, logf)
		}
		deletedIDs := res.DeletedIDs
		if deletedIDs == nil {
			deletedIDs = []string{}
		}
		failed := make([]BatchDeleteFailureDTO, len(res.FailedItems))
		for i, item := range res.FailedItems {
			code, msg := classifyDomainError(item.Err, logf, "mcp batch delete")
			failed[i] = BatchDeleteFailureDTO{
				ResourceID: item.ID,
				Code:       code,
				Message:    msg,
			}
		}
		return nil, BatchDeleteResourcesOutput{
			DeletedIDs:  deletedIDs,
			FailedItems: failed,
		}, nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "library_batch_restore_sources",
		Description: "Batch-restore up to 100 unavailable or moved sources sequentially without forceTakeover. Supports scan snapshot recovery for file sources. Structural input validation errors (e.g. empty sourceId/location, invalid targetType, or snapshot on a url item) reject the whole batch with invalid_argument; per-item domain errors and location conflicts are reported individually without aborting the batch.",
		Annotations: makeAnnotations("Batch Restore Resource Sources", false, true, false, true),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in BatchRestoreSourcesInput) (*mcpSDK.CallToolResult, BatchRestoreSourcesOutput, error) {
		if len(in.Items) == 0 {
			return toolErrorResult("invalid_argument", "items must not be empty", nil), BatchRestoreSourcesOutput{}, nil
		}
		if len(in.Items) > maxBatchRestoreItems {
			return toolErrorResult("limit_exceeded", "items exceeded maximum limit of 100 items", map[string]any{
				"limit":    maxBatchRestoreItems,
				"provided": len(in.Items),
			}), BatchRestoreSourcesOutput{}, nil
		}
		coreInputs := make([]core.RestoreSourceInput, 0, len(in.Items))
		for _, item := range in.Items {
			sourceID := strings.TrimSpace(item.SourceID)
			if sourceID == "" {
				return toolErrorResult("invalid_argument", "each item sourceId is required", nil), BatchRestoreSourcesOutput{}, nil
			}
			targetType := storage.SourceType(strings.TrimSpace(item.TargetType))
			if targetType != storage.SourceTypeFile && targetType != storage.SourceTypeURL {
				return toolErrorResult("invalid_argument", "each item targetType must be 'file' or 'url'", nil), BatchRestoreSourcesOutput{}, nil
			}
			if strings.TrimSpace(item.Location) == "" {
				return toolErrorResult("invalid_argument", "each item location is required", nil), BatchRestoreSourcesOutput{}, nil
			}
			snapshot := strings.TrimSpace(item.Snapshot)
			if snapshot != "" && targetType != storage.SourceTypeFile {
				return toolErrorResult("invalid_argument", "snapshot is only valid when targetType is 'file'", nil), BatchRestoreSourcesOutput{}, nil
			}
			coreInputs = append(coreInputs, core.RestoreSourceInput{
				SourceID:   sourceID,
				TargetType: targetType,
				Location:   item.Location,
				Snapshot:   snapshot,
			})
		}

		release, ok := acquireHeavySem(heavySem)
		if !ok {
			return toolErrorResult("overloaded", "too many concurrent heavy operations; retry shortly", nil), BatchRestoreSourcesOutput{}, nil
		}
		defer release()

		callCtx, cancel := context.WithTimeout(ctx, longToolCallTimeout)
		defer cancel()

		coreResults, err := lib.RestoreSources(callCtx, coreInputs, core.WithOrigin(core.MutationOriginMCP))
		if err != nil {
			return mapToolError[BatchRestoreSourcesOutput](err, logf)
		}
		out := BatchRestoreSourcesOutput{
			Results: make([]BatchRestoreSourceItemOutput, 0, len(coreResults)),
		}
		for _, r := range coreResults {
			itemOut := BatchRestoreSourceItemOutput{
				Index:    r.Index,
				SourceID: r.SourceID,
			}
			switch {
			case r.Err != nil:
				code, msg := classifyDomainError(r.Err, logf, "mcp batch restore")
				itemOut.ErrorCode = code
				itemOut.ErrorMessage = msg
				out.FailedCount++
			case len(r.Conflicts) > 0:
				conflicts := make([]SourceLocationConflictDTO, len(r.Conflicts))
				for i, c := range r.Conflicts {
					conflicts[i] = SourceLocationConflictDTO{
						ResourceID:    c.ResourceID,
						ResourceTitle: c.ResourceTitle,
						SourceID:      c.SourceID,
						Location:      redactLocationIfURL(c.Location),
					}
				}
				itemOut.Conflicts = conflicts
				out.ConflictCount++
			case r.Resource != nil:
				detail := toResourceDetailDTO(*r.Resource)
				itemOut.Resource = &detail
				out.SucceededCount++
			default:
				itemOut.ErrorCode = "internal_error"
				itemOut.ErrorMessage = "restore returned no result"
				out.FailedCount++
			}
			out.Results = append(out.Results, itemOut)
		}
		return nil, out, nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "library_probe_url_source",
		Description: "Probe a URL source with a short budget to re-check availability (available, unavailable, or inconclusive). When inconclusive, no database state is modified.",
		Annotations: makeAnnotations("Probe URL Source", false, false, true, true),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in ProbeURLSourceInput) (*mcpSDK.CallToolResult, ProbeURLSourceOutput, error) {
		sourceID := strings.TrimSpace(in.SourceID)
		if sourceID == "" {
			return toolErrorResult("invalid_argument", "sourceId is required", nil), ProbeURLSourceOutput{}, nil
		}
		release, ok := acquireHeavySem(heavySem)
		if !ok {
			return toolErrorResult("overloaded", "too many concurrent heavy operations; retry shortly", nil), ProbeURLSourceOutput{}, nil
		}
		defer release()

		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		res, err := lib.ProbeURLSourceOnOpen(callCtx, sourceID, core.WithOrigin(core.MutationOriginMCP))
		if err != nil {
			return mapToolError[ProbeURLSourceOutput](err, logf)
		}
		out := ProbeURLSourceOutput{
			Outcome: string(res.Outcome),
		}
		if res.Outcome == core.ProbeOutcomeInconclusive {
			out.Message = "probe was inconclusive; existing availability state preserved"
			return nil, out, nil
		}
		if res.Resource != nil {
			detail := toResourceDetailDTO(*res.Resource)
			out.Resource = &detail
		}
		return nil, out, nil
	})
}

func executeBatchTagMutation(
	ctx context.Context,
	fn func(ctx context.Context, resourceIDs []string, tagNames []string, opts ...core.MutationOption) (core.BatchTagMutationResult, error),
	in BatchTagMutationInput,
	heavySem chan struct{},
	logf func(format string, args ...any),
) (*mcpSDK.CallToolResult, BatchTagMutationOutput, error) {
	resourceIDs := dedupeTrimmedStrings(in.ResourceIDs)
	if len(resourceIDs) == 0 {
		return toolErrorResult("invalid_argument", "resourceIds must contain at least one non-empty resource ID", nil), BatchTagMutationOutput{}, nil
	}
	if len(resourceIDs) > maxBatchResourceIDs {
		return toolErrorResult("limit_exceeded", "resourceIds exceeded maximum limit of 200 items", map[string]any{
			"limit":    maxBatchResourceIDs,
			"provided": len(resourceIDs),
		}), BatchTagMutationOutput{}, nil
	}
	tagNames := dedupeTrimmedStrings(in.TagNames)
	if len(tagNames) == 0 {
		return toolErrorResult("invalid_argument", "tagNames must contain at least one non-empty tag name", nil), BatchTagMutationOutput{}, nil
	}
	if len(tagNames) > maxBatchTagNames {
		return toolErrorResult("limit_exceeded", "tagNames exceeded maximum limit of 50 items", map[string]any{
			"limit":    maxBatchTagNames,
			"provided": len(tagNames),
		}), BatchTagMutationOutput{}, nil
	}

	release, ok := acquireHeavySem(heavySem)
	if !ok {
		return toolErrorResult("overloaded", "too many concurrent heavy operations; retry shortly", nil), BatchTagMutationOutput{}, nil
	}
	defer release()

	callCtx, cancel := context.WithTimeout(ctx, longToolCallTimeout)
	defer cancel()

	res, err := fn(callCtx, resourceIDs, tagNames, core.WithOrigin(core.MutationOriginMCP))
	if err != nil {
		return mapToolError[BatchTagMutationOutput](err, logf)
	}

	updated := make([]ResourceSummaryDTO, len(res.UpdatedResources))
	for i, v := range res.UpdatedResources {
		updated[i] = toResourceSummaryDTO(v)
	}
	failed := make([]BatchTagMutationFailureDTO, len(res.FailedResources))
	for i, f := range res.FailedResources {
		itemErr := f.Err
		if itemErr == nil && f.Error == core.ErrResourceNotFound.Error() {
			itemErr = core.ErrResourceNotFound
		}
		code, msg := classifyDomainError(itemErr, logf, "mcp batch tag")
		failed[i] = BatchTagMutationFailureDTO{
			ResourceID: f.ResourceID,
			Code:       code,
			Message:    msg,
		}
	}
	skippedUnavail := res.SkippedUnavailableIDs
	if skippedUnavail == nil {
		skippedUnavail = []string{}
	}
	skippedProtected := res.SkippedProtectedTags
	if skippedProtected == nil {
		skippedProtected = []string{}
	}
	return nil, BatchTagMutationOutput{
		UpdatedResources:      updated,
		UpdatedCount:          len(updated),
		FailedItems:           failed,
		SkippedUnavailableIDs: skippedUnavail,
		SkippedProtectedTags:  skippedProtected,
	}, nil
}
