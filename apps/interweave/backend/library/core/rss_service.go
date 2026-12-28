package core

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/id"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/normalize"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

const (
	// DefaultRSSPollIntervalSec 默认轮询周期（30 分钟）。
	DefaultRSSPollIntervalSec = 1800
	// MinRSSPollIntervalSec 最小轮询周期（60 秒）。
	MinRSSPollIntervalSec = 60
	// DefaultRSSInitialLimit 默认首次拉取上限。
	DefaultRSSInitialLimit = 50
	// MinRSSInitialLimit 最小首次拉取上限。
	MinRSSInitialLimit = 1
	// MaxRSSInitialLimit 最大首次拉取上限。
	MaxRSSInitialLimit = 200
	// ProtectedTagOwnerRSSFeed 受保护标签归属类型。
	ProtectedTagOwnerRSSFeed = "rss_feed"
)

// RSSFeedView 是聚合了关联资源计数的订阅只读视图。
type RSSFeedView struct {
	storage.RSSFeedModel
	ResourceCount int
}

// RSSFeedPreview 是添加订阅前预检返回的信息。
type RSSFeedPreview struct {
	FeedURL          string
	Title            string
	SiteURL          string
	ItemCount        int
	SuggestedTagName string
	ExistingTag      bool
	TagConflict      bool
}

// AddRSSFeedInput 描述新增 RSS 订阅的业务输入。
type AddRSSFeedInput struct {
	FeedURL         string
	TagName         string
	PollIntervalSec int
	InitialLimit    int
}

// RSSFeedEvent 描述推送给前端的订阅状态与拉取进度事件。
type RSSFeedEvent struct {
	Feed    RSSFeedView
	Syncing bool
	Removed bool
}

// RSSItemCommitInput 描述探测完成后待写入 SQLite 的单条 RSS 候选。
type RSSItemCommitInput struct {
	FeedID         string
	TagID          string
	ItemKey        string
	ItemGUID       string
	ItemLink       string
	TargetURL      string
	Title          string
	PublishedAt    *int64
	FallbackWidth  int
	FallbackHeight int
	FallbackDurMs  int64
	Probe          RSSProbeResult
}

// RSSProbeResult 是单条 RSS URL 锁外探测的封装结果。
type RSSProbeResult struct {
	outcome probeOutcome
}

// RSSItemCommitOutcome 汇报单条 RSS 写入事务的结果。
type RSSItemCommitOutcome struct {
	ResourceID string
	SourceID   string
	Created    bool
	Updated    bool
	Skipped    bool
}

// SetRSSEventHandler 注入 RSS 订阅状态变更事件回调（装配期调用）。
func (s *Library) SetRSSEventHandler(onFeed func(RSSFeedEvent)) {
	s.syncState.setRSSHandler(onFeed)
}

func (s *Library) emitRSSFeedEvent(ev RSSFeedEvent) {
	if fn := s.syncState.rssHandler(); fn != nil {
		fn(ev)
	}
}

// EmitRSSFeedChanged 向前端推送指定订阅的最新状态快照。
func (s *Library) EmitRSSFeedChanged(ctx context.Context, feedID string, syncing bool) {
	view, err := s.GetRSSFeed(ctx, feedID)
	if err != nil {
		return
	}
	s.emitRSSFeedEvent(RSSFeedEvent{Feed: view, Syncing: syncing})
}

// EmitRSSFeedRemoved 向前端推送订阅已移除事件（携带最小占位 ID，促使前端刷新订阅列表）。
func (s *Library) EmitRSSFeedRemoved(feedID string) {
	s.emitRSSFeedEvent(RSSFeedEvent{
		Feed:    RSSFeedView{RSSFeedModel: storage.RSSFeedModel{ID: feedID}},
		Syncing: false,
		Removed: true,
	})
}

// EmitRSSBatchApplied 复用同步增量批量事件通道，通知前端按 ID 增量拉取新增或更新的资源。
// 注意：前端 createSyncBatchConsumer 仅消费 added_ids / updated_ids / removed_ids，忽略 folder_id 字段；
// 这里将 feedID 填入 FolderID 仅作来源标识与日志追踪，不代表同步文件夹实体。
func (s *Library) EmitRSSBatchApplied(feedID string, addedIDs []string, updatedIDs []string, removedIDs []string) {
	if len(addedIDs) == 0 && len(updatedIDs) == 0 && len(removedIDs) == 0 {
		return
	}
	s.emitSyncBatch(SyncBatchEvent{
		FolderID:   feedID,
		AddedIDs:   addedIDs,
		UpdatedIDs: updatedIDs,
		RemovedIDs: removedIDs,
	})
}

// NotifyRSSLibraryChanged 发射粗粒度 library:changed（用于标签计数或退订更新）。
func (s *Library) NotifyRSSLibraryChanged(scope LibraryChangeScope, resourceIDs []string) {
	s.notifyLibraryChanged(LibraryChangeEvent{
		Scope:       scope,
		ResourceIDs: resourceIDs,
		Origin:      MutationOriginRSS,
	})
}

// InspectRSSTagName 检查给定标签名在库中的当前状态：是否已存在普通标签、是否已被其他订阅保护。
func (s *Library) InspectRSSTagName(ctx context.Context, rawName string) (stdName string, existingTag bool, tagConflict bool, err error) {
	stdName, err = normalize.TagName(rawName)
	if err != nil {
		return "", false, false, err
	}
	tag, gErr := s.tags.GetByName(ctx, s.db.SqlDB(), stdName)
	if errors.Is(gErr, storage.ErrTagNotFound) {
		return stdName, false, false, nil
	}
	if gErr != nil {
		return "", false, false, gErr
	}
	return stdName, true, tag.Protected, nil
}

// ListRSSFeeds 返回全部 RSS 订阅及其关联资源数。
func (s *Library) ListRSSFeeds(ctx context.Context) ([]RSSFeedView, error) {
	feeds, err := s.rss.ListFeeds(ctx, s.db.SqlDB())
	if err != nil {
		return nil, err
	}
	counts, err := s.rss.CountResourcesByFeed(ctx, s.db.SqlDB())
	if err != nil {
		return nil, err
	}
	views := make([]RSSFeedView, len(feeds))
	for i, f := range feeds {
		views[i] = RSSFeedView{
			RSSFeedModel:  f,
			ResourceCount: counts[f.ID],
		}
	}
	return views, nil
}

// ListEnabledRSSFeeds 返回全部启用中的订阅配置，供调度器使用。
func (s *Library) ListEnabledRSSFeeds(ctx context.Context) ([]storage.RSSFeedModel, error) {
	return s.rss.ListEnabledFeeds(ctx, s.db.SqlDB())
}

// GetRSSFeed 读取单个 RSS 订阅视图。
func (s *Library) GetRSSFeed(ctx context.Context, feedID string) (RSSFeedView, error) {
	feed, err := s.rss.GetFeed(ctx, s.db.SqlDB(), feedID)
	if err != nil {
		return RSSFeedView{}, mapNotFound(err)
	}
	counts, err := s.rss.CountResourcesByFeed(ctx, s.db.SqlDB())
	if err != nil {
		return RSSFeedView{}, err
	}
	return RSSFeedView{
		RSSFeedModel:  feed,
		ResourceCount: counts[feed.ID],
	}, nil
}

// CreateRSSFeed 在单事务内校验 URL 与标签冲突、锁定受保护标签并创建订阅记录。
func (s *Library) CreateRSSFeed(
	ctx context.Context,
	feedURL string,
	title string,
	siteURL string,
	rawTagName string,
	pollIntervalSec int,
	initialLimit int,
) (RSSFeedView, error) {
	if pollIntervalSec == 0 {
		pollIntervalSec = DefaultRSSPollIntervalSec
	}
	if pollIntervalSec < MinRSSPollIntervalSec {
		return RSSFeedView{}, fmt.Errorf("%w: poll interval must be at least %d seconds", ErrRSSFeedInvalid, MinRSSPollIntervalSec)
	}
	if initialLimit == 0 {
		initialLimit = DefaultRSSInitialLimit
	}
	if initialLimit < MinRSSInitialLimit || initialLimit > MaxRSSInitialLimit {
		return RSSFeedView{}, fmt.Errorf("%w: initial limit must be between %d and %d", ErrRSSFeedInvalid, MinRSSInitialLimit, MaxRSSInitialLimit)
	}
	stdTagName, err := normalize.TagName(rawTagName)
	if err != nil {
		return RSSFeedView{}, fmt.Errorf("%w: invalid tag name: %v", ErrRSSFeedInvalid, err)
	}
	feedTitle := strings.TrimSpace(title)
	if feedTitle == "" {
		feedTitle = stdTagName
	}

	now := time.Now().UnixMilli()
	feedID := id.NewID()

	err = s.db.WithTx(ctx, func(tx *sql.Tx) error {
		if _, gErr := s.rss.GetFeedByURL(ctx, tx, feedURL); gErr == nil {
			return ErrRSSFeedExists
		} else if !errors.Is(gErr, storage.ErrRSSFeedNotFound) {
			return gErr
		}

		tag, err := resolveOrCreateTag(ctx, tx, s.tags, stdTagName, now)
		if err != nil {
			return err
		}
		protected, err := s.tags.IsProtected(ctx, tx, tag.ID)
		if err != nil {
			return err
		}
		if protected {
			return ErrRSSTagConflict
		}

		if err := s.rss.InsertFeed(ctx, tx, storage.RSSFeedModel{
			ID:              feedID,
			FeedURL:         feedURL,
			Title:           feedTitle,
			SiteURL:         siteURL,
			TagID:           tag.ID,
			Enabled:         true,
			Status:          storage.RSSFeedStatusActive,
			PollIntervalSec: pollIntervalSec,
			InitialLimit:    initialLimit,
			CreatedAt:       now,
			UpdatedAt:       now,
		}); err != nil {
			if strings.Contains(err.Error(), "rss_feeds.tag_id") {
				return ErrRSSTagConflict
			}
			if strings.Contains(err.Error(), "rss_feeds.feed_url") {
				return ErrRSSFeedExists
			}
			return err
		}

		if err := s.tags.Protect(ctx, tx, storage.ProtectedTagModel{
			TagID:     tag.ID,
			OwnerKind: ProtectedTagOwnerRSSFeed,
			OwnerID:   feedID,
			CreatedAt: now,
		}); err != nil {
			if strings.Contains(err.Error(), "UNIQUE") || strings.Contains(err.Error(), "PRIMARY KEY") {
				return ErrRSSTagConflict
			}
			return err
		}
		return nil
	})
	if err != nil {
		return RSSFeedView{}, err
	}

	view, err := s.GetRSSFeed(ctx, feedID)
	if err != nil {
		return RSSFeedView{}, err
	}
	s.NotifyRSSLibraryChanged(LibraryChangeScopeTags, nil)
	s.emitRSSFeedEvent(RSSFeedEvent{Feed: view, Syncing: false})
	return view, nil
}

// SetRSSFeedEnabled 切换订阅启用/暂停状态。
func (s *Library) SetRSSFeedEnabled(ctx context.Context, feedID string, enabled bool) (RSSFeedView, error) {
	now := time.Now().UnixMilli()
	status := storage.RSSFeedStatusPaused
	if enabled {
		status = storage.RSSFeedStatusActive
	}
	err := s.db.WithTx(ctx, func(tx *sql.Tx) error {
		return mapNotFound(s.rss.UpdateFeedEnabled(ctx, tx, feedID, enabled, status, now))
	})
	if err != nil {
		return RSSFeedView{}, err
	}
	view, err := s.GetRSSFeed(ctx, feedID)
	if err != nil {
		return RSSFeedView{}, err
	}
	s.emitRSSFeedEvent(RSSFeedEvent{Feed: view, Syncing: false})
	return view, nil
}

// RemoveRSSFeed 事务内按严格顺序执行退订：
// ① 可选删除未编辑且无其他订阅/同步目录引用的资源；
// ② 保留的共享资源将 rss_resource_meta.feed_id 过户至剩余订阅；
// ③ 解除 protected_tags 保护；
// ④ 删除 rss_feeds 行（级联清理本订阅 links/tombstones/剩余 meta）；
// ⑤ PruneOrphans 清理零引用孤儿标签。
// 提交后清理缓存与索引并发射增量事件。
func (s *Library) RemoveRSSFeed(ctx context.Context, feedID string, removeUnedited bool) ([]string, error) {
	var removedResourceIDs []string
	var removedSourceIDs []string

	err := s.db.WithTx(ctx, func(tx *sql.Tx) error {
		if _, err := s.rss.GetFeed(ctx, tx, feedID); err != nil {
			return mapNotFound(err)
		}

		if removeUnedited {
			deletable, err := s.rss.ListUneditedDeletableByFeed(ctx, tx, feedID)
			if err != nil {
				return err
			}
			if len(deletable) > 0 {
				sourcesByRes, err := s.sources.ListByResources(ctx, tx, deletable)
				if err != nil {
					return err
				}
				for _, rid := range deletable {
					for _, src := range sourcesByRes[rid] {
						removedSourceIDs = append(removedSourceIDs, src.ID)
					}
					if err := s.resources.Delete(ctx, tx, rid); err != nil && !errors.Is(err, storage.ErrResourceNotFound) {
						return err
					}
					removedResourceIDs = append(removedResourceIDs, rid)
				}
			}
		}

		if err := s.rss.TransferResourceMetaToOtherFeed(ctx, tx, feedID); err != nil {
			return err
		}
		if err := s.tags.UnprotectByOwner(ctx, tx, ProtectedTagOwnerRSSFeed, feedID); err != nil {
			return err
		}
		if err := mapNotFound(s.rss.DeleteFeed(ctx, tx, feedID)); err != nil {
			return err
		}
		_, err := s.tags.PruneOrphans(ctx, tx)
		return err
	})
	if err != nil {
		return nil, err
	}

	if len(removedSourceIDs) > 0 {
		s.invalidateSourceThumbnails(removedSourceIDs...)
		s.invalidateSourceRemoteImages(removedSourceIDs...)
		for _, sid := range removedSourceIDs {
			s.clearMediaProbeState(sid)
		}
	}
	s.resyncIndex()
	if len(removedResourceIDs) > 0 {
		s.EmitRSSBatchApplied(feedID, nil, nil, removedResourceIDs)
	}
	s.NotifyRSSLibraryChanged(LibraryChangeScopeAll, removedResourceIDs)
	s.EmitRSSFeedRemoved(feedID)
	return removedResourceIDs, nil
}

// ListRSSSkipKeys 读取指定订阅的已有 item_key 与墓碑集合，用于在抓取后过滤无需探测的条目。
func (s *Library) ListRSSSkipKeys(ctx context.Context, feedID string) (map[string]struct{}, error) {
	skip := make(map[string]struct{})
	err := s.db.WithReadTx(ctx, func(tx *sql.Tx) error {
		linked, err := s.rss.ListItemKeysByFeed(ctx, tx, feedID)
		if err != nil {
			return err
		}
		for k := range linked {
			skip[k] = struct{}{}
		}
		tombs, err := s.rss.ListTombstoneKeysByFeed(ctx, tx, feedID)
		if err != nil {
			return err
		}
		for k := range tombs {
			skip[k] = struct{}{}
		}
		return nil
	})
	return skip, err
}

// ProbeRSSURL 显式使用 SSRF 安全 Fetcher 对单条 RSS URL 执行限时探测（绝不传 nil 回落至无 SSRF Fetcher）。
func (s *Library) ProbeRSSURL(
	ctx context.Context,
	targetURL string,
	fetcher *remote.Fetcher,
	budget time.Duration,
) (RSSProbeResult, error) {
	if fetcher == nil {
		fetcher = s.safeFetcher
	}
	if fetcher == nil {
		fetcher = remote.NewSSRFSafeFetcher(8 * time.Second)
	}
	if budget <= 0 {
		budget = 5 * time.Second
	}
	out, err := s.ingest.probe(ctx, targetURL, storage.SourceTypeURL, fetcher, budget)
	if err != nil {
		return RSSProbeResult{}, err
	}
	return RSSProbeResult{outcome: out}, nil
}

// CommitRSSItem 在单事务内二次校验订阅启用状态并幂等入库或给撞车资源补打受保护标签。
func (s *Library) CommitRSSItem(ctx context.Context, in RSSItemCommitInput) (RSSItemCommitOutcome, error) {
	now := time.Now().UnixMilli()
	var outcome RSSItemCommitOutcome

	err := s.db.WithTx(ctx, func(tx *sql.Tx) error {
		enabled, err := s.rss.IsFeedEnabled(ctx, tx, in.FeedID)
		if err != nil {
			return err
		}
		if !enabled {
			outcome.Skipped = true
			return nil
		}

		existingSources, err := s.sources.ListSourcesByLocations(ctx, tx, storage.SourceTypeURL, []string{in.TargetURL})
		if err != nil {
			return err
		}

		if len(existingSources) > 0 {
			// URL 撞车：复用既有资源，挂 rss_item_links 与订阅保护标签，不改原标题/笔记，不插 rss_resource_meta。
			src := existingSources[0]
			if err := s.rss.InsertItemLinkOrIgnore(ctx, tx, storage.RSSItemLinkModel{
				FeedID:      in.FeedID,
				SourceID:    src.ID,
				ItemKey:     in.ItemKey,
				ItemGUID:    in.ItemGUID,
				ItemLink:    in.ItemLink,
				PublishedAt: in.PublishedAt,
				CreatedAt:   now,
			}); err != nil {
				return err
			}
			if err := s.taggings.Insert(ctx, tx, storage.TaggingModel{
				ResourceID: src.ResourceID,
				TagID:      in.TagID,
				CreatedAt:  now,
			}); err != nil {
				return err
			}
			outcome = RSSItemCommitOutcome{
				ResourceID: src.ResourceID,
				SourceID:   src.ID,
				Updated:    true,
			}
			return nil
		}

		// 新建 Resource + 首选 URL Source + media meta + rss_item_links + rss_resource_meta + protected tagging。
		title := strings.TrimSpace(in.Title)
		if title == "" {
			title = strings.TrimSpace(in.Probe.outcome.defaultTitle)
		}
		if title == "" {
			title = in.TargetURL
		}

		resID := id.NewID()
		srcID := id.NewID()
		if err := s.resources.Insert(ctx, tx, storage.ResourceModel{
			ID:        resID,
			Title:     title,
			Note:      "",
			CreatedAt: now,
			UpdatedAt: now,
		}); err != nil {
			return err
		}
		if err := s.sources.Insert(ctx, tx, storage.SourceModel{
			ID:           srcID,
			ResourceID:   resID,
			Type:         storage.SourceTypeURL,
			Location:     in.TargetURL,
			Available:    in.Probe.outcome.available(),
			IsPreferred:  true,
			OrderIndex:   0,
			MetadataJSON: in.Probe.outcome.metadataJSON,
			CreatedAt:    now,
			UpdatedAt:    now,
		}); err != nil {
			return err
		}

		mediaW := in.Probe.outcome.media.Width
		mediaH := in.Probe.outcome.media.Height
		mediaDur := in.Probe.outcome.media.DurationMs
		if mediaW <= 0 && in.FallbackWidth > 0 {
			mediaW = in.FallbackWidth
		}
		if mediaH <= 0 && in.FallbackHeight > 0 {
			mediaH = in.FallbackHeight
		}
		if mediaDur <= 0 && in.FallbackDurMs > 0 {
			mediaDur = in.FallbackDurMs
		}
		if mediaW > 0 || mediaH > 0 || mediaDur > 0 {
			if err := s.sources.UpsertMediaMeta(ctx, tx, srcID, mediaW, mediaH, mediaDur, now); err != nil {
				return err
			}
		}

		if err := s.rss.InsertItemLinkOrIgnore(ctx, tx, storage.RSSItemLinkModel{
			FeedID:      in.FeedID,
			SourceID:    srcID,
			ItemKey:     in.ItemKey,
			ItemGUID:    in.ItemGUID,
			ItemLink:    in.ItemLink,
			PublishedAt: in.PublishedAt,
			CreatedAt:   now,
		}); err != nil {
			return err
		}
		if err := s.rss.InsertResourceMetaOrIgnore(ctx, tx, storage.RSSResourceMetaModel{
			ResourceID: resID,
			FeedID:     in.FeedID,
			UserEdited: false,
		}); err != nil {
			return err
		}
		if err := s.taggings.Insert(ctx, tx, storage.TaggingModel{
			ResourceID: resID,
			TagID:      in.TagID,
			CreatedAt:  now,
		}); err != nil {
			return err
		}

		outcome = RSSItemCommitOutcome{
			ResourceID: resID,
			SourceID:   srcID,
			Created:    true,
		}
		return nil
	})
	if err != nil {
		return RSSItemCommitOutcome{}, err
	}

	if outcome.Created && len(in.Probe.outcome.artwork) > 0 {
		s.ingest.saveURLArtwork(ctx, outcome.SourceID, in.TargetURL, in.Probe.outcome.artwork)
	}
	return outcome, nil
}

// MarkRSSFeedPollSuccess 更新 200 OK 轮询成功状态，并在同一事务内写入需要跳过的溢出墓碑键。
func (s *Library) MarkRSSFeedPollSuccess(
	ctx context.Context,
	feedID string,
	title string,
	siteURL string,
	etag string,
	lastModified string,
	polledAt int64,
	tombstoneItemKeys []string,
) error {
	return s.db.WithTx(ctx, func(tx *sql.Tx) error {
		if err := mapNotFound(s.rss.UpdateFeedPollSuccess(ctx, tx, feedID, title, siteURL, etag, lastModified, polledAt)); err != nil {
			return err
		}
		for _, itemKey := range tombstoneItemKeys {
			if err := s.rss.InsertTombstoneOrIgnore(ctx, tx, feedID, itemKey, polledAt); err != nil {
				return err
			}
		}
		return nil
	})
}

// MarkRSSFeedPollNotModified 更新 304 Not Modified 状态（清零错误并重置 active）。
func (s *Library) MarkRSSFeedPollNotModified(
	ctx context.Context,
	feedID string,
	etag string,
	lastModified string,
	polledAt int64,
) error {
	return s.db.WithTx(ctx, func(tx *sql.Tx) error {
		return mapNotFound(s.rss.UpdateFeedPollNotModified(ctx, tx, feedID, etag, lastModified, polledAt))
	})
}

// MarkRSSFeedPollError 更新轮询失败状态。
func (s *Library) MarkRSSFeedPollError(ctx context.Context, feedID string, errMsg string, polledAt int64) error {
	return s.db.WithTx(ctx, func(tx *sql.Tx) error {
		return mapNotFound(s.rss.UpdateFeedPollError(ctx, tx, feedID, errMsg, polledAt))
	})
}
