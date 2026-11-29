package core

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

// URLProbeResult 是打开详情时短预算探测 URL 可用性的返回结果。
// Outcome == ProbeOutcomeInconclusive 时不落库也不回读完整资源（Resource 为 nil）。
type URLProbeResult struct {
	Source   Source
	Outcome  ProbeOutcome
	Resource *ResourceView
}

// BackfillFingerprints 为库内已可用的文件 Source 补齐指纹。构造函数不再隐藏调度：
// 由装配层（main.go）决定何时在后台启动它。
func (s *Library) BackfillFingerprints(ctx context.Context) {
	s.ingest.fingerprints.Backfill(ctx)
}

// AddSource 为既有 Resource 补充备用入口；补充入口不应意外改变用户当前的首选入口，
// 也不应覆盖用户已维护的资源语义。
//
// 三个变更方法共享同一编排：归一化 → 存在性检查 → 探测 → 写入 → 对账监听 → 回读完整资源视图。
// 存在性检查必须先于探测：URL 探测最多阻塞 10 秒，不能在不存在的目标上白等。
func (s *Library) AddSource(ctx context.Context, resourceID string, srcType storage.SourceType, input string) (*ResourceView, error) {
	location, err := s.ingest.normalizeInput(input, srcType)
	if err != nil {
		return nil, err
	}
	// 归属目标的存在性是产品规则，不依赖外键约束兜底。
	if err := s.requireResource(ctx, resourceID); err != nil {
		return nil, err
	}

	outcome := s.ingest.probe(ctx, location, srcType)
	if _, err := s.ingest.write(ctx, ingestWrite{
		mode:       ingestAppendSource,
		resourceID: resourceID,
		srcType:    srcType,
		location:   location,
		probe:      outcome,
	}); err != nil {
		return nil, fmt.Errorf("failed to add %s source: %w", sourceTypeLabel(srcType), err)
	}

	s.resyncIndex()
	return s.GetResource(ctx, resourceID)
}

// ReplaceSource 用新输入找回失效入口，保留其身份、顺位与首选角色；它不是同位置刷新。
// 类型由存量行派生：行是类型的权威，替换不会把文件入口变成 URL 入口。
func (s *Library) ReplaceSource(ctx context.Context, sourceID string, input string) (*ResourceView, error) {
	existing, err := s.getSource(ctx, sourceID)
	if err != nil {
		return nil, err
	}
	location, err := s.ingest.normalizeInput(input, existing.Type)
	if err != nil {
		return nil, err
	}

	outcome := s.ingest.probe(ctx, location, existing.Type)
	// 若原 Source 为自动同步入口，用户显式 ReplaceSource 视为人工接管：
	// 解除 sync_source_links（失去全部同步链接则删 sync_resource_meta 转 manual=true），
	// 且仅当原路径在磁盘上仍可服务时才写 deleted_file 防回流（失效找回场景不写）。
	origServable := false
	if existing.Type == storage.SourceTypeFile {
		if verdict, _ := ProbeFileServability(existing.Location); verdict == FileServable {
			origServable = true
		}
	}
	var detachedFolderID string
	if _, err := s.ingest.write(ctx, ingestWrite{
		mode:     ingestReplaceSource,
		sourceID: sourceID,
		srcType:  existing.Type,
		location: location,
		probe:    outcome,
		afterTx: func(tx *sql.Tx, now int64) error {
			link, ok, err := s.sync.GetSourceLink(ctx, tx, sourceID)
			if err != nil || !ok {
				return err
			}
			detachedFolderID = link.FolderID
			if origServable {
				if folder, fErr := s.sync.GetFolder(ctx, tx, link.FolderID); fErr == nil {
					if rel, relOK := SyncRelativePath(folder.RootPath, existing.Location); relOK {
						if err := s.insertDeletedFileExclusionTx(ctx, tx, link.FolderID, rel, now); err != nil {
							return err
						}
					}
				}
			}
			if err := s.sync.DeleteSourceLink(ctx, tx, sourceID); err != nil {
				return err
			}
			return s.sync.CleanupOrphanResourceMeta(ctx, tx)
		},
	}); err != nil {
		return nil, fmt.Errorf("failed to replace source: %w", err)
	}

	s.resyncIndex()
	if detachedFolderID != "" {
		s.notifySyncFolderChanged(detachedFolderID)
	}
	return s.GetResource(ctx, existing.ResourceID)
}

// RefreshSource 仅在用户明确请求时重新检查同一位置的可用性与展示信息，不改变 location，
// 不回写 Resource 标题（AGENTS.md「Resource 标题」）。类型由存量行派生；
// 文件入口可用时同时记录指纹。
func (s *Library) RefreshSource(ctx context.Context, sourceID string) (*ResourceView, error) {
	src, err := s.getSource(ctx, sourceID)
	if err != nil {
		return nil, err
	}

	outcome := s.ingest.probe(ctx, src.Location, src.Type)
	if _, err := s.ingest.write(ctx, ingestWrite{
		mode:     ingestRefreshSource,
		sourceID: sourceID,
		probe:    outcome,
	}); err != nil {
		return nil, err
	}

	if src.Type == storage.SourceTypeFile && outcome.available {
		s.ingest.fingerprints.Record(sourceID, src.Location)
	}
	return s.GetResource(ctx, src.ResourceID)
}

func sourceTypeLabel(srcType storage.SourceType) string {
	if srcType == storage.SourceTypeURL {
		return "URL"
	}
	return string(srcType)
}

// 首选入口是用户的明确选择，不能出现多个候选。
func (s *Library) SetPreferredSource(ctx context.Context, resourceID string, sourceID string) (*ResourceView, error) {
	now := time.Now().UnixMilli()
	err := s.db.WithTx(ctx, func(tx *sql.Tx) error {
		// 先清除旧选择，维持唯一首选的不变量。
		if err := s.sources.ClearPreferred(ctx, tx, resourceID, now); err != nil {
			return err
		}
		err := s.sources.SetPreferred(ctx, tx, sourceID, resourceID, now)
		if errors.Is(err, storage.ErrSourceNotFound) {
			return ErrSourceNotFoundOnResource
		}
		return err
	})
	if err != nil {
		return nil, err
	}
	return s.GetResource(ctx, resourceID)
}

// Resource 必须保留至少一个入口；失去首选入口时按既有顺位延续访问路径。
func (s *Library) RemoveSource(ctx context.Context, sourceID string) (*ResourceView, error) {
	var resourceID string
	var affectedFolderID string
	now := time.Now().UnixMilli()
	err := s.db.WithTx(ctx, func(tx *sql.Tx) error {
		src, err := s.sources.Get(ctx, tx, sourceID)
		if err != nil {
			return mapNotFound(err)
		}
		resourceID = src.ResourceID

		count, err := s.sources.CountByResource(ctx, tx, src.ResourceID)
		if err != nil {
			return err
		}
		if count <= 1 {
			return ErrCannotRemoveOnlySource
		}

		// 若被删 Source 为自动同步入口，先记录 deleted_file 再删除，并在失去全部同步链接时清理 sync_resource_meta。
		if link, ok, err := s.sync.GetSourceLink(ctx, tx, sourceID); err != nil {
			return err
		} else if ok {
			affectedFolderID = link.FolderID
			if folder, fErr := s.sync.GetFolder(ctx, tx, link.FolderID); fErr == nil {
				if rel, relOK := SyncRelativePath(folder.RootPath, src.Location); relOK {
					if err := s.insertDeletedFileExclusionTx(ctx, tx, link.FolderID, rel, now); err != nil {
						return err
					}
				}
			}
		}

		if err := s.sources.Delete(ctx, tx, sourceID); err != nil {
			return err
		}
		if err := s.sync.CleanupOrphanResourceMeta(ctx, tx); err != nil {
			return err
		}

		if src.IsPreferred {
			// 以既有顺位恢复默认入口，避免引入新的猜测。
			nextPreferredID, err := s.sources.NextPreferredID(ctx, tx, src.ResourceID)
			if err != nil {
				return err
			}
			return s.sources.SetPreferred(ctx, tx, nextPreferredID, src.ResourceID, now)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}

	s.resyncIndex()
	if affectedFolderID != "" {
		s.notifySyncFolderChanged(affectedFolderID)
	}
	return s.GetResource(ctx, resourceID)
}

// ProbeURLSourceOnOpen 是打开详情时的短预算重新判定：与纳入/手动刷新的 10 秒预算分开，
// 前台交互不能等 10 秒。
//
// 与手动刷新的差别只在三态：Inconclusive（断网、超时、DNS 失败）不落库也不回读完整资源，
// 保留原值。一次断网不该把整片 URL 资源标成失效。
func (s *Library) ProbeURLSourceOnOpen(ctx context.Context, sourceID string) (URLProbeResult, error) {
	src, err := s.sources.Get(ctx, s.db.SqlDB(), sourceID)
	if err != nil {
		return URLProbeResult{Outcome: ProbeOutcomeInconclusive}, mapNotFound(err)
	}
	if src.Type != storage.SourceTypeURL {
		return URLProbeResult{Outcome: ProbeOutcomeInconclusive}, ErrOnlyURLSourceRefreshable
	}

	fetchCtx, cancel := context.WithTimeout(ctx, probeBudgetOnOpen)
	defer cancel()
	meta, reachability, _ := s.ingest.fetcher.FetchURL(fetchCtx, src.Location)
	outcome := probeOutcomeFrom(reachability)

	if outcome == ProbeOutcomeInconclusive {
		return URLProbeResult{Source: src, Outcome: outcome}, nil
	}

	// 探测未取回元数据时保留既有展示信息：打开抽屉不该顺手抹掉已知标题。
	metadataJSON := src.MetadataJSON
	if meta != nil {
		if bytes, err := json.Marshal(meta); err == nil {
			metadataJSON = string(bytes)
		}
	}
	if _, err := s.ingest.write(ctx, ingestWrite{
		mode:     ingestRefreshSource,
		sourceID: sourceID,
		probe:    probeOutcome{available: reachability == remote.ReachabilityAvailable, metadataJSON: metadataJSON},
	}); err != nil {
		return URLProbeResult{Outcome: outcome}, err
	}

	view, err := s.GetResource(ctx, src.ResourceID)
	if err != nil {
		return URLProbeResult{Outcome: outcome}, err
	}
	updated := src
	for _, candidate := range view.Sources {
		if candidate.ID == sourceID {
			updated = candidate
			break
		}
	}
	return URLProbeResult{Source: updated, Outcome: outcome, Resource: view}, nil
}

func (s *Library) getSource(ctx context.Context, sourceID string) (Source, error) {
	src, err := s.sources.Get(ctx, s.db.SqlDB(), sourceID)
	if err != nil {
		return Source{}, mapNotFound(err)
	}
	return src, nil
}

// 写入归属前确认目标 Resource 存在，返回用户可见的哨兵文案而非 SQL 错误。
func (s *Library) requireResource(ctx context.Context, resourceID string) error {
	exists, err := s.resources.Exists(ctx, s.db.SqlDB(), resourceID)
	if err != nil {
		return err
	}
	if !exists {
		return ErrResourceNotFound
	}
	return nil
}
