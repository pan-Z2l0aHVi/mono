package storage

import (
	"context"
	"database/sql"
	"fmt"
	"log"
	"runtime"
	"strings"
	"sync"

	_ "modernc.org/sqlite"
)

// Queryer 抽象查询执行器，使 store 既能直接使用只读连接（并发读），也能在事务内组合写操作。
type Queryer interface {
	ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error)
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

// 为本地单库写入维持可预测的一致性边界。
type DB struct {
	db           *sql.DB
	maxOpenConns int
	writeMu      sync.Mutex
}

// 以本地优先的可靠性配置打开资源库。
func Open(dsn string) (*DB, error) {
	db, err := sql.Open("sqlite", withConnPragmas(dsn))
	if err != nil {
		return nil, fmt.Errorf("failed to open sqlite database: %w", err)
	}

	// WAL 允许读写并行，写路径由 WithTx 的互斥锁串行化，busy_timeout 兜底瞬时锁竞争；
	// 因此放宽连接上限支持并发读，并保留等量空闲连接避免反复重建连接重放 pragma。
	maxConns := min(max(4, runtime.NumCPU()), 8)
	db.SetMaxOpenConns(maxConns)
	db.SetMaxIdleConns(maxConns)

	// journal_mode 持久化在库文件中，设置一次即可；其余 pragma 随 DSN 在每个连接上生效。
	if _, err := db.Exec("PRAGMA journal_mode = WAL;"); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("failed to execute %q: %w", "PRAGMA journal_mode = WAL;", err)
	}

	sdb := &DB{db: db, maxOpenConns: maxConns}
	if err := sdb.initSchema(); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("failed to initialize schema: %w", err)
	}

	return sdb, nil
}

// busy_timeout 与 foreign_keys 是每连接生效的运行时 pragma，必须随 DSN 下发，
// 使连接池后续打开的每个连接都与首连配置一致，而不是只作用于执行 PRAGMA 的那条连接。
func withConnPragmas(dsn string) string {
	separator := "?"
	if strings.Contains(dsn, "?") {
		separator = "&"
	}
	// cspell:ignore txlock
	// WAL 下启用 synchronous(NORMAL)（应用崩溃安全；极端断电最多丢失未 checkpoint 末尾提交）、
	// temp_store(MEMORY)、单连接 8 MiB cache_size（配合 MaxOpenConns <= 8 封顶总缓存 <= 64 MiB）、
	// journal_size_limit(64 MiB) 与 _txlock=immediate（防多连接 WAL 读升级写绕过 busy_timeout）。
	return dsn + separator + "_pragma=busy_timeout(5000)&_pragma=foreign_keys(1)&_pragma=synchronous(NORMAL)&_pragma=temp_store(MEMORY)&_pragma=cache_size(-8192)&_pragma=journal_size_limit(67108864)&_txlock=immediate"
}

// 让应用退出时有序释放本地资源。
func (d *DB) Close() error {
	return d.db.Close()
}

func (d *DB) initSchema() error {
	schema := `
	CREATE TABLE IF NOT EXISTS resources (
		id TEXT PRIMARY KEY,
		title TEXT NOT NULL,
		note TEXT NOT NULL,
		created_at INTEGER NOT NULL,
		updated_at INTEGER NOT NULL
	);

	CREATE TABLE IF NOT EXISTS sources (
		id TEXT PRIMARY KEY,
		resource_id TEXT NOT NULL,
		type TEXT NOT NULL,
		location TEXT NOT NULL,
		available INTEGER NOT NULL,
		is_preferred INTEGER NOT NULL,
		order_index INTEGER NOT NULL,
		metadata_json TEXT NOT NULL DEFAULT '',
		created_at INTEGER NOT NULL,
		updated_at INTEGER NOT NULL,
		FOREIGN KEY(resource_id) REFERENCES resources(id) ON DELETE CASCADE
	);

	CREATE TABLE IF NOT EXISTS source_fingerprints (
		source_id TEXT PRIMARY KEY REFERENCES sources(id) ON DELETE CASCADE,
		location TEXT NOT NULL, size INTEGER NOT NULL, modified INTEGER NOT NULL,
		identity TEXT NOT NULL, changed INTEGER NOT NULL, hash TEXT NOT NULL
	);

	CREATE TABLE IF NOT EXISTS tags (
		id TEXT PRIMARY KEY,
		name TEXT NOT NULL UNIQUE,
		created_at INTEGER NOT NULL
	);

	CREATE TABLE IF NOT EXISTS taggings (
		resource_id TEXT NOT NULL,
		tag_id TEXT NOT NULL,
		created_at INTEGER NOT NULL,
		PRIMARY KEY(resource_id, tag_id),
		FOREIGN KEY(resource_id) REFERENCES resources(id) ON DELETE CASCADE,
		FOREIGN KEY(tag_id) REFERENCES tags(id) ON DELETE CASCADE
	);

	-- 标签展示色按名称唯一，与 tags 的 name UNIQUE 身份同构。
	-- 独立成表而不是给 tags 加列：schema 只在启动时以 CREATE TABLE IF NOT EXISTS 落地，
	-- 仓库没有迁移机制，给已有表加列对存量库不生效；新表则对存量库首启即补齐。
	CREATE TABLE IF NOT EXISTS tag_colors (
		name TEXT PRIMARY KEY,
		color TEXT NOT NULL
	);

	CREATE INDEX IF NOT EXISTS idx_sources_resource_id ON sources(resource_id);
	-- taggings 主键为 (resource_id, tag_id)，已天然覆盖 resource_id 前缀查询与级联删除，移除冗余索引减少写放大。
	DROP INDEX IF EXISTS idx_taggings_resource_id;
	CREATE INDEX IF NOT EXISTS idx_taggings_tag_resource ON taggings(tag_id, resource_id);
	DROP INDEX IF EXISTS idx_taggings_tag_id;
	-- (type, location) 服务两类热路径：按位置反查 Source（watcher 事件解析、按路径去重
	-- 添加）从全表扫描转为索引查找；文件 Source 位置全量列表转为覆盖索引扫描。
	CREATE INDEX IF NOT EXISTS idx_sources_type_location ON sources(type, location);
	CREATE INDEX IF NOT EXISTS idx_resources_created_at ON resources(created_at);
	CREATE INDEX IF NOT EXISTS idx_resources_updated_at ON resources(updated_at);
	CREATE INDEX IF NOT EXISTS idx_sources_resource_pref_order ON sources(resource_id, is_preferred, order_index);
	CREATE INDEX IF NOT EXISTS idx_sources_type_available ON sources(type, available);

	-- 本地同步文件夹与伴生表：沿用独立建表约定，不修改 resources 既有列。
	CREATE TABLE IF NOT EXISTS sync_folders (
		id TEXT PRIMARY KEY,
		root_path TEXT NOT NULL UNIQUE,
		enabled INTEGER NOT NULL DEFAULT 1,
		status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'paused_root_missing', 'paused_mass_delete', 'degraded')),
		created_at INTEGER NOT NULL,
		last_synced_at INTEGER,
		last_error TEXT
	);

	CREATE TABLE IF NOT EXISTS sync_folder_exclusions (
		id TEXT PRIMARY KEY,
		folder_id TEXT NOT NULL REFERENCES sync_folders(id) ON DELETE CASCADE,
		pattern TEXT NOT NULL,
		kind TEXT NOT NULL CHECK(kind IN ('dir', 'file', 'glob', 'deleted_file')),
		created_at INTEGER NOT NULL,
		UNIQUE(folder_id, kind, pattern)
	);

	CREATE TABLE IF NOT EXISTS sync_source_links (
		source_id TEXT PRIMARY KEY REFERENCES sources(id) ON DELETE CASCADE,
		folder_id TEXT NOT NULL REFERENCES sync_folders(id) ON DELETE CASCADE
	);

	CREATE TABLE IF NOT EXISTS sync_resource_meta (
		resource_id TEXT PRIMARY KEY REFERENCES resources(id) ON DELETE CASCADE,
		title_edited INTEGER NOT NULL DEFAULT 0
	);

	CREATE INDEX IF NOT EXISTS idx_sync_source_links_folder_id ON sync_source_links(folder_id);

	CREATE TABLE IF NOT EXISTS source_media_meta (
		source_id TEXT PRIMARY KEY REFERENCES sources(id) ON DELETE CASCADE,
		width INTEGER NOT NULL DEFAULT 0,
		height INTEGER NOT NULL DEFAULT 0,
		duration_ms INTEGER NOT NULL DEFAULT 0,
		updated_at INTEGER NOT NULL
	);

	-- RSS 订阅与受保护标签伴生表：沿用零迁移伴生表约定，位于启动 PruneOrphans 之前。
	CREATE TABLE IF NOT EXISTS rss_feeds (
		id TEXT PRIMARY KEY,
		feed_url TEXT NOT NULL UNIQUE,
		title TEXT NOT NULL,
		site_url TEXT NOT NULL DEFAULT '',
		tag_id TEXT NOT NULL UNIQUE REFERENCES tags(id) ON DELETE RESTRICT,
		enabled INTEGER NOT NULL DEFAULT 1,
		status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'error', 'paused')),
		poll_interval_sec INTEGER NOT NULL DEFAULT 1800 CHECK(poll_interval_sec >= 60),
		initial_limit INTEGER NOT NULL DEFAULT 50 CHECK(initial_limit BETWEEN 1 AND 200),
		etag TEXT NOT NULL DEFAULT '',
		last_modified TEXT NOT NULL DEFAULT '',
		last_polled_at INTEGER,
		last_error TEXT,
		consecutive_errors INTEGER NOT NULL DEFAULT 0,
		created_at INTEGER NOT NULL,
		updated_at INTEGER NOT NULL
	);

	CREATE TABLE IF NOT EXISTS rss_item_links (
		feed_id TEXT NOT NULL REFERENCES rss_feeds(id) ON DELETE CASCADE,
		source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
		item_key TEXT NOT NULL,
		item_guid TEXT NOT NULL DEFAULT '',
		item_link TEXT NOT NULL DEFAULT '',
		published_at INTEGER,
		created_at INTEGER NOT NULL,
		PRIMARY KEY(feed_id, source_id)
	);
	CREATE INDEX IF NOT EXISTS idx_rss_item_links_source_id ON rss_item_links(source_id);
	CREATE INDEX IF NOT EXISTS idx_rss_item_links_feed_key ON rss_item_links(feed_id, item_key);

	CREATE TABLE IF NOT EXISTS rss_item_tombstones (
		feed_id TEXT NOT NULL REFERENCES rss_feeds(id) ON DELETE CASCADE,
		item_key TEXT NOT NULL,
		deleted_at INTEGER NOT NULL,
		PRIMARY KEY(feed_id, item_key)
	);

	CREATE TABLE IF NOT EXISTS rss_resource_meta (
		resource_id TEXT PRIMARY KEY REFERENCES resources(id) ON DELETE CASCADE,
		feed_id TEXT NOT NULL REFERENCES rss_feeds(id) ON DELETE CASCADE,
		user_edited INTEGER NOT NULL DEFAULT 0
	);
	CREATE INDEX IF NOT EXISTS idx_rss_resource_meta_feed_id ON rss_resource_meta(feed_id);

	CREATE TABLE IF NOT EXISTS protected_tags (
		tag_id TEXT PRIMARY KEY REFERENCES tags(id) ON DELETE CASCADE,
		owner_kind TEXT NOT NULL CHECK(owner_kind IN ('rss_feed', 'extension', 'system')),
		owner_id TEXT NOT NULL,
		owner_scope TEXT NOT NULL DEFAULT '',
		created_at INTEGER NOT NULL
	);

	-- 扩展资源来源与作用域伴生表：沿用零迁移伴生表约定，不修改 resources 既有列。
	CREATE TABLE IF NOT EXISTS extension_resource_origins (
		resource_id TEXT PRIMARY KEY REFERENCES resources(id) ON DELETE CASCADE,
		extension_id TEXT NOT NULL,
		user_edited INTEGER NOT NULL DEFAULT 0,
		created_at INTEGER NOT NULL
	);
	CREATE INDEX IF NOT EXISTS idx_ext_res_origins_ext ON extension_resource_origins(extension_id);

	CREATE TABLE IF NOT EXISTS extension_resource_scopes (
		extension_id TEXT NOT NULL,
		scope_id TEXT NOT NULL,
		source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
		resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
		created_at INTEGER NOT NULL,
		PRIMARY KEY(extension_id, scope_id, source_id)
	);
	CREATE INDEX IF NOT EXISTS idx_ext_res_scopes_source ON extension_resource_scopes(source_id);
	CREATE INDEX IF NOT EXISTS idx_ext_res_scopes_resource ON extension_resource_scopes(resource_id);
	CREATE INDEX IF NOT EXISTS idx_ext_res_scopes_ext_scope ON extension_resource_scopes(extension_id, scope_id);
	`
	_, err := d.db.Exec(schema)
	if err != nil {
		return err
	}
	if err := migrateSyncFolderExclusionsCheck(d.db); err != nil {
		return err
	}
	if err := migrateProtectedTags(d.db); err != nil {
		return err
	}
	// 建表语句对新库和存量库同样生效，因此补色放在这里而不是某个启动钩子：
	// 升级后第一次启动就会给全部存量标签一次性补齐颜色。
	// 不必持 writeMu：initSchema 的唯一调用点在 Open 内，此时 DB 还没交给任何调用方。
	//
	// 补色失败不阻断启动。库结构已经就绪，颜色只是展示属性，没有能力让应用打不开；
	// 缺色标签下次启动重试，OR IGNORE 让重放安全。schema 本身的失败仍然是 fail-fast。
	// 启动时清理存量孤儿标签及其展示色，确保老库升级首启后即刻收敛。
	if _, err := (TagStore{}).PruneOrphans(context.Background(), d.db); err != nil {
		log.Printf("interweave: orphan tag prune failed, retrying on next start: %v", err)
	}
	if err := (TagStore{}).BackfillTagColors(context.Background(), d.db); err != nil {
		log.Printf("interweave: tag color backfill failed, retrying on next start: %v", err)
	}
	return nil
}

// 将写入串行化，使跨表不变量在事务中成立。
func (d *DB) WithTx(ctx context.Context, fn func(tx *sql.Tx) error) error {
	d.writeMu.Lock()
	defer d.writeMu.Unlock()

	tx, err := d.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}

	defer func() {
		if p := recover(); p != nil {
			_ = tx.Rollback()
			panic(p)
		}
	}()

	if err := fn(tx); err != nil {
		_ = tx.Rollback()
		return err
	}

	return tx.Commit()
}

// WithReadTx 在单个只读事务内执行多次查询，保证 WAL 下 Point-in-Time 快照一致。
func (d *DB) WithReadTx(ctx context.Context, fn func(tx *sql.Tx) error) error {
	tx, err := d.db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return err
	}
	defer func() {
		_ = tx.Rollback()
	}()
	return fn(tx)
}

// 只向同一后端边界内暴露只读查询所需的连接。
func (d *DB) SqlDB() *sql.DB {
	return d.db
}

// MaxOpenConns 返回连接池上限，供上层计算受控并发度（如 MCP 并发信号量）。
func (d *DB) MaxOpenConns() int {
	return d.maxOpenConns
}

// migrateSyncFolderExclusionsCheck 为存量数据库补齐 kind CHECK 约束中的 'file' 类型。
func migrateSyncFolderExclusionsCheck(db *sql.DB) error {
	var ddl sql.NullString
	err := db.QueryRow(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'sync_folder_exclusions'`).Scan(&ddl)
	if err != nil || !ddl.Valid {
		return err
	}
	if strings.Contains(ddl.String, "'file'") {
		return nil
	}
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	stmts := []string{
		`CREATE TABLE sync_folder_exclusions_new (
			id TEXT PRIMARY KEY,
			folder_id TEXT NOT NULL REFERENCES sync_folders(id) ON DELETE CASCADE,
			pattern TEXT NOT NULL,
			kind TEXT NOT NULL CHECK(kind IN ('dir', 'file', 'glob', 'deleted_file')),
			created_at INTEGER NOT NULL,
			UNIQUE(folder_id, kind, pattern)
		)`,
		`INSERT INTO sync_folder_exclusions_new (id, folder_id, pattern, kind, created_at)
		 SELECT id, folder_id, pattern, kind, created_at FROM sync_folder_exclusions`,
		`DROP TABLE sync_folder_exclusions`,
		`ALTER TABLE sync_folder_exclusions_new RENAME TO sync_folder_exclusions`,
	}
	for _, stmt := range stmts {
		if _, err := tx.Exec(stmt); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// migrateProtectedTags 为存量数据库补齐 owner_kind CHECK 约束中的 'extension'/'system' 与 owner_scope 列，
// 并确保 idx_protected_tags_owner 覆盖三列。
func migrateProtectedTags(db *sql.DB) error {
	var ddl sql.NullString
	err := db.QueryRow(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'protected_tags'`).Scan(&ddl)
	if err != nil || !ddl.Valid {
		return err
	}
	if strings.Contains(ddl.String, "'extension'") && strings.Contains(ddl.String, "owner_scope") {
		_, err := db.Exec(`CREATE INDEX IF NOT EXISTS idx_protected_tags_owner ON protected_tags(owner_kind, owner_id, owner_scope)`)
		return err
	}
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	stmts := []string{
		`CREATE TABLE protected_tags_new (
			tag_id TEXT PRIMARY KEY REFERENCES tags(id) ON DELETE CASCADE,
			owner_kind TEXT NOT NULL CHECK(owner_kind IN ('rss_feed', 'extension', 'system')),
			owner_id TEXT NOT NULL,
			owner_scope TEXT NOT NULL DEFAULT '',
			created_at INTEGER NOT NULL
		)`,
		`INSERT INTO protected_tags_new (tag_id, owner_kind, owner_id, owner_scope, created_at)
		 SELECT tag_id, owner_kind, owner_id, '', created_at FROM protected_tags`,
		`DROP TABLE protected_tags`,
		`ALTER TABLE protected_tags_new RENAME TO protected_tags`,
		`DROP INDEX IF EXISTS idx_protected_tags_owner`,
		`CREATE INDEX IF NOT EXISTS idx_protected_tags_owner ON protected_tags(owner_kind, owner_id, owner_scope)`,
	}
	for _, stmt := range stmts {
		if _, err := tx.Exec(stmt); err != nil {
			return err
		}
	}
	return tx.Commit()
}
