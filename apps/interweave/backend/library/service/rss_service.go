package service

import (
	"context"
	"errors"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/i18n"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/rss"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

// RSSService 作为 Wails 外观呈现 RSS/Atom/JSON Feed 订阅管理能力，所有编排委托给零 Wails 依赖的 RSSCoordinator。
type RSSService struct {
	coord  *library.RSSCoordinator
	locale func() i18n.Locale
}

// NewRSSService 构造 RSS 订阅外观服务，委托给定 RSSCoordinator 保证 GUI 与 MCP 行为和并发控制一致。
func NewRSSService(coord *library.RSSCoordinator, options ...ServiceOption) *RSSService {
	cfg := resolveServiceConfig(options...)
	return &RSSService{
		coord:  coord,
		locale: cfg.locale,
	}
}

func (s *RSSService) currentLocale() i18n.Locale {
	if s.locale != nil {
		return s.locale()
	}
	return i18n.ZhCN
}

func (s *RSSService) mapError(err error) error {
	if err == nil {
		return nil
	}
	loc := s.currentLocale()
	switch {
	case errors.Is(err, core.ErrRSSFeedNotFound):
		return i18n.Error(loc, i18n.KeyLibraryRSSErrFeedNotFound)
	case errors.Is(err, core.ErrRSSFeedExists):
		return i18n.Error(loc, i18n.KeyLibraryRSSErrFeedExists)
	case errors.Is(err, core.ErrRSSFeedInvalid):
		return i18n.Error(loc, i18n.KeyLibraryRSSErrFeedInvalid)
	case errors.Is(err, rss.ErrFeedTooLarge):
		return i18n.Error(loc, i18n.KeyLibraryRSSErrFeedTooLarge)
	case errors.Is(err, core.ErrRSSTagConflict):
		return i18n.Error(loc, i18n.KeyLibraryRSSErrTagConflict)
	case errors.Is(err, core.ErrProtectedTag):
		return i18n.Error(loc, i18n.KeyLibraryTagErrProtected)
	case errors.Is(err, remote.ErrSSRFBlocked):
		return i18n.Error(loc, i18n.KeyLibraryRSSErrSSRFBlocked)
	default:
		return err
	}
}

// ListRSSFeeds 返回全部已配置的 RSS 订阅及其状态与统计。
func (s *RSSService) ListRSSFeeds(ctx context.Context) ([]RSSFeedDTO, error) {
	views, err := s.coord.ListRSSFeeds(ctx)
	if err != nil {
		return nil, s.mapError(err)
	}
	return mapped(views, rssFeedViewToDTO), nil
}

// PreviewRSSFeed 无状态预检 RSS/Atom/JSON Feed 地址并返回建议标签与冲突信息。
func (s *RSSService) PreviewRSSFeed(ctx context.Context, rawURL string) (RSSFeedPreviewDTO, error) {
	preview, err := s.coord.PreviewRSSFeed(ctx, rawURL)
	if err != nil {
		return RSSFeedPreviewDTO{}, s.mapError(err)
	}
	return rssFeedPreviewToDTO(preview), nil
}

// AddRSSFeed 校验并新增 RSS 订阅，绑定受保护标签并异步触发首次入库。
func (s *RSSService) AddRSSFeed(ctx context.Context, input AddRSSFeedInputDTO) (RSSFeedDTO, error) {
	view, err := s.coord.AddRSSFeed(ctx, core.AddRSSFeedInput{
		FeedURL:         input.FeedURL,
		TagName:         input.TagName,
		PollIntervalSec: input.PollIntervalSec,
		InitialLimit:    input.InitialLimit,
	})
	if err != nil {
		return RSSFeedDTO{}, s.mapError(err)
	}
	return rssFeedViewToDTO(view), nil
}

// RemoveRSSFeed 退订 RSS 源：默认保留已入库资源并解除标签保护；removeUnedited=true 时同时删除未编辑的独占 RSS 资源。
func (s *RSSService) RemoveRSSFeed(ctx context.Context, feedID string, removeUnedited bool) ([]string, error) {
	removedIDs, err := s.coord.RemoveRSSFeed(ctx, feedID, removeUnedited)
	if err != nil {
		return nil, s.mapError(err)
	}
	return nonNilStrings(removedIDs), nil
}

// SetRSSFeedEnabled 启停 RSS 订阅定时轮询。
func (s *RSSService) SetRSSFeedEnabled(ctx context.Context, feedID string, enabled bool) (RSSFeedDTO, error) {
	view, err := s.coord.SetRSSFeedEnabled(ctx, feedID, enabled)
	if err != nil {
		return RSSFeedDTO{}, s.mapError(err)
	}
	return rssFeedViewToDTO(view), nil
}

// RefreshRSSFeed 手动立即拉取指定 RSS 订阅并返回最新状态。
func (s *RSSService) RefreshRSSFeed(ctx context.Context, feedID string) (RSSFeedDTO, error) {
	view, err := s.coord.RefreshRSSFeed(ctx, feedID)
	if err != nil {
		return RSSFeedDTO{}, s.mapError(err)
	}
	return rssFeedViewToDTO(view), nil
}
