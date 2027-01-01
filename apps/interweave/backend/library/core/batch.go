package core

import (
	"context"
	"database/sql"
	"errors"
	"os"
	"strings"
	"sync"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/normalize"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

// DefaultCreateConcurrency 是批量纳入的默认并发度。
//
// 每条 URL 纳入的主要耗时在元数据抓取的网络往返（单条预算 10s），DB 写入由
// storage.WithTx 的互斥锁串行化，因此并发主要并行化网络段而不是写段。取 8 是
// 「明显快于串行、又不至于让目标站点/本地连接池承压」的折中，实测方法见 PR 说明。
const DefaultCreateConcurrency = 8

// CreateResourceBatchResult 是批量纳入中单项的结算：成功回读视图，失败带回原因。
type CreateResourceBatchResult struct {
	Index int
	View  *ResourceView
	Err   error
}

// BatchCreatedItem 描述有界批量导入中单条创建成功的条目。
type BatchCreatedItem struct {
	Index    int
	Location string
	View     *ResourceView
}

// BatchSkippedItem 描述有界批量导入中因重复位置等原因跳过的条目。
type BatchSkippedItem struct {
	Index              int
	Location           string
	ExistingResourceID string
	Reason             string
}

// BatchFailedItem 描述有界批量导入中单条失败的条目（保留原始领域/上下文错误，由上层映射协议错误码）。
type BatchFailedItem struct {
	Index    int
	Location string
	Err      error
}

// BatchCreateSummary 描述有界批量导入的聚合结果。
type BatchCreateSummary struct {
	Created       []BatchCreatedItem
	Skipped       []BatchSkippedItem
	Failed        []BatchFailedItem
	ExpandedCount int
	LimitExceeded bool
}

// CreateResourceBatch 并发纳入一批 Resource；单条失败不影响其余项。
//
// onResult 在每项结算时立即回调（顺序为完成顺序，不是输入顺序），供上层推送进度。
// ctx 取消后不再启动新项：已开始的项按各自结果结算，未开始的项以 ctx 错误返回，
// 调用方据此区分「已取消」与「失败」。
// 全部 worker 结束后，若有成功创建的资源，统一执行 1 次监听对账并发射 1 条合并 library:changed。
func (s *Library) CreateResourceBatch(
	ctx context.Context,
	inputs []CreateResourceInput,
	concurrency int,
	onResult func(CreateResourceBatchResult),
	opts ...MutationOption,
) []CreateResourceBatchResult {
	results := make([]CreateResourceBatchResult, len(inputs))
	if len(inputs) == 0 {
		return results
	}
	origin := resolveMutationOrigin(opts)
	if concurrency <= 0 {
		concurrency = DefaultCreateConcurrency
	}
	workers := min(concurrency, len(inputs))
	jobs := make(chan int)
	var wg sync.WaitGroup
	wg.Add(workers)
	for range workers {
		go func() {
			defer wg.Done()
			for index := range jobs {
				if err := ctx.Err(); err != nil {
					results[index] = CreateResourceBatchResult{Index: index, Err: err}
					if onResult != nil {
						onResult(results[index])
					}
					continue
				}
				view, err := s.createResourceNoNotify(ctx, inputs[index], createConfig{
					origin:                origin,
					enforceUniqueLocation: true,
				})
				results[index] = CreateResourceBatchResult{Index: index, View: view, Err: err}
				if onResult != nil {
					onResult(results[index])
				}
			}
		}()
	}
	for index := range inputs {
		jobs <- index
	}
	close(jobs)
	wg.Wait()

	createdIDs := make([]string, 0, len(results))
	anyTags := false
	for i, r := range results {
		if r.Err == nil && r.View != nil {
			createdIDs = append(createdIDs, r.View.Resource.ID)
			if len(inputs[i].Tags) > 0 {
				anyTags = true
			}
		}
	}
	if len(createdIDs) > 0 {
		s.resyncIndex()
		scope := LibraryChangeScopeResources
		if anyTags {
			scope = LibraryChangeScopeAll
		}
		s.notifyLibraryChanged(LibraryChangeEvent{
			Scope:       scope,
			ResourceIDs: createdIDs,
			Origin:      origin,
		})
	}
	return results
}

// CreateResourcesBounded 执行有界同步批量创建：
//   - 目录展开后（去重前）按 limit+1 早停校验，超限立即返回 LimitExceeded=true；
//   - 逐项独立事务提交并内置唯一性去重不变量，重复 location 归入 Skipped（附 existingResourceId），单条失败不阻断其余项；
//   - defer 中统一执行 1 次 resyncIndex()，并在有成功创建项时发射 1 条聚合 library:changed。
func (s *Library) CreateResourcesBounded(
	ctx context.Context,
	items []CreateResourceInput,
	limit int,
	opts ...MutationOption,
) (BatchCreateSummary, error) {
	origin := resolveMutationOrigin(opts)
	if limit <= 0 {
		limit = 100
	}
	summary := BatchCreateSummary{
		Created: make([]BatchCreatedItem, 0),
		Skipped: make([]BatchSkippedItem, 0),
		Failed:  make([]BatchFailedItem, 0),
	}
	if len(items) == 0 {
		return summary, nil
	}

	// 展开 file 目录并计算去重前总条目数，命中 limit+1 立即早停。
	expanded := make([]CreateResourceInput, 0, min(len(items), limit+1))
	for _, item := range items {
		if err := ctx.Err(); err != nil {
			return summary, err
		}
		if item.Kind == storage.SourceTypeFile {
			// 若路径是目录，使用有界展开。
			if normPath, err := normalize.FilePath(item.Location); err == nil {
				if info, statErr := os.Stat(normPath); statErr == nil && info.IsDir() {
					remaining := limit - len(expanded)
					// remaining == 0 时仍需以 maxCollect=1 探测目录是否真实含可导入文件，避免空目录误报超限。
					exp, exceeded, expErr := s.expandImportPaths(ctx, []string{normPath}, remaining+1)
					if expErr != nil {
						return summary, expErr
					}
					for _, f := range exp.Files {
						expanded = append(expanded, CreateResourceInput{
							Kind:     storage.SourceTypeFile,
							Location: f,
							Note:     item.Note,
							Tags:     item.Tags,
						})
					}
					if exceeded || len(expanded) > limit {
						summary.ExpandedCount = len(expanded)
						summary.LimitExceeded = true
						return summary, nil
					}
					continue
				}
			}
		}
		expanded = append(expanded, item)
		if len(expanded) > limit {
			summary.ExpandedCount = len(expanded)
			summary.LimitExceeded = true
			return summary, nil
		}
	}
	summary.ExpandedCount = len(expanded)

	createdIDs := make([]string, 0, len(expanded))
	anyTags := false
	defer func() {
		if len(createdIDs) > 0 {
			s.resyncIndex()
			scope := LibraryChangeScopeResources
			if anyTags {
				scope = LibraryChangeScopeAll
			}
			s.notifyLibraryChanged(LibraryChangeEvent{
				Scope:       scope,
				ResourceIDs: createdIDs,
				Origin:      origin,
			})
		}
	}()

	// Phase 1: 并行执行无 DB 写副作用的归一化与可用性/媒体探测（按 DefaultCreateConcurrency=8 有界并发）。
	type preparedEntry struct {
		location string
		outcome  probeOutcome
		err      error
	}
	prepared := make([]preparedEntry, len(expanded))
	workers := min(DefaultCreateConcurrency, len(expanded))
	jobs := make(chan int, len(expanded))
	for i := range expanded {
		jobs <- i
	}
	close(jobs)

	var wg sync.WaitGroup
	wg.Add(workers)
	for range workers {
		go func() {
			defer wg.Done()
			for idx := range jobs {
				if err := ctx.Err(); err != nil {
					prepared[idx] = preparedEntry{err: err}
					continue
				}
				// 与 createResourceNoNotify 保持一致：创建允许缺失本地文件落库为 available=false，而非返回 ErrFileNotServable。
				loc, outcome, err := s.prepareSourceInput(ctx, expanded[idx].Location, expanded[idx].Kind, origin, sourceInputOptions{
					requireServableFile: false,
				})
				prepared[idx] = preparedEntry{location: loc, outcome: outcome, err: err}
			}
		}()
	}
	wg.Wait()

	// Phase 2: 按输入确定性顺序独立事务落库（保证同批重复位置、返回顺序与既有契约完全一致）。
	for idx, entry := range expanded {
		if err := ctx.Err(); err != nil {
			summary.Failed = append(summary.Failed, BatchFailedItem{
				Index:    idx,
				Location: entry.Location,
				Err:      err,
			})
			continue
		}
		prep := prepared[idx]
		if prep.err != nil {
			summary.Failed = append(summary.Failed, BatchFailedItem{
				Index:    idx,
				Location: entry.Location,
				Err:      prep.err,
			})
			continue
		}
		defaultTitle := prep.outcome.defaultTitle
		if trimmed := strings.TrimSpace(entry.InitialTitle); trimmed != "" {
			defaultTitle = trimmed
		}
		res, err := s.ingest.write(ctx, ingestWrite{
			mode:         ingestNewResource,
			defaultTitle: defaultTitle,
			note:         entry.Note,
			srcType:      entry.Kind,
			location:     prep.location,
			probe:        prep.outcome,
			tagNames:     entry.Tags,
			beforeTx: func(tx *sql.Tx) error {
				conflicts, findErr := s.findConflictingSourcesTx(ctx, tx, entry.Kind, prep.location, "")
				if findErr != nil {
					return findErr
				}
				if len(conflicts) > 0 {
					return s.buildLocationConflictErrorTx(ctx, tx, prep.location, conflicts)
				}
				return nil
			},
		})
		if err != nil {
			var conflictErr *LocationConflictError
			if errors.As(err, &conflictErr) {
				summary.Skipped = append(summary.Skipped, BatchSkippedItem{
					Index:              idx,
					Location:           conflictErr.Location,
					ExistingResourceID: conflictErr.ExistingResourceID,
					Reason:             "duplicate_location",
				})
				continue
			}
			summary.Failed = append(summary.Failed, BatchFailedItem{
				Index:    idx,
				Location: entry.Location,
				Err:      err,
			})
			continue
		}
		view, err := s.GetResource(ctx, res.resourceID)
		if err != nil {
			summary.Failed = append(summary.Failed, BatchFailedItem{
				Index:    idx,
				Location: entry.Location,
				Err:      err,
			})
			continue
		}
		createdIDs = append(createdIDs, view.Resource.ID)
		if len(entry.Tags) > 0 {
			anyTags = true
		}
		summary.Created = append(summary.Created, BatchCreatedItem{
			Index:    idx,
			Location: entry.Location,
			View:     view,
		})
	}

	return summary, nil
}

// DeleteResourceFailure 描述批量删除中单个资源失败的原始错误（按输入去重后的顺序记录）。
type DeleteResourceFailure struct {
	ID  string
	Err error
}

// DeleteResourcesResult 描述批量删除的结构化结果：删除成功（含原本已不存在）的 ID 与失败明细。
type DeleteResourcesResult struct {
	DeletedIDs  []string
	FailedItems []DeleteResourceFailure
}

// DeleteResources 批量删除 Resource：按输入顺序去重后逐条调用 DeleteResource，
// 保留事务、事件、deleted_file 排除、RSS tombstone、孤儿标签清理与 MutationOption 语义；
// 单条失败不阻断其余项，ErrResourceNotFound 按幂等成功计入 DeletedIDs。
func (s *Library) DeleteResources(ctx context.Context, resourceIDs []string, opts ...MutationOption) (DeleteResourcesResult, error) {
	result := DeleteResourcesResult{
		DeletedIDs:  make([]string, 0, len(resourceIDs)),
		FailedItems: make([]DeleteResourceFailure, 0),
	}
	seen := make(map[string]struct{}, len(resourceIDs))
	for _, resourceID := range resourceIDs {
		if err := ctx.Err(); err != nil {
			return result, err
		}
		if _, duplicated := seen[resourceID]; duplicated {
			continue
		}
		seen[resourceID] = struct{}{}

		err := s.DeleteResource(ctx, resourceID, opts...)
		if ctxErr := ctx.Err(); ctxErr != nil {
			return result, ctxErr
		}
		switch {
		case err == nil, errors.Is(err, ErrResourceNotFound):
			result.DeletedIDs = append(result.DeletedIDs, resourceID)
		default:
			result.FailedItems = append(result.FailedItems, DeleteResourceFailure{
				ID:  resourceID,
				Err: err,
			})
		}
	}
	return result, nil
}
