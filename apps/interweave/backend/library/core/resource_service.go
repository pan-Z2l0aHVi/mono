package core

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/id"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

// PreparedFilePreview 是待添加文件的稳定位置、权威展示分类与短期媒体预览授权。
type PreparedFilePreview struct {
	Location     string
	Kind         storage.ResourceKind
	Token        string
	MediaURL     string
	ThumbnailURL string
}

// ResourceLocationMatch 是「库内已有同一入口」的命中项，只带确认框需要的字段。
type ResourceLocationMatch struct {
	ResourceID string
	Title      string
	Location   string
}

func isHTTPURLInput(raw string) bool {
	trimmed := strings.ToLower(strings.TrimSpace(raw))
	return strings.HasPrefix(trimmed, "http://") || strings.HasPrefix(trimmed, "https://")
}

// 规范化待添加文件或网络链接并复用 Resource 展示分类；支持缩略图的媒体/文档在已注入预览存储时授予短期预览 token。
// PendingURLThumbnailKind 判定待预览 HTTP(S) URL 的资源类型及是否允许生成后端缩略图。
// 同步纯本地判定：基于 URL 扩展名与 PDF 规则，不触发网络探测。
func PendingURLThumbnailKind(location string) (storage.ResourceKind, bool) {
	probeSrc := storage.SourceModel{Type: storage.SourceTypeURL, Location: location}
	kind := ResourceKindForSource(probeSrc)
	if URLPDFThumbnailAllowed(probeSrc) {
		return storage.ResourceKindDocument, true
	}
	allowed := kind == storage.ResourceKindImage ||
		kind == storage.ResourceKindVideo ||
		kind == storage.ResourceKindAudio
	return kind, allowed
}

func (s *Library) PrepareFilePreview(inputPath string) (PreparedFilePreview, error) {
	return s.PrepareFilePreviewContext(context.Background(), inputPath)
}

// PrepareFilePreviewContext 在 PrepareFilePreview 基础上透传调用上下文，供无扩展名 HTTP(S) URL 做可取消的并发读头探测。
func (s *Library) PrepareFilePreviewContext(ctx context.Context, inputPath string) (PreparedFilePreview, error) {
	if isHTTPURLInput(inputPath) {
		location, err := s.ingest.normalizeInput(inputPath, storage.SourceTypeURL)
		if err != nil {
			return PreparedFilePreview{}, err
		}
		kind, allowed := PendingURLThumbnailKind(location)
		if !allowed && kind == storage.ResourceKindWeb && s.urlProber != nil {
			probedKind, probedAllowed := s.urlProber.Probe(ctx, location)
			if probedKind != storage.ResourceKindWeb {
				kind = probedKind
			}
			if probedAllowed {
				allowed = true
			}
		}
		prepared := PreparedFilePreview{Location: location, Kind: kind}
		if allowed && s.previews != nil {
			token, _, thumbnailURL, err := s.previews.Register(location)
			if err != nil {
				return PreparedFilePreview{}, err
			}
			prepared.Token = token
			prepared.ThumbnailURL = thumbnailURL
			if kind == storage.ResourceKindImage {
				prepared.MediaURL = location
			}
		}
		return prepared, nil
	}
	location, err := s.ingest.normalizeInput(inputPath, storage.SourceTypeFile)
	if err != nil {
		return PreparedFilePreview{}, err
	}
	kind := resourceKindForFile(location)
	prepared := PreparedFilePreview{Location: location, Kind: kind}
	allowed := kind == storage.ResourceKindImage || kind == storage.ResourceKindVideo || kind == storage.ResourceKindAudio
	if kind == storage.ResourceKindDocument {
		allowed = DocumentThumbnailAllowed(location)
	}
	if allowed && s.previews != nil {
		token, mediaURL, thumbnailURL, err := s.previews.Register(location)
		if err != nil {
			return PreparedFilePreview{}, err
		}
		prepared.Token = token
		// 文档只开放封面路由，pending 原文不通过 token 暴露。
		if kind != storage.ResourceKindDocument {
			prepared.MediaURL = mediaURL
		}
		prepared.ThumbnailURL = thumbnailURL
	}
	return prepared, nil
}

// ReleaseFilePreview 撤销不再需要的待添加文件短期媒体预览授权。
func (s *Library) ReleaseFilePreview(token string) bool {
	if token == "" || s.previews == nil {
		return false
	}
	return s.previews.Release(token)
}

// ReleaseFilePreviews 批量撤销一批待添加文件短期媒体预览授权。
func (s *Library) ReleaseFilePreviews(tokens []string) {
	if len(tokens) == 0 || s.previews == nil {
		return
	}
	s.previews.ReleaseMany(tokens)
}

// 按归一化位置反查库内已有该入口的 Resource，供添加前的重复提示使用。
// 比对以 normalizeInput 的结果为准，因此 `~/a.png` 与其绝对路径命中同一条记录。
func (s *Library) FindResourceLocationMatches(
	ctx context.Context,
	input string,
	srcType storage.SourceType,
) ([]ResourceLocationMatch, error) {
	location, err := s.ingest.normalizeInput(input, srcType)
	if err != nil {
		return nil, err
	}

	sources, err := s.sources.ListSourcesByLocations(ctx, s.db.SqlDB(), srcType, []string{location})
	if err != nil {
		return nil, err
	}
	if len(sources) == 0 {
		return []ResourceLocationMatch{}, nil
	}

	// 同一 Resource 可能在同一位置登记多条 Source（apps/interweave/AGENTS.md「重复 Source」），
	// 提示按 Resource 去重：用户看到的是「已有哪几个资源」，不是「有几条记录」。
	resourceIDs := make([]string, 0, len(sources))
	seen := make(map[string]bool, len(sources))
	for _, src := range sources {
		if seen[src.ResourceID] {
			continue
		}
		seen[src.ResourceID] = true
		resourceIDs = append(resourceIDs, src.ResourceID)
	}

	views, err := s.views.assembleByIDs(ctx, s.db.SqlDB(), resourceIDs)
	if err != nil {
		return nil, err
	}
	// 按纳入时间倒序，与 ListResources 的浏览顺序一致；ID 兜底使同毫秒创建也有确定顺序。
	sort.SliceStable(views, func(i, j int) bool {
		if views[i].Resource.CreatedAt != views[j].Resource.CreatedAt {
			return views[i].Resource.CreatedAt > views[j].Resource.CreatedAt
		}
		return views[i].Resource.ID < views[j].Resource.ID
	})

	matches := make([]ResourceLocationMatch, 0, len(views))
	for _, view := range views {
		matches = append(matches, ResourceLocationMatch{
			ResourceID: view.Resource.ID,
			Title:      view.Resource.Title,
			Location:   location,
		})
	}
	return matches, nil
}

// CreateResourceInput 携带一次纳入的纯业务输入；Location 是原始输入，归一化由 core 完成。
type CreateResourceInput struct {
	// Kind 是入口类型，只接受 SourceTypeFile / SourceTypeURL。
	Kind storage.SourceType
	// Location 是用户的原始输入。
	Location string
	// InitialTitle 是可选的初始标题；trim 后非空才生效，否则用 probe 的默认标题
	//（AGENTS.md「Resource 标题」：只有首次纳入可从首个 Source 取得默认值）。
	InitialTitle string
	// Note 是可选的初始备注。
	Note string
	// Tags 是可选的初始标签名集合（原始输入），语义同 UpdateResource 的替换式集合。
	Tags []string
}

// CreateResource 是纳入新 Resource 的唯一单条入口：归一化、可用性探测、Resource + 首选 Source
// 与初始标签在单事务内一次建齐，失败不留半成品；提交后对账监听并发射 library:changed。
func (s *Library) CreateResource(ctx context.Context, input CreateResourceInput, opts ...CreateOption) (*ResourceView, error) {
	cfg := resolveCreateConfig(opts)
	view, err := s.createResourceNoNotify(ctx, input, cfg)
	if err != nil {
		return nil, err
	}

	s.resyncIndex()
	scope := LibraryChangeScopeResources
	if len(input.Tags) > 0 {
		scope = LibraryChangeScopeAll
	}
	s.notifyLibraryChanged(LibraryChangeEvent{
		Scope:       scope,
		ResourceIDs: []string{view.Resource.ID},
		Origin:      cfg.origin,
	})
	return view, nil
}

func (s *Library) createResourceNoNotify(ctx context.Context, input CreateResourceInput, cfg createConfig) (*ResourceView, error) {
	location, outcome, err := s.prepareSourceInput(ctx, input.Location, input.Kind, cfg.origin, sourceInputOptions{
		requireServableFile: false,
	})
	if err != nil {
		return nil, err
	}

	defaultTitle := outcome.defaultTitle
	if trimmed := strings.TrimSpace(input.InitialTitle); trimmed != "" {
		defaultTitle = trimmed
	}

	var beforeTx func(tx *sql.Tx) error
	if cfg.enforceUniqueLocation {
		beforeTx = func(tx *sql.Tx) error {
			conflicts, err := s.findConflictingSourcesTx(ctx, tx, input.Kind, location, "")
			if err != nil {
				return err
			}
			if len(conflicts) > 0 {
				return s.buildLocationConflictErrorTx(ctx, tx, location, conflicts)
			}
			return nil
		}
	}

	result, err := s.ingest.write(ctx, ingestWrite{
		mode:         ingestNewResource,
		defaultTitle: defaultTitle,
		note:         input.Note,
		srcType:      input.Kind,
		location:     location,
		probe:        outcome,
		tagNames:     input.Tags,
		beforeTx:     beforeTx,
	})
	if err != nil {
		return nil, err
	}
	return s.GetResource(ctx, result.resourceID)
}

// UpdateResourceInput 描述单事务原子更新资源的输入。
// 指针字段区分「省略/nil = 不变」与「显式空串/空切片 = 清空」；Title 禁止清空为空串。
// Tags（全量覆盖）与 AddTags/RemoveTags（增量增删）互斥。
type UpdateResourceInput struct {
	Title      *string
	Note       *string
	Tags       *[]string
	AddTags    []string
	RemoveTags []string
}

// UpdateResource 在单个 SQLite 事务内原子更新资源的标题、备注与标签，失败整体回滚且不发事件；
// 提交成功后仅触发一次 library:changed。
func (s *Library) UpdateResource(ctx context.Context, resourceID string, input UpdateResourceInput, opts ...MutationOption) (*ResourceView, error) {
	if input.Tags != nil && (len(input.AddTags) > 0 || len(input.RemoveTags) > 0) {
		return nil, fmt.Errorf("%w: cannot combine tags with addTags or removeTags", ErrConflictingTagParams)
	}

	var trimmedTitle string
	if input.Title != nil {
		trimmedTitle = strings.TrimSpace(*input.Title)
		if trimmedTitle == "" {
			return nil, ErrResourceTitleEmpty
		}
	}

	var fullTags []string
	if input.Tags != nil {
		stdNames, err := normalizeTagNames(*input.Tags)
		if err != nil {
			return nil, err
		}
		fullTags = stdNames
	}

	var addTags []string
	if len(input.AddTags) > 0 {
		stdNames, err := normalizeTagNames(input.AddTags)
		if err != nil {
			return nil, err
		}
		addTags = stdNames
	}

	var removeTags []string
	if len(input.RemoveTags) > 0 {
		stdNames, err := normalizeTagNames(input.RemoveTags)
		if err != nil {
			return nil, err
		}
		removeTags = stdNames
	}

	// 检查规范化后的 addTags 与 removeTags 是否存在交集。
	if len(addTags) > 0 && len(removeTags) > 0 {
		removeSet := make(map[string]struct{}, len(removeTags))
		for _, name := range removeTags {
			removeSet[name] = struct{}{}
		}
		for _, name := range addTags {
			if _, overlap := removeSet[name]; overlap {
				return nil, fmt.Errorf("%w: tag %q appears in both addTags and removeTags", ErrConflictingTagParams, name)
			}
		}
	}

	resourceTouched := input.Title != nil || input.Note != nil
	tagsTouched := input.Tags != nil || len(addTags) > 0 || len(removeTags) > 0

	now := time.Now().UnixMilli()
	err := s.db.WithTx(ctx, func(tx *sql.Tx) error {
		existingRes, err := s.resources.Get(ctx, tx, resourceID)
		if err != nil {
			return mapNotFound(err)
		}

		existingTagsMap, err := s.tags.TagsByResources(ctx, tx, []string{resourceID})
		if err != nil {
			return err
		}
		existingTags := existingTagsMap[resourceID]
		existingTagNames := make(map[string]struct{}, len(existingTags))
		protectedTagNames := make(map[string]struct{})
		existingNonProtected := make(map[string]struct{}, len(existingTags))
		for _, t := range existingTags {
			existingTagNames[t.Name] = struct{}{}
			if t.Protected {
				protectedTagNames[t.Name] = struct{}{}
			} else {
				existingNonProtected[t.Name] = struct{}{}
			}
		}

		// 事务写前先校验受保护标签完整性：遗漏或试图移除已绑定受保护标签直接整事务拒绝。
		if input.Tags != nil && len(protectedTagNames) > 0 {
			fullSet := make(map[string]struct{}, len(fullTags))
			for _, stdName := range fullTags {
				fullSet[stdName] = struct{}{}
			}
			for pname := range protectedTagNames {
				if _, ok := fullSet[pname]; !ok {
					return ErrProtectedTag
				}
			}
		} else if len(removeTags) > 0 && len(protectedTagNames) > 0 {
			for _, stdName := range removeTags {
				if _, isProt := protectedTagNames[stdName]; isProt {
					return ErrProtectedTag
				}
			}
		}

		actuallyEdited := false
		if input.Title != nil {
			if trimmedTitle != existingRes.Title {
				actuallyEdited = true
			}
			if err := mapNotFound(s.resources.UpdateTitle(ctx, tx, resourceID, trimmedTitle, now)); err != nil {
				return err
			}
			if err := s.sync.MarkTitleEditedIfSynced(ctx, tx, resourceID); err != nil {
				return err
			}
		}

		if input.Note != nil {
			if *input.Note != existingRes.Note {
				actuallyEdited = true
			}
			if err := mapNotFound(s.resources.UpdateNote(ctx, tx, resourceID, *input.Note, now)); err != nil {
				return err
			}
		}

		if input.Tags != nil {
			newNonProtected := make(map[string]struct{}, len(fullTags))
			keepIDs := make([]string, 0, len(fullTags))
			for idx, stdName := range fullTags {
				tag, err := resolveOrCreateTag(ctx, tx, s.tags, stdName, now)
				if err != nil {
					return err
				}
				if !tag.Protected {
					newNonProtected[tag.Name] = struct{}{}
				}
				keepIDs = append(keepIDs, tag.ID)
				if err := s.taggings.Insert(ctx, tx, storage.TaggingModel{
					ResourceID: resourceID,
					TagID:      tag.ID,
					CreatedAt:  now + int64(idx),
				}); err != nil {
					return err
				}
			}
			if err := s.taggings.DeleteExcept(ctx, tx, resourceID, keepIDs); err != nil {
				return err
			}
			if !stringSetsEqual(existingNonProtected, newNonProtected) {
				actuallyEdited = true
			}
		} else {
			for idx, stdName := range addTags {
				tag, err := resolveOrCreateTag(ctx, tx, s.tags, stdName, now)
				if err != nil {
					return err
				}
				if _, had := existingTagNames[tag.Name]; !had && !tag.Protected {
					actuallyEdited = true
				}
				if err := s.taggings.Insert(ctx, tx, storage.TaggingModel{
					ResourceID: resourceID,
					TagID:      tag.ID,
					CreatedAt:  now + int64(idx),
				}); err != nil {
					return err
				}
			}
			for _, stdName := range removeTags {
				tag, err := s.tags.GetByName(ctx, tx, stdName)
				if errors.Is(err, storage.ErrTagNotFound) {
					continue // 未绑定或不存在的标签幂等忽略
				}
				if err != nil {
					return err
				}
				if err := s.taggings.Delete(ctx, tx, resourceID, tag.ID); err != nil {
					if errors.Is(err, storage.ErrTaggingNotFound) {
						continue
					}
					return err
				}
				actuallyEdited = true
			}
		}

		if actuallyEdited {
			if err := s.rss.MarkUserEditedIfRSS(ctx, tx, resourceID); err != nil {
				return err
			}
			if err := s.extStore.MarkUserEditedIfExtension(ctx, tx, resourceID); err != nil {
				return err
			}
		}

		if input.Tags != nil || len(removeTags) > 0 {
			if _, err := s.tags.PruneOrphans(ctx, tx); err != nil {
				return err
			}
		}

		return nil
	})
	if err != nil {
		return nil, err
	}

	if resourceTouched || tagsTouched {
		scope := LibraryChangeScopeResources
		if resourceTouched && tagsTouched {
			scope = LibraryChangeScopeAll
		} else if tagsTouched {
			scope = LibraryChangeScopeTags
		}
		s.notifyLibraryChanged(LibraryChangeEvent{
			Scope:       scope,
			ResourceIDs: []string{resourceID},
			Origin:      resolveMutationOrigin(opts),
		})
	}

	return s.GetResource(ctx, resourceID)
}

// DeleteResource 从资源库移除记录，不触及任何外部内容。
// 若被删资源为自动同步导入（存在 sync_source_links），先于 CASCADE 删除将相对路径写入
// 对应目录的 deleted_file 排除列表，防止下次对账重新导回。
func (s *Library) DeleteResource(ctx context.Context, resourceID string, opts ...MutationOption) error {
	now := time.Now().UnixMilli()
	affectedFolders := make([]string, 0)
	var sourceIDs []string
	var extScopes []storage.ExtensionResourceScopeModel
	err := s.db.WithTx(ctx, func(tx *sql.Tx) error {
		links, err := s.sync.ListSourceLinksByResource(ctx, tx, resourceID)
		if err != nil {
			return err
		}
		sourcesByResource, err := s.sources.ListByResources(ctx, tx, []string{resourceID})
		if err != nil {
			return err
		}
		for _, src := range sourcesByResource[resourceID] {
			sourceIDs = append(sourceIDs, src.ID)
		}
		seenFolder := make(map[string]bool, len(links))
		for _, link := range links {
			if rel, ok := SyncRelativePath(link.RootPath, link.Location); ok {
				if err := s.insertDeletedFileExclusionTx(ctx, tx, link.FolderID, rel, now); err != nil {
					return err
				}
				if !seenFolder[link.FolderID] {
					seenFolder[link.FolderID] = true
					affectedFolders = append(affectedFolders, link.FolderID)
				}
			}
		}
		rssLinks, err := s.rss.ListItemLinksByResource(ctx, tx, resourceID)
		if err != nil {
			return err
		}
		for _, link := range rssLinks {
			if err := s.rss.InsertTombstoneOrIgnore(ctx, tx, link.FeedID, link.ItemKey, now); err != nil {
				return err
			}
		}
		extScopes, err = s.extStore.ListScopesByResource(ctx, tx, resourceID)
		if err != nil {
			return err
		}
		if err := mapNotFound(s.resources.Delete(ctx, tx, resourceID)); err != nil {
			return err
		}
		_, err = s.tags.PruneOrphans(ctx, tx)
		return err
	})
	if err != nil {
		return err
	}

	// 外键 ON DELETE CASCADE 已连带删除该 Resource 的 Source，监听集合需要跟着收敛。
	s.invalidateSourceRemoteImages(sourceIDs...)
	for _, sourceID := range sourceIDs {
		s.clearMediaProbeState(sourceID)
	}
	s.resyncIndex()
	for _, folderID := range affectedFolders {
		s.emitSyncFolderChangedPostCommit(ctx, folderID)
	}
	s.notifyLibraryChanged(LibraryChangeEvent{
		Scope:       LibraryChangeScopeAll,
		ResourceIDs: []string{resourceID},
		Origin:      resolveMutationOrigin(opts),
	})
	if len(extScopes) > 0 {
		s.emitResourceDeleted(ctx, ResourceDeletedHookEvent{
			ResourceID: resourceID,
			SourceIDs:  sourceIDs,
			Scopes:     extScopes,
		})
	}
	return nil
}

// DeleteAutoSyncedResource 供同步引擎自动清理未编辑资源与移除同步目录勾选清理使用：
// 不写入 deleted_file，避免本地删除后日后还原同名文件被永久拉黑；走专属 SyncBatchEvent，不发 library:changed。
func (s *Library) DeleteAutoSyncedResource(ctx context.Context, resourceID string) error {
	var sourceIDs []string
	err := s.db.WithTx(ctx, func(tx *sql.Tx) error {
		sourcesByResource, err := s.sources.ListByResources(ctx, tx, []string{resourceID})
		if err != nil {
			return err
		}
		for _, src := range sourcesByResource[resourceID] {
			sourceIDs = append(sourceIDs, src.ID)
		}
		if err := mapNotFound(s.resources.Delete(ctx, tx, resourceID)); err != nil {
			return err
		}
		_, err = s.tags.PruneOrphans(ctx, tx)
		return err
	})
	if err != nil {
		return err
	}
	s.invalidateSourceRemoteImages(sourceIDs...)
	for _, sourceID := range sourceIDs {
		s.clearMediaProbeState(sourceID)
	}
	s.resyncIndex()
	return nil
}

// insertDeletedFileExclusionTx 在事务内幂等写入 deleted_file 排除规则（大小写不敏感平台按归一化 key 去重）。
func (s *Library) insertDeletedFileExclusionTx(ctx context.Context, tx *sql.Tx, folderID, relPath string, now int64) error {
	normPat := NormalizeExclusionPattern(relPath)
	if normPat == "" {
		return nil
	}
	existing, err := s.sync.ListExclusionsByFolder(ctx, tx, folderID)
	if err != nil {
		return err
	}
	if _, matched := MatchDeletedFileExclusions(existing, normPat); matched {
		return nil
	}
	return s.sync.InsertExclusionOrIgnore(ctx, tx, storage.SyncExclusionModel{
		ID:        id.NewID(),
		FolderID:  folderID,
		Pattern:   normPat,
		Kind:      storage.SyncExclusionKindDeletedFile,
		CreatedAt: now,
	})
}

// GetResourcesByIDs 按调用方给定顺序批量读取 Resource 视图，供前端消费同步增量事件时按需拉取，
// 避免触发全量 ListResources 的 O(N) os.Open 风暴。
func (s *Library) GetResourcesByIDs(ctx context.Context, resourceIDs []string) ([]ResourceView, error) {
	return s.views.assembleByIDs(ctx, s.db.SqlDB(), resourceIDs)
}

// 以稳定身份读取资源详情。
func (s *Library) GetResource(ctx context.Context, resourceID string) (*ResourceView, error) {
	res, err := s.resources.Get(ctx, s.db.SqlDB(), resourceID)
	if err != nil {
		return nil, mapNotFound(err)
	}

	views, err := s.views.assembleMany(ctx, s.db.SqlDB(), []Resource{res})
	if err != nil {
		return nil, err
	}
	return &views[0], nil
}

// 以最近纳入优先的顺序支持资源库浏览。
func (s *Library) ListResources(ctx context.Context) ([]ResourceView, error) {
	models, err := s.resources.List(ctx, s.db.SqlDB())
	if err != nil {
		return nil, err
	}
	return s.views.assembleMany(ctx, s.db.SqlDB(), models)
}

func stringSetsEqual(a, b map[string]struct{}) bool {
	if len(a) != len(b) {
		return false
	}
	for k := range a {
		if _, ok := b[k]; !ok {
			return false
		}
	}
	return true
}
