package storage

import (
	"context"
	"database/sql"
	"errors"
)

// RSSStore 收敛 rss_feeds、rss_item_links、rss_item_tombstones 与 rss_resource_meta 的 SQL 读写。
type RSSStore struct{}

const rssFeedSelect = `
	SELECT f.id, f.feed_url, f.title, f.site_url, f.tag_id,
		COALESCE(t.name, ''), COALESCE(c.color, ''),
		f.enabled, f.status, f.poll_interval_sec, f.initial_limit,
		f.etag, f.last_modified, f.last_polled_at, f.last_error,
		f.consecutive_errors, f.created_at, f.updated_at
	FROM rss_feeds f
	LEFT JOIN tags t ON t.id = f.tag_id
	LEFT JOIN tag_colors c ON c.name = t.name
`

func scanRSSFeed(sc rowScanner) (RSSFeedModel, error) {
	var m RSSFeedModel
	var enabledInt int
	var statusStr string
	var lastPolled sql.NullInt64
	var lastErr sql.NullString
	err := sc.Scan(
		&m.ID, &m.FeedURL, &m.Title, &m.SiteURL, &m.TagID,
		&m.TagName, &m.TagColor,
		&enabledInt, &statusStr, &m.PollIntervalSec, &m.InitialLimit,
		&m.ETag, &m.LastModified, &lastPolled, &lastErr,
		&m.ConsecutiveErrors, &m.CreatedAt, &m.UpdatedAt,
	)
	if err != nil {
		return RSSFeedModel{}, err
	}
	m.Enabled = enabledInt != 0
	m.Status = RSSFeedStatus(statusStr)
	if lastPolled.Valid {
		v := lastPolled.Int64
		m.LastPolledAt = &v
	}
	if lastErr.Valid {
		v := lastErr.String
		m.LastError = &v
	}
	return m, nil
}

// InsertFeed 插入一条新的 RSS 订阅配置。
func (RSSStore) InsertFeed(ctx context.Context, q Queryer, feed RSSFeedModel) error {
	enabledInt := 0
	if feed.Enabled {
		enabledInt = 1
	}
	_, err := q.ExecContext(ctx, `
		INSERT INTO rss_feeds (
			id, feed_url, title, site_url, tag_id, enabled, status,
			poll_interval_sec, initial_limit, etag, last_modified,
			last_polled_at, last_error, consecutive_errors, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`,
		feed.ID, feed.FeedURL, feed.Title, feed.SiteURL, feed.TagID,
		enabledInt, string(feed.Status),
		feed.PollIntervalSec, feed.InitialLimit, feed.ETag, feed.LastModified,
		feed.LastPolledAt, feed.LastError, feed.ConsecutiveErrors, feed.CreatedAt, feed.UpdatedAt,
	)
	return err
}

// GetFeed 按 ID 读取单个订阅配置。
func (RSSStore) GetFeed(ctx context.Context, q Queryer, id string) (RSSFeedModel, error) {
	row := q.QueryRowContext(ctx, rssFeedSelect+` WHERE f.id = ?`, id)
	feed, err := scanRSSFeed(row)
	if errors.Is(err, sql.ErrNoRows) {
		return RSSFeedModel{}, ErrRSSFeedNotFound
	}
	return feed, err
}

// GetFeedByURL 按归一化 feed_url 读取订阅配置。
func (RSSStore) GetFeedByURL(ctx context.Context, q Queryer, feedURL string) (RSSFeedModel, error) {
	row := q.QueryRowContext(ctx, rssFeedSelect+` WHERE f.feed_url = ?`, feedURL)
	feed, err := scanRSSFeed(row)
	if errors.Is(err, sql.ErrNoRows) {
		return RSSFeedModel{}, ErrRSSFeedNotFound
	}
	return feed, err
}

// ListFeeds 按创建时间倒序返回全部 RSS 订阅。
func (RSSStore) ListFeeds(ctx context.Context, q Queryer) ([]RSSFeedModel, error) {
	rows, err := q.QueryContext(ctx, rssFeedSelect+` ORDER BY f.created_at DESC, f.id ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return collectRows(rows, scanRSSFeed)
}

// ListEnabledFeeds 返回全部已启用的 RSS 订阅，供调度器检查到期轮询。
func (RSSStore) ListEnabledFeeds(ctx context.Context, q Queryer) ([]RSSFeedModel, error) {
	rows, err := q.QueryContext(ctx, rssFeedSelect+` WHERE f.enabled = 1 ORDER BY f.created_at ASC, f.id ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return collectRows(rows, scanRSSFeed)
}

// IsFeedEnabled 查询指定订阅是否存在且处于启用状态（单条入库事务内二次校验）。
func (RSSStore) IsFeedEnabled(ctx context.Context, q Queryer, feedID string) (bool, error) {
	var enabled int
	err := q.QueryRowContext(ctx, `SELECT enabled FROM rss_feeds WHERE id = ?`, feedID).Scan(&enabled)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return enabled != 0, nil
}

// UpdateFeedEnabled 切换订阅启用/暂停状态。
func (RSSStore) UpdateFeedEnabled(ctx context.Context, q Queryer, id string, enabled bool, status RSSFeedStatus, now int64) error {
	enabledInt := 0
	if enabled {
		enabledInt = 1
	}
	return execAffected(ctx, q, ErrRSSFeedNotFound, `
		UPDATE rss_feeds SET enabled = ?, status = ?, updated_at = ? WHERE id = ?
	`, enabledInt, string(status), now, id)
}

// UpdateFeedPollSuccess 记录 200 OK 轮询成功并刷新条件请求头与标题/站点信息。
func (RSSStore) UpdateFeedPollSuccess(
	ctx context.Context,
	q Queryer,
	id string,
	title string,
	siteURL string,
	etag string,
	lastModified string,
	polledAt int64,
) error {
	return execAffected(ctx, q, ErrRSSFeedNotFound, `
		UPDATE rss_feeds
		SET title = CASE WHEN ? != '' THEN ? ELSE title END,
		    site_url = CASE WHEN ? != '' THEN ? ELSE site_url END,
		    etag = ?,
		    last_modified = ?,
		    last_polled_at = ?,
		    last_error = NULL,
		    consecutive_errors = 0,
		    status = CASE WHEN enabled = 1 THEN 'active' ELSE 'paused' END,
		    updated_at = ?
		WHERE id = ?
	`, title, title, siteURL, siteURL, etag, lastModified, polledAt, polledAt, id)
}

// UpdateFeedPollNotModified 记录 304 Not Modified：清零错误状态并按非空覆写响应头。
func (RSSStore) UpdateFeedPollNotModified(
	ctx context.Context,
	q Queryer,
	id string,
	etag string,
	lastModified string,
	polledAt int64,
) error {
	return execAffected(ctx, q, ErrRSSFeedNotFound, `
		UPDATE rss_feeds
		SET etag = CASE WHEN ? != '' THEN ? ELSE etag END,
		    last_modified = CASE WHEN ? != '' THEN ? ELSE last_modified END,
		    last_polled_at = ?,
		    last_error = NULL,
		    consecutive_errors = 0,
		    status = CASE WHEN enabled = 1 THEN 'active' ELSE 'paused' END,
		    updated_at = ?
		WHERE id = ?
	`, etag, etag, lastModified, lastModified, polledAt, polledAt, id)
}

// UpdateFeedPollError 记录抓取/解析失败并递增连续错误次数。
// 故意不推进 last_polled_at：保留其「最近一次成功轮询时间」语义，
// 既保证首次成功前仍按 initial_limit 截断，也避免较短退避/Retry-After 被 poll_interval_sec 遮蔽。
func (RSSStore) UpdateFeedPollError(ctx context.Context, q Queryer, id string, errMsg string, polledAt int64) error {
	return execAffected(ctx, q, ErrRSSFeedNotFound, `
		UPDATE rss_feeds
		SET last_error = ?,
		    consecutive_errors = consecutive_errors + 1,
		    status = CASE WHEN enabled = 1 THEN 'error' ELSE 'paused' END,
		    updated_at = ?
		WHERE id = ?
	`, errMsg, polledAt, id)
}

// DeleteFeed 删除订阅配置行（级联删除 rss_item_links / rss_item_tombstones / 剩余 rss_resource_meta）。
func (RSSStore) DeleteFeed(ctx context.Context, q Queryer, id string) error {
	return execAffected(ctx, q, ErrRSSFeedNotFound, `DELETE FROM rss_feeds WHERE id = ?`, id)
}

// CountResourcesByFeed 统计每个订阅关联的去重资源数量。
func (RSSStore) CountResourcesByFeed(ctx context.Context, q Queryer) (map[string]int, error) {
	rows, err := q.QueryContext(ctx, `
		SELECT rl.feed_id, COUNT(DISTINCT s.resource_id)
		FROM rss_item_links rl
		INNER JOIN sources s ON s.id = rl.source_id
		GROUP BY rl.feed_id
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	counts := make(map[string]int)
	for rows.Next() {
		var feedID string
		var cnt int
		if err := rows.Scan(&feedID, &cnt); err != nil {
			return nil, err
		}
		counts[feedID] = cnt
	}
	return counts, rows.Err()
}

// InsertItemLinkOrIgnore 幂等记录 RSS 订阅与 Source 的关联。
func (RSSStore) InsertItemLinkOrIgnore(ctx context.Context, q Queryer, link RSSItemLinkModel) error {
	_, err := q.ExecContext(ctx, `
		INSERT OR IGNORE INTO rss_item_links (
			feed_id, source_id, item_key, item_guid, item_link, published_at, created_at
		) VALUES (?, ?, ?, ?, ?, ?, ?)
	`, link.FeedID, link.SourceID, link.ItemKey, link.ItemGUID, link.ItemLink, link.PublishedAt, link.CreatedAt)
	return err
}

// ListItemKeysByFeed 返回指定订阅已入库条目的 item_key 集合。
func (RSSStore) ListItemKeysByFeed(ctx context.Context, q Queryer, feedID string) (map[string]struct{}, error) {
	rows, err := q.QueryContext(ctx, `SELECT item_key FROM rss_item_links WHERE feed_id = ?`, feedID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	keys := make(map[string]struct{})
	for rows.Next() {
		var k string
		if err := rows.Scan(&k); err != nil {
			return nil, err
		}
		keys[k] = struct{}{}
	}
	return keys, rows.Err()
}

// ListItemLinksByResource 列出目标资源下所有 Source 关联的 rss_item_links（删除资源写墓碑用）。
func (RSSStore) ListItemLinksByResource(ctx context.Context, q Queryer, resourceID string) ([]RSSItemLinkModel, error) {
	rows, err := q.QueryContext(ctx, `
		SELECT rl.feed_id, rl.source_id, rl.item_key, rl.item_guid, rl.item_link, rl.published_at, rl.created_at
		FROM rss_item_links rl
		INNER JOIN sources s ON s.id = rl.source_id
		WHERE s.resource_id = ?
	`, resourceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return collectRows(rows, scanRSSItemLink)
}

// ListItemLinksBySource 列出单个 Source 关联的全部 rss_item_links（ReplaceSource / RemoveSource 用）。
func (RSSStore) ListItemLinksBySource(ctx context.Context, q Queryer, sourceID string) ([]RSSItemLinkModel, error) {
	rows, err := q.QueryContext(ctx, `
		SELECT feed_id, source_id, item_key, item_guid, item_link, published_at, created_at
		FROM rss_item_links
		WHERE source_id = ?
	`, sourceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return collectRows(rows, scanRSSItemLink)
}

func scanRSSItemLink(sc rowScanner) (RSSItemLinkModel, error) {
	var m RSSItemLinkModel
	var pub sql.NullInt64
	err := sc.Scan(&m.FeedID, &m.SourceID, &m.ItemKey, &m.ItemGUID, &m.ItemLink, &pub, &m.CreatedAt)
	if err != nil {
		return RSSItemLinkModel{}, err
	}
	if pub.Valid {
		v := pub.Int64
		m.PublishedAt = &v
	}
	return m, nil
}

// DeleteItemLinksBySource 解绑单个 Source 的全部 RSS 条目关联。
func (RSSStore) DeleteItemLinksBySource(ctx context.Context, q Queryer, sourceID string) error {
	_, err := q.ExecContext(ctx, `DELETE FROM rss_item_links WHERE source_id = ?`, sourceID)
	return err
}

// InsertTombstoneOrIgnore 幂等写入已删条目墓碑，防止后续轮询重拉。
func (RSSStore) InsertTombstoneOrIgnore(ctx context.Context, q Queryer, feedID string, itemKey string, deletedAt int64) error {
	if feedID == "" || itemKey == "" {
		return nil
	}
	_, err := q.ExecContext(ctx, `
		INSERT OR IGNORE INTO rss_item_tombstones (feed_id, item_key, deleted_at)
		VALUES (?, ?, ?)
	`, feedID, itemKey, deletedAt)
	return err
}

// ListTombstoneKeysByFeed 返回指定订阅的全部墓碑 item_key 集合。
func (RSSStore) ListTombstoneKeysByFeed(ctx context.Context, q Queryer, feedID string) (map[string]struct{}, error) {
	rows, err := q.QueryContext(ctx, `SELECT item_key FROM rss_item_tombstones WHERE feed_id = ?`, feedID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	keys := make(map[string]struct{})
	for rows.Next() {
		var k string
		if err := rows.Scan(&k); err != nil {
			return nil, err
		}
		keys[k] = struct{}{}
	}
	return keys, rows.Err()
}

// InsertResourceMetaOrIgnore 仅在 RSS 新建资源时记录归属订阅与 user_edited=0。
func (RSSStore) InsertResourceMetaOrIgnore(ctx context.Context, q Queryer, meta RSSResourceMetaModel) error {
	editedInt := 0
	if meta.UserEdited {
		editedInt = 1
	}
	_, err := q.ExecContext(ctx, `
		INSERT OR IGNORE INTO rss_resource_meta (resource_id, feed_id, user_edited)
		VALUES (?, ?, ?)
	`, meta.ResourceID, meta.FeedID, editedInt)
	return err
}

// MarkUserEditedIfRSS 若目标资源由 RSS 新建（存在 rss_resource_meta），将其标记为 user_edited=1。
func (RSSStore) MarkUserEditedIfRSS(ctx context.Context, q Queryer, resourceID string) error {
	_, err := q.ExecContext(ctx, `
		UPDATE rss_resource_meta SET user_edited = 1 WHERE resource_id = ?
	`, resourceID)
	return err
}

// ListUneditedDeletableByFeed 查出退订且勾选移除未编辑资源时可安全删除的资源 ID：
// 必须同时满足 rss_resource_meta.feed_id = ?、user_edited = 0、不存在其他任意订阅的 rss_item_links、且不存在 sync_source_links。
func (RSSStore) ListUneditedDeletableByFeed(ctx context.Context, q Queryer, feedID string) ([]string, error) {
	rows, err := q.QueryContext(ctx, `
		SELECT m.resource_id
		FROM rss_resource_meta m
		WHERE m.feed_id = ?
		  AND m.user_edited = 0
		  AND NOT EXISTS (
			SELECT 1 FROM sources s
			INNER JOIN rss_item_links rl ON rl.source_id = s.id
			WHERE s.resource_id = m.resource_id AND rl.feed_id != ?
		  )
		  AND NOT EXISTS (
			SELECT 1 FROM sources s
			INNER JOIN sync_source_links sl ON sl.source_id = s.id
			WHERE s.resource_id = m.resource_id
		  )
	`, feedID, feedID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

// TransferResourceMetaToOtherFeed 在删除 oldFeedID 之前，把仍被其他订阅引用的共享资源元数据过户给剩余订阅，
// 避免 DELETE FROM rss_feeds 级联删掉 rss_resource_meta。
func (RSSStore) TransferResourceMetaToOtherFeed(ctx context.Context, q Queryer, oldFeedID string) error {
	_, err := q.ExecContext(ctx, `
		UPDATE rss_resource_meta
		SET feed_id = (
			SELECT MIN(rl.feed_id)
			FROM sources s
			INNER JOIN rss_item_links rl ON rl.source_id = s.id
			WHERE s.resource_id = rss_resource_meta.resource_id
			  AND rl.feed_id != ?
		)
		WHERE feed_id = ?
		  AND EXISTS (
			SELECT 1 FROM sources s
			INNER JOIN rss_item_links rl ON rl.source_id = s.id
			WHERE s.resource_id = rss_resource_meta.resource_id
			  AND rl.feed_id != ?
		  )
	`, oldFeedID, oldFeedID, oldFeedID)
	return err
}
