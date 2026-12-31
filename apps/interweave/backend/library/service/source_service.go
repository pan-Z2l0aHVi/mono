package service

import (
	"context"
	"errors"
	"strings"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/i18n"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/assets"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

// RestoreSourceInputDTO 是批量找回中单项入口的输入：Snapshot 非空走扫描恢复，
// 否则按 TargetType/Location 执行普通替换；冲突仍按 Result.Conflicts 返回给该 item。
type RestoreSourceInputDTO struct {
	SourceID   string             `json:"source_id"`
	TargetType storage.SourceType `json:"target_type"`
	Location   string             `json:"location"`
	Snapshot   string             `json:"snapshot,omitempty"`
}

// RestoreSourceResultDTO 是批量找回按输入下标对齐的单项结果；单项失败只填 Error，不阻断整批。
type RestoreSourceResultDTO struct {
	Index  int                     `json:"index"`
	Result *ReplaceSourceResultDTO `json:"result,omitempty"`
	Error  string                  `json:"error,omitempty"`
}

// 作为 Wails 外观呈现 Source 能力，产品规则与写后完整视图回读由 core 承载。
type SourceService struct {
	core   *core.Library
	urls   assets.URLBuilder
	locale func() i18n.Locale
}

// 保持外观与产品规则解耦。
func NewSourceService(c *core.Library, opts ...ServiceOption) *SourceService {
	cfg := resolveServiceConfig(opts...)
	return &SourceService{
		core:   c,
		urls:   cfg.urls,
		locale: cfg.locale,
	}
}

// AddSource 补充备用入口，不改变用户当前的首选入口，也不覆盖已维护的资源语义。
func (s *SourceService) AddSource(ctx context.Context, resourceID string, srcType storage.SourceType, input string) (*ResourceDTO, error) {
	view, err := s.core.AddSource(ctx, resourceID, srcType, input)
	if err != nil {
		return nil, err
	}
	return resourceViewToDTOWithURLs(view, s.urls), nil
}

// ReplaceSource 用新位置找回失效入口，保留 Source 身份、顺位、类型与首选角色；它不是同位置刷新。
func (s *SourceService) ReplaceSource(ctx context.Context, sourceID string, input string) (*ResourceDTO, error) {
	view, err := s.core.ReplaceSource(ctx, sourceID, input)
	if err != nil {
		return nil, err
	}
	return resourceViewToDTOWithURLs(view, s.urls), nil
}

// ReplaceResourceSource 支持同类型或跨类型（file <-> url）更换来源，保留资源 ID/标题/备注/标签/图谱关系；
// 若目标位置已被其他资源占用且 forceTakeover 为 false，返回结构化 Conflicts 供前端确认。
func (s *SourceService) ReplaceResourceSource(
	ctx context.Context,
	sourceID string,
	targetType storage.SourceType,
	input string,
	forceTakeover bool,
) (*ReplaceSourceResultDTO, error) {
	outcome, err := s.core.ReplaceSourceWithOptions(ctx, sourceID, input, core.ReplaceSourceOptions{
		TargetType:          targetType,
		ForceTakeover:       forceTakeover,
		RequireServableFile: true,
	})
	if err != nil {
		var conflictErr *core.LocationConflictError
		if errors.As(err, &conflictErr) {
			conflicts := make([]SourceLocationConflictDTO, 0, len(conflictErr.Conflicts))
			for _, c := range conflictErr.Conflicts {
				conflicts = append(conflicts, SourceLocationConflictDTO{
					ResourceID:    c.ResourceID,
					ResourceTitle: c.ResourceTitle,
					SourceID:      c.SourceID,
					Location:      c.Location,
				})
			}
			return &ReplaceSourceResultDTO{
				Conflicts: conflicts,
			}, nil
		}
		return nil, err
	}
	displaced := make([]ResourceDTO, 0, len(outcome.DisplacedResources))
	for _, view := range outcome.DisplacedResources {
		if dto := resourceViewToDTOWithURLs(view, s.urls); dto != nil {
			displaced = append(displaced, *dto)
		}
	}
	return &ReplaceSourceResultDTO{
		Resource:           resourceViewToDTOWithURLs(outcome.Resource, s.urls),
		DisplacedResources: displaced,
	}, nil
}

// RestoreSources 批量找回失效入口：逐项顺序执行以避免同批内位置冲突竞态，单条失败不阻断其余项，
// 位置冲突作为该 item 的 Result.Conflicts 返回而不是整批报错；Snapshot 非空走扫描恢复。
func (s *SourceService) RestoreSources(ctx context.Context, inputs []RestoreSourceInputDTO) ([]RestoreSourceResultDTO, error) {
	results := make([]RestoreSourceResultDTO, 0, len(inputs))
	for index, input := range inputs {
		if err := ctx.Err(); err != nil {
			return results, err
		}
		results = append(results, s.restoreSource(ctx, index, input))
		if ctxErr := ctx.Err(); ctxErr != nil {
			return results, ctxErr
		}
	}
	return results, nil
}

func (s *SourceService) restoreSource(ctx context.Context, index int, input RestoreSourceInputDTO) RestoreSourceResultDTO {
	result := RestoreSourceResultDTO{Index: index}
	if strings.TrimSpace(input.SourceID) == "" {
		result.Error = "source id is required"
		return result
	}
	if strings.TrimSpace(input.Location) == "" {
		result.Error = "location is required"
		return result
	}

	if input.Snapshot != "" {
		view, err := s.core.ReplaceScannedFileSource(ctx, input.SourceID, input.Location, input.Snapshot)
		if err != nil {
			result.Error = err.Error()
			return result
		}
		result.Result = &ReplaceSourceResultDTO{Resource: resourceViewToDTOWithURLs(view, s.urls)}
		return result
	}

	replaced, err := s.ReplaceResourceSource(ctx, input.SourceID, input.TargetType, input.Location, false)
	if err != nil {
		result.Error = err.Error()
		return result
	}
	result.Result = replaced
	return result
}

// 首选入口是用户的明确选择，不能出现多个候选。
func (s *SourceService) SetPreferredSource(ctx context.Context, resourceID string, sourceID string) (*ResourceDTO, error) {
	view, err := s.core.SetPreferredSource(ctx, resourceID, sourceID)
	if err != nil {
		return nil, err
	}
	return resourceViewToDTOWithURLs(view, s.urls), nil
}

// Resource 必须保留至少一个入口；失去首选入口时按既有顺位延续访问路径。
func (s *SourceService) RemoveSource(ctx context.Context, sourceID string) (*ResourceDTO, error) {
	view, err := s.core.RemoveSource(ctx, sourceID)
	if err != nil {
		return nil, err
	}
	return resourceViewToDTOWithURLs(view, s.urls), nil
}

// RefreshSource 重新检查同一位置的可用性与展示信息，不改变 location；类型由存量 Source 决定。
func (s *SourceService) RefreshSource(ctx context.Context, sourceID string) (*ResourceDTO, error) {
	res, err := s.core.RefreshSource(ctx, sourceID)
	if err != nil {
		return nil, err
	}
	return resourceViewToDTOWithURLs(res.Resource, s.urls), nil
}

// ProbeURLSourceOnOpen 在用户打开详情时以短预算重新判定 URL 可用性。
//
// 与手动刷新的差别只在三态：Inconclusive 不落库、不改变失效角标，只回一句用户可见文案。
// 前端默认只在当前判为不可用时调用它（死链恢复才需要重新判定）。
func (s *SourceService) ProbeURLSourceOnOpen(ctx context.Context, sourceID string) (*SourceProbeResultDTO, error) {
	result, err := s.core.ProbeURLSourceOnOpen(ctx, sourceID)
	if err != nil {
		return nil, err
	}
	if result.Outcome == core.ProbeOutcomeInconclusive {
		locale := i18n.ZhCN
		if s.locale != nil {
			locale = s.locale()
		}
		return &SourceProbeResultDTO{
			Outcome: SourceProbeOutcomeInconclusive,
			Message: i18n.T(locale, i18n.KeyLibraryErrURLProbeInconclusive),
		}, nil
	}
	dto := sourceToDTOWithURLs(result.Source, s.urls)
	return &SourceProbeResultDTO{
		Source:   &dto,
		Resource: resourceViewToDTOWithURLs(result.Resource, s.urls),
		Outcome:  sourceProbeOutcomeDTO(result.Outcome),
	}, nil
}

// ReportSourceMediaMeta 懒回写浏览器解码媒体时观测到的宽高与时长，供瀑布流首帧占位与时长展示复用。
// 仅在 location 与库内一致且对应字段仍为 0 时写入，后端已有值不会被覆盖。
func (s *SourceService) ReportSourceMediaMeta(ctx context.Context, sourceID string, location string, width int, height int, durationMs int64) error {
	return s.core.ReportSourceMediaMeta(ctx, sourceID, location, width, height, durationMs)
}
