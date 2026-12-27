package service

import (
	"context"
	"errors"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/i18n"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/assets"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
)

// 作为 Wails 外观呈现标签能力，产品规则由 core 承载。
type TagService struct {
	core   *core.Library
	urls   assets.URLBuilder
	locale func() i18n.Locale
}

// 保持外观与产品规则解耦。
func NewTagService(c *core.Library, opts ...ServiceOption) *TagService {
	cfg := resolveServiceConfig(opts...)
	return &TagService{core: c, urls: cfg.urls, locale: cfg.locale}
}

func (s *TagService) mapError(err error) error {
	if err == nil {
		return nil
	}
	if errors.Is(err, core.ErrProtectedTag) {
		loc := i18n.ZhCN
		if s.locale != nil {
			loc = s.locale()
		}
		return i18n.Error(loc, i18n.KeyLibraryTagErrProtected)
	}
	return err
}

// 标准名称决定标签身份，确保全库复用而不依赖别名或层级。
func (s *TagService) AddTagToResource(ctx context.Context, resourceID string, inputTagName string) (*TagDTO, error) {
	tag, err := s.core.AddTagToResource(ctx, resourceID, inputTagName)
	if err != nil {
		return nil, err
	}
	dto := tagToDTO(tag)
	return &dto, nil
}

// 解除单个 Resource 的归属，不暗中改变其他资源。
func (s *TagService) RemoveTagFromResource(ctx context.Context, resourceID string, tagID string) error {
	return s.mapError(s.core.RemoveTagFromResource(ctx, resourceID, tagID))
}

// SetResourceTags 以替换式集合语义重设单个 Resource 的标签集合；规则与完整视图回读由 core 承载。
func (s *TagService) SetResourceTags(ctx context.Context, resourceID string, tagNames []string) (*ResourceDTO, error) {
	view, err := s.core.UpdateResource(ctx, resourceID, core.UpdateResourceInput{Tags: &tagNames})
	if err != nil {
		return nil, s.mapError(err)
	}
	return resourceViewToDTOWithURLs(view, s.urls), nil
}

// 通过已有标签建议降低新建近义标签的概率。
func (s *TagService) SuggestTags(ctx context.Context, query string, limit int) ([]TagDTO, error) {
	tags, err := s.core.SuggestTags(ctx, query, limit)
	if err != nil {
		return nil, err
	}

	return mapped(tags, tagToDTO), nil
}
