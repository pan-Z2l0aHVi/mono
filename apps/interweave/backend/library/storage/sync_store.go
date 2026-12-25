package storage

import (
	"context"
	"database/sql"
	"errors"
)

// SyncFolderStatus 是同步文件夹的结构化运行状态，与人类可读诊断文本 last_error 解耦。
type SyncFolderStatus string

const (
	SyncFolderStatusActive            SyncFolderStatus = "active"
	SyncFolderStatusPausedRootMissing SyncFolderStatus = "paused_root_missing"
	SyncFolderStatusPausedMassDelete  SyncFolderStatus = "paused_mass_delete"
	SyncFolderStatusDegraded          SyncFolderStatus = "degraded"
)

// SyncExclusionKind 区分用户手动排除的子目录、具体文件、通配符与 App 内删除自动同步资源产生的防回流记录。
type SyncExclusionKind string

const (
	SyncExclusionKindDir         SyncExclusionKind = "dir"
	SyncExclusionKindFile        SyncExclusionKind = "file"
	SyncExclusionKindGlob        SyncExclusionKind = "glob"
	SyncExclusionKindDeletedFile SyncExclusionKind = "deleted_file"
)

// SyncFolderModel 持久化单个本地同步文件夹配置及其最新状态。
type SyncFolderModel struct {
	ID           string           `json:"id"`
	RootPath     string           `json:"root_path"`
	Enabled      bool             `json:"enabled"`
	Status       SyncFolderStatus `json:"status"`
	CreatedAt    int64            `json:"created_at"`
	LastSyncedAt int64            `json:"last_synced_at"`
	LastError    string           `json:"last_error"`
}

// SyncExclusionModel 持久化单条子路径过滤或防回流规则（pattern 统一为 POSIX '/' + NFC 相对路径）。
type SyncExclusionModel struct {
	ID        string            `json:"id"`
	FolderID  string            `json:"folder_id"`
	Pattern   string            `json:"pattern"`
	Kind      SyncExclusionKind `json:"kind"`
	CreatedAt int64             `json:"created_at"`
}

// SyncSourceLinkModel 记录一条自动同步导入的 Source 与其所属同步文件夹的归属关系。
type SyncSourceLinkModel struct {
	SourceID string `json:"source_id"`
	FolderID string `json:"folder_id"`
}

// SyncResourceMetaModel 是自动同步资源的伴生元数据：存在记录即 manual=false，不存在即 manual=true。
type SyncResourceMetaModel struct {
	ResourceID  string `json:"resource_id"`
	TitleEdited bool   `json:"title_edited"`
}

// SyncLinkedSource 是对账与生命周期维护所需的关联视图：合并 Source、归属目录与指纹基础属性。
type SyncLinkedSource struct {
	SourceID       string
	ResourceID     string
	FolderID       string
	Location       string
	Available      bool
	Title          string
	Note           string
	TitleEdited    bool
	SourceCount    int
	TagCount       int
	Fingerprint    FingerprintState
	HasFingerprint bool
}

// SyncStore 收敛 4 张同步表的读写与不变量维护 SQL。
type SyncStore struct{}

func (SyncStore) InsertFolder(ctx context.Context, q Queryer, folder SyncFolderModel) error {
	status := folder.Status
	if status == "" {
		status = SyncFolderStatusActive
	}
	_, err := q.ExecContext(ctx, `
		INSERT INTO sync_folders (id, root_path, enabled, status, created_at, last_synced_at, last_error)
		VALUES (?, ?, ?, ?, ?, ?, ?)
	`, folder.ID, folder.RootPath, boolToInt(folder.Enabled), string(status), folder.CreatedAt, folder.LastSyncedAt, folder.LastError)
	return err
}

func (SyncStore) GetFolder(ctx context.Context, q Queryer, id string) (SyncFolderModel, error) {
	row := q.QueryRowContext(ctx, `
		SELECT id, root_path, enabled, status, created_at, COALESCE(last_synced_at, 0), COALESCE(last_error, '')
		FROM sync_folders WHERE id = ?
	`, id)
	model, err := scanSyncFolder(row)
	if errors.Is(err, sql.ErrNoRows) {
		return SyncFolderModel{}, ErrSyncFolderNotFound
	}
	return model, err
}

func (SyncStore) ListFolders(ctx context.Context, q Queryer) ([]SyncFolderModel, error) {
	rows, err := q.QueryContext(ctx, `
		SELECT id, root_path, enabled, status, created_at, COALESCE(last_synced_at, 0), COALESCE(last_error, '')
		FROM sync_folders ORDER BY created_at ASC, id ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return collectRows(rows, scanSyncFolder)
}

func (SyncStore) UpdateFolderEnabled(ctx context.Context, q Queryer, id string, enabled bool) error {
	return execAffected(ctx, q, ErrSyncFolderNotFound, `
		UPDATE sync_folders SET enabled = ? WHERE id = ?
	`, boolToInt(enabled), id)
}

func (SyncStore) UpdateFolderStatus(ctx context.Context, q Queryer, id string, status SyncFolderStatus, lastError string, lastSyncedAt int64) error {
	if lastSyncedAt > 0 {
		return execAffected(ctx, q, ErrSyncFolderNotFound, `
			UPDATE sync_folders SET status = ?, last_error = ?, last_synced_at = ? WHERE id = ?
		`, string(status), lastError, lastSyncedAt, id)
	}
	return execAffected(ctx, q, ErrSyncFolderNotFound, `
		UPDATE sync_folders SET status = ?, last_error = ? WHERE id = ?
	`, string(status), lastError, id)
}

func (SyncStore) DeleteFolder(ctx context.Context, q Queryer, id string) error {
	return execAffected(ctx, q, ErrSyncFolderNotFound, `DELETE FROM sync_folders WHERE id = ?`, id)
}

// InsertExclusionOrIgnore 幂等写入排除规则（防重复插入引发事务回滚，也不覆盖其他 kind 规则）。
func (SyncStore) InsertExclusionOrIgnore(ctx context.Context, q Queryer, excl SyncExclusionModel) error {
	_, err := q.ExecContext(ctx, `
		INSERT OR IGNORE INTO sync_folder_exclusions (id, folder_id, pattern, kind, created_at)
		VALUES (?, ?, ?, ?, ?)
	`, excl.ID, excl.FolderID, excl.Pattern, string(excl.Kind), excl.CreatedAt)
	return err
}

func (SyncStore) ListExclusionsByFolder(ctx context.Context, q Queryer, folderID string) ([]SyncExclusionModel, error) {
	rows, err := q.QueryContext(ctx, `
		SELECT id, folder_id, pattern, kind, created_at
		FROM sync_folder_exclusions
		WHERE folder_id = ?
		ORDER BY created_at ASC, id ASC
	`, folderID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return collectRows(rows, scanSyncExclusion)
}

func (SyncStore) ListAllExclusions(ctx context.Context, q Queryer) ([]SyncExclusionModel, error) {
	rows, err := q.QueryContext(ctx, `
		SELECT id, folder_id, pattern, kind, created_at
		FROM sync_folder_exclusions
		ORDER BY folder_id ASC, created_at ASC, id ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return collectRows(rows, scanSyncExclusion)
}

func (SyncStore) GetExclusion(ctx context.Context, q Queryer, id string) (SyncExclusionModel, error) {
	row := q.QueryRowContext(ctx, `
		SELECT id, folder_id, pattern, kind, created_at
		FROM sync_folder_exclusions WHERE id = ?
	`, id)
	model, err := scanSyncExclusion(row)
	if errors.Is(err, sql.ErrNoRows) {
		return SyncExclusionModel{}, ErrSyncExclusionNotFound
	}
	return model, err
}

func (SyncStore) DeleteExclusion(ctx context.Context, q Queryer, id string) error {
	return execAffected(ctx, q, ErrSyncExclusionNotFound, `DELETE FROM sync_folder_exclusions WHERE id = ?`, id)
}

func (SyncStore) DeleteExclusionsByKind(ctx context.Context, q Queryer, folderID string, kind SyncExclusionKind) error {
	_, err := q.ExecContext(ctx, `DELETE FROM sync_folder_exclusions WHERE folder_id = ? AND kind = ?`, folderID, string(kind))
	return err
}

func (SyncStore) DeleteExclusionByFolderKindPattern(ctx context.Context, q Queryer, folderID string, kind SyncExclusionKind, pattern string) error {
	_, err := q.ExecContext(ctx, `DELETE FROM sync_folder_exclusions WHERE folder_id = ? AND kind = ? AND pattern = ?`, folderID, string(kind), pattern)
	return err
}

func (SyncStore) InsertSourceLink(ctx context.Context, q Queryer, link SyncSourceLinkModel) error {
	_, err := q.ExecContext(ctx, `
		INSERT OR REPLACE INTO sync_source_links (source_id, folder_id) VALUES (?, ?)
	`, link.SourceID, link.FolderID)
	return err
}

func (SyncStore) DeleteSourceLink(ctx context.Context, q Queryer, sourceID string) error {
	_, err := q.ExecContext(ctx, `DELETE FROM sync_source_links WHERE source_id = ?`, sourceID)
	return err
}

func (SyncStore) DeleteSourceLinks(ctx context.Context, q Queryer, sourceIDs []string) error {
	if len(sourceIDs) == 0 {
		return nil
	}
	for _, chunk := range chunkValues(sourceIDs, locationQueryBatch) {
		args := make([]any, len(chunk))
		for i, id := range chunk {
			args[i] = id
		}
		if _, err := q.ExecContext(ctx, `DELETE FROM sync_source_links WHERE source_id IN (`+placeholders(len(chunk))+`)`, args...); err != nil {
			return err
		}
	}
	return nil
}

func (SyncStore) GetSourceLink(ctx context.Context, q Queryer, sourceID string) (SyncSourceLinkModel, bool, error) {
	var link SyncSourceLinkModel
	err := q.QueryRowContext(ctx, `SELECT source_id, folder_id FROM sync_source_links WHERE source_id = ?`, sourceID).
		Scan(&link.SourceID, &link.FolderID)
	if errors.Is(err, sql.ErrNoRows) {
		return SyncSourceLinkModel{}, false, nil
	}
	if err != nil {
		return SyncSourceLinkModel{}, false, err
	}
	return link, true, nil
}

// ListSourceLinksByResource 返回指定 Resource 关联的全部同步 Source 及其所在目录与路径。
type ResourceSyncLink struct {
	SourceID string
	FolderID string
	Location string
	RootPath string
}

func (SyncStore) ListSourceLinksByResource(ctx context.Context, q Queryer, resourceID string) ([]ResourceSyncLink, error) {
	rows, err := q.QueryContext(ctx, `
		SELECT l.source_id, l.folder_id, s.location, f.root_path
		FROM sync_source_links l
		JOIN sources s ON s.id = l.source_id
		JOIN sync_folders f ON f.id = l.folder_id
		WHERE s.resource_id = ?
	`, resourceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return collectRows(rows, func(sc rowScanner) (ResourceSyncLink, error) {
		var item ResourceSyncLink
		err := sc.Scan(&item.SourceID, &item.FolderID, &item.Location, &item.RootPath)
		return item, err
	})
}

func (SyncStore) CountSourceLinksByFolder(ctx context.Context, q Queryer, folderID string) (int, error) {
	var count int
	err := q.QueryRowContext(ctx, `SELECT COUNT(*) FROM sync_source_links WHERE folder_id = ?`, folderID).Scan(&count)
	return count, err
}

// CountSourceLinksByFolders 一次性按 folder_id 聚合全部同步目录的已关联源数，消除 ListSyncFolders 中的 N+1。
func (SyncStore) CountSourceLinksByFolders(ctx context.Context, q Queryer) (map[string]int, error) {
	rows, err := q.QueryContext(ctx, `SELECT folder_id, COUNT(*) FROM sync_source_links GROUP BY folder_id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	counts := make(map[string]int)
	for rows.Next() {
		var folderID string
		var count int
		if err := rows.Scan(&folderID, &count); err != nil {
			return nil, err
		}
		counts[folderID] = count
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return counts, nil
}

func (SyncStore) CountSourceLinksByResource(ctx context.Context, q Queryer, resourceID string) (int, error) {
	var count int
	err := q.QueryRowContext(ctx, `
		SELECT COUNT(*)
		FROM sync_source_links l
		JOIN sources s ON s.id = l.source_id
		WHERE s.resource_id = ?
	`, resourceID).Scan(&count)
	return count, err
}

// ListLinkedSourcesByFolder 返回指定同步目录下的全部关联 Source 及编辑态/指纹信息，供对账与清理使用。
func (SyncStore) ListLinkedSourcesByFolder(ctx context.Context, q Queryer, folderID string) ([]SyncLinkedSource, error) {
	// SQLite 上基于覆盖索引（idx_sources_resource_id / taggings PK）的相关标量子查询
	// 避免 CTE 物化临时 B-tree，在 1000+ 行目录上比 GROUP BY CTE 快约 2 倍。
	rows, err := q.QueryContext(ctx, `
		SELECT
			s.id,
			s.resource_id,
			l.folder_id,
			s.location,
			s.available,
			r.title,
			r.note,
			COALESCE(m.title_edited, 0),
			(SELECT COUNT(*) FROM sources s2 WHERE s2.resource_id = s.resource_id),
			(SELECT COUNT(*) FROM taggings tg WHERE tg.resource_id = s.resource_id),
			COALESCE(f.size, 0),
			COALESCE(f.modified, 0),
			COALESCE(f.identity, ''),
			COALESCE(f.changed, 0),
			COALESCE(f.hash, ''),
			CASE WHEN f.source_id IS NOT NULL THEN 1 ELSE 0 END
		FROM sync_source_links l
		JOIN sources s ON s.id = l.source_id
		JOIN resources r ON r.id = s.resource_id
		LEFT JOIN sync_resource_meta m ON m.resource_id = r.id
		LEFT JOIN source_fingerprints f ON f.source_id = s.id AND f.location = s.location
		WHERE l.folder_id = ?
		ORDER BY s.created_at ASC, s.id ASC
	`, folderID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return collectRows(rows, func(sc rowScanner) (SyncLinkedSource, error) {
		var item SyncLinkedSource
		var availableInt, titleEditedInt, hasFpInt int
		err := sc.Scan(
			&item.SourceID,
			&item.ResourceID,
			&item.FolderID,
			&item.Location,
			&availableInt,
			&item.Title,
			&item.Note,
			&titleEditedInt,
			&item.SourceCount,
			&item.TagCount,
			&item.Fingerprint.Size,
			&item.Fingerprint.Modified,
			&item.Fingerprint.Identity,
			&item.Fingerprint.Changed,
			&item.Fingerprint.Hash,
			&hasFpInt,
		)
		if err != nil {
			return SyncLinkedSource{}, err
		}
		item.Available = availableInt != 0
		item.TitleEdited = titleEditedInt != 0
		item.HasFingerprint = hasFpInt != 0
		return item, nil
	})
}

func (SyncStore) InsertResourceMeta(ctx context.Context, q Queryer, meta SyncResourceMetaModel) error {
	_, err := q.ExecContext(ctx, `
		INSERT OR IGNORE INTO sync_resource_meta (resource_id, title_edited) VALUES (?, ?)
	`, meta.ResourceID, boolToInt(meta.TitleEdited))
	return err
}

func (SyncStore) MarkTitleEditedIfSynced(ctx context.Context, q Queryer, resourceID string) error {
	_, err := q.ExecContext(ctx, `
		UPDATE sync_resource_meta SET title_edited = 1 WHERE resource_id = ?
	`, resourceID)
	return err
}

func (SyncStore) DeleteResourceMeta(ctx context.Context, q Queryer, resourceID string) error {
	_, err := q.ExecContext(ctx, `DELETE FROM sync_resource_meta WHERE resource_id = ?`, resourceID)
	return err
}

// CleanupOrphanResourceMeta 维持核心不变量：凡不再关联任何 sync_source_links 的 Resource，
// 同事务删除其 sync_resource_meta（转为 manual=true）。
func (SyncStore) CleanupOrphanResourceMeta(ctx context.Context, q Queryer) error {
	_, err := q.ExecContext(ctx, `
		DELETE FROM sync_resource_meta
		WHERE NOT EXISTS (
			SELECT 1 FROM sources s
			JOIN sync_source_links l ON l.source_id = s.id
			WHERE s.resource_id = sync_resource_meta.resource_id
		)
	`)
	return err
}

// ListSyncedResourceIDs 批量查询指定 resourceIDs 中属于自动同步（存在于 sync_resource_meta）的集合。
func (SyncStore) ListSyncedResourceIDs(ctx context.Context, q Queryer, resourceIDs []string) (map[string]bool, error) {
	result := make(map[string]bool)
	if len(resourceIDs) == 0 {
		return result, nil
	}
	for _, chunk := range chunkValues(resourceIDs, locationQueryBatch) {
		args := make([]any, len(chunk))
		for i, id := range chunk {
			args[i] = id
		}
		ids, err := func() ([]string, error) {
			rows, err := q.QueryContext(ctx, `
				SELECT resource_id FROM sync_resource_meta
				WHERE resource_id IN (`+placeholders(len(chunk))+`)
			`, args...)
			if err != nil {
				return nil, err
			}
			defer func() { _ = rows.Close() }()
			return collectRows(rows, scanString)
		}()
		if err != nil {
			return nil, err
		}
		for _, id := range ids {
			result[id] = true
		}
	}
	return result, nil
}

// SourceSyncOwnership 描述单个 Source 关联的同步目录归属与状态，供可用性过滤与媒体 404 路由按需点查。
type SourceSyncOwnership struct {
	SourceID string
	FolderID string
	RootPath string
	Enabled  bool
	Status   SyncFolderStatus
}

// ListSourceSyncOwnership 按 sourceIDs 批量联表查询同步目录归属与状态。
func (SyncStore) ListSourceSyncOwnership(ctx context.Context, q Queryer, sourceIDs []string) ([]SourceSyncOwnership, error) {
	if len(sourceIDs) == 0 {
		return nil, nil
	}
	out := make([]SourceSyncOwnership, 0, len(sourceIDs))
	for _, chunk := range chunkValues(sourceIDs, locationQueryBatch) {
		args := make([]any, len(chunk))
		for i, id := range chunk {
			args[i] = id
		}
		items, err := func() ([]SourceSyncOwnership, error) {
			rows, err := q.QueryContext(ctx, `
				SELECT l.source_id, l.folder_id, f.root_path, f.enabled, f.status
				FROM sync_source_links l
				JOIN sync_folders f ON f.id = l.folder_id
				WHERE l.source_id IN (`+placeholders(len(chunk))+`)
				ORDER BY l.source_id ASC, l.folder_id ASC
			`, args...)
			if err != nil {
				return nil, err
			}
			defer func() { _ = rows.Close() }()
			return collectRows(rows, func(sc rowScanner) (SourceSyncOwnership, error) {
				var item SourceSyncOwnership
				var enabledInt int
				var status string
				if err := sc.Scan(&item.SourceID, &item.FolderID, &item.RootPath, &enabledInt, &status); err != nil {
					return SourceSyncOwnership{}, err
				}
				item.Enabled = enabledInt != 0
				item.Status = SyncFolderStatus(status)
				return item, nil
			})
		}()
		if err != nil {
			return nil, err
		}
		out = append(out, items...)
	}
	return out, nil
}

func scanSyncFolder(sc rowScanner) (SyncFolderModel, error) {
	var m SyncFolderModel
	var enabledInt int
	var status string
	if err := sc.Scan(&m.ID, &m.RootPath, &enabledInt, &status, &m.CreatedAt, &m.LastSyncedAt, &m.LastError); err != nil {
		return SyncFolderModel{}, err
	}
	m.Enabled = enabledInt != 0
	m.Status = SyncFolderStatus(status)
	return m, nil
}

func scanSyncExclusion(sc rowScanner) (SyncExclusionModel, error) {
	var m SyncExclusionModel
	var kind string
	if err := sc.Scan(&m.ID, &m.FolderID, &m.Pattern, &kind, &m.CreatedAt); err != nil {
		return SyncExclusionModel{}, err
	}
	m.Kind = SyncExclusionKind(kind)
	return m, nil
}
