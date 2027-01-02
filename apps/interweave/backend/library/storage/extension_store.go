package storage

import (
	"context"
	"database/sql"
	"errors"
)

// ExtensionStore 收敛 extension_resource_origins 与 extension_resource_scopes 的 SQL 读写。
type ExtensionStore struct{}

func scanExtensionResourceOrigin(sc rowScanner) (ExtensionResourceOriginModel, error) {
	var m ExtensionResourceOriginModel
	var editedInt int
	err := sc.Scan(&m.ResourceID, &m.ExtensionID, &editedInt, &m.CreatedAt)
	if err != nil {
		return ExtensionResourceOriginModel{}, err
	}
	m.UserEdited = editedInt != 0
	return m, nil
}

func scanExtensionResourceScope(sc rowScanner) (ExtensionResourceScopeModel, error) {
	var m ExtensionResourceScopeModel
	err := sc.Scan(&m.ExtensionID, &m.ScopeID, &m.SourceID, &m.ResourceID, &m.CreatedAt)
	return m, err
}

// InsertOriginOrIgnore 幂等记录扩展新建资源的来源与 user_edited 标记。
func (ExtensionStore) InsertOriginOrIgnore(ctx context.Context, q Queryer, m ExtensionResourceOriginModel) error {
	editedInt := 0
	if m.UserEdited {
		editedInt = 1
	}
	_, err := q.ExecContext(ctx, `
		INSERT OR IGNORE INTO extension_resource_origins (resource_id, extension_id, user_edited, created_at)
		VALUES (?, ?, ?, ?)
	`, m.ResourceID, m.ExtensionID, editedInt, m.CreatedAt)
	return err
}

// GetOrigin 查询指定资源的扩展来源记录；不存在时返回 false。
func (ExtensionStore) GetOrigin(ctx context.Context, q Queryer, resourceID string) (ExtensionResourceOriginModel, bool, error) {
	row := q.QueryRowContext(ctx, `
		SELECT resource_id, extension_id, user_edited, created_at
		FROM extension_resource_origins
		WHERE resource_id = ?
	`, resourceID)
	m, err := scanExtensionResourceOrigin(row)
	if errors.Is(err, sql.ErrNoRows) {
		return ExtensionResourceOriginModel{}, false, nil
	}
	if err != nil {
		return ExtensionResourceOriginModel{}, false, err
	}
	return m, true, nil
}

// MarkUserEditedIfExtension 若目标资源由扩展新建（存在 extension_resource_origins），将其标记为 user_edited=1。
func (ExtensionStore) MarkUserEditedIfExtension(ctx context.Context, q Queryer, resourceID string) error {
	_, err := q.ExecContext(ctx, `
		UPDATE extension_resource_origins SET user_edited = 1 WHERE resource_id = ?
	`, resourceID)
	return err
}

// InsertScopeOrIgnore 幂等记录扩展作用域与资源/来源的归属关联。
func (ExtensionStore) InsertScopeOrIgnore(ctx context.Context, q Queryer, m ExtensionResourceScopeModel) error {
	_, err := q.ExecContext(ctx, `
		INSERT OR IGNORE INTO extension_resource_scopes (extension_id, scope_id, source_id, resource_id, created_at)
		VALUES (?, ?, ?, ?, ?)
	`, m.ExtensionID, m.ScopeID, m.SourceID, m.ResourceID, m.CreatedAt)
	return err
}

// ListScopesBySource 列出指定 Source 关联的全部扩展作用域记录。
func (ExtensionStore) ListScopesBySource(ctx context.Context, q Queryer, sourceID string) ([]ExtensionResourceScopeModel, error) {
	rows, err := q.QueryContext(ctx, `
		SELECT extension_id, scope_id, source_id, resource_id, created_at
		FROM extension_resource_scopes
		WHERE source_id = ?
		ORDER BY created_at ASC, extension_id ASC, scope_id ASC
	`, sourceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return collectRows(rows, scanExtensionResourceScope)
}

// ListScopesByResource 列出指定 Resource 关联的全部扩展作用域记录。
func (ExtensionStore) ListScopesByResource(ctx context.Context, q Queryer, resourceID string) ([]ExtensionResourceScopeModel, error) {
	rows, err := q.QueryContext(ctx, `
		SELECT extension_id, scope_id, source_id, resource_id, created_at
		FROM extension_resource_scopes
		WHERE resource_id = ?
		ORDER BY created_at ASC, extension_id ASC, scope_id ASC, source_id ASC
	`, resourceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return collectRows(rows, scanExtensionResourceScope)
}

// DeleteScopesBySource 删除指定 Source 下的全部扩展作用域关联。
func (ExtensionStore) DeleteScopesBySource(ctx context.Context, q Queryer, sourceID string) error {
	_, err := q.ExecContext(ctx, `DELETE FROM extension_resource_scopes WHERE source_id = ?`, sourceID)
	return err
}

// DeleteScopesByExtensionScope 删除指定 (extension_id, scope_id) 下的全部作用域关联。
func (ExtensionStore) DeleteScopesByExtensionScope(ctx context.Context, q Queryer, extensionID, scopeID string) error {
	_, err := q.ExecContext(ctx, `
		DELETE FROM extension_resource_scopes WHERE extension_id = ? AND scope_id = ?
	`, extensionID, scopeID)
	return err
}

// ListUneditedDeletableByScope 查询属于 (extension_id, scope_id) 且可安全删除的去重资源 ID：
// 必须满足 extension_resource_origins.extension_id = extensionID 且 user_edited = 0、
// 不存在 sync_resource_meta 与 rss_resource_meta 记录、且不被其他任意 (extension_id, scope_id) 引用。
func (ExtensionStore) ListUneditedDeletableByScope(ctx context.Context, q Queryer, extensionID, scopeID string) ([]string, error) {
	rows, err := q.QueryContext(ctx, `
		SELECT DISTINCT es.resource_id
		FROM extension_resource_scopes es
		INNER JOIN extension_resource_origins eo ON eo.resource_id = es.resource_id
		WHERE es.extension_id = ?
		  AND es.scope_id = ?
		  AND eo.extension_id = ?
		  AND eo.user_edited = 0
		  AND NOT EXISTS (
			SELECT 1 FROM sync_resource_meta sm
			WHERE sm.resource_id = es.resource_id
		  )
		  AND NOT EXISTS (
			SELECT 1 FROM rss_resource_meta rm
			WHERE rm.resource_id = es.resource_id
		  )
		  AND NOT EXISTS (
			SELECT 1 FROM extension_resource_scopes other
			WHERE other.resource_id = es.resource_id
			  AND (other.extension_id != ? OR other.scope_id != ?)
		  )
		ORDER BY es.resource_id ASC
	`, extensionID, scopeID, extensionID, extensionID, scopeID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return collectRows(rows, scanString)
}
