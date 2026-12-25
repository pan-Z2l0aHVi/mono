package storage

import (
	"context"
)

// 收敛 taggings 归属表的写操作，向服务层隐藏 SQL 细节。
type TaggingStore struct{}

// 建立 Resource 与 Tag 的归属；重复归属被忽略。
func (TaggingStore) Insert(ctx context.Context, q Queryer, tagging TaggingModel) error {
	_, err := q.ExecContext(ctx, `
		INSERT OR IGNORE INTO taggings (resource_id, tag_id, created_at)
		VALUES (?, ?, ?)
	`, tagging.ResourceID, tagging.TagID, tagging.CreatedAt)
	return err
}

// 解除单个 Resource 的归属；不存在时返回 ErrTaggingNotFound。
func (TaggingStore) Delete(ctx context.Context, q Queryer, resourceID string, tagID string) error {
	return execAffected(ctx, q, ErrTaggingNotFound, `
		DELETE FROM taggings WHERE resource_id = ? AND tag_id = ?
	`, resourceID, tagID)
}

// DeleteExcept 解除单个 Resource 上不在 keepIDs 里的全部归属；keepIDs 为空时清空。
// keepIDs <= locationQueryBatch 时走单条 SQL 快路径；超限时在调用方写事务内查询现存标签、
// Go 层计算差集并分块 DELETE IN (...)，无 TEMP TABLE 残留风险且不受 SQLite 参数上限约束。
func (TaggingStore) DeleteExcept(ctx context.Context, q Queryer, resourceID string, keepIDs []string) error {
	if len(keepIDs) == 0 {
		_, err := q.ExecContext(ctx, `
			DELETE FROM taggings WHERE resource_id = ?
		`, resourceID)
		return err
	}
	if len(keepIDs) <= locationQueryBatch {
		args := make([]any, 0, len(keepIDs)+1)
		args = append(args, resourceID)
		for _, id := range keepIDs {
			args = append(args, id)
		}
		_, err := q.ExecContext(ctx, `
			DELETE FROM taggings
			WHERE resource_id = ? AND tag_id NOT IN (`+placeholders(len(keepIDs))+`)
		`, args...)
		return err
	}

	existingIDs, err := func() ([]string, error) {
		rows, qErr := q.QueryContext(ctx, `SELECT tag_id FROM taggings WHERE resource_id = ?`, resourceID)
		if qErr != nil {
			return nil, qErr
		}
		defer rows.Close()
		return collectRows(rows, scanString)
	}()
	if err != nil {
		return err
	}
	if len(existingIDs) == 0 {
		return nil
	}
	keepSet := make(map[string]struct{}, len(keepIDs))
	for _, id := range keepIDs {
		keepSet[id] = struct{}{}
	}
	toDelete := make([]string, 0)
	for _, id := range existingIDs {
		if _, ok := keepSet[id]; !ok {
			toDelete = append(toDelete, id)
		}
	}
	if len(toDelete) == 0 {
		return nil
	}
	for _, chunk := range chunkValues(toDelete, locationQueryBatch) {
		args := make([]any, 0, len(chunk)+1)
		args = append(args, resourceID)
		for _, id := range chunk {
			args = append(args, id)
		}
		if _, err := q.ExecContext(ctx, `
			DELETE FROM taggings
			WHERE resource_id = ? AND tag_id IN (`+placeholders(len(chunk))+`)
		`, args...); err != nil {
			return err
		}
	}
	return nil
}
