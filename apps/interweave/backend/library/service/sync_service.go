package service

import (
	"context"
	"errors"
	"os"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/i18n"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

// SyncService 作为 Wails 外观呈现本地文件夹自动同步能力，所有编排统一委托给零 Wails 依赖的 SyncCoordinator。
type SyncService struct {
	coord           *library.SyncCoordinator
	locale          func() i18n.Locale
	exclusionPicker ExclusionPathPicker
}

// NewSyncService 构造同步文件夹外观服务，委托给定 SyncCoordinator 保证 GUI 与 MCP 行为与串行化锁一致。
func NewSyncService(coord *library.SyncCoordinator, options ...ServiceOption) *SyncService {
	cfg := resolveServiceConfig(options...)
	return &SyncService{
		coord:           coord,
		locale:          cfg.locale,
		exclusionPicker: cfg.exclusionPicker,
	}
}

func (s *SyncService) currentLocale() i18n.Locale {
	if s.locale != nil {
		return s.locale()
	}
	return i18n.ZhCN
}

func (s *SyncService) mapError(err error) error {
	if err == nil {
		return nil
	}
	loc := s.currentLocale()
	switch {
	case errors.Is(err, core.ErrSyncFolderNotFound):
		return i18n.Error(loc, i18n.KeyLibrarySyncErrFolderNotFound)
	case errors.Is(err, core.ErrSyncRootInvalid):
		return i18n.Error(loc, i18n.KeyLibrarySyncErrRootInvalid)
	case errors.Is(err, core.ErrSyncRootIsFilesystemRoot):
		return i18n.Error(loc, i18n.KeyLibrarySyncErrRootIsFilesystemRoot)
	case errors.Is(err, core.ErrSyncRootOverlapsExisting):
		return i18n.Error(loc, i18n.KeyLibrarySyncErrRootOverlapsExisting)
	case errors.Is(err, core.ErrSyncRootOverlapsInternalDir):
		return i18n.Error(loc, i18n.KeyLibrarySyncErrRootOverlapsInternalDir)
	case errors.Is(err, core.ErrSyncExclusionOutsideRoot):
		return i18n.Error(loc, i18n.KeyLibrarySyncErrExclusionOutsideRoot)
	case errors.Is(err, core.ErrSyncExclusionPatternEmpty):
		return i18n.Error(loc, i18n.KeyLibrarySyncErrExclusionPatternEmpty)
	case errors.Is(err, core.ErrSyncRecoveryGenerationStale):
		return i18n.Error(loc, i18n.KeyLibrarySyncErrRecoveryGenerationStale)
	default:
		return err
	}
}

// ListSyncFolders 返回全部已配置的同步文件夹、状态与排除规则。
func (s *SyncService) ListSyncFolders(ctx context.Context) ([]SyncFolderDTO, error) {
	views, err := s.coord.ListSyncFolders(ctx)
	if err != nil {
		return nil, s.mapError(err)
	}
	return mapped(views, syncFolderViewToDTO), nil
}

// PrescanSyncFolder 执行无状态预扫：校验路径与包含冲突，返回总文件数及顶层子目录文件计数。
func (s *SyncService) PrescanSyncFolder(
	ctx context.Context,
	rawPath string,
	exclusions []SyncExclusionInputDTO,
) (SyncPrescanResultDTO, error) {
	models := make([]storage.SyncExclusionModel, 0, len(exclusions))
	for _, ex := range exclusions {
		models = append(models, storage.SyncExclusionModel{
			Kind:    ex.Kind,
			Pattern: ex.Pattern,
		})
	}
	res, err := s.coord.PrescanSyncFolder(ctx, rawPath, models)
	if err != nil {
		return SyncPrescanResultDTO{}, s.mapError(err)
	}
	return syncPrescanToDTO(res), nil
}

// AddSyncFolder 校验并持久化新的同步文件夹与初始排除规则，随即异步启动首扫与实时监听。
func (s *SyncService) AddSyncFolder(ctx context.Context, input AddSyncFolderInputDTO) (SyncFolderDTO, error) {
	exclusions := make([]core.SyncExclusionInput, 0, len(input.Exclusions))
	for _, ex := range input.Exclusions {
		exclusions = append(exclusions, core.SyncExclusionInput{
			Kind:    ex.Kind,
			Pattern: ex.Pattern,
		})
	}
	view, err := s.coord.AddSyncFolder(ctx, core.AddSyncFolderInput{
		RootPath:   input.RootPath,
		Exclusions: exclusions,
	})
	if err != nil {
		return SyncFolderDTO{}, s.mapError(err)
	}
	return syncFolderViewToDTO(view), nil
}

// RemoveSyncFolder 移除同步文件夹配置；默认保留已同步资源并转为 manual=true，
// 仅在 removeUnedited 为 true 时同时清理该目录自动导入且未编辑的资源。
func (s *SyncService) RemoveSyncFolder(ctx context.Context, folderID string, removeUnedited bool) ([]string, error) {
	removedIDs, err := s.coord.RemoveSyncFolder(ctx, folderID, removeUnedited)
	if err != nil {
		return nil, s.mapError(err)
	}
	return nonNilStrings(removedIDs), nil
}

// SetSyncFolderEnabled 启停同步文件夹的实时监听与对账。
func (s *SyncService) SetSyncFolderEnabled(ctx context.Context, folderID string, enabled bool) (SyncFolderDTO, error) {
	view, err := s.coord.SetSyncFolderEnabled(ctx, folderID, enabled)
	if err != nil {
		return SyncFolderDTO{}, s.mapError(err)
	}
	return syncFolderViewToDTO(view), nil
}

// AddSyncExclusion 为同步文件夹新增排除规则（dir、file 或 glob），同事务将命中资源脱钩为手动资源。
func (s *SyncService) AddSyncExclusion(
	ctx context.Context,
	folderID string,
	kind SyncExclusionKind,
	rawPattern string,
) (SyncFolderDTO, error) {
	view, err := s.coord.AddSyncExclusion(ctx, folderID, kind, rawPattern)
	if err != nil {
		return SyncFolderDTO{}, s.mapError(err)
	}
	return syncFolderViewToDTO(view), nil
}

// AddSyncExclusionPaths 批量按本地路径添加手动排除项，自动区分文件与子目录并跳过根目录外路径。
func (s *SyncService) AddSyncExclusionPaths(
	ctx context.Context,
	folderID string,
	rawPaths []string,
) (AddSyncExclusionPathsResultDTO, error) {
	res, err := s.coord.AddSyncExclusionPaths(ctx, folderID, rawPaths)
	if err != nil {
		return AddSyncExclusionPathsResultDTO{}, s.mapError(err)
	}
	return AddSyncExclusionPathsResultDTO{
		Folder:              syncFolderViewToDTO(res.Folder),
		AddedCount:          res.AddedCount,
		SkippedOutsideCount: res.SkippedOutsideCount,
		SkippedMissingCount: res.SkippedMissingCount,
	}, nil
}

// ChooseSyncExclusionPaths 在目标同步文件夹根目录内弹出原生文件/子目录选择器。
func (s *SyncService) ChooseSyncExclusionPaths(
	ctx context.Context,
	folderID string,
	mode string,
) ([]string, error) {
	if s.exclusionPicker == nil {
		return []string{}, nil
	}
	views, err := s.coord.ListSyncFolders(ctx)
	if err != nil {
		return nil, s.mapError(err)
	}
	var target *core.SyncFolderView
	for i := range views {
		if views[i].ID == folderID {
			target = &views[i]
			break
		}
	}
	if target == nil {
		return nil, s.mapError(core.ErrSyncFolderNotFound)
	}
	info, err := os.Stat(target.RootPath)
	if err != nil || !info.IsDir() {
		return nil, s.mapError(core.ErrSyncRootInvalid)
	}

	normalizedMode := "any"
	switch mode {
	case "dir", "file":
		normalizedMode = mode
	}
	title, invalidMessage := exclusionPickerCopy(normalizedMode, s.currentLocale())
	paths, err := s.exclusionPicker(ctx, ExclusionPickerRequest{
		RootPath:       target.RootPath,
		Title:          title,
		InvalidMessage: invalidMessage,
		Mode:           normalizedMode,
	})
	if err != nil {
		return nil, s.mapError(err)
	}
	return nonNilStrings(paths), nil
}

func exclusionPickerCopy(mode string, locale i18n.Locale) (title string, invalidMessage string) {
	switch mode {
	case "dir":
		return i18n.T(locale, i18n.KeyLibrarySyncPickerDirTitle), i18n.T(locale, i18n.KeyLibrarySyncPickerDirInvalid)
	case "file":
		return i18n.T(locale, i18n.KeyLibrarySyncPickerFileTitle), i18n.T(locale, i18n.KeyLibrarySyncPickerFileInvalid)
	default:
		return i18n.T(locale, i18n.KeyLibrarySyncPickerAnyTitle), i18n.T(locale, i18n.KeyLibrarySyncPickerAnyInvalid)
	}
}

// RemoveSyncExclusion 删除单条排除规则；若为 deleted_file 则立即单路径补扫，若为 dir/glob 则重载监听并补扫。
func (s *SyncService) RemoveSyncExclusion(ctx context.Context, exclusionID string) (SyncFolderDTO, error) {
	view, err := s.coord.RemoveSyncExclusion(ctx, exclusionID)
	if err != nil {
		return SyncFolderDTO{}, s.mapError(err)
	}
	return syncFolderViewToDTO(view), nil
}

// ClearDeletedFileExclusions 清空指定同步文件夹的全部 deleted_file 排除记录并触发补扫。
func (s *SyncService) ClearDeletedFileExclusions(ctx context.Context, folderID string) (SyncFolderDTO, error) {
	view, err := s.coord.ClearDeletedFileExclusions(ctx, folderID)
	if err != nil {
		return SyncFolderDTO{}, s.mapError(err)
	}
	return syncFolderViewToDTO(view), nil
}

// RetrySyncFolder 重新检测 paused_root_missing 目录并在恢复后重启监听。
func (s *SyncService) RetrySyncFolder(ctx context.Context, folderID string) (SyncReconcileResultDTO, error) {
	res, err := s.coord.RetrySyncFolder(ctx, folderID)
	if err != nil {
		return SyncReconcileResultDTO{}, s.mapError(err)
	}
	return syncReconcileResultToDTO(res), nil
}

// ConfirmSyncFolderMassDelete 用户确认 paused_mass_delete 快照后放行当次对账并恢复监听。
func (s *SyncService) ConfirmSyncFolderMassDelete(
	ctx context.Context,
	folderID string,
	generation int64,
) (SyncReconcileResultDTO, error) {
	res, err := s.coord.ConfirmSyncFolderMassDelete(ctx, folderID, generation)
	if err != nil {
		return SyncReconcileResultDTO{}, s.mapError(err)
	}
	return syncReconcileResultToDTO(res), nil
}
