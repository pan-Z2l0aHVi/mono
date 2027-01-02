package core

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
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

// RefreshSourceResult 描述来源刷新后的完整资源视图与探测明细。
type RefreshSourceResult struct {
	Resource   *ResourceView
	SourceType storage.SourceType
	Available  bool
	Outcome    ProbeOutcome
	Reason     string
}

// BackfillFingerprints 为库内已可用的文件 Source 补齐指纹。构造函数不再隐藏调度：
// 由装配层（main.go）决定何时在后台启动它。
func (s *Library) BackfillFingerprints(ctx context.Context) {
	s.ingest.fingerprints.Backfill(ctx)
}

// AddSource 为既有 Resource 补充备用入口；补充入口不应意外改变用户当前的首选入口，
// 也不应覆盖用户已维护的资源语义。
// 传入 WithUniqueLocation() 时在写事务内校验归一化位置唯一性（冲突返回 *LocationConflictError）。
func (s *Library) AddSource(
	ctx context.Context,
	resourceID string,
	srcType storage.SourceType,
	input string,
	opts ...CreateOption,
) (*ResourceView, error) {
	cfg := resolveCreateConfig(opts)
	// 归属目标的存在性是产品规则，不依赖外键约束兜底。
	if err := s.requireResource(ctx, resourceID); err != nil {
		return nil, err
	}

	location, outcome, err := s.prepareSourceInput(ctx, input, srcType, cfg.origin, sourceInputOptions{
		requireServableFile: false,
	})
	if err != nil {
		return nil, err
	}

	// 若目标资源当前仅剩唯一空 Source 占位，原位填充该空 Source（保留 is_preferred=1）避免遗留僵尸空行。
	existingByRes, err := s.sources.ListByResources(ctx, s.db.SqlDB(), []string{resourceID})
	if err != nil {
		return nil, err
	}
	var emptyOnlySourceID string
	if list := existingByRes[resourceID]; len(list) == 1 && list[0].Location == "" {
		emptyOnlySourceID = list[0].ID
	}

	var beforeTx func(tx *sql.Tx) error
	if cfg.enforceUniqueLocation {
		beforeTx = func(tx *sql.Tx) error {
			conflicts, err := s.findConflictingSourcesTx(ctx, tx, srcType, location, emptyOnlySourceID)
			if err != nil {
				return err
			}
			for _, c := range conflicts {
				if c.ResourceID == resourceID {
					return ErrDuplicateSourceOnResource
				}
			}
			if len(conflicts) > 0 {
				return s.buildLocationConflictErrorTx(ctx, tx, location, conflicts)
			}
			return nil
		}
	}

	writeReq := ingestWrite{
		mode:       ingestAppendSource,
		resourceID: resourceID,
		srcType:    srcType,
		location:   location,
		probe:      outcome,
		beforeTx:   beforeTx,
		afterTx: func(tx *sql.Tx, _ int64) error {
			if err := s.rss.MarkUserEditedIfRSS(ctx, tx, resourceID); err != nil {
				return err
			}
			return s.extStore.MarkUserEditedIfExtension(ctx, tx, resourceID)
		},
	}
	if emptyOnlySourceID != "" {
		writeReq.mode = ingestReplaceSource
		writeReq.sourceID = emptyOnlySourceID
		writeReq.afterCommit = func(ingestResult) {
			s.invalidateSourceThumbnails(emptyOnlySourceID)
			s.invalidateSourceRemoteImages(emptyOnlySourceID)
			s.clearMediaProbeState(emptyOnlySourceID)
		}
	}
	if _, err := s.ingest.write(ctx, writeReq); err != nil {
		return nil, err
	}

	s.resyncIndex()
	s.notifyLibraryChanged(LibraryChangeEvent{
		Scope:       LibraryChangeScopeResources,
		ResourceIDs: []string{resourceID},
		Origin:      cfg.origin,
	})
	return s.GetResource(ctx, resourceID)
}

// ReplaceSourceOptions 控制更换来源的目标类型、强制接管与本地文件可用性校验。
type ReplaceSourceOptions struct {
	// TargetType 留空时默认沿用原 Source 的类型。
	TargetType storage.SourceType
	// ForceTakeover 为 true 时，在同一事务内置空/移除占用同一位置的其他资源 Source。
	ForceTakeover bool
	// RequireServableFile 为 true 时，目标为本地文件但不可服务直接返回 ErrFileNotServable。
	RequireServableFile bool
}

// ReplaceSourceOutcome 携带更换后的当前资源视图及强行接管波及的原资源视图。
type ReplaceSourceOutcome struct {
	Resource           *ResourceView
	DisplacedResources []*ResourceView
	DisplacedSourceIDs []string
}

// ReplaceSource 用新输入替换同类型入口（兼容既有调用方）；强约束唯一性与本地文件可读性。
func (s *Library) ReplaceSource(ctx context.Context, sourceID string, input string, opts ...MutationOption) (*ResourceView, error) {
	res, err := s.ReplaceSourceWithOptions(ctx, sourceID, input, ReplaceSourceOptions{
		RequireServableFile: true,
	}, opts...)
	if err != nil {
		return nil, err
	}
	return res.Resource, nil
}

// ReplaceSourceWithOptions 支持同类型或跨类型（file <-> url）更换来源，继承资源全部应用内数据（不覆写标题），
// 并在全局唯一性约束下支持检测冲突或同事务强制接管。
func (s *Library) ReplaceSourceWithOptions(
	ctx context.Context,
	sourceID string,
	input string,
	cfg ReplaceSourceOptions,
	opts ...MutationOption,
) (*ReplaceSourceOutcome, error) {
	origin := resolveMutationOrigin(opts)
	existing, err := s.getSource(ctx, sourceID)
	if err != nil {
		return nil, err
	}
	targetType := cfg.TargetType
	if targetType == "" {
		targetType = existing.Type
	}
	location, outcome, err := s.prepareSourceInput(ctx, input, targetType, origin, sourceInputOptions{
		requireServableFile: cfg.RequireServableFile,
	})
	if err != nil {
		return nil, err
	}

	// 幂等保护：目标与当前 (type, location) 完全一致且非空时走同位置刷新，不误解除 sync_source_links。
	if existing.Location != "" && targetType == existing.Type && location == existing.Location {
		refreshRes, refreshErr := s.RefreshSource(ctx, sourceID, opts...)
		if refreshErr != nil {
			return nil, refreshErr
		}
		return &ReplaceSourceOutcome{Resource: refreshRes.Resource}, nil
	}

	// 若原 Source 为自动同步入口，用户显式更换为其他路径视为人工接管：
	// 解除 sync_source_links（失去全部同步链接则删 sync_resource_meta 转 manual=true），
	// 且仅当原路径非空且磁盘上仍可服务时才写 deleted_file 防回流（失效找回/空占位不写）。
	origServable := false
	if existing.Type == storage.SourceTypeFile && existing.Location != "" {
		if verdict, _ := ProbeFileServability(existing.Location); verdict == FileServable {
			origServable = true
		}
	}

	var detachedFolderIDs []string
	var displacedResourceIDs []string
	var displacedSourceIDs []string
	var sourceChangedEvents []SourceChangedHookEvent
	fpStore := storage.FingerprintStore{}

	if _, err := s.ingest.write(ctx, ingestWrite{
		mode:     ingestReplaceSource,
		sourceID: sourceID,
		srcType:  targetType,
		location: location,
		probe:    outcome,
		beforeTx: func(tx *sql.Tx) error {
			conflicts, findErr := s.findConflictingSourcesTx(ctx, tx, targetType, location, sourceID)
			if findErr != nil {
				return findErr
			}
			if len(conflicts) == 0 {
				return nil
			}
			for _, c := range conflicts {
				if c.ResourceID == existing.ResourceID {
					return ErrDuplicateSourceOnResource
				}
			}
			if !cfg.ForceTakeover {
				return s.buildLocationConflictErrorTx(ctx, tx, location, conflicts)
			}

			now := time.Now().UnixMilli()
			for _, c := range conflicts {
				count, cntErr := s.sources.CountByResource(ctx, tx, c.ResourceID)
				if cntErr != nil {
					return cntErr
				}
				if err := s.sources.DeleteMediaMeta(ctx, tx, c.ID); err != nil {
					return err
				}
				if err := fpStore.Delete(ctx, tx, c.ID); err != nil {
					return err
				}
				// 被接管的原同步来源：文件仍在库内（归属转移至当前资源），只解绑不写 deleted_file。
				if link, ok, lErr := s.sync.GetSourceLink(ctx, tx, c.ID); lErr != nil {
					return lErr
				} else if ok {
					detachedFolderIDs = append(detachedFolderIDs, link.FolderID)
					if err := s.sync.DeleteSourceLink(ctx, tx, c.ID); err != nil {
						return err
					}
				}
				if err := s.tombstoneAndUnbindRSSSourceTx(ctx, tx, c.ID, c.ResourceID, now); err != nil {
					return err
				}
				if extScopes, sErr := s.extStore.ListScopesBySource(ctx, tx, c.ID); sErr != nil {
					return sErr
				} else if len(extScopes) > 0 {
					if err := s.extStore.DeleteScopesBySource(ctx, tx, c.ID); err != nil {
						return err
					}
					sourceChangedEvents = append(sourceChangedEvents, SourceChangedHookEvent{
						Action:     "replaced",
						ResourceID: c.ResourceID,
						SourceID:   c.ID,
						Scopes:     extScopes,
					})
				}
				if err := s.extStore.MarkUserEditedIfExtension(ctx, tx, c.ResourceID); err != nil {
					return err
				}
				if count > 1 {
					if err := s.sources.Delete(ctx, tx, c.ID); err != nil {
						return err
					}
					if c.IsPreferred {
						nextID, nErr := s.sources.NextPreferredNonEmptyID(ctx, tx, c.ResourceID)
						if nErr != nil {
							return nErr
						}
						if err := s.sources.SetPreferred(ctx, tx, nextID, c.ResourceID, now); err != nil {
							return err
						}
					}
				} else {
					if err := s.sources.ClearToEmptyUnavailable(ctx, tx, c.ID, now); err != nil {
						return err
					}
				}
				displacedSourceIDs = append(displacedSourceIDs, c.ID)
				displacedResourceIDs = append(displacedResourceIDs, c.ResourceID)
			}
			return s.sync.CleanupOrphanResourceMeta(ctx, tx)
		},
		afterTx: func(tx *sql.Tx, now int64) error {
			if existing.Type == storage.SourceTypeFile && targetType != storage.SourceTypeFile {
				if err := fpStore.Delete(ctx, tx, sourceID); err != nil {
					return err
				}
			}
			if err := s.tombstoneAndUnbindRSSSourceTx(ctx, tx, sourceID, existing.ResourceID, now); err != nil {
				return err
			}
			if extScopes, sErr := s.extStore.ListScopesBySource(ctx, tx, sourceID); sErr != nil {
				return sErr
			} else if len(extScopes) > 0 {
				if err := s.extStore.DeleteScopesBySource(ctx, tx, sourceID); err != nil {
					return err
				}
				sourceChangedEvents = append(sourceChangedEvents, SourceChangedHookEvent{
					Action:     "replaced",
					ResourceID: existing.ResourceID,
					SourceID:   sourceID,
					Scopes:     extScopes,
				})
			}
			if err := s.extStore.MarkUserEditedIfExtension(ctx, tx, existing.ResourceID); err != nil {
				return err
			}
			link, ok, err := s.sync.GetSourceLink(ctx, tx, sourceID)
			if err != nil || !ok {
				return err
			}
			detachedFolderIDs = append(detachedFolderIDs, link.FolderID)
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
		afterCommit: func(ingestResult) {
			affectedSources := append([]string{sourceID}, displacedSourceIDs...)
			s.invalidateSourceThumbnails(affectedSources...)
			s.invalidateSourceRemoteImages(affectedSources...)
			for _, sid := range affectedSources {
				s.clearMediaProbeState(sid)
			}
		},
	}); err != nil {
		return nil, err
	}

	s.resyncIndex()
	for _, folderID := range dedupStrings(detachedFolderIDs) {
		s.emitSyncFolderChangedPostCommit(ctx, folderID)
	}
	uniqueDisplacedIDs := dedupStrings(displacedResourceIDs)
	changedResourceIDs := dedupStrings(append([]string{existing.ResourceID}, uniqueDisplacedIDs...))
	s.notifyLibraryChanged(LibraryChangeEvent{
		Scope:       LibraryChangeScopeResources,
		ResourceIDs: changedResourceIDs,
		Origin:      origin,
	})
	for _, ev := range sourceChangedEvents {
		s.emitSourceChanged(ctx, ev)
	}

	currentView, err := s.GetResource(ctx, existing.ResourceID)
	if err != nil {
		return nil, err
	}
	displacedViews := make([]*ResourceView, 0, len(uniqueDisplacedIDs))
	if len(uniqueDisplacedIDs) > 0 {
		if views, gErr := s.GetResourcesByIDs(ctx, uniqueDisplacedIDs); gErr == nil {
			for i := range views {
				v := views[i]
				displacedViews = append(displacedViews, &v)
			}
		}
	}
	return &ReplaceSourceOutcome{
		Resource:           currentView,
		DisplacedResources: displacedViews,
		DisplacedSourceIDs: displacedSourceIDs,
	}, nil
}

// RefreshSource 重新检查同一位置的可用性与展示信息，不改变 location，不回写 Resource 标题；
// 锁外探测后在写事务内二次校验位置/类型未发生并发漂移（漂移返回 ErrSourceLocationDrifted）。
func (s *Library) RefreshSource(ctx context.Context, sourceID string, opts ...MutationOption) (RefreshSourceResult, error) {
	origin := resolveMutationOrigin(opts)
	src, err := s.getSource(ctx, sourceID)
	if err != nil {
		return RefreshSourceResult{}, err
	}
	if src.Location == "" {
		return RefreshSourceResult{}, ErrEmptySourceLocation
	}

	outcome, probeErr := s.probeForOrigin(ctx, src.Location, src.Type, origin)
	if probeErr != nil {
		return RefreshSourceResult{}, probeErr
	}

	// 网络层错误（TLS reset / 连接重置 / 超时 / 临时 DNS 失败）无法判定死链：
	// 不覆盖既有 available 状态与元数据，返回独立 inconclusive 状态，待网络/代理恢复后刷新即可恢复为 true。
	if src.Type == storage.SourceTypeURL && outcome.outcome == ProbeOutcomeInconclusive {
		view, err := s.GetResource(ctx, src.ResourceID)
		if err != nil {
			return RefreshSourceResult{}, err
		}
		return RefreshSourceResult{
			Resource:   view,
			SourceType: src.Type,
			Available:  src.Available,
			Outcome:    ProbeOutcomeInconclusive,
			Reason:     "probe_inconclusive",
		}, nil
	}

	if _, err := s.ingest.write(ctx, ingestWrite{
		mode:          ingestRefreshSource,
		sourceID:      sourceID,
		probe:         outcome,
		mediaMetaMode: mediaMetaReplace,
		beforeTx: func(tx *sql.Tx) error {
			cur, err := s.sources.Get(ctx, tx, sourceID)
			if err != nil {
				return mapNotFound(err)
			}
			if cur.Location != src.Location || cur.Type != src.Type {
				return ErrSourceLocationDrifted
			}
			return nil
		},
	}); err != nil {
		return RefreshSourceResult{}, err
	}

	if src.Type == storage.SourceTypeFile && outcome.available() {
		s.ingest.fingerprints.Record(sourceID, src.Location)
	}
	s.clearMediaProbeState(sourceID)

	s.notifyLibraryChanged(LibraryChangeEvent{
		Scope:       LibraryChangeScopeResources,
		ResourceIDs: []string{src.ResourceID},
		Origin:      origin,
	})

	view, err := s.GetResource(ctx, src.ResourceID)
	if err != nil {
		return RefreshSourceResult{}, err
	}
	reason := ""
	if !outcome.available() {
		if src.Type == storage.SourceTypeFile {
			reason = "file_unavailable"
		} else {
			reason = "url_unreachable"
		}
	}
	return RefreshSourceResult{
		Resource:   view,
		SourceType: src.Type,
		Available:  outcome.available(),
		Outcome:    outcome.outcome,
		Reason:     reason,
	}, nil
}

// SetPreferredSource 设置首选入口：不能出现多个候选。
func (s *Library) SetPreferredSource(ctx context.Context, resourceID string, sourceID string, opts ...MutationOption) (*ResourceView, error) {
	now := time.Now().UnixMilli()
	err := s.db.WithTx(ctx, func(tx *sql.Tx) error {
		byRes, listErr := s.sources.ListByResources(ctx, tx, []string{resourceID})
		if listErr != nil {
			return listErr
		}
		var target *Source
		for i := range byRes[resourceID] {
			item := byRes[resourceID][i]
			if item.ID == sourceID {
				copyItem := item
				target = &copyItem
				break
			}
		}
		if target == nil {
			return ErrSourceNotFoundOnResource
		}
		if target.IsEmpty() {
			return ErrEmptySourceLocation
		}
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
	s.notifyLibraryChanged(LibraryChangeEvent{
		Scope:       LibraryChangeScopeResources,
		ResourceIDs: []string{resourceID},
		Origin:      resolveMutationOrigin(opts),
	})
	return s.GetResource(ctx, resourceID)
}

// RemoveSource 移除来源：Resource 必须保留至少一个入口；失去首选入口时按既有顺位延续访问路径。
func (s *Library) RemoveSource(ctx context.Context, sourceID string, opts ...MutationOption) (*ResourceView, error) {
	var resourceID string
	var affectedFolderID string
	var extScopes []storage.ExtensionResourceScopeModel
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

		if err := s.tombstoneAndUnbindRSSSourceTx(ctx, tx, sourceID, src.ResourceID, now); err != nil {
			return err
		}
		extScopes, err = s.extStore.ListScopesBySource(ctx, tx, sourceID)
		if err != nil {
			return err
		}
		if len(extScopes) > 0 {
			if err := s.extStore.DeleteScopesBySource(ctx, tx, sourceID); err != nil {
				return err
			}
		}
		if err := s.extStore.MarkUserEditedIfExtension(ctx, tx, src.ResourceID); err != nil {
			return err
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

	s.invalidateSourceRemoteImages(sourceID)
	s.clearMediaProbeState(sourceID)
	s.resyncIndex()
	if affectedFolderID != "" {
		s.emitSyncFolderChangedPostCommit(ctx, affectedFolderID)
	}
	s.notifyLibraryChanged(LibraryChangeEvent{
		Scope:       LibraryChangeScopeResources,
		ResourceIDs: []string{resourceID},
		Origin:      resolveMutationOrigin(opts),
	})
	if len(extScopes) > 0 {
		s.emitSourceChanged(ctx, SourceChangedHookEvent{
			Action:     "removed",
			ResourceID: resourceID,
			SourceID:   sourceID,
			Scopes:     extScopes,
		})
	}
	return s.GetResource(ctx, resourceID)
}

// ProbeURLSourceOnOpen 是打开详情时的短预算重新判定：与纳入/手动刷新的 10 秒预算分开，
// 前台交互不能等 10 秒。
//
// 与手动刷新的差别只在三态：Inconclusive（断网、超时、DNS 失败）不落库也不回读完整资源，
// 保留原值。一次断网不该把整片 URL 资源标成失效。
func (s *Library) ProbeURLSourceOnOpen(ctx context.Context, sourceID string, opts ...MutationOption) (URLProbeResult, error) {
	src, err := s.sources.Get(ctx, s.db.SqlDB(), sourceID)
	if err != nil {
		return URLProbeResult{Outcome: ProbeOutcomeInconclusive}, mapNotFound(err)
	}
	if src.Type != storage.SourceTypeURL {
		return URLProbeResult{Outcome: ProbeOutcomeInconclusive}, ErrOnlyURLSourceRefreshable
	}
	if src.Location == "" {
		return URLProbeResult{Source: src, Outcome: ProbeOutcomeInconclusive}, nil
	}

	fetchCtx, cancel := context.WithTimeout(ctx, probeBudgetOnOpen)
	defer cancel()

	kind := ResourceKindForSource(src)
	mediaKind := kind == storage.ResourceKindImage || kind == storage.ResourceKindVideo || kind == storage.ResourceKindAudio
	if mediaKind && !MediaMetaBackfillEligibleForSource(kind, src.Location, sourceContentType(src)) {
		return URLProbeResult{Source: src, Outcome: ProbeOutcomeInconclusive}, nil
	}
	now := time.Now()
	if mediaKind && s.onOpenProbeSuppressed(sourceID, now) {
		return URLProbeResult{Source: src, Outcome: ProbeOutcomeInconclusive}, nil
	}

	meta, reachability, _ := s.ingest.fetcher.FetchURL(fetchCtx, src.Location)
	outcome := probeOutcomeFrom(reachability)

	if outcome == ProbeOutcomeInconclusive {
		return URLProbeResult{Source: src, Outcome: outcome}, nil
	}

	// 探测未取回元数据时保留既有展示信息：打开抽屉不该顺手抹掉已知标题。
	metadataJSON := src.MetadataJSON
	fields := MetaFields(0)
	var probed MediaMeta
	var artwork []byte
	if meta != nil {
		kind = resourceKindForURLParts(src.Location, meta.ContentType)
		mediaKind = kind == storage.ResourceKindImage || kind == storage.ResourceKindVideo || kind == storage.ResourceKindAudio
		fields = ExpectedMetaFields(kind)
		probed = filterMediaMeta(MediaMeta{
			Width:      meta.MediaWidth,
			Height:     meta.MediaHeight,
			DurationMs: meta.DurationMs,
		}, fields)
		if kind == storage.ResourceKindAudio {
			artwork = meta.Artwork
		}
		if bytes, err := json.Marshal(meta); err == nil {
			metadataJSON = string(bytes)
		}
	}

	current := MediaMeta{Width: src.Width, Height: src.Height, DurationMs: src.DurationMs}
	availabilityChanged := (reachability == remote.ReachabilityAvailable) != src.Available
	metadataChanged := metadataJSON != src.MetadataJSON
	fieldsAdded := mediaMetaAdds(fields, current, probed)

	wrote := false
	drifted := false
	if availabilityChanged || metadataChanged || fieldsAdded {
		if _, err := s.ingest.write(ctx, ingestWrite{
			mode:          ingestRefreshSource,
			sourceID:      sourceID,
			probe:         probeOutcome{outcome: probeOutcomeFrom(reachability), metadataJSON: metadataJSON, media: probed},
			mediaMetaMode: mediaMetaFill,
			beforeTx: func(tx *sql.Tx) error {
				cur, gErr := s.sources.Get(ctx, tx, sourceID)
				if gErr != nil {
					return mapNotFound(gErr)
				}
				if cur.Location == "" || cur.Location != src.Location || cur.Type != src.Type {
					return ErrSourceLocationDrifted
				}
				return nil
			},
		}); err != nil {
			if errors.Is(err, ErrSourceLocationDrifted) {
				drifted = true
			} else {
				return URLProbeResult{Outcome: outcome}, err
			}
		} else {
			s.clearOnOpenProbeMiss(sourceID)
			wrote = true
		}
	} else if mediaKind {
		s.markOnOpenProbeMiss(sourceID, now)
	}
	if drifted {
		return URLProbeResult{Source: src, Outcome: ProbeOutcomeInconclusive}, nil
	}
	if len(artwork) > 0 {
		if cur, gErr := s.sources.Get(ctx, s.db.SqlDB(), sourceID); gErr == nil && cur.Location != "" && cur.Location == src.Location && cur.Type == src.Type {
			if saved := s.ingest.saveURLArtwork(ctx, sourceID, src.Location, artwork); saved {
				wrote = true
			}
		}
	}

	if !wrote {
		return URLProbeResult{Source: src, Outcome: outcome}, nil
	}
	s.clearOnOpenProbeMiss(sourceID)
	s.notifyLibraryChanged(LibraryChangeEvent{
		Scope:       LibraryChangeScopeResources,
		ResourceIDs: []string{src.ResourceID},
		Origin:      resolveMutationOrigin(opts),
	})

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

// ReportSourceMediaMeta 懒回写前端或媒体管线观测到的展示字段。
// 只在后端仍缺该字段时补齐；location 与当前 Source 不一致的迟到事件直接丢弃。
func (s *Library) ReportSourceMediaMeta(ctx context.Context, sourceID string, location string, width int, height int, durationMs int64) error {
	if sourceID == "" || (width <= 0 && height <= 0 && durationMs <= 0) {
		return nil
	}
	return s.db.WithTx(ctx, func(tx *sql.Tx) error {
		src, err := s.sources.Get(ctx, tx, sourceID)
		if err != nil {
			return mapNotFound(err)
		}
		if src.Location != location {
			return nil
		}
		kind := ResourceKindForSource(src)
		fields := ExpectedMetaFieldsForSource(src, kind)
		meta := filterMediaMeta(MediaMeta{Width: width, Height: height, DurationMs: durationMs}, fields)
		return s.sources.FillMediaMetaMissing(ctx, tx, sourceID, meta.Width, meta.Height, meta.DurationMs, time.Now().UnixMilli())
	})
}

// tombstoneAndUnbindRSSSourceTx 在替换或移除单个 Source 时，先为其关联的 RSS 条目写墓碑防回流，
// 再解绑该 Source 的 rss_item_links，并将对应 RSS 新建资源标为 user_edited=1。
func (s *Library) tombstoneAndUnbindRSSSourceTx(ctx context.Context, tx *sql.Tx, sourceID string, resourceID string, now int64) error {
	rssLinks, err := s.rss.ListItemLinksBySource(ctx, tx, sourceID)
	if err != nil {
		return err
	}
	for _, link := range rssLinks {
		if err := s.rss.InsertTombstoneOrIgnore(ctx, tx, link.FeedID, link.ItemKey, now); err != nil {
			return err
		}
	}
	if len(rssLinks) > 0 {
		if err := s.rss.DeleteItemLinksBySource(ctx, tx, sourceID); err != nil {
			return err
		}
	}
	if err := s.rss.MarkUserEditedIfRSS(ctx, tx, resourceID); err != nil {
		return err
	}
	return s.extStore.MarkUserEditedIfExtension(ctx, tx, resourceID)
}

// RestoreSourceInput 描述批量找回失效来源的单项输入：
// Snapshot 非空走扫描恢复（ReplaceScannedFileSource），否则按 TargetType/Location 执行非强占替换。
type RestoreSourceInput struct {
	SourceID   string
	TargetType storage.SourceType
	Location   string
	Snapshot   string
}

// RestoreSourceResult 描述批量找回按输入下标对齐的单项结算结果；单项冲突或错误均不阻断其余项。
type RestoreSourceResult struct {
	Index     int
	SourceID  string
	Resource  *ResourceView
	Conflicts []SourceLocationConflict
	Err       error
}

// RestoreSources 批量找回失效入口：逐项顺序执行以避免同批内位置冲突竞态，
// 明确禁止 ForceTakeover；单条冲突记入 Conflicts，单条错误记入 Err，均不阻断整批。
func (s *Library) RestoreSources(ctx context.Context, inputs []RestoreSourceInput, opts ...MutationOption) ([]RestoreSourceResult, error) {
	results := make([]RestoreSourceResult, 0, len(inputs))
	for index, input := range inputs {
		if err := ctx.Err(); err != nil {
			return results, err
		}
		results = append(results, s.restoreSourceOne(ctx, index, input, opts...))
		if ctxErr := ctx.Err(); ctxErr != nil {
			return results, ctxErr
		}
	}
	return results, nil
}

func (s *Library) restoreSourceOne(ctx context.Context, index int, input RestoreSourceInput, opts ...MutationOption) RestoreSourceResult {
	result := RestoreSourceResult{
		Index:    index,
		SourceID: strings.TrimSpace(input.SourceID),
	}
	if result.SourceID == "" {
		result.Err = errors.New("source id is required")
		return result
	}
	if strings.TrimSpace(input.Location) == "" {
		result.Err = errors.New("location is required")
		return result
	}
	applyErr := func(err error) RestoreSourceResult {
		var conflictErr *LocationConflictError
		if errors.As(err, &conflictErr) {
			conflicts := make([]SourceLocationConflict, len(conflictErr.Conflicts))
			copy(conflicts, conflictErr.Conflicts)
			result.Conflicts = conflicts
			return result
		}
		result.Err = err
		return result
	}
	snapshot := strings.TrimSpace(input.Snapshot)
	if snapshot != "" {
		view, err := s.ReplaceScannedFileSource(ctx, result.SourceID, input.Location, snapshot, opts...)
		if err != nil {
			return applyErr(err)
		}
		result.Resource = view
		return result
	}
	outcome, err := s.ReplaceSourceWithOptions(ctx, result.SourceID, input.Location, ReplaceSourceOptions{
		TargetType:          input.TargetType,
		ForceTakeover:       false,
		RequireServableFile: true,
	}, opts...)
	if err != nil {
		return applyErr(err)
	}
	result.Resource = outcome.Resource
	return result
}
