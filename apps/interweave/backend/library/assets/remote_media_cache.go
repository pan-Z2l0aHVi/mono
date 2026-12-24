// cspell:ignore ftyp isobmff heic heix mif1 msf1 avis avif
package assets

import (
	"bytes"
	"container/list"
	"crypto/rand"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/atomicfile"
)

const (
	defaultRemoteImageCacheHighWaterBytes int64 = 512 << 20 // 512 MiB
	defaultRemoteImageCacheLowWaterBytes  int64 = 435 << 20 // ~85%
	defaultRemoteImageMaxSingleBytes      int64 = 50 << 20  // 50 MiB
	defaultRemoteImageTouchInterval             = 60 * time.Second
	remoteImageTempPrefix                       = ".tmp-"
	remoteImageTempSuffix                       = ".part"
	remoteImageImgSuffix                        = ".img"
	remoteImageMetaSuffix                       = ".meta.json"
	remoteImageLocHashHexLen                    = 16
	remoteImageRevHexLen                        = 8
)

var (
	errRemoteImageCacheClosed = errors.New("remote image cache: closed")
	errRemoteImageTooLarge    = errors.New("remote image cache: exceeds max single image bytes")
	errRemoteImageStaleCommit = errors.New("remote image cache: stale generation or sequence")
)

type remoteImageMeta struct {
	ContentType   string `json:"content_type"`
	SizeBytes     int64  `json:"size_bytes"`
	CreatedAtNano int64  `json:"created_at_nano"`
	LocationHash  string `json:"location_hash"`
	SourceID      string `json:"source_id"`
}

type remoteImageEntry struct {
	key           string // safeSourceID + ":" + locHash16
	sourceID      string
	safeSourceID  string
	locHash       string
	rev           string
	imgPath       string
	metaPath      string
	contentType   string
	sizeBytes     int64
	createdAtNano int64
	etag          string
	lastTouch     time.Time
	commitSeq     uint64
	refs          int
	pendingDelete bool
	lruElem       *list.Element
}

// RemoteImageAsset 表示已命中的只读远程原图缓存句柄；调用方必须调用 Close() 以释放句柄与引用计数。
type RemoteImageAsset struct {
	File        *os.File
	Name        string
	ContentType string
	ETag        string
	SizeBytes   int64

	cache     *RemoteImageCache
	entry     *remoteImageEntry
	closeOnce sync.Once
}

// Close 先关闭底层文件句柄，再释放引用计数并在需要时执行延迟删盘（Windows 句柄安全）。
func (a *RemoteImageAsset) Close() error {
	if a == nil {
		return nil
	}
	var closeErr error
	a.closeOnce.Do(func() {
		if a.File != nil {
			closeErr = a.File.Close()
		}
		if a.cache != nil && a.entry != nil {
			a.cache.releaseEntry(a.entry)
		}
	})
	return closeErr
}

// RemoteImageCacheOptions 配置远程原图磁盘 LRU 缓存参数（主要用于测试定制）。
type RemoteImageCacheOptions struct {
	HighWaterBytes int64
	LowWaterBytes  int64
	MaxSingleBytes int64
	TouchInterval  time.Duration
	NowFn          func() time.Time
}

// RemoteImageCache 管理 <DataDir>/cache/remote-images/ 下的不可变版本化远程原图磁盘 LRU 缓存。
// 命中即永久复用，仅在手动 refresh、Source location 变更/删除或超容量 LRU 淘汰时移除。
type RemoteImageCache struct {
	dir            string
	highWaterBytes int64
	lowWaterBytes  int64
	maxSingleBytes int64
	touchInterval  time.Duration
	nowFn          func() time.Time

	reqSeq atomic.Uint64

	mu         sync.Mutex
	closed     bool
	totalBytes int64
	entries    map[string]*remoteImageEntry
	bySource   map[string]map[string]*remoteImageEntry
	lru        *list.List
	sourceGen  map[string]uint64
}

// NewRemoteImageCache 初始化远程原图磁盘 LRU 缓存，清理残留临时/孤儿/重复版本文件并重建内存 LRU。
func NewRemoteImageCache(dir string, opts ...RemoteImageCacheOptions) (*RemoteImageCache, error) {
	if strings.TrimSpace(dir) == "" {
		return nil, errors.New("remote image cache requires non-empty dir")
	}
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return nil, fmt.Errorf("create remote image cache dir: %w", err)
	}

	var cfg RemoteImageCacheOptions
	if len(opts) > 0 {
		cfg = opts[0]
	}
	if cfg.HighWaterBytes <= 0 {
		cfg.HighWaterBytes = defaultRemoteImageCacheHighWaterBytes
	}
	if cfg.LowWaterBytes <= 0 || cfg.LowWaterBytes >= cfg.HighWaterBytes {
		cfg.LowWaterBytes = (cfg.HighWaterBytes * 85) / 100
		if cfg.LowWaterBytes <= 0 {
			cfg.LowWaterBytes = cfg.HighWaterBytes
		}
	}
	if cfg.MaxSingleBytes <= 0 {
		cfg.MaxSingleBytes = defaultRemoteImageMaxSingleBytes
	}
	if cfg.TouchInterval <= 0 {
		cfg.TouchInterval = defaultRemoteImageTouchInterval
	}
	if cfg.NowFn == nil {
		cfg.NowFn = time.Now
	}

	c := &RemoteImageCache{
		dir:            dir,
		highWaterBytes: cfg.HighWaterBytes,
		lowWaterBytes:  cfg.LowWaterBytes,
		maxSingleBytes: cfg.MaxSingleBytes,
		touchInterval:  cfg.TouchInterval,
		nowFn:          cfg.NowFn,
		entries:        make(map[string]*remoteImageEntry),
		bySource:       make(map[string]map[string]*remoteImageEntry),
		lru:            list.New(),
		sourceGen:      make(map[string]uint64),
	}
	c.scanAndRebuild()
	return c, nil
}

// MaxSingleBytes 返回允许落盘的单图最大字节上限。
func (c *RemoteImageCache) MaxSingleBytes() int64 {
	if c == nil {
		return defaultRemoteImageMaxSingleBytes
	}
	return c.maxSingleBytes
}

// NextSeq 返回全局单调递增的请求序号，防止慢请求覆盖更新的 refresh=1 提交。
func (c *RemoteImageCache) NextSeq() uint64 {
	if c == nil {
		return 0
	}
	return c.reqSeq.Add(1)
}

// SourceGen 返回指定 sourceID 当前的失效代次。
func (c *RemoteImageCache) SourceGen(sourceID string) uint64 {
	if c == nil || sourceID == "" {
		return 0
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.sourceGen[sourceID]
}

// CreateTempFile 在缓存目录内创建受管的临时写入文件，调用方需通过 defer 清理未提交的临时文件。
func (c *RemoteImageCache) CreateTempFile() (*os.File, string, error) {
	if c == nil {
		return nil, "", errRemoteImageCacheClosed
	}
	c.mu.Lock()
	closed := c.closed
	c.mu.Unlock()
	if closed {
		return nil, "", errRemoteImageCacheClosed
	}
	randHex, err := randomHexBytes(8)
	if err != nil {
		return nil, "", err
	}
	tmpPath := filepath.Join(c.dir, remoteImageTempPrefix+randHex+remoteImageTempSuffix)
	f, err := os.OpenFile(tmpPath, os.O_CREATE|os.O_EXCL|os.O_RDWR, 0o600)
	if err != nil {
		return nil, "", err
	}
	return f, tmpPath, nil
}

// Open 按 (sourceID, location) 命中缓存并返回带引用计数的只读句柄。
func (c *RemoteImageCache) Open(sourceID string, location string) (*RemoteImageAsset, bool) {
	if c == nil || sourceID == "" || location == "" {
		return nil, false
	}
	key := remoteImageKey(sourceID, location)

	c.mu.Lock()
	if c.closed {
		c.mu.Unlock()
		return nil, false
	}
	entry, ok := c.entries[key]
	if !ok || entry.pendingDelete {
		c.mu.Unlock()
		return nil, false
	}
	entry.refs++
	imgPath := entry.imgPath
	contentType := entry.contentType
	etag := entry.etag
	sizeBytes := entry.sizeBytes

	now := c.nowFn()
	if entry.lruElem != nil {
		c.lru.MoveToBack(entry.lruElem)
	}
	shouldTouch := now.Sub(entry.lastTouch) >= c.touchInterval
	if shouldTouch {
		entry.lastTouch = now
	}
	c.mu.Unlock()

	f, err := os.Open(imgPath)
	if err != nil {
		c.releaseEntry(entry)
		if errors.Is(err, os.ErrNotExist) {
			c.evictMissingEntry(entry)
		}
		return nil, false
	}

	if shouldTouch {
		// 锁外刷新 mtime 仅用于跨重启恢复 LRU 顺序；忽略 ENOENT 防止并发删除竞态告警。
		if chtErr := os.Chtimes(imgPath, now, now); chtErr != nil && !errors.Is(chtErr, os.ErrNotExist) {
			log.Printf("interweave: remote image cache touch mtime failed: %v", chtErr)
		}
	}

	return &RemoteImageAsset{
		File:        f,
		Name:        filepath.Base(imgPath),
		ContentType: contentType,
		ETag:        etag,
		SizeBytes:   sizeBytes,
		cache:       c,
		entry:       entry,
	}, true
}

// Commit 将已完整下载并关闭的临时文件原子提交为不可变版本化缓存条目，并执行同源旧版本清理与 LRU 淘汰。
func (c *RemoteImageCache) Commit(
	sourceID string,
	location string,
	tempPath string,
	contentType string,
	size int64,
	expectedGen uint64,
	reqSeq uint64,
) error {
	if c == nil {
		return errRemoteImageCacheClosed
	}
	if sourceID == "" || location == "" || tempPath == "" {
		return errors.New("remote image cache: invalid commit parameters")
	}
	if size <= 0 || size > c.maxSingleBytes {
		return errRemoteImageTooLarge
	}

	safeID := safeSourceKey(sourceID)
	locHash := remoteImageLocHash(location)
	key := safeID + ":" + locHash

	// 先快速校验门控，避免无效写盘。
	c.mu.Lock()
	if c.closed {
		c.mu.Unlock()
		return errRemoteImageCacheClosed
	}
	if c.sourceGen[sourceID] != expectedGen {
		c.mu.Unlock()
		return errRemoteImageStaleCommit
	}
	if existing, ok := c.entries[key]; ok && reqSeq < existing.commitSeq {
		c.mu.Unlock()
		return errRemoteImageStaleCommit
	}
	c.mu.Unlock()

	rev, err := randomHexBytes(remoteImageRevHexLen / 2)
	if err != nil {
		return fmt.Errorf("generate remote image rev: %w", err)
	}
	now := c.nowFn()
	createdAtNano := now.UnixNano()
	stem := fmt.Sprintf("%s.%s.%s", safeID, locHash, rev)
	imgPath := filepath.Join(c.dir, stem+remoteImageImgSuffix)
	metaPath := filepath.Join(c.dir, stem+remoteImageMetaSuffix)

	meta := remoteImageMeta{
		ContentType:   contentType,
		SizeBytes:     size,
		CreatedAtNano: createdAtNano,
		LocationHash:  locHash,
		SourceID:      sourceID,
	}
	metaBytes, err := json.Marshal(meta)
	if err != nil {
		return fmt.Errorf("marshal remote image meta: %w", err)
	}
	if err := atomicfile.WriteFile(metaPath, metaBytes, 0o600); err != nil {
		return fmt.Errorf("write remote image meta: %w", err)
	}
	if err := os.Rename(tempPath, imgPath); err != nil {
		_ = os.Remove(metaPath)
		return fmt.Errorf("rename remote image file: %w", err)
	}

	newEntry := &remoteImageEntry{
		key:           key,
		sourceID:      sourceID,
		safeSourceID:  safeID,
		locHash:       locHash,
		rev:           rev,
		imgPath:       imgPath,
		metaPath:      metaPath,
		contentType:   contentType,
		sizeBytes:     size,
		createdAtNano: createdAtNano,
		etag:          remoteImageETag(locHash, size, createdAtNano),
		lastTouch:     now,
		commitSeq:     reqSeq,
	}

	var toRemove []*remoteImageEntry

	c.mu.Lock()
	if c.closed || c.sourceGen[sourceID] != expectedGen {
		c.mu.Unlock()
		removeEntryFiles(newEntry)
		return errRemoteImageStaleCommit
	}
	if existing, ok := c.entries[key]; ok && reqSeq < existing.commitSeq {
		c.mu.Unlock()
		removeEntryFiles(newEntry)
		return errRemoteImageStaleCommit
	}

	// 清理同 sourceID 下所有旧条目（旧版本 rev 或替换后的旧 locHash）。
	toRemove = append(toRemove, c.detachSourceLocked(sourceID)...)

	newEntry.lruElem = c.lru.PushBack(newEntry)
	c.entries[key] = newEntry
	c.bySource[sourceID] = map[string]*remoteImageEntry{key: newEntry}
	c.totalBytes += newEntry.sizeBytes

	// 超过高水位时淘汰 LRU 队头至低水位，跳过刚提交的条目。
	if c.totalBytes > c.highWaterBytes {
		for elem := c.lru.Front(); elem != nil && c.totalBytes > c.lowWaterBytes; {
			next := elem.Next()
			candidate := elem.Value.(*remoteImageEntry)
			if candidate == newEntry {
				elem = next
				continue
			}
			c.detachLocked(candidate)
			if candidate.refs == 0 {
				toRemove = append(toRemove, candidate)
			} else {
				candidate.pendingDelete = true
			}
			elem = next
		}
	}
	c.mu.Unlock()

	for _, victim := range toRemove {
		removeEntryFiles(victim)
	}
	return nil
}

// InvalidateSource 失效并清理指定 sourceID 对应的全部远程原图缓存，同时单调递增其 generation 防止在途请求幽灵回写。
func (c *RemoteImageCache) InvalidateSource(sourceID string) {
	if c == nil || sourceID == "" {
		return
	}
	var toRemove []*remoteImageEntry

	c.mu.Lock()
	// 单调自增且永不删除键，杜绝 generation 归零与在途 gen=0 请求碰撞。
	c.sourceGen[sourceID]++
	toRemove = c.detachSourceLocked(sourceID)
	c.mu.Unlock()

	for _, victim := range toRemove {
		removeEntryFiles(victim)
	}
}

// Close 置关闭门控，拒绝后续 Open/Commit。
func (c *RemoteImageCache) Close() {
	if c == nil {
		return
	}
	c.mu.Lock()
	c.closed = true
	c.mu.Unlock()
}

func (c *RemoteImageCache) releaseEntry(entry *remoteImageEntry) {
	var shouldRemove bool
	c.mu.Lock()
	if entry.refs > 0 {
		entry.refs--
	}
	if entry.refs == 0 && entry.pendingDelete {
		shouldRemove = true
		entry.pendingDelete = false
	}
	c.mu.Unlock()
	if shouldRemove {
		removeEntryFiles(entry)
	}
}

func (c *RemoteImageCache) evictMissingEntry(entry *remoteImageEntry) {
	c.mu.Lock()
	if current, ok := c.entries[entry.key]; ok && current == entry {
		c.detachLocked(entry)
	}
	c.mu.Unlock()
}

func (c *RemoteImageCache) detachSourceLocked(sourceID string) []*remoteImageEntry {
	oldMap, ok := c.bySource[sourceID]
	if !ok {
		return nil
	}
	var toRemove []*remoteImageEntry
	for _, old := range oldMap {
		c.detachLocked(old)
		if old.refs == 0 {
			toRemove = append(toRemove, old)
		} else {
			old.pendingDelete = true
		}
	}
	delete(c.bySource, sourceID)
	return toRemove
}

func (c *RemoteImageCache) detachLocked(entry *remoteImageEntry) {
	if current, ok := c.entries[entry.key]; ok && current == entry {
		delete(c.entries, entry.key)
	}
	if srcMap, ok := c.bySource[entry.sourceID]; ok {
		if current, exists := srcMap[entry.key]; exists && current == entry {
			delete(srcMap, entry.key)
		}
		if len(srcMap) == 0 {
			delete(c.bySource, entry.sourceID)
		}
	}
	if entry.lruElem != nil {
		c.lru.Remove(entry.lruElem)
		entry.lruElem = nil
		c.totalBytes -= entry.sizeBytes
		if c.totalBytes < 0 {
			c.totalBytes = 0
		}
	}
}

func removeEntryFiles(entry *remoteImageEntry) {
	if entry == nil {
		return
	}
	if entry.imgPath != "" {
		if err := os.Remove(entry.imgPath); err != nil && !errors.Is(err, os.ErrNotExist) {
			log.Printf("interweave: remove remote image cache file failed: %v", err)
		}
	}
	if entry.metaPath != "" {
		if err := os.Remove(entry.metaPath); err != nil && !errors.Is(err, os.ErrNotExist) {
			log.Printf("interweave: remove remote image cache meta failed: %v", err)
		}
	}
}

type scannedRemoteImage struct {
	entry *remoteImageEntry
	mtime time.Time
}

// scanAndRebuild 启动扫描缓存目录：清理 .tmp-*、孤儿文件、大小不符文件与同 key 旧重复版本，并按 mtime 重建 LRU。
func (c *RemoteImageCache) scanAndRebuild() {
	dirEntries, err := os.ReadDir(c.dir)
	if err != nil {
		log.Printf("interweave: scan remote image cache dir failed: %v", err)
		return
	}

	imgFiles := make(map[string]os.FileInfo)
	metaFiles := make(map[string]string)

	for _, de := range dirEntries {
		if de.IsDir() {
			continue
		}
		name := de.Name()
		fullPath := filepath.Join(c.dir, name)
		if strings.HasPrefix(name, remoteImageTempPrefix) {
			_ = os.Remove(fullPath)
			continue
		}
		if strings.HasSuffix(name, remoteImageImgSuffix) {
			stem := strings.TrimSuffix(name, remoteImageImgSuffix)
			if info, statErr := de.Info(); statErr == nil && info.Mode().IsRegular() {
				imgFiles[stem] = info
			} else {
				_ = os.Remove(fullPath)
			}
			continue
		}
		if strings.HasSuffix(name, remoteImageMetaSuffix) {
			stem := strings.TrimSuffix(name, remoteImageMetaSuffix)
			metaFiles[stem] = fullPath
			continue
		}
	}

	// 清理没有配对 .img 的孤儿 .meta.json。
	for stem, metaPath := range metaFiles {
		if _, ok := imgFiles[stem]; !ok {
			_ = os.Remove(metaPath)
		}
	}

	// 按 (safeSourceID, locHash16) 分组去重，仅保留 CreatedAtNano 最新的一份。
	bestByKey := make(map[string]scannedRemoteImage)
	for stem, info := range imgFiles {
		imgPath := filepath.Join(c.dir, stem+remoteImageImgSuffix)
		metaPath, hasMeta := metaFiles[stem]
		if !hasMeta {
			_ = os.Remove(imgPath)
			continue
		}
		safeID, locHash, rev, ok := parseRemoteImageStem(stem)
		if !ok {
			_ = os.Remove(imgPath)
			_ = os.Remove(metaPath)
			continue
		}
		rawMeta, readErr := os.ReadFile(metaPath)
		if readErr != nil {
			_ = os.Remove(imgPath)
			_ = os.Remove(metaPath)
			continue
		}
		var meta remoteImageMeta
		if unmarshalErr := json.Unmarshal(rawMeta, &meta); unmarshalErr != nil ||
			meta.SizeBytes <= 0 ||
			meta.SizeBytes != info.Size() ||
			meta.ContentType == "" ||
			meta.LocationHash != locHash ||
			meta.SourceID == "" {
			_ = os.Remove(imgPath)
			_ = os.Remove(metaPath)
			continue
		}

		key := safeID + ":" + locHash
		entry := &remoteImageEntry{
			key:           key,
			sourceID:      meta.SourceID,
			safeSourceID:  safeID,
			locHash:       locHash,
			rev:           rev,
			imgPath:       imgPath,
			metaPath:      metaPath,
			contentType:   meta.ContentType,
			sizeBytes:     meta.SizeBytes,
			createdAtNano: meta.CreatedAtNano,
			etag:          remoteImageETag(locHash, meta.SizeBytes, meta.CreatedAtNano),
			lastTouch:     info.ModTime(),
		}
		candidate := scannedRemoteImage{entry: entry, mtime: info.ModTime()}

		if prev, exists := bestByKey[key]; exists {
			if candidate.entry.createdAtNano > prev.entry.createdAtNano ||
				(candidate.entry.createdAtNano == prev.entry.createdAtNano && candidate.mtime.After(prev.mtime)) {
				removeEntryFiles(prev.entry)
				bestByKey[key] = candidate
			} else {
				removeEntryFiles(candidate.entry)
			}
		} else {
			bestByKey[key] = candidate
		}
	}

	items := make([]scannedRemoteImage, 0, len(bestByKey))
	for _, item := range bestByKey {
		items = append(items, item)
	}
	// 按 .img 文件 mtime 升序重建 LRU（最旧在队头，最先淘汰）。
	sort.Slice(items, func(i, j int) bool {
		if items[i].mtime.Equal(items[j].mtime) {
			return items[i].entry.createdAtNano < items[j].entry.createdAtNano
		}
		return items[i].mtime.Before(items[j].mtime)
	})

	var toRemove []*remoteImageEntry
	c.mu.Lock()
	for _, item := range items {
		e := item.entry
		e.lruElem = c.lru.PushBack(e)
		c.entries[e.key] = e
		if c.bySource[e.sourceID] == nil {
			c.bySource[e.sourceID] = make(map[string]*remoteImageEntry)
		}
		c.bySource[e.sourceID][e.key] = e
		c.totalBytes += e.sizeBytes
	}
	if c.totalBytes > c.highWaterBytes {
		for elem := c.lru.Front(); elem != nil && c.totalBytes > c.lowWaterBytes; {
			next := elem.Next()
			victim := elem.Value.(*remoteImageEntry)
			c.detachLocked(victim)
			toRemove = append(toRemove, victim)
			elem = next
		}
	}
	c.mu.Unlock()

	for _, victim := range toRemove {
		removeEntryFiles(victim)
	}
}

func parseRemoteImageStem(stem string) (safeID, locHash, rev string, ok bool) {
	lastDot := strings.LastIndexByte(stem, '.')
	if lastDot <= 0 || lastDot == len(stem)-1 {
		return "", "", "", false
	}
	rev = stem[lastDot+1:]
	rest := stem[:lastDot]
	prevDot := strings.LastIndexByte(rest, '.')
	if prevDot <= 0 || prevDot == len(rest)-1 {
		return "", "", "", false
	}
	locHash = rest[prevDot+1:]
	safeID = rest[:prevDot]
	if safeID == "" || len(locHash) != remoteImageLocHashHexLen || len(rev) != remoteImageRevHexLen {
		return "", "", "", false
	}
	return safeID, locHash, rev, true
}

func safeSourceKey(sourceID string) string {
	allSafe := len(sourceID) > 0 && len(sourceID) <= 64
	if allSafe {
		for i := 0; i < len(sourceID); i++ {
			ch := sourceID[i]
			if !((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9') || ch == '-' || ch == '_') {
				allSafe = false
				break
			}
		}
	}
	if allSafe {
		return sourceID
	}
	sum := sha256.Sum256([]byte(sourceID))
	return "s-" + hex.EncodeToString(sum[:12])
}

func remoteImageLocHash(location string) string {
	sum := sha256.Sum256([]byte(location))
	return hex.EncodeToString(sum[:remoteImageLocHashHexLen/2])
}

func remoteImageKey(sourceID string, location string) string {
	return safeSourceKey(sourceID) + ":" + remoteImageLocHash(location)
}

func remoteImageETag(locHash string, size int64, createdAtNano int64) string {
	return fmt.Sprintf(`"%s-%x-%x"`, locHash, size, createdAtNano)
}

func randomHexBytes(n int) (string, error) {
	buf := make([]byte, n)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return hex.EncodeToString(buf), nil
}

// looksLikeHTMLPayload 检查响应首块是否为明显 HTML 页面（防盗链/登录拦截页），即使上游伪报 image/* 也拦截。
func looksLikeHTMLPayload(head []byte) bool {
	trimmed := bytes.TrimSpace(bytes.TrimPrefix(head, []byte{0xEF, 0xBB, 0xBF}))
	if len(trimmed) == 0 {
		return false
	}
	lower := strings.ToLower(string(trimmed[:min(len(trimmed), 64)]))
	return strings.HasPrefix(lower, "<!doctype html") ||
		strings.HasPrefix(lower, "<html") ||
		strings.HasPrefix(lower, "<head") ||
		strings.HasPrefix(lower, "<body")
}

// needsExtendedSVGSniff 判断首块是否可能为带前导 BOM/XML 声明/注释的 SVG，需扩大首块嗅探窗口。
func needsExtendedSVGSniff(head []byte) bool {
	trimmed := bytes.TrimSpace(bytes.TrimPrefix(head, []byte{0xEF, 0xBB, 0xBF}))
	if len(trimmed) == 0 {
		return false
	}
	lower := strings.ToLower(string(trimmed[:min(len(trimmed), 64)]))
	return strings.HasPrefix(lower, "<?xml") || strings.HasPrefix(lower, "<!--") || strings.HasPrefix(lower, "<!doctype svg")
}

// sniffRemoteImageContentType 结合首块魔数判定合法图像 Content-Type。
// 拦截 HTML/JSON/纯文本等伪装为 image/* 的错误页，仅放行魔数确认的图像类型（含 WebP/AVIF/HEIC/HEIF/JXL/TIFF/SVG）。
func sniffRemoteImageContentType(_ string, head []byte) (string, bool) {
	if len(head) == 0 || looksLikeHTMLPayload(head) {
		return "", false
	}

	if magicCT := detectExtendedImageMagic(head); magicCT != "" {
		return magicCT, true
	}

	detected := http.DetectContentType(head)
	if mediaType, _, err := mime.ParseMediaType(detected); err == nil && strings.HasPrefix(strings.ToLower(mediaType), "image/") {
		return strings.ToLower(mediaType), true
	}

	return "", false
}

func detectExtendedImageMagic(head []byte) string {
	// WebP: RIFF....WEBP
	if len(head) >= 12 && bytes.Equal(head[0:4], []byte("RIFF")) && bytes.Equal(head[8:12], []byte("WEBP")) {
		return "image/webp"
	}
	// TIFF: II*\x00 or MM\x00*
	if len(head) >= 4 && ((head[0] == 'I' && head[1] == 'I' && head[2] == 0x2A && head[3] == 0x00) ||
		(head[0] == 'M' && head[1] == 'M' && head[2] == 0x00 && head[3] == 0x2A)) {
		return "image/tiff"
	}
	// JPEG XL: naked codestream (FF 0A) or ISOBMFF container
	if (len(head) >= 2 && head[0] == 0xFF && head[1] == 0x0A) ||
		(len(head) >= 12 && bytes.Equal(head[0:12], []byte{0x00, 0x00, 0x00, 0x0C, 0x4A, 0x58, 0x4C, 0x20, 0x0D, 0x0A, 0x87, 0x0A})) {
		return "image/jxl"
	}
	// ISOBMFF: AVIF / HEIC / HEIF (ftyp box at offset 4)
	if len(head) >= 12 && bytes.Equal(head[4:8], []byte("ftyp")) {
		brand := string(head[8:12])
		switch brand {
		case "avif", "avis":
			return "image/avif"
		case "heic", "heix", "hevc", "hevx":
			return "image/heic"
		case "mif1", "msf1", "heif":
			// 进一步在兼容品牌中区分 avif 与 heif
			boxLen := int(binary.BigEndian.Uint32(head[0:4]))
			limit := min(len(head), boxLen)
			for off := 16; off+4 <= limit; off += 4 {
				compat := string(head[off : off+4])
				if compat == "avif" || compat == "avis" {
					return "image/avif"
				}
				if compat == "heic" || compat == "heix" {
					return "image/heic"
				}
			}
			return "image/heif"
		}
	}
	// SVG: <svg 标签（允许前导 BOM、空白、XML 声明或注释）
	trimmed := bytes.TrimSpace(bytes.TrimPrefix(head, []byte{0xEF, 0xBB, 0xBF}))
	if len(trimmed) > 0 && trimmed[0] == '<' {
		lower := strings.ToLower(string(trimmed))
		if strings.Contains(lower, "<svg") && !looksLikeHTMLPayload(trimmed) {
			return "image/svg+xml"
		}
	}
	return ""
}

// validateRemoteImageComplete 在未知 Content-Length（chunked 或透明 gzip）场景下校验图片尾部/容器完整性，
// 防止断连导致的半截图像被永久写入磁盘缓存。
func validateRemoteImageComplete(contentType string, head []byte, f *os.File, totalWritten int64) bool {
	if f == nil || totalWritten <= 0 {
		return false
	}
	ct := strings.ToLower(strings.TrimSpace(contentType))
	switch ct {
	case "image/jpeg", "image/jpg":
		tail := readFileTail(f, totalWritten, 64)
		tail = trimTrailingPadding(tail)
		return len(tail) >= 2 && tail[len(tail)-2] == 0xFF && tail[len(tail)-1] == 0xD9

	case "image/png":
		// 标准 PNG 结束块: length(0) + 4-byte end marker + CRC(AE 42 60 82)
		tail := readFileTail(f, totalWritten, 64)
		return bytes.Contains(tail, []byte{0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82})

	case "image/gif":
		tail := readFileTail(f, totalWritten, 32)
		tail = trimTrailingPadding(tail)
		return len(tail) >= 1 && tail[len(tail)-1] == 0x3B

	case "image/webp":
		if len(head) < 12 || !bytes.Equal(head[0:4], []byte("RIFF")) || !bytes.Equal(head[8:12], []byte("WEBP")) {
			return false
		}
		riffLen := int64(binary.LittleEndian.Uint32(head[4:8])) + 8
		// RIFF 允许奇数 payload 后补 1 字节对齐
		return totalWritten == riffLen || totalWritten == riffLen+1

	case "image/svg+xml":
		tail := readFileTail(f, totalWritten, 1024)
		return strings.Contains(strings.ToLower(string(tail)), "</svg>")

	case "image/avif", "image/heic", "image/heif":
		return validateISOBMFFTopLevelBoxes(f, totalWritten)

	default:
		// 未知或无可靠尾标格式在无 Content-Length 时保守跳过落盘，避免永久缓存残图。
		return false
	}
}

func readFileTail(f *os.File, totalSize int64, maxBytes int64) []byte {
	n := min(totalSize, maxBytes)
	if n <= 0 {
		return nil
	}
	buf := make([]byte, n)
	readN, err := f.ReadAt(buf, totalSize-n)
	if err != nil && !errors.Is(err, io.EOF) {
		return nil
	}
	return buf[:readN]
}

func trimTrailingPadding(b []byte) []byte {
	end := len(b)
	for end > 0 {
		ch := b[end-1]
		if ch == 0x00 || ch == ' ' || ch == '\t' || ch == '\r' || ch == '\n' {
			end--
			continue
		}
		break
	}
	return b[:end]
}

// validateISOBMFFTopLevelBoxes 遍历顶层 ISOBMFF box 长度链，要求全部 box 闭合且精确等于 totalSize。
// boxSize == 0（延至 EOF）在无 Content-Length 场景下无法判定是否截断，显式判为不完整。
func validateISOBMFFTopLevelBoxes(f *os.File, totalSize int64) bool {
	var offset int64
	var header [16]byte
	boxes := 0
	for offset < totalSize {
		if totalSize-offset < 8 {
			return false
		}
		if _, err := f.ReadAt(header[:8], offset); err != nil {
			return false
		}
		size32 := binary.BigEndian.Uint32(header[0:4])
		var boxSize int64
		switch size32 {
		case 0:
			// 延至 EOF 的 box 在 chunked 流下无法证明未被截断。
			return false
		case 1:
			if totalSize-offset < 16 {
				return false
			}
			if _, err := f.ReadAt(header[8:16], offset+8); err != nil {
				return false
			}
			size64 := binary.BigEndian.Uint64(header[8:16])
			if size64 < 16 || size64 > uint64(totalSize-offset) {
				return false
			}
			boxSize = int64(size64)
		default:
			if size32 < 8 {
				return false
			}
			boxSize = int64(size32)
		}
		if boxSize > totalSize-offset {
			return false
		}
		offset += boxSize
		boxes++
		if boxes > 10000 {
			return false
		}
	}
	return offset == totalSize && boxes > 0
}
