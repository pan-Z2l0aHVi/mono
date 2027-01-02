package storage

import (
	"context"
	"database/sql"
	"errors"
)

// 收敛 sources 表的读写、bool↔int 转换与行扫描，向服务层隐藏 SQL 细节。
type SourceStore struct{}

const sourceSelectFrom = `
	SELECT s.id, s.resource_id, s.type, s.location, s.available, s.is_preferred, s.order_index, s.metadata_json,
	       COALESCE(m.width, 0), COALESCE(m.height, 0), COALESCE(m.duration_ms, 0), s.created_at, s.updated_at
	FROM sources s
	LEFT JOIN source_media_meta m ON m.source_id = s.id
`

// 为 Resource 持久化一个外部入口。
func (SourceStore) Insert(ctx context.Context, q Queryer, src SourceModel) error {
	_, err := q.ExecContext(ctx, `
		INSERT INTO sources (id, resource_id, type, location, available, is_preferred, order_index, metadata_json, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, src.ID, src.ResourceID, src.Type, src.Location, boolToInt(src.Available), boolToInt(src.IsPreferred), src.OrderIndex, src.MetadataJSON, src.CreatedAt, src.UpdatedAt)
	return err
}

// 以稳定身份读取单个 Source。
func (SourceStore) Get(ctx context.Context, q Queryer, id string) (SourceModel, error) {
	row := q.QueryRowContext(ctx, sourceSelectFrom+`WHERE s.id = ?`, id)
	src, err := scanSource(row)
	if errors.Is(err, sql.ErrNoRows) {
		return SourceModel{}, ErrSourceNotFound
	}
	return src, err
}

// GetByIDs 按 Source ID 批量分块读取 Source，返回 id -> SourceModel 映射，供找回与回填消除 N+1 点查。
func (SourceStore) GetByIDs(ctx context.Context, q Queryer, ids []string) (map[string]SourceModel, error) {
	result := make(map[string]SourceModel, len(ids))
	if len(ids) == 0 {
		return result, nil
	}
	items, err := queryChunks(ids, func(chunk []string) ([]SourceModel, error) {
		args := make([]any, len(chunk))
		for i, id := range chunk {
			args[i] = id
		}
		rows, qErr := q.QueryContext(ctx, sourceSelectFrom+`WHERE s.id IN (`+placeholders(len(chunk))+`)`, args...)
		if qErr != nil {
			return nil, qErr
		}
		defer rows.Close()
		return collectRows(rows, scanSource)
	})
	if err != nil {
		return nil, err
	}
	for _, item := range items {
		result[item.ID] = item
	}
	return result, nil
}

// 批量读取多个 Resource 的全部 Source 并按资源分组，各自保持添加顺位；
// 内部按 locationQueryBatch 分块，供批量视图装配避免逐资源查询。
func (SourceStore) ListByResources(ctx context.Context, q Queryer, resourceIDs []string) (map[string][]SourceModel, error) {
	result := make(map[string][]SourceModel, len(resourceIDs))
	if len(resourceIDs) == 0 {
		return result, nil
	}
	items, err := queryChunks(resourceIDs, func(chunk []string) ([]SourceModel, error) {
		args := make([]any, len(chunk))
		for i, id := range chunk {
			args[i] = id
		}
		rows, qErr := q.QueryContext(ctx, sourceSelectFrom+`WHERE s.resource_id IN (`+placeholders(len(chunk))+`) ORDER BY s.resource_id ASC, s.order_index ASC`, args...)
		if qErr != nil {
			return nil, qErr
		}
		defer rows.Close()
		return collectRows(rows, scanSource)
	})
	if err != nil {
		return nil, err
	}
	for _, src := range items {
		result[src.ResourceID] = append(result[src.ResourceID], src)
	}
	return result, nil
}

// 返回库内全部文件 Source 的位置；文件可用性监听以此为权威目标集合全量重建，
// 因此不按批次分片。
func (SourceStore) ListFileSourceLocations(ctx context.Context, q Queryer) ([]string, error) {
	rows, err := q.QueryContext(ctx, `SELECT location FROM sources WHERE type = 'file' AND location != ''`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return collectRows(rows, scanString)
}

// 返回库内全部文件 Source 的完整模型；指纹回填等仅面向本地文件的后台任务以此为名单。
func (SourceStore) ListFileSources(ctx context.Context, q Queryer) ([]SourceModel, error) {
	rows, err := q.QueryContext(ctx, sourceSelectFrom+`WHERE s.type = 'file' AND s.location != ''`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return collectRows(rows, scanSource)
}

// 返回库内全部 Source（含 file 与 url）；派生缩略图缓存的归属清理以此为全量名单，
// 避免远程 URL 缩略图在启动清理时被误删。
func (SourceStore) ListAllSources(ctx context.Context, q Queryer) ([]SourceModel, error) {
	rows, err := q.QueryContext(ctx, sourceSelectFrom)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return collectRows(rows, scanSource)
}

// 按位置与类型反查非空 Source（忽略空占位 location == ""）。
// 兼容历史库中可能存在的重复记录，返回全部命中条目供冲突检测与调用方裁决。
func (SourceStore) ListSourcesByLocations(ctx context.Context, q Queryer, srcType SourceType, locations []string) ([]SourceModel, error) {
	nonEmpty := make([]string, 0, len(locations))
	for _, location := range locations {
		if location != "" {
			nonEmpty = append(nonEmpty, location)
		}
	}
	if len(nonEmpty) == 0 {
		return []SourceModel{}, nil
	}

	result := make([]SourceModel, 0, len(nonEmpty))
	for _, chunk := range chunkValues(nonEmpty, locationQueryBatch) {
		args := make([]any, 0, len(chunk)+1)
		args = append(args, srcType)
		for _, location := range chunk {
			args = append(args, location)
		}
		scanned, err := func() ([]SourceModel, error) {
			rows, qErr := q.QueryContext(ctx, sourceSelectFrom+`WHERE s.type = ? AND s.location != '' AND s.location IN (`+placeholders(len(chunk))+`) ORDER BY s.created_at ASC, s.id ASC`, args...)
			if qErr != nil {
				return nil, qErr
			}
			defer rows.Close()
			return collectRows(rows, scanSource)
		}()
		if err != nil {
			return nil, err
		}
		result = append(result, scanned...)
	}
	return result, nil
}

// 按位置反查文件 Source 供文件可用性监听把内核事件路径解析为受影响入口。
// 类型过滤不可省：同一路径既能是文件入口也能是 URL 入口，URL 不得混进监听集合。
func (s SourceStore) ListFileSourcesByLocations(ctx context.Context, q Queryer, locations []string) ([]SourceModel, error) {
	return s.ListSourcesByLocations(ctx, q, SourceTypeFile, locations)
}

// 原子替换 Source 自身的入口数据，保留其顺位与首选角色；目标不存在时返回 ErrSourceNotFound。
func (SourceStore) Replace(ctx context.Context, q Queryer, id string, srcType SourceType, location string, available bool, metadataJSON string, now int64) error {
	return execAffected(ctx, q, ErrSourceNotFound, `
		UPDATE sources
		SET type = ?, location = ?, available = ?, metadata_json = ?, updated_at = ?
		WHERE id = ?
	`, srcType, location, boolToInt(available), metadataJSON, now, id)
}

// ClearToEmptyUnavailable 将被强制接管的唯一 Source 置空失效，保留其身份、类型、顺位与首选角色作为空来源占位。
func (SourceStore) ClearToEmptyUnavailable(ctx context.Context, q Queryer, id string, now int64) error {
	return execAffected(ctx, q, ErrSourceNotFound, `
		UPDATE sources
		SET location = '', available = 0, metadata_json = '', updated_at = ?
		WHERE id = ?
	`, now, id)
}

// UpdateLocation 在目录内重命名/移动时原位更新文件 Source 的路径，保留顺位、首选角色与原 available（可用性翻转统一走 AvailabilityGate）。
func (SourceStore) UpdateLocation(ctx context.Context, q Queryer, id string, location string, now int64) error {
	return execAffected(ctx, q, ErrSourceNotFound, `
		UPDATE sources
		SET location = ?, updated_at = ?
		WHERE id = ?
	`, location, now, id)
}

// 仅在用户明确刷新时更新入口可用状态与展示元数据。
func (SourceStore) UpdateAvailability(ctx context.Context, q Queryer, id string, available bool, metadataJSON string, now int64) error {
	return execAffected(ctx, q, ErrSourceNotFound, `
		UPDATE sources
		SET available = ?, metadata_json = ?, updated_at = ?
		WHERE id = ?
	`, boolToInt(available), metadataJSON, now, id)
}

// 清除某 Resource 的当前首选标记，维持唯一首选的不变量。
func (SourceStore) ClearPreferred(ctx context.Context, q Queryer, resourceID string, now int64) error {
	_, err := q.ExecContext(ctx, `
		UPDATE sources SET is_preferred = 0, updated_at = ? WHERE resource_id = ?
	`, now, resourceID)
	return err
}

// 将指定 Source 标记为 Resource 的首选；不归属该 Resource 时返回 ErrSourceNotFound。
func (SourceStore) SetPreferred(ctx context.Context, q Queryer, id string, resourceID string, now int64) error {
	return execAffected(ctx, q, ErrSourceNotFound, `
		UPDATE sources SET is_preferred = 1, updated_at = ? WHERE id = ? AND resource_id = ?
	`, now, id, resourceID)
}

// 按添加顺位返回 Resource 的下一个首选 Source。
func (SourceStore) NextPreferredID(ctx context.Context, q Queryer, resourceID string) (string, error) {
	var id string
	err := q.QueryRowContext(ctx, `
		SELECT id FROM sources WHERE resource_id = ? ORDER BY order_index ASC LIMIT 1
	`, resourceID).Scan(&id)
	return id, err
}

// NextPreferredNonEmptyID 优先选择非空、可用的下一个 Source，避免多来源切换首选时退回空或失效来源。
func (SourceStore) NextPreferredNonEmptyID(ctx context.Context, q Queryer, resourceID string) (string, error) {
	var id string
	err := q.QueryRowContext(ctx, `
		SELECT id FROM sources
		WHERE resource_id = ?
		ORDER BY (location != '') DESC, available DESC, order_index ASC
		LIMIT 1
	`, resourceID).Scan(&id)
	return id, err
}

// 返回某 Resource 当前最大的添加顺位；没有 Source 时为 -1。
func (SourceStore) MaxOrder(ctx context.Context, q Queryer, resourceID string) (int, error) {
	var maxOrder int
	err := q.QueryRowContext(ctx, `
		SELECT COALESCE(MAX(order_index), -1) FROM sources WHERE resource_id = ?
	`, resourceID).Scan(&maxOrder)
	return maxOrder, err
}

// 统计某 Resource 当前的 Source 数量。
func (SourceStore) CountByResource(ctx context.Context, q Queryer, resourceID string) (int, error) {
	var count int
	err := q.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM sources WHERE resource_id = ?
	`, resourceID).Scan(&count)
	return count, err
}

// 仅移除 Source 记录；调用方需先保证 Resource 至少保留一个入口。
func (SourceStore) Delete(ctx context.Context, q Queryer, id string) error {
	_, err := q.ExecContext(ctx, `DELETE FROM sources WHERE id = ?`, id)
	return err
}

// DeleteMediaMeta 清空 Source 的媒体宽高与时长元数据（替换 Source 时避免继承旧文件尺寸）。
func (SourceStore) DeleteMediaMeta(ctx context.Context, q Queryer, sourceID string) error {
	_, err := q.ExecContext(ctx, `DELETE FROM source_media_meta WHERE source_id = ?`, sourceID)
	return err
}

// FillMediaMetaMissing 只在既有字段为 0 时写入探测/回写值，后端已确定的字段不被覆盖。
func (SourceStore) FillMediaMetaMissing(ctx context.Context, q Queryer, sourceID string, width int, height int, durationMs int64, now int64) error {
	if width <= 0 && height <= 0 && durationMs <= 0 {
		return nil
	}
	_, err := q.ExecContext(ctx, `
		INSERT INTO source_media_meta (source_id, width, height, duration_ms, updated_at)
		VALUES (?, ?, ?, ?, ?)
		ON CONFLICT(source_id) DO UPDATE SET
			width = CASE WHEN COALESCE(source_media_meta.width, 0) > 0 THEN source_media_meta.width ELSE excluded.width END,
			height = CASE WHEN COALESCE(source_media_meta.height, 0) > 0 THEN source_media_meta.height ELSE excluded.height END,
			duration_ms = CASE WHEN COALESCE(source_media_meta.duration_ms, 0) > 0 THEN source_media_meta.duration_ms ELSE excluded.duration_ms END,
			updated_at = excluded.updated_at
	`, sourceID, max(0, width), max(0, height), max(int64(0), durationMs), now)
	return err
}

// ReplaceMediaMeta 用一次成功探测的精确结果替换 Source 的媒体元数据；
// 没有任何字段时清空旧行，供调用方在确认可替换后使用。
func (SourceStore) ReplaceMediaMeta(ctx context.Context, q Queryer, sourceID string, width int, height int, durationMs int64, now int64) error {
	if err := (SourceStore{}).DeleteMediaMeta(ctx, q, sourceID); err != nil {
		return err
	}
	return (SourceStore{}).UpsertMediaMeta(ctx, q, sourceID, width, height, durationMs, now)
}

// TouchUpdatedAt 推进 Source 的 updated_at，使缩略图版本查询与前端刷新感知到内容变化。
func (SourceStore) TouchUpdatedAt(ctx context.Context, q Queryer, sourceID string, now int64) error {
	return execAffected(ctx, q, ErrSourceNotFound, `
		UPDATE sources SET updated_at = ? WHERE id = ?
	`, now, sourceID)
}

// UpsertMediaMeta 懒写入或合并更新 Source 的媒体宽高与时长元数据。
func (SourceStore) UpsertMediaMeta(ctx context.Context, q Queryer, sourceID string, width int, height int, durationMs int64, now int64) error {
	if width <= 0 && height <= 0 && durationMs <= 0 {
		return nil
	}
	_, err := q.ExecContext(ctx, `
		INSERT INTO source_media_meta (source_id, width, height, duration_ms, updated_at)
		VALUES (?, ?, ?, ?, ?)
		ON CONFLICT(source_id) DO UPDATE SET
			width = CASE WHEN excluded.width > 0 THEN excluded.width ELSE source_media_meta.width END,
			height = CASE WHEN excluded.height > 0 THEN excluded.height ELSE source_media_meta.height END,
			duration_ms = CASE WHEN excluded.duration_ms > 0 THEN excluded.duration_ms ELSE source_media_meta.duration_ms END,
			updated_at = excluded.updated_at
	`, sourceID, max(0, width), max(0, height), max(int64(0), durationMs), now)
	return err
}

func scanSource(sc rowScanner) (SourceModel, error) {
	var src SourceModel
	var availInt, prefInt int
	err := sc.Scan(&src.ID, &src.ResourceID, &src.Type, &src.Location, &availInt, &prefInt, &src.OrderIndex, &src.MetadataJSON, &src.Width, &src.Height, &src.DurationMs, &src.CreatedAt, &src.UpdatedAt)
	if err != nil {
		return SourceModel{}, err
	}
	src.Available = availInt != 0
	src.IsPreferred = prefInt != 0
	return src, nil
}

func boolToInt(b bool) int {
	if b {
		return 1
	}
	return 0
}
