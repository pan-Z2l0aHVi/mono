package storage

import (
	"context"
	"database/sql"
	"errors"
)

// 收敛 resources 表的读写与行扫描，向服务层隐藏 SQL 细节。
type ResourceStore struct{}

// resourceSelect 统一派生 Manual（仅由 sync_resource_meta 决定）与 IngestionOrigin（使用 EXISTS 避免多订阅笛卡尔积）。
const resourceSelect = `
	SELECT r.id, r.title, r.note,
		CASE WHEN m.resource_id IS NULL THEN 1 ELSE 0 END,
		CASE
			WHEN m.resource_id IS NOT NULL THEN 'sync_folder'
			WHEN EXISTS (
				SELECT 1 FROM rss_resource_meta rm
				WHERE rm.resource_id = r.id
			) THEN 'rss'
			WHEN EXISTS (
				SELECT 1 FROM extension_resource_origins eo
				WHERE eo.resource_id = r.id
			) THEN 'extension'
			ELSE 'manual'
		END,
		r.created_at, r.updated_at
	FROM resources r
	LEFT JOIN sync_resource_meta m ON m.resource_id = r.id
`

// 为新建 Resource 持久化库内上下文。
func (ResourceStore) Insert(ctx context.Context, q Queryer, res ResourceModel) error {
	_, err := q.ExecContext(ctx, `
		INSERT INTO resources (id, title, note, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?)
	`, res.ID, res.Title, res.Note, res.CreatedAt, res.UpdatedAt)
	return err
}

// 以稳定身份读取单个 Resource。
func (ResourceStore) Get(ctx context.Context, q Queryer, id string) (ResourceModel, error) {
	row := q.QueryRowContext(ctx, resourceSelect+`
		WHERE r.id = ?
	`, id)
	res, err := scanResource(row)
	if errors.Is(err, sql.ErrNoRows) {
		return ResourceModel{}, ErrResourceNotFound
	}
	return res, err
}

// 以稳定身份批量读取 Resource；结果顺序与传入顺序无关，由调用方负责重排。
func (ResourceStore) GetByIDs(ctx context.Context, q Queryer, ids []string) ([]ResourceModel, error) {
	return queryChunks(ids, func(chunk []string) ([]ResourceModel, error) {
		args := make([]any, len(chunk))
		for i, id := range chunk {
			args[i] = id
		}
		rows, err := q.QueryContext(ctx, resourceSelect+`
			WHERE r.id IN (`+placeholders(len(chunk))+`)
		`, args...)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		return collectRows(rows, scanResource)
	})
}

// 以最近纳入优先的顺序读取全部 Resource。
func (ResourceStore) List(ctx context.Context, q Queryer) ([]ResourceModel, error) {
	rows, err := q.QueryContext(ctx, resourceSelect+`
		ORDER BY r.created_at DESC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return collectRows(rows, scanResource)
}

// 更新库内标题，不触碰外部内容；目标不存在时返回 ErrResourceNotFound。
func (ResourceStore) UpdateTitle(ctx context.Context, q Queryer, id string, title string, now int64) error {
	return execAffected(ctx, q, ErrResourceNotFound, `
		UPDATE resources SET title = ?, updated_at = ? WHERE id = ?
	`, title, now, id)
}

// 仅保存简短个人上下文；目标不存在时返回 ErrResourceNotFound。
func (ResourceStore) UpdateNote(ctx context.Context, q Queryer, id string, note string, now int64) error {
	return execAffected(ctx, q, ErrResourceNotFound, `
		UPDATE resources SET note = ?, updated_at = ? WHERE id = ?
	`, note, now, id)
}

// 从资源库移除记录；目标不存在时返回 ErrResourceNotFound。
func (ResourceStore) Delete(ctx context.Context, q Queryer, id string) error {
	return execAffected(ctx, q, ErrResourceNotFound, `DELETE FROM resources WHERE id = ?`, id)
}

// 仅判断目标是否存在于库内。
func (ResourceStore) Exists(ctx context.Context, q Queryer, id string) (bool, error) {
	var count int
	err := q.QueryRowContext(ctx, `SELECT COUNT(*) FROM resources WHERE id = ?`, id).Scan(&count)
	return count != 0, err
}

// 统计库内 Resource 总数。
func (ResourceStore) Count(ctx context.Context, q Queryer) (int, error) {
	var count int
	err := q.QueryRowContext(ctx, `SELECT COUNT(*) FROM resources`).Scan(&count)
	return count, err
}

func scanResource(sc rowScanner) (ResourceModel, error) {
	var res ResourceModel
	var manualInt int
	var origin string
	err := sc.Scan(&res.ID, &res.Title, &res.Note, &manualInt, &origin, &res.CreatedAt, &res.UpdatedAt)
	if err != nil {
		return ResourceModel{}, err
	}
	res.Manual = manualInt != 0
	res.IngestionOrigin = IngestionOrigin(origin)
	return res, nil
}
