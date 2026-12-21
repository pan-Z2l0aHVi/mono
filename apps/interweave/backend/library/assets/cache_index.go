package assets

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/binary"
	"errors"
	"fmt"
	"log"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	_ "modernc.org/sqlite"
)

const (
	cacheDBFilename        = "cache.db"
	cacheSchemaVersion     = "1"
	cacheMetaAppVersionKey = "app_version"

	defaultCacheHighWaterBytes int64 = 1 << 30   // 1 GiB
	defaultCacheLowWaterBytes  int64 = 850 << 20 // 850 MiB

	defaultAccessFlushInterval = 30 * time.Second
	defaultAccessFlushBatch    = 200
	defaultAccessMaxPending    = 4096

	defaultFullAuditInterval = 7 * 24 * time.Hour

	defaultLRUCoolDown    = 30 * time.Second
	defaultLRUMaxCoolDown = 10 * time.Minute

	defaultPendingDeletesCap        = 1024
	defaultPendingDeleteMaxAttempts = 5

	defaultCloseCommitGrace = 800 * time.Millisecond
	defaultCloseCheckpoint  = 500 * time.Millisecond

	urlOriginAuto = "auto"
	urlOriginPost = "post"
)

// ThumbEntryFlags 记录缩略图写入时的静态位标志，供 LRU 淘汰与离线降级零跨库判断。
const (
	ThumbFlagRemote      uint32 = 1 << 0
	ThumbFlagVideoMaster uint32 = 1 << 1
	ThumbFlagUserPost    uint32 = 1 << 2
	ThumbFlagArtwork     uint32 = 1 << 3
)

type thumbEntryRow struct {
	Filename       string
	SourceID       string
	BaseVersion    string
	Tier           int
	SizeBytes      int64
	Flags          uint32
	CreatedAt      int64
	LastAccessedAt int64
}

type urlRemoteStateRow struct {
	LocationHash string
	UpstreamETag string
	LastModified string
	ContentHash  string
	CheckedAt    int64
	NextCheckAt  int64
	BackoffSec   int64
	SWRDisabled  bool
	NegUntil     int64
	FailReason   string
}

type pendingDeleteItem struct {
	Path                string
	SourceID            string
	ExpectedModTimeNano int64
	ExpectedSize        int64
	Attempts            int
}

type cacheIndexOptions struct {
	highWaterBytes    int64
	lowWaterBytes     int64
	accessFlushEvery  time.Duration
	accessFlushBatch  int
	fullAuditInterval time.Duration
	lruCoolDown       time.Duration
	pendingDeletesCap int
	nowFn             func() time.Time
}

type originCacheKey struct {
	sourceID string
	locHash  string
}

type cachedOriginEntry struct {
	origin string
	found  bool
}

type cachedRemoteEntry struct {
	row   urlRemoteStateRow
	found bool
}

// cacheIndex 管理 <DataDir>/thumbnails/cache.db（独立 SQLite WAL 双连接池），
// 维护磁盘缩略图文件索引、URL 键族归属、远程回源状态、异步访问时间双缓冲与分级 LRU 淘汰。
type cacheIndex struct {
	dir     string
	dbPath  string
	writeDB *sql.DB
	readDB  *sql.DB

	highWaterBytes    int64
	lowWaterBytes     int64
	accessFlushEvery  time.Duration
	accessFlushBatch  int
	fullAuditInterval time.Duration
	baseLRUCoolDown   time.Duration
	pendingDeletesCap int
	nowFn             func() time.Time

	totalBytes atomic.Int64

	// 读路径热缓存（避免 GET 热路径访问 SQLite）
	hotMu     sync.RWMutex
	hotOrigin map[originCacheKey]cachedOriginEntry
	hotRemote map[string]cachedRemoteEntry

	// 异步 last_accessed_at 双缓冲
	accessMu      sync.Mutex
	pendingAccess map[string]int64
	accessWakeCh  chan struct{}

	// Windows 防 ABA 延迟删除队列
	delMu          sync.Mutex
	pendingDeletes map[string]*pendingDeleteItem

	// LRU 冷却与并发互斥
	lruMu        sync.Mutex
	lruRunning   bool
	lruNextAfter time.Time
	lruCoolDown  time.Duration

	// 优雅关停门控：closeMu.RLock 仅包裹 closing 判定与 commitWg.Add(1)
	closeMu   sync.RWMutex
	closing   bool
	closeOnce sync.Once
	bgCtx     context.Context
	bgCancel  context.CancelFunc
	bgWg      sync.WaitGroup
	commitWg  sync.WaitGroup
}

func sqliteDSN(path string, readOnly bool, busyTimeoutMs int) string {
	slashPath := filepath.ToSlash(path)
	if len(slashPath) >= 2 && slashPath[1] == ':' &&
		((slashPath[0] >= 'A' && slashPath[0] <= 'Z') || (slashPath[0] >= 'a' && slashPath[0] <= 'z')) {
		slashPath = "/" + strings.ReplaceAll(slashPath, "\\", "/")
	}
	u := url.URL{Scheme: "file", Path: slashPath}
	q := url.Values{}
	q.Add("_pragma", fmt.Sprintf("busy_timeout(%d)", busyTimeoutMs))
	if readOnly {
		q.Set("mode", "ro")
		q.Add("_pragma", "query_only(ON)")
	} else {
		q.Add("_pragma", "journal_mode(WAL)")
		q.Add("_pragma", "synchronous(NORMAL)")
	}
	u.RawQuery = q.Encode()
	return u.String()
}

func openCacheIndex(dir string, opts cacheIndexOptions) (*cacheIndex, bool, error) {
	if dir == "" {
		return nil, false, errors.New("cache index requires non-empty dir")
	}
	if opts.highWaterBytes <= 0 {
		opts.highWaterBytes = defaultCacheHighWaterBytes
	}
	if opts.lowWaterBytes <= 0 || opts.lowWaterBytes >= opts.highWaterBytes {
		opts.lowWaterBytes = (opts.highWaterBytes * 85) / 100
		if opts.lowWaterBytes <= 0 {
			opts.lowWaterBytes = defaultCacheLowWaterBytes
		}
	}
	if opts.accessFlushEvery <= 0 {
		opts.accessFlushEvery = defaultAccessFlushInterval
	}
	if opts.accessFlushBatch <= 0 {
		opts.accessFlushBatch = defaultAccessFlushBatch
	}
	if opts.fullAuditInterval <= 0 {
		opts.fullAuditInterval = defaultFullAuditInterval
	}
	if opts.lruCoolDown <= 0 {
		opts.lruCoolDown = defaultLRUCoolDown
	}
	if opts.pendingDeletesCap <= 0 {
		opts.pendingDeletesCap = defaultPendingDeletesCap
	}
	if opts.nowFn == nil {
		opts.nowFn = time.Now
	}

	dbPath := filepath.Join(dir, cacheDBFilename)
	rebuilt := false

	writeDB, readDB, err := openAndVerifyCacheDB(dbPath)
	if err != nil {
		log.Printf("interweave: thumbnail cache.db open/verify failed (%v), attempting rebuild", err)
		if rmErr := quarantineCorruptCacheDB(dbPath); rmErr != nil {
			// Windows 句柄占用无法移除损坏库：优雅降级为纯磁盘无索引模式
			log.Printf("interweave: thumbnail cache.db quarantine failed (%v), falling back to disk-only mode", rmErr)
			return nil, false, rmErr
		}
		writeDB, readDB, err = openAndVerifyCacheDB(dbPath)
		if err != nil {
			return nil, false, err
		}
		rebuilt = true
	}

	bgCtx, bgCancel := context.WithCancel(context.Background())
	idx := &cacheIndex{
		dir:               dir,
		dbPath:            dbPath,
		writeDB:           writeDB,
		readDB:            readDB,
		highWaterBytes:    opts.highWaterBytes,
		lowWaterBytes:     opts.lowWaterBytes,
		accessFlushEvery:  opts.accessFlushEvery,
		accessFlushBatch:  opts.accessFlushBatch,
		fullAuditInterval: opts.fullAuditInterval,
		baseLRUCoolDown:   opts.lruCoolDown,
		lruCoolDown:       opts.lruCoolDown,
		pendingDeletesCap: opts.pendingDeletesCap,
		nowFn:             opts.nowFn,
		hotOrigin:         make(map[originCacheKey]cachedOriginEntry),
		hotRemote:         make(map[string]cachedRemoteEntry),
		pendingAccess:     make(map[string]int64),
		accessWakeCh:      make(chan struct{}, 1),
		pendingDeletes:    make(map[string]*pendingDeleteItem),
		bgCtx:             bgCtx,
		bgCancel:          bgCancel,
	}

	var total int64
	if err := idx.readDB.QueryRow(`SELECT COALESCE(SUM(size_bytes), 0) FROM thumb_entries`).Scan(&total); err == nil {
		idx.totalBytes.Store(total)
	}

	idx.bgWg.Add(1)
	go idx.accessFlushLoop()

	if rebuilt {
		idx.startAsyncBackfillFromDisk()
	}

	return idx, rebuilt, nil
}

func openAndVerifyCacheDB(dbPath string) (*sql.DB, *sql.DB, error) {
	writeDB, err := sql.Open("sqlite", sqliteDSN(dbPath, false, 5000))
	if err != nil {
		return nil, nil, err
	}
	writeDB.SetMaxOpenConns(1)
	writeDB.SetMaxIdleConns(1)

	if err := initCacheSchema(writeDB); err != nil {
		_ = writeDB.Close()
		return nil, nil, err
	}

	var check string
	if err := writeDB.QueryRow(`PRAGMA quick_check`).Scan(&check); err != nil || !strings.EqualFold(check, "ok") {
		_ = writeDB.Close()
		if err != nil {
			return nil, nil, err
		}
		return nil, nil, fmt.Errorf("cache.db quick_check failed: %s", check)
	}

	readDB, err := sql.Open("sqlite", sqliteDSN(dbPath, true, 1000))
	if err != nil {
		_ = writeDB.Close()
		return nil, nil, err
	}
	readDB.SetMaxOpenConns(4)
	readDB.SetMaxIdleConns(4)
	if err := readDB.Ping(); err != nil {
		_ = readDB.Close()
		_ = writeDB.Close()
		return nil, nil, err
	}
	return writeDB, readDB, nil
}

func initCacheSchema(db *sql.DB) error {
	const ddl = `
CREATE TABLE IF NOT EXISTS thumb_entries (
	filename         TEXT PRIMARY KEY,
	source_id        TEXT NOT NULL,
	base_version     TEXT NOT NULL DEFAULT '',
	tier             INTEGER NOT NULL,
	size_bytes       INTEGER NOT NULL,
	flags            INTEGER NOT NULL DEFAULT 0,
	created_at       INTEGER NOT NULL DEFAULT 0,
	last_accessed_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_thumb_source ON thumb_entries(source_id);
CREATE INDEX IF NOT EXISTS idx_thumb_lru    ON thumb_entries(last_accessed_at);

CREATE TABLE IF NOT EXISTS url_source_state (
	source_id     TEXT NOT NULL,
	location_hash TEXT NOT NULL,
	origin        TEXT NOT NULL DEFAULT 'auto',
	PRIMARY KEY (source_id, location_hash)
);
CREATE INDEX IF NOT EXISTS idx_url_source_loc ON url_source_state(location_hash);

CREATE TABLE IF NOT EXISTS url_remote_state (
	location_hash TEXT PRIMARY KEY,
	upstream_etag TEXT NOT NULL DEFAULT '',
	last_modified TEXT NOT NULL DEFAULT '',
	content_hash  TEXT NOT NULL DEFAULT '',
	checked_at    INTEGER NOT NULL DEFAULT 0,
	next_check_at INTEGER NOT NULL DEFAULT 0,
	backoff_sec   INTEGER NOT NULL DEFAULT 0,
	swr_disabled  INTEGER NOT NULL DEFAULT 0,
	neg_until     INTEGER NOT NULL DEFAULT 0,
	fail_reason   TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS cache_meta (
	key   TEXT PRIMARY KEY,
	value TEXT NOT NULL
);
`
	if _, err := db.Exec(ddl); err != nil {
		return err
	}
	_, err := db.Exec(`INSERT OR IGNORE INTO cache_meta(key, value) VALUES ('schema_version', ?)`, cacheSchemaVersion)
	return err
}

func quarantineCorruptCacheDB(dbPath string) error {
	suffix := fmt.Sprintf(".corrupt-%d", time.Now().UnixNano())
	for _, p := range []string{dbPath, dbPath + "-wal", dbPath + "-shm"} {
		if _, err := os.Stat(p); errors.Is(err, os.ErrNotExist) {
			continue
		}
		if err := os.Remove(p); err != nil && !errors.Is(err, os.ErrNotExist) {
			if renErr := os.Rename(p, p+suffix); renErr != nil {
				return fmt.Errorf("remove/quarantine %s: %w (rename: %v)", p, err, renErr)
			}
		}
	}
	return nil
}

// acquireCommit 仅在 RLock 下检查 closing 并登记 commitWg，随即释放 RLock。
func (c *cacheIndex) acquireCommit() bool {
	if c == nil {
		return false
	}
	c.closeMu.RLock()
	if c.closing {
		c.closeMu.RUnlock()
		return false
	}
	c.commitWg.Add(1)
	c.closeMu.RUnlock()
	return true
}

func (c *cacheIndex) releaseCommit() {
	c.commitWg.Done()
}

// Close 按有界预算关闭双连接池：
// 1. 立即取消 bgCtx（终止刷盘、LRU、回填、对账）并丢弃未刷盘 pendingAccess；
// 2. 置 closing=true 阻塞新入库，等待在途关键写入 commitWg（最多 800ms）；
// 3. 先关闭 readDB 释放只读快照锁；
// 4. 若前序未超时，限 500ms 执行 PRAGMA wal_checkpoint(PASSIVE)；
// 5. 关闭 writeDB。
func (c *cacheIndex) Close(budget time.Duration) {
	if c == nil {
		return
	}
	c.closeOnce.Do(func() {
		if budget <= 0 {
			budget = defaultCloseDrainTimeout
		}
		deadline := time.Now().Add(budget)

		c.bgCancel()

		c.accessMu.Lock()
		c.pendingAccess = make(map[string]int64)
		c.accessMu.Unlock()

		c.closeMu.Lock()
		c.closing = true
		c.closeMu.Unlock()

		commitWait := min(defaultCloseCommitGrace, time.Until(deadline))
		if commitWait < 0 {
			commitWait = 0
		}

		commitDone := make(chan struct{})
		go func() {
			c.commitWg.Wait()
			close(commitDone)
		}()

		timedOut := false
		if commitWait > 0 {
			timer := time.NewTimer(commitWait)
			select {
			case <-commitDone:
				timer.Stop()
			case <-timer.C:
				timedOut = true
			}
		} else {
			select {
			case <-commitDone:
			default:
				timedOut = true
			}
		}

		// 等待后台协程退出（不超剩余预算）
		bgWait := min(200*time.Millisecond, time.Until(deadline))
		if bgWait > 0 {
			bgDone := make(chan struct{})
			go func() {
				c.bgWg.Wait()
				close(bgDone)
			}()
			t := time.NewTimer(bgWait)
			select {
			case <-bgDone:
				t.Stop()
			case <-t.C:
			}
		}

		// 先关 readDB 释放只读快照锁，再 checkpoint + 关 writeDB
		if c.readDB != nil {
			_ = c.readDB.Close()
		}
		if c.writeDB != nil {
			if !timedOut {
				cpBudget := min(defaultCloseCheckpoint, time.Until(deadline))
				if cpBudget > 20*time.Millisecond {
					cpCtx, cpCancel := context.WithTimeout(context.Background(), cpBudget)
					_, _ = c.writeDB.ExecContext(cpCtx, `PRAGMA wal_checkpoint(PASSIVE)`)
					cpCancel()
				}
			}
			_ = c.writeDB.Close()
		}
	})
}

func (c *cacheIndex) TotalBytes() int64 {
	if c == nil {
		return 0
	}
	return c.totalBytes.Load()
}

func fallbackWriteCtx(ctx context.Context) (context.Context, context.CancelFunc) {
	if ctx == nil || ctx.Err() != nil {
		return context.WithTimeout(context.Background(), defaultCloseCommitGrace)
	}
	return ctx, func() {}
}

// UpsertThumbEntry 在单事务内查旧 size_bytes 并执行 ON CONFLICT DO UPDATE，
// 仅在 Commit 成功后将差值 (newSize - oldSize) 累加到 totalBytes。
func (c *cacheIndex) UpsertThumbEntry(ctx context.Context, row thumbEntryRow) error {
	return c.UpsertThumbEntriesBatch(ctx, []thumbEntryRow{row})
}

func (c *cacheIndex) UpsertThumbEntriesBatch(ctx context.Context, rows []thumbEntryRow) error {
	return c.upsertThumbEntriesBatch(ctx, rows, false)
}

func (c *cacheIndex) BackfillThumbEntriesBatch(ctx context.Context, rows []thumbEntryRow) error {
	return c.upsertThumbEntriesBatch(ctx, rows, true)
}

func (c *cacheIndex) upsertThumbEntriesBatch(ctx context.Context, rows []thumbEntryRow, preserveFlags bool) error {
	if c == nil || len(rows) == 0 {
		return nil
	}
	if !c.acquireCommit() {
		return errThumbnailClosed
	}
	defer c.releaseCommit()

	var cancel context.CancelFunc
	ctx, cancel = fallbackWriteCtx(ctx)
	defer cancel()

	tx, err := c.writeDB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	selStmt, err := tx.PrepareContext(ctx, `SELECT size_bytes FROM thumb_entries WHERE filename = ?`)
	if err != nil {
		return err
	}
	defer selStmt.Close()

	upsertSQL := `
INSERT INTO thumb_entries(filename, source_id, base_version, tier, size_bytes, flags, created_at, last_accessed_at)
VALUES (?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(filename) DO UPDATE SET
	source_id        = excluded.source_id,
	base_version     = excluded.base_version,
	tier             = excluded.tier,
	size_bytes       = excluded.size_bytes,
	flags            = excluded.flags,
	created_at       = excluded.created_at,
	last_accessed_at = MAX(thumb_entries.last_accessed_at, excluded.last_accessed_at)
`
	if preserveFlags {
		upsertSQL = `
INSERT INTO thumb_entries(filename, source_id, base_version, tier, size_bytes, flags, created_at, last_accessed_at)
VALUES (?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(filename) DO UPDATE SET
	size_bytes       = excluded.size_bytes,
	flags            = thumb_entries.flags | excluded.flags,
	last_accessed_at = MAX(thumb_entries.last_accessed_at, excluded.last_accessed_at)
`
	}
	upsertStmt, err := tx.PrepareContext(ctx, upsertSQL)
	if err != nil {
		return err
	}
	defer upsertStmt.Close()

	var delta int64
	nowMs := c.nowFn().UnixMilli()
	for _, r := range rows {
		if r.Filename == "" || r.SourceID == "" {
			continue
		}
		if r.CreatedAt == 0 {
			r.CreatedAt = nowMs
		}
		if r.LastAccessedAt == 0 {
			r.LastAccessedAt = nowMs
		}
		var oldSize int64
		if scanErr := selStmt.QueryRowContext(ctx, r.Filename).Scan(&oldSize); scanErr != nil && !errors.Is(scanErr, sql.ErrNoRows) {
			return scanErr
		}
		if _, err := upsertStmt.ExecContext(ctx,
			r.Filename, r.SourceID, r.BaseVersion, r.Tier, r.SizeBytes, int64(r.Flags), r.CreatedAt, r.LastAccessedAt,
		); err != nil {
			return err
		}
		delta += r.SizeBytes - oldSize
	}

	if err := tx.Commit(); err != nil {
		return err
	}
	if delta != 0 {
		c.totalBytes.Add(delta)
	}
	return nil
}

// DeleteSourceState 原子清除指定 sourceID 在 thumb_entries、url_source_state 与热缓存 hotOrigin 中的全部归属记录。
func (c *cacheIndex) DeleteSourceState(ctx context.Context, sourceID string) error {
	if c == nil || sourceID == "" {
		return nil
	}
	if !c.acquireCommit() {
		return errThumbnailClosed
	}
	defer c.releaseCommit()

	var cancel context.CancelFunc
	ctx, cancel = fallbackWriteCtx(ctx)
	defer cancel()

	tx, err := c.writeDB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	var removedBytes int64
	_ = tx.QueryRowContext(ctx, `SELECT COALESCE(SUM(size_bytes), 0) FROM thumb_entries WHERE source_id = ?`, sourceID).Scan(&removedBytes)
	if _, err := tx.ExecContext(ctx, `DELETE FROM thumb_entries WHERE source_id = ?`, sourceID); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM url_source_state WHERE source_id = ?`, sourceID); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	if removedBytes > 0 {
		c.totalBytes.Add(-removedBytes)
	}
	c.hotMu.Lock()
	for k := range c.hotOrigin {
		if k.sourceID == sourceID {
			delete(c.hotOrigin, k)
		}
	}
	c.hotMu.Unlock()
	return nil
}

// DeleteThumbEntry 按实际删除行扣减 totalBytes（调用方须先确认磁盘文件已删或不存在）。
func (c *cacheIndex) DeleteThumbEntry(ctx context.Context, filename string) error {
	if c == nil || filename == "" {
		return nil
	}
	if !c.acquireCommit() {
		return errThumbnailClosed
	}
	defer c.releaseCommit()

	var cancel context.CancelFunc
	ctx, cancel = fallbackWriteCtx(ctx)
	defer cancel()

	tx, err := c.writeDB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	var oldSize int64
	err = tx.QueryRowContext(ctx, `SELECT size_bytes FROM thumb_entries WHERE filename = ?`, filename).Scan(&oldSize)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	res, err := tx.ExecContext(ctx, `DELETE FROM thumb_entries WHERE filename = ?`, filename)
	if err != nil {
		return err
	}
	affected, _ := res.RowsAffected()
	if err := tx.Commit(); err != nil {
		return err
	}
	if affected > 0 && oldSize > 0 {
		c.totalBytes.Add(-oldSize)
	}
	return nil
}

// TouchAccess 记录读命中时间戳到内存双缓冲（硬上限 4096，满载直接丢弃），零 DB 阻塞。
func (c *cacheIndex) TouchAccess(filename string) {
	if c == nil || filename == "" {
		return
	}
	nowMs := c.nowFn().UnixMilli()
	shouldWake := false
	c.accessMu.Lock()
	if _, exists := c.pendingAccess[filename]; exists || len(c.pendingAccess) < defaultAccessMaxPending {
		c.pendingAccess[filename] = nowMs
		if len(c.pendingAccess) >= c.accessFlushBatch {
			shouldWake = true
		}
	}
	c.accessMu.Unlock()

	if shouldWake {
		select {
		case c.accessWakeCh <- struct{}{}:
		default:
		}
	}
}

func (c *cacheIndex) accessFlushLoop() {
	defer c.bgWg.Done()
	ticker := time.NewTicker(c.accessFlushEvery)
	defer ticker.Stop()

	for {
		select {
		case <-c.bgCtx.Done():
			return
		case <-ticker.C:
			c.flushPendingAccess()
		case <-c.accessWakeCh:
			c.flushPendingAccess()
		}
	}
}

func (c *cacheIndex) flushPendingAccess() {
	c.accessMu.Lock()
	if len(c.pendingAccess) == 0 {
		c.accessMu.Unlock()
		return
	}
	batch := c.pendingAccess
	c.pendingAccess = make(map[string]int64)
	c.accessMu.Unlock()

	if !c.acquireCommit() {
		return
	}
	defer c.releaseCommit()

	ctx, cancel := context.WithTimeout(c.bgCtx, 3*time.Second)
	defer cancel()

	tx, err := c.writeDB.BeginTx(ctx, nil)
	if err != nil {
		return
	}
	defer func() { _ = tx.Rollback() }()

	stmt, err := tx.PrepareContext(ctx, `UPDATE thumb_entries SET last_accessed_at = MAX(last_accessed_at, ?) WHERE filename = ?`)
	if err != nil {
		return
	}
	defer stmt.Close()

	for filename, ts := range batch {
		if _, err := stmt.ExecContext(ctx, ts, filename); err != nil {
			return
		}
	}
	_ = tx.Commit()
}

func (c *cacheIndex) InsertURLSourceStateIfMissing(ctx context.Context, sourceID, locHash, origin string) {
	if c == nil || sourceID == "" || locHash == "" || !c.acquireCommit() {
		return
	}
	defer c.releaseCommit()
	var cancel context.CancelFunc
	ctx, cancel = fallbackWriteCtx(ctx)
	defer cancel()
	res, err := c.writeDB.ExecContext(ctx, `
INSERT OR IGNORE INTO url_source_state(source_id, location_hash, origin) VALUES (?, ?, ?)
`, sourceID, locHash, origin)
	if err == nil {
		if n, _ := res.RowsAffected(); n > 0 {
			c.hotMu.Lock()
			c.hotOrigin[originCacheKey{sourceID: sourceID, locHash: locHash}] = cachedOriginEntry{origin: origin, found: true}
			c.hotMu.Unlock()
		}
	}
}

func (c *cacheIndex) InsertURLRemoteStateIfMissing(ctx context.Context, row urlRemoteStateRow) {
	if c == nil || row.LocationHash == "" || !c.acquireCommit() {
		return
	}
	defer c.releaseCommit()
	var cancel context.CancelFunc
	ctx, cancel = fallbackWriteCtx(ctx)
	defer cancel()
	res, err := c.writeDB.ExecContext(ctx, `
INSERT OR IGNORE INTO url_remote_state(location_hash, upstream_etag, last_modified, content_hash, checked_at, next_check_at, backoff_sec, swr_disabled, neg_until, fail_reason)
VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, '')
`, row.LocationHash, row.UpstreamETag, row.LastModified, row.ContentHash, row.CheckedAt, row.NextCheckAt, row.BackoffSec)
	if err == nil {
		if n, _ := res.RowsAffected(); n > 0 {
			c.hotMu.Lock()
			c.hotRemote[row.LocationHash] = cachedRemoteEntry{row: row, found: true}
			c.hotMu.Unlock()
		}
	}
}

// UpsertURLSourceState 写入键族级归属（'auto' | 'post'）并同步刷新热路径内存缓存。
func (c *cacheIndex) UpsertURLSourceState(ctx context.Context, sourceID, locHash, origin string) error {
	if c == nil || sourceID == "" || locHash == "" {
		return nil
	}
	if !c.acquireCommit() {
		return errThumbnailClosed
	}
	defer c.releaseCommit()

	var cancel context.CancelFunc
	ctx, cancel = fallbackWriteCtx(ctx)
	defer cancel()

	_, err := c.writeDB.ExecContext(ctx, `
INSERT INTO url_source_state(source_id, location_hash, origin)
VALUES (?, ?, ?)
ON CONFLICT(source_id, location_hash) DO UPDATE SET origin = excluded.origin
`, sourceID, locHash, origin)
	if err != nil {
		return err
	}

	c.hotMu.Lock()
	c.hotOrigin[originCacheKey{sourceID: sourceID, locHash: locHash}] = cachedOriginEntry{origin: origin, found: true}
	c.hotMu.Unlock()
	return nil
}

// GetURLSourceOrigin 优先从热缓存读取 origin（含负命中），未命中时从只读池惰性加载。
func (c *cacheIndex) GetURLSourceOrigin(sourceID, locHash string) (string, bool) {
	if c == nil || sourceID == "" || locHash == "" {
		return "", false
	}
	key := originCacheKey{sourceID: sourceID, locHash: locHash}
	c.hotMu.RLock()
	if entry, ok := c.hotOrigin[key]; ok {
		c.hotMu.RUnlock()
		return entry.origin, entry.found
	}
	c.hotMu.RUnlock()

	var origin string
	err := c.readDB.QueryRow(`SELECT origin FROM url_source_state WHERE source_id = ? AND location_hash = ?`, sourceID, locHash).Scan(&origin)
	found := err == nil
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return "", false
	}
	c.hotMu.Lock()
	if len(c.hotOrigin) >= 16384 {
		c.hotOrigin = make(map[originCacheKey]cachedOriginEntry)
	}
	c.hotOrigin[key] = cachedOriginEntry{origin: origin, found: found}
	c.hotMu.Unlock()
	return origin, found
}

// ListAutoSourceIDsByLocHash 通过 idx_url_source_loc 反查共享该 URL 且未被 POST 接管的 source_id。
func (c *cacheIndex) ListAutoSourceIDsByLocHash(ctx context.Context, locHash string) ([]string, error) {
	if c == nil || locHash == "" {
		return nil, nil
	}
	rows, err := c.readDB.QueryContext(ctx, `SELECT source_id FROM url_source_state WHERE location_hash = ? AND origin = ?`, locHash, urlOriginAuto)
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

// GetURLRemoteState 优先从热缓存读取远程校验与负缓存状态，未命中时从只读池惰性加载。
func (c *cacheIndex) GetURLRemoteState(locHash string) (urlRemoteStateRow, bool) {
	if c == nil || locHash == "" {
		return urlRemoteStateRow{}, false
	}
	c.hotMu.RLock()
	if entry, ok := c.hotRemote[locHash]; ok {
		c.hotMu.RUnlock()
		return entry.row, entry.found
	}
	c.hotMu.RUnlock()

	var row urlRemoteStateRow
	var disabled int
	err := c.readDB.QueryRow(`
SELECT location_hash, upstream_etag, last_modified, content_hash, checked_at, next_check_at, backoff_sec, swr_disabled, neg_until, fail_reason
FROM url_remote_state WHERE location_hash = ?
`, locHash).Scan(
		&row.LocationHash, &row.UpstreamETag, &row.LastModified, &row.ContentHash,
		&row.CheckedAt, &row.NextCheckAt, &row.BackoffSec, &disabled, &row.NegUntil, &row.FailReason,
	)
	found := err == nil
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return urlRemoteStateRow{}, false
	}
	row.SWRDisabled = disabled != 0
	c.hotMu.Lock()
	if len(c.hotRemote) >= 16384 {
		c.hotRemote = make(map[string]cachedRemoteEntry)
	}
	c.hotRemote[locHash] = cachedRemoteEntry{row: row, found: found}
	c.hotMu.Unlock()
	return row, found
}

// UpsertURLRemoteState 持久化远程状态并同步更新热缓存。
func (c *cacheIndex) UpsertURLRemoteState(ctx context.Context, row urlRemoteStateRow) error {
	if c == nil || row.LocationHash == "" {
		return nil
	}
	if !c.acquireCommit() {
		return errThumbnailClosed
	}
	defer c.releaseCommit()

	var cancel context.CancelFunc
	ctx, cancel = fallbackWriteCtx(ctx)
	defer cancel()

	disabled := 0
	if row.SWRDisabled {
		disabled = 1
	}
	_, err := c.writeDB.ExecContext(ctx, `
INSERT INTO url_remote_state(location_hash, upstream_etag, last_modified, content_hash, checked_at, next_check_at, backoff_sec, swr_disabled, neg_until, fail_reason)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(location_hash) DO UPDATE SET
	upstream_etag = excluded.upstream_etag,
	last_modified = excluded.last_modified,
	content_hash  = excluded.content_hash,
	checked_at    = excluded.checked_at,
	next_check_at = excluded.next_check_at,
	backoff_sec   = excluded.backoff_sec,
	swr_disabled  = excluded.swr_disabled,
	neg_until     = excluded.neg_until,
	fail_reason   = excluded.fail_reason
`, row.LocationHash, row.UpstreamETag, row.LastModified, row.ContentHash,
		row.CheckedAt, row.NextCheckAt, row.BackoffSec, disabled, row.NegUntil, row.FailReason)
	if err != nil {
		return err
	}

	c.hotMu.Lock()
	c.hotRemote[row.LocationHash] = cachedRemoteEntry{row: row, found: true}
	c.hotMu.Unlock()
	return nil
}

// RecordRemoteNeg 仅持久化确定性失败负缓存，不覆盖已有的有效验证器字段。
func (c *cacheIndex) RecordRemoteNeg(ctx context.Context, locHash string, until time.Time, reason string) error {
	if c == nil || locHash == "" {
		return nil
	}
	existing, _ := c.GetURLRemoteState(locHash)
	existing.LocationHash = locHash
	existing.NegUntil = until.UnixMilli()
	existing.FailReason = reason
	return c.UpsertURLRemoteState(ctx, existing)
}

// ClearRemoteNeg 清除持久化的确定性负缓存（供 POST 回填或手动刷新调用）。
func (c *cacheIndex) ClearRemoteNeg(ctx context.Context, locHash string) error {
	if c == nil || locHash == "" {
		return nil
	}
	existing, ok := c.GetURLRemoteState(locHash)
	if !ok {
		return nil
	}
	if existing.NegUntil == 0 && existing.FailReason == "" {
		return nil
	}
	existing.NegUntil = 0
	existing.FailReason = ""
	return c.UpsertURLRemoteState(ctx, existing)
}

// ClearAllRemoteNeg 清空 url_remote_state 中所有持久化负缓存（neg_until / fail_reason）并失效热缓存。
func (c *cacheIndex) ClearAllRemoteNeg(ctx context.Context) error {
	if c == nil {
		return nil
	}
	if !c.acquireCommit() {
		return nil
	}
	defer c.releaseCommit()

	var cancel context.CancelFunc
	ctx, cancel = fallbackWriteCtx(ctx)
	defer cancel()

	if _, err := c.writeDB.ExecContext(ctx, `UPDATE url_remote_state SET neg_until = 0, fail_reason = '' WHERE neg_until != 0 OR fail_reason != ''`); err != nil {
		return err
	}
	c.hotMu.Lock()
	c.hotRemote = make(map[string]cachedRemoteEntry)
	c.hotMu.Unlock()
	return nil
}

type versionSyncResult struct {
	VersionChanged  bool
	PreviousVersion string
	ClearedNeg      int64
	ResetSWRErrors  int64
}

// ClearRemoteNegIfVersionChanged 在应用版本变更（含首次升级自未记录版本的旧库）时清空持久化负缓存
// 并重置处于错误退避区间的 SWR 调度状态（6h–24h），保留已落盘缩略图、有效验证器、swr_disabled
// 及正常未变更退避（7d–30d）；同版本重启仅走只读快路径，零写入。
func (c *cacheIndex) ClearRemoteNegIfVersionChanged(ctx context.Context, appVersion string) (versionSyncResult, error) {
	version := strings.TrimSpace(appVersion)
	if c == nil || version == "" {
		return versionSyncResult{}, nil
	}
	if !c.acquireCommit() {
		return versionSyncResult{}, nil
	}
	defer c.releaseCommit()

	var cancel context.CancelFunc
	ctx, cancel = fallbackWriteCtx(ctx)
	defer cancel()

	var prev string
	if err := c.readDB.QueryRowContext(ctx, `SELECT value FROM cache_meta WHERE key = ?`, cacheMetaAppVersionKey).Scan(&prev); err == nil && prev == version {
		return versionSyncResult{}, nil
	}

	tx, err := c.writeDB.BeginTx(ctx, nil)
	if err != nil {
		return versionSyncResult{}, err
	}
	defer func() { _ = tx.Rollback() }()

	prev = ""
	err = tx.QueryRowContext(ctx, `SELECT value FROM cache_meta WHERE key = ?`, cacheMetaAppVersionKey).Scan(&prev)
	if err == nil && prev == version {
		return versionSyncResult{}, nil
	}
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return versionSyncResult{}, err
	}

	negRes, err := tx.ExecContext(ctx, `UPDATE url_remote_state SET neg_until = 0, fail_reason = '' WHERE neg_until != 0 OR fail_reason != ''`)
	if err != nil {
		return versionSyncResult{}, err
	}
	clearedNeg, _ := negRes.RowsAffected()

	// 仅重置 SWR 错误退避（6h/24h），不动正常 7d/30d 未变更退避与 immutable swr_disabled 行。
	maxErrBackoffSec := int64(swrErrorBackoffMax / time.Second)
	swrRes, err := tx.ExecContext(ctx, `UPDATE url_remote_state SET backoff_sec = 0, next_check_at = 0 WHERE swr_disabled = 0 AND backoff_sec > 0 AND backoff_sec <= ?`, maxErrBackoffSec)
	if err != nil {
		return versionSyncResult{}, err
	}
	resetSWR, _ := swrRes.RowsAffected()

	if _, err := tx.ExecContext(ctx, `INSERT INTO cache_meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, cacheMetaAppVersionKey, version); err != nil {
		return versionSyncResult{}, err
	}
	if err := tx.Commit(); err != nil {
		return versionSyncResult{}, err
	}

	c.hotMu.Lock()
	c.hotRemote = make(map[string]cachedRemoteEntry)
	c.hotMu.Unlock()

	if clearedNeg > 0 || resetSWR > 0 {
		log.Printf("interweave: cleared %d remote negative cache and reset %d SWR error backoff entries on app version change (%q -> %q)", clearedNeg, resetSWR, prev, version)
	}
	return versionSyncResult{
		VersionChanged:  true,
		PreviousVersion: prev,
		ClearedNeg:      clearedNeg,
		ResetSWRErrors:  resetSWR,
	}, nil
}

// AddPendingDelete 记录 Windows 共享冲突未删掉的旧文件（绑定 ModTime+Size 防 ABA）。
func (c *cacheIndex) AddPendingDelete(item pendingDeleteItem) {
	if c == nil || item.Path == "" {
		return
	}
	overflow := false
	c.delMu.Lock()
	if _, exists := c.pendingDeletes[item.Path]; exists {
		c.pendingDeletes[item.Path] = &item
	} else if len(c.pendingDeletes) < c.pendingDeletesCap {
		c.pendingDeletes[item.Path] = &item
	} else {
		overflow = true
	}
	c.delMu.Unlock()

	if overflow {
		c.resetLastFullAudit()
	}
}

// RemovePendingDelete 在同路径新写入持锁时主动摘除旧待删条目，消除 ABA 误删。
func (c *cacheIndex) RemovePendingDelete(path string) {
	if c == nil || path == "" {
		return
	}
	c.delMu.Lock()
	delete(c.pendingDeletes, path)
	c.delMu.Unlock()
}

// DrainPendingDeletes 在持有对应 source_id 锁与 stat 校验一致的前提下重试删除遗留文件。
func (c *cacheIndex) DrainPendingDeletes(ctx context.Context, withSourceLock func(sourceID string, fn func()), onDeleted func(sourceID, filename string)) {
	if c == nil {
		return
	}
	c.delMu.Lock()
	if len(c.pendingDeletes) == 0 {
		c.delMu.Unlock()
		return
	}
	snapshot := make([]pendingDeleteItem, 0, len(c.pendingDeletes))
	for _, it := range c.pendingDeletes {
		snapshot = append(snapshot, *it)
	}
	c.delMu.Unlock()

	needAuditReset := false
	for _, item := range snapshot {
		if ctx.Err() != nil {
			return
		}
		withSourceLock(item.SourceID, func() {
			c.delMu.Lock()
			cur, stillQueued := c.pendingDeletes[item.Path]
			if !stillQueued || cur.ExpectedModTimeNano != item.ExpectedModTimeNano || cur.ExpectedSize != item.ExpectedSize {
				c.delMu.Unlock()
				return
			}
			c.delMu.Unlock()

			info, err := os.Stat(item.Path)
			if errors.Is(err, os.ErrNotExist) {
				c.delMu.Lock()
				delete(c.pendingDeletes, item.Path)
				c.delMu.Unlock()
				_ = c.DeleteThumbEntry(ctx, filepath.Base(item.Path))
				if onDeleted != nil {
					onDeleted(item.SourceID, filepath.Base(item.Path))
				}
				return
			}
			if err != nil {
				return
			}
			// ABA 防线：文件已被新图覆盖，直接放弃删除
			if info.ModTime().UnixNano() != item.ExpectedModTimeNano || info.Size() != item.ExpectedSize {
				c.delMu.Lock()
				delete(c.pendingDeletes, item.Path)
				c.delMu.Unlock()
				return
			}
			if rmErr := os.Remove(item.Path); rmErr == nil || errors.Is(rmErr, os.ErrNotExist) {
				c.delMu.Lock()
				delete(c.pendingDeletes, item.Path)
				c.delMu.Unlock()
				_ = c.DeleteThumbEntry(ctx, filepath.Base(item.Path))
				if onDeleted != nil {
					onDeleted(item.SourceID, filepath.Base(item.Path))
				}
				return
			}

			c.delMu.Lock()
			if cur, ok := c.pendingDeletes[item.Path]; ok {
				cur.Attempts++
				if cur.Attempts >= defaultPendingDeleteMaxAttempts {
					delete(c.pendingDeletes, item.Path)
					needAuditReset = true
				}
			}
			c.delMu.Unlock()
		})
	}
	if needAuditReset {
		c.resetLastFullAudit()
	}
}

func (c *cacheIndex) resetLastFullAudit() {
	if !c.acquireCommit() {
		return
	}
	defer c.releaseCommit()
	ctx, cancel := context.WithTimeout(context.Background(), defaultCloseCommitGrace)
	defer cancel()
	_, _ = c.writeDB.ExecContext(ctx, `INSERT INTO cache_meta(key, value) VALUES ('last_full_audit_at', '0') ON CONFLICT(key) DO UPDATE SET value = '0'`)
}

func (c *cacheIndex) getMetaInt64(key string) int64 {
	if c == nil {
		return 0
	}
	var raw string
	if err := c.readDB.QueryRow(`SELECT value FROM cache_meta WHERE key = ?`, key).Scan(&raw); err != nil {
		return 0
	}
	v, _ := strconv.ParseInt(raw, 10, 64)
	return v
}

func (c *cacheIndex) setMetaInt64(ctx context.Context, key string, v int64) {
	if !c.acquireCommit() {
		return
	}
	defer c.releaseCommit()
	var cancel context.CancelFunc
	ctx, cancel = fallbackWriteCtx(ctx)
	defer cancel()
	_, _ = c.writeDB.ExecContext(ctx, `INSERT INTO cache_meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, key, strconv.FormatInt(v, 10))
}

// ShouldTriggerLRU 检查是否超过高水位且已过冷却期。
func (c *cacheIndex) ShouldTriggerLRU() bool {
	if c == nil {
		return false
	}
	if c.totalBytes.Load() <= c.highWaterBytes {
		return false
	}
	c.lruMu.Lock()
	defer c.lruMu.Unlock()
	if c.lruRunning || c.nowFn().Before(c.lruNextAfter) {
		return false
	}
	return true
}

type lruCandidate struct {
	Filename       string
	SourceID       string
	Tier           int
	SizeBytes      int64
	Flags          uint32
	LastAccessedAt int64
}

// RunLRUEviction 执行两阶段分级 LRU 淘汰（高水位 -> 低水位）：
// - 严格豁免：每个活跃离线本地源的最后 1 份可用缩略图（优先保留最低档位，不限 <=320）、FlagUserPost 封面、远程视频唯一 FlagVideoMaster(1280)；
// - 阶段 1：按 last_accessed_at ASC 淘汰非豁免高档位（tier > 320）；
// - 阶段 2：仍超低水位时，按 last_accessed_at ASC 淘汰在线可重建源的基础档（尽量为每个活跃 source_id 保留至少 1 份）。
func (c *cacheIndex) RunLRUEviction(
	ctx context.Context,
	offlineSourceIDs map[string]struct{},
	withSourceLock func(sourceID string, fn func()),
	onDeleted func(sourceID, filename string),
) (int64, error) {
	if c == nil {
		return 0, nil
	}
	c.lruMu.Lock()
	if c.lruRunning {
		c.lruMu.Unlock()
		return 0, nil
	}
	c.lruRunning = true
	c.lruMu.Unlock()

	var freed int64
	defer func() {
		c.lruMu.Lock()
		c.lruRunning = false
		if c.totalBytes.Load() > c.lowWaterBytes && freed == 0 {
			next := c.lruCoolDown * 2
			if next > defaultLRUMaxCoolDown {
				next = defaultLRUMaxCoolDown
			}
			c.lruCoolDown = next
		} else {
			c.lruCoolDown = c.baseLRUCoolDown
		}
		c.lruNextAfter = c.nowFn().Add(c.lruCoolDown)
		c.lruMu.Unlock()
	}()

	if c.totalBytes.Load() <= c.lowWaterBytes {
		return 0, nil
	}

	all, err := func() ([]lruCandidate, error) {
		rows, qErr := c.readDB.QueryContext(ctx, `
SELECT filename, source_id, tier, size_bytes, flags, last_accessed_at
FROM thumb_entries
ORDER BY last_accessed_at ASC, tier DESC
`)
		if qErr != nil {
			return nil, qErr
		}
		defer rows.Close()
		var items []lruCandidate
		for rows.Next() {
			var item lruCandidate
			var flags int64
			if scanErr := rows.Scan(&item.Filename, &item.SourceID, &item.Tier, &item.SizeBytes, &flags, &item.LastAccessedAt); scanErr != nil {
				return nil, scanErr
			}
			item.Flags = uint32(flags)
			items = append(items, item)
		}
		if rErr := rows.Err(); rErr != nil {
			return nil, rErr
		}
		return items, nil
	}()
	if err != nil {
		return 0, err
	}

	// 计算每个 source_id 的剩余份数，并为每个离线本地源锁定最低档位作为最后 1 份豁免文件
	countBySource := make(map[string]int, len(all))
	videoMasterCount := make(map[string]int)
	offlineProtected := make(map[string]string) // sourceID -> filename
	offlineProtectedTier := make(map[string]int)

	for _, it := range all {
		countBySource[it.SourceID]++
		if it.Flags&ThumbFlagVideoMaster != 0 {
			videoMasterCount[it.SourceID]++
		}
		if _, isOffline := offlineSourceIDs[it.SourceID]; isOffline && (it.Flags&ThumbFlagRemote == 0) {
			prevTier, exists := offlineProtectedTier[it.SourceID]
			if !exists || it.Tier < prevTier || (it.Tier == prevTier && it.Filename < offlineProtected[it.SourceID]) {
				offlineProtected[it.SourceID] = it.Filename
				offlineProtectedTier[it.SourceID] = it.Tier
			}
		}
	}

	isHardExempt := func(it lruCandidate) bool {
		if it.Flags&ThumbFlagUserPost != 0 {
			return true
		}
		if it.Flags&ThumbFlagVideoMaster != 0 && videoMasterCount[it.SourceID] <= 1 {
			return true
		}
		if prot, ok := offlineProtected[it.SourceID]; ok && prot == it.Filename {
			return true
		}
		return false
	}

	tryEvict := func(it lruCandidate) {
		if ctx.Err() != nil {
			return
		}
		fullPath := filepath.Join(c.dir, it.Filename)
		withSourceLock(it.SourceID, func() {
			info, statErr := os.Stat(fullPath)
			if errors.Is(statErr, os.ErrNotExist) {
				_ = c.DeleteThumbEntry(ctx, it.Filename)
				countBySource[it.SourceID]--
				if it.Flags&ThumbFlagVideoMaster != 0 {
					videoMasterCount[it.SourceID]--
				}
				freed += it.SizeBytes
				if onDeleted != nil {
					onDeleted(it.SourceID, it.Filename)
				}
				return
			}
			if statErr != nil {
				return
			}
			if rmErr := os.Remove(fullPath); rmErr != nil {
				if !errors.Is(rmErr, os.ErrNotExist) {
					c.AddPendingDelete(pendingDeleteItem{
						Path:                fullPath,
						SourceID:            it.SourceID,
						ExpectedModTimeNano: info.ModTime().UnixNano(),
						ExpectedSize:        info.Size(),
					})
					return
				}
			}
			_ = c.DeleteThumbEntry(ctx, it.Filename)
			countBySource[it.SourceID]--
			if it.Flags&ThumbFlagVideoMaster != 0 {
				videoMasterCount[it.SourceID]--
			}
			freed += it.SizeBytes
			if onDeleted != nil {
				onDeleted(it.SourceID, it.Filename)
			}
		})
	}

	// 阶段 1：优先淘汰非豁免高档位（tier > 320）
	for _, it := range all {
		if c.totalBytes.Load() <= c.lowWaterBytes || ctx.Err() != nil {
			break
		}
		if it.Tier <= defaultThumbnailSize || isHardExempt(it) {
			continue
		}
		tryEvict(it)
	}

	// 阶段 2a：仍超低水位时，淘汰在线可重建源的多余基础档（保留每个活跃 source 至少 1 份）
	if c.totalBytes.Load() > c.lowWaterBytes {
		for _, it := range all {
			if c.totalBytes.Load() <= c.lowWaterBytes || ctx.Err() != nil {
				break
			}
			if it.Tier > defaultThumbnailSize || isHardExempt(it) {
				continue
			}
			if countBySource[it.SourceID] <= 1 {
				continue
			}
			tryEvict(it)
		}
	}

	// 阶段 2b：仍超低水位时，淘汰在线可重建源的基础档（依然严格保护离线本地源最后 1 份、POST 封面与视频 master）
	if c.totalBytes.Load() > c.lowWaterBytes {
		for _, it := range all {
			if c.totalBytes.Load() <= c.lowWaterBytes || ctx.Err() != nil {
				break
			}
			if it.Tier > defaultThumbnailSize || isHardExempt(it) {
				continue
			}
			if _, isOffline := offlineSourceIDs[it.SourceID]; isOffline {
				continue
			}
			tryEvict(it)
		}
	}

	return freed, nil
}

// PruneAgainstSources 启动对账：
// 1. 直接基于 cache.db 清理已移除 source_id 与过期 base_version 的磁盘文件和索引（免全目录 ReadDir）；
// 2. 清理无活跃引用的 url_source_state 与已过期且无引用的 url_remote_state；
// 3. 仅当距上次全目录审计超过 7 天或 last_full_audit_at == 0 时，执行一次全目录 ReadDir 清理孤儿文件并校准 totalBytes。
func (c *cacheIndex) PruneAgainstSources(
	ctx context.Context,
	entries []thumbnailPruneEntry,
	withSourceLock func(sourceID string, fn func()),
	onDeleted func(sourceID, filename string),
) {
	if c == nil || ctx.Err() != nil {
		return
	}
	byID := make(map[string]thumbnailPruneEntry, len(entries))
	activeLocHashes := make(map[string]struct{})
	for _, e := range entries {
		byID[e.SourceID] = e
		for v := range e.Versions {
			if lh, _, ok := parseURLBaseVersion(v); ok {
				activeLocHashes[lh] = struct{}{}
			} else if strings.HasPrefix(v, "art-") {
				activeLocHashes[strings.TrimPrefix(v, "art-")] = struct{}{}
			}
		}
	}

	type staleCandidate struct {
		filename, sourceID, baseVersion string
	}
	stale, err := func() ([]staleCandidate, error) {
		rows, qErr := c.readDB.QueryContext(ctx, `SELECT filename, source_id, base_version FROM thumb_entries`)
		if qErr != nil {
			return nil, qErr
		}
		defer rows.Close()
		var out []staleCandidate
		for rows.Next() {
			var it staleCandidate
			if scanErr := rows.Scan(&it.filename, &it.sourceID, &it.baseVersion); scanErr != nil {
				return nil, scanErr
			}
			entry, exists := byID[it.sourceID]
			if exists {
				if len(entry.Versions) == 0 {
					continue // 离线本地源（无法 stat 原文件）：保留全部缓存
				}
				if _, keep := entry.Versions[it.baseVersion]; keep {
					continue
				}
			}
			out = append(out, it)
		}
		if rErr := rows.Err(); rErr != nil {
			return nil, rErr
		}
		return out, nil
	}()
	if err != nil {
		log.Printf("interweave: prune thumb_entries query failed: %v", err)
	} else {
		for _, it := range stale {
			if ctx.Err() != nil {
				return
			}
			fullPath := filepath.Join(c.dir, it.filename)
			withSourceLock(it.sourceID, func() {
				info, statErr := os.Stat(fullPath)
				if rmErr := os.Remove(fullPath); rmErr != nil && !errors.Is(rmErr, os.ErrNotExist) {
					if statErr == nil {
						c.AddPendingDelete(pendingDeleteItem{
							Path:                fullPath,
							SourceID:            it.sourceID,
							ExpectedModTimeNano: info.ModTime().UnixNano(),
							ExpectedSize:        info.Size(),
						})
					}
					return
				}
				_ = c.DeleteThumbEntry(ctx, it.filename)
				if onDeleted != nil {
					onDeleted(it.sourceID, it.filename)
				}
			})
		}
	}

	// 清理已移除 source_id 的 url_source_state 与过期无引用的 url_remote_state
	c.pruneURLMetaTables(ctx, byID, activeLocHashes)

	// 7 天低频全目录孤儿巡检与 totalBytes 校准
	lastAudit := c.getMetaInt64("last_full_audit_at")
	nowMs := c.nowFn().UnixMilli()
	if lastAudit == 0 || time.Duration(nowMs-lastAudit)*time.Millisecond >= c.fullAuditInterval {
		c.runFullDiskAudit(ctx, byID, withSourceLock, onDeleted)
	}
}

func (c *cacheIndex) pruneURLMetaTables(ctx context.Context, byID map[string]thumbnailPruneEntry, activeLocHashes map[string]struct{}) {
	if !c.acquireCommit() {
		return
	}
	defer c.releaseCommit()

	deadKeys, err := func() ([]originCacheKey, error) {
		rows, qErr := c.readDB.QueryContext(ctx, `SELECT source_id, location_hash FROM url_source_state`)
		if qErr != nil {
			return nil, qErr
		}
		defer rows.Close()
		var keys []originCacheKey
		for rows.Next() {
			var sid, lh string
			if scanErr := rows.Scan(&sid, &lh); scanErr != nil {
				return nil, scanErr
			}
			entry, ok := byID[sid]
			keep := false
			if ok {
				if len(entry.Versions) == 0 {
					keep = true
				} else {
					_, kURL := entry.Versions["url-"+lh]
					_, kURLRnd := entry.Versions["url-rnd-"+lh]
					_, kArt := entry.Versions["art-"+lh]
					keep = kURL || kURLRnd || kArt
				}
			}
			if !keep {
				keys = append(keys, originCacheKey{sourceID: sid, locHash: lh})
			}
		}
		if rErr := rows.Err(); rErr != nil {
			return nil, rErr
		}
		return keys, nil
	}()
	if err != nil {
		log.Printf("interweave: prune url_source_state query failed: %v", err)
	} else if len(deadKeys) > 0 {
		if tx, txErr := c.writeDB.BeginTx(ctx, nil); txErr == nil {
			if func() bool {
				stmt, pErr := tx.PrepareContext(ctx, `DELETE FROM url_source_state WHERE source_id = ? AND location_hash = ?`)
				if pErr != nil {
					return false
				}
				defer stmt.Close()
				for _, k := range deadKeys {
					if _, execErr := stmt.ExecContext(ctx, k.sourceID, k.locHash); execErr != nil {
						log.Printf("interweave: prune url_source_state delete failed: %v", execErr)
						return false
					}
				}
				return true
			}() {
				if commitErr := tx.Commit(); commitErr != nil {
					log.Printf("interweave: prune url_source_state commit failed: %v", commitErr)
				} else {
					c.hotMu.Lock()
					for _, k := range deadKeys {
						delete(c.hotOrigin, k)
					}
					c.hotMu.Unlock()
				}
			} else {
				_ = tx.Rollback()
			}
		}
	}

	nowMs := c.nowFn().UnixMilli()
	deadHashes, err := func() ([]string, error) {
		rRows, qErr := c.readDB.QueryContext(ctx, `SELECT location_hash, neg_until FROM url_remote_state`)
		if qErr != nil {
			return nil, qErr
		}
		defer rRows.Close()
		var hashes []string
		for rRows.Next() {
			var lh string
			var negUntil int64
			if scanErr := rRows.Scan(&lh, &negUntil); scanErr != nil {
				return nil, scanErr
			}
			if _, active := activeLocHashes[lh]; !active && negUntil <= nowMs {
				hashes = append(hashes, lh)
			}
		}
		if rErr := rRows.Err(); rErr != nil {
			return nil, rErr
		}
		return hashes, nil
	}()
	if err != nil {
		log.Printf("interweave: prune url_remote_state query failed: %v", err)
	} else if len(deadHashes) > 0 {
		if tx, txErr := c.writeDB.BeginTx(ctx, nil); txErr == nil {
			if func() bool {
				stmt, pErr := tx.PrepareContext(ctx, `DELETE FROM url_remote_state WHERE location_hash = ?`)
				if pErr != nil {
					return false
				}
				defer stmt.Close()
				for _, lh := range deadHashes {
					if _, execErr := stmt.ExecContext(ctx, lh); execErr != nil {
						log.Printf("interweave: prune url_remote_state delete failed: %v", execErr)
						return false
					}
				}
				return true
			}() {
				if commitErr := tx.Commit(); commitErr != nil {
					log.Printf("interweave: prune url_remote_state commit failed: %v", commitErr)
				} else {
					c.hotMu.Lock()
					for _, lh := range deadHashes {
						delete(c.hotRemote, lh)
					}
					c.hotMu.Unlock()
				}
			} else {
				_ = tx.Rollback()
			}
		}
	}
}

func (c *cacheIndex) runFullDiskAudit(
	ctx context.Context,
	byID map[string]thumbnailPruneEntry,
	withSourceLock func(sourceID string, fn func()),
	onDeleted func(sourceID, filename string),
) {
	files, err := readDirFn(c.dir)
	if err != nil {
		return
	}
	nowMs := c.nowFn().UnixMilli()
	var toBackfill []thumbEntryRow
	seenOnDisk := make(map[string]struct{}, len(files))
	urlHashes := make(map[string]struct{})
	urlSources := make(map[originCacheKey]struct{})

	for _, f := range files {
		if ctx.Err() != nil {
			return
		}
		row, lh, ok := parseDiskThumbEntry(f, nowMs)
		if !ok {
			continue
		}
		entry, exists := byID[row.SourceID]
		keep := false
		if exists {
			if len(entry.Versions) == 0 {
				keep = true
			} else if _, ok := entry.Versions[row.BaseVersion]; ok {
				keep = true
			}
		}
		fullPath := filepath.Join(c.dir, row.Filename)
		if !keep {
			withSourceLock(row.SourceID, func() {
				if rmErr := os.Remove(fullPath); rmErr == nil || errors.Is(rmErr, os.ErrNotExist) {
					_ = c.DeleteThumbEntry(ctx, row.Filename)
					if onDeleted != nil {
						onDeleted(row.SourceID, row.Filename)
					}
				}
			})
			continue
		}
		seenOnDisk[row.Filename] = struct{}{}
		inferBackfillFlags(&row, lh, entry.IsRemoteVideo, c.GetURLSourceOrigin)
		toBackfill = append(toBackfill, row)
		if lh != "" {
			urlHashes[lh] = struct{}{}
			urlSources[originCacheKey{sourceID: row.SourceID, locHash: lh}] = struct{}{}
		}
	}

	if len(toBackfill) > 0 {
		_ = c.BackfillThumbEntriesBatch(ctx, toBackfill)
	}
	now := c.nowFn()
	for k := range urlSources {
		if ctx.Err() != nil {
			return
		}
		c.InsertURLSourceStateIfMissing(ctx, k.sourceID, k.locHash, urlOriginAuto)
	}
	for lh := range urlHashes {
		if ctx.Err() != nil {
			return
		}
		c.InsertURLRemoteStateIfMissing(ctx, urlRemoteStateRow{
			LocationHash: lh,
			CheckedAt:    nowMs,
			NextCheckAt:  now.Add(cryptoRandDuration(24 * time.Hour)).UnixMilli(),
		})
	}

	// 清理库里有但磁盘已不存在的幽灵索引行
	ghostNames, ghostErr := func() ([]string, error) {
		rows, qErr := c.readDB.QueryContext(ctx, `SELECT filename FROM thumb_entries`)
		if qErr != nil {
			return nil, qErr
		}
		defer rows.Close()
		var names []string
		for rows.Next() {
			var name string
			if scanErr := rows.Scan(&name); scanErr != nil {
				return nil, scanErr
			}
			if _, exists := seenOnDisk[name]; !exists {
				names = append(names, name)
			}
		}
		if rErr := rows.Err(); rErr != nil {
			return nil, rErr
		}
		return names, nil
	}()
	if ghostErr != nil {
		log.Printf("interweave: full disk audit thumb_entries query failed: %v", ghostErr)
	} else {
		for _, name := range ghostNames {
			_ = c.DeleteThumbEntry(ctx, name)
		}
	}

	// 校准 totalBytes 并记录审计时间
	var exactTotal int64
	if err := c.readDB.QueryRowContext(ctx, `SELECT COALESCE(SUM(size_bytes), 0) FROM thumb_entries`).Scan(&exactTotal); err == nil {
		c.totalBytes.Store(exactTotal)
	}
	c.setMetaInt64(ctx, "last_full_audit_at", nowMs)
}

// startAsyncBackfillFromDisk 在 cache.db 损坏重建后异步回填 thumbnails/*.jpg，
// 忽略非标准文件名，显式识别 .url- 与 .art-，并为远程图片写入带随机抖动的 next_check_at 防止回源风暴。
func (c *cacheIndex) startAsyncBackfillFromDisk() {
	c.bgWg.Add(1)
	go func() {
		defer c.bgWg.Done()
		files, err := readDirFn(c.dir)
		if err != nil {
			return
		}
		now := c.nowFn()
		nowMs := now.UnixMilli()
		var rows []thumbEntryRow
		urlHashes := make(map[string]struct{})
		urlSources := make(map[originCacheKey]struct{})

		for _, f := range files {
			if c.bgCtx.Err() != nil {
				return
			}
			row, lh, ok := parseDiskThumbEntry(f, nowMs)
			if !ok {
				continue
			}
			// 损坏重建阶段尚无库内 Source 元数据，保守为 url-*-s1280 补 ThumbFlagVideoMaster，
			// 防止下次 StartPrune 运行前 LRU 阶段 1 误删唯一远程视频/PDF master。
			inferBackfillFlags(&row, lh, true, nil)
			rows = append(rows, row)
			if lh != "" {
				urlHashes[lh] = struct{}{}
				urlSources[originCacheKey{sourceID: row.SourceID, locHash: lh}] = struct{}{}
			}
		}

		if len(rows) > 0 {
			_ = c.BackfillThumbEntriesBatch(c.bgCtx, rows)
		}
		for k := range urlSources {
			if c.bgCtx.Err() != nil {
				return
			}
			c.InsertURLSourceStateIfMissing(c.bgCtx, k.sourceID, k.locHash, urlOriginAuto)
		}
		for lh := range urlHashes {
			if c.bgCtx.Err() != nil {
				return
			}
			c.InsertURLRemoteStateIfMissing(c.bgCtx, urlRemoteStateRow{
				LocationHash: lh,
				CheckedAt:    nowMs,
				NextCheckAt:  now.Add(cryptoRandDuration(24 * time.Hour)).UnixMilli(),
			})
		}
		// 保留 last_full_audit_at=0，确保下次 StartPrune 结合库内 Source 元数据补齐 IsRemoteVideo 等精确标志
	}()
}

func cryptoRandDuration(maxDur time.Duration) time.Duration {
	if maxDur <= 0 {
		return 0
	}
	var b [8]byte
	if _, err := rand.Read(b[:]); err != nil {
		return maxDur / 2
	}
	n := binary.LittleEndian.Uint64(b[:])
	return time.Duration(n % uint64(maxDur))
}

// inferBackfillFlags 为磁盘回填或全目录审计推导硬豁免标志（ThumbFlagVideoMaster / ThumbFlagUserPost）。
func inferBackfillFlags(
	row *thumbEntryRow,
	locHash string,
	inferMaster bool,
	lookupOrigin func(sourceID, locHash string) (string, bool),
) {
	if _, _, isURL := parseURLBaseVersion(row.BaseVersion); inferMaster && row.Tier == remoteMasterTier && isURL {
		row.Flags |= ThumbFlagVideoMaster
	}
	if locHash != "" && lookupOrigin != nil {
		if origin, hasOrigin := lookupOrigin(row.SourceID, locHash); hasOrigin && origin == urlOriginPost {
			row.Flags |= ThumbFlagUserPost
		}
	}
}

func parseDiskThumbEntry(f os.DirEntry, nowMs int64) (thumbEntryRow, string, bool) {
	if f.IsDir() {
		return thumbEntryRow{}, "", false
	}
	name := f.Name()
	sourceID, baseVer, tier, ok := parseThumbFilename(name)
	if !ok {
		return thumbEntryRow{}, "", false
	}
	info, infoErr := f.Info()
	if infoErr != nil {
		return thumbEntryRow{}, "", false
	}
	var flags uint32
	var locHash string
	if lh, _, isURL := parseURLBaseVersion(baseVer); isURL {
		flags |= ThumbFlagRemote
		locHash = lh
	} else if strings.HasPrefix(baseVer, "art-") {
		flags |= ThumbFlagRemote | ThumbFlagArtwork
	}
	return thumbEntryRow{
		Filename:       name,
		SourceID:       sourceID,
		BaseVersion:    baseVer,
		Tier:           tier,
		SizeBytes:      info.Size(),
		Flags:          flags,
		CreatedAt:      info.ModTime().UnixMilli(),
		LastAccessedAt: nowMs,
	}, locHash, true
}
