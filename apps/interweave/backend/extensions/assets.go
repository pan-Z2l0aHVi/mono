// cspell:ignore nolint gosec

package extensions

import (
	"container/list"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io/fs"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"
)

const (
	maxStaticAssetCacheBytes     = 16 << 20 // 16 MiB total LRU cap for non-JS static assets
	maxStaticAssetCacheEntries   = 256
	maxStaticAssetSingleEntryCap = 2 << 20 // 2 MiB per-asset cap
)

type cachedStaticAsset struct {
	key       string
	data      []byte
	etag      string
	size      int64
	modTimeNS int64
	isBuiltin bool
	listElem  *list.Element
}

// staticAssetCache 为非 JS 静态资产（SVG/PNG/JPG/WEBP）提供有界 LRU 内存缓存与 ETag。
// ADR-0020 约束：.js/.mjs 严禁进入此缓存；磁盘资产必须先经两端 EvalSymlinks + filepath.Rel
// 校验后再按真实路径与 (size, modTimeNS) 匹配缓存。
type staticAssetCache struct {
	mu         sync.Mutex
	maxBytes   int64
	maxEntries int
	totalBytes int64
	order      *list.List
	entries    map[string]*cachedStaticAsset
}

func newStaticAssetCache(maxBytes int64, maxEntries int) *staticAssetCache {
	return &staticAssetCache{
		maxBytes:   maxBytes,
		maxEntries: maxEntries,
		order:      list.New(),
		entries:    make(map[string]*cachedStaticAsset),
	}
}

func (c *staticAssetCache) getBuiltin(key string) (*cachedStaticAsset, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	item, ok := c.entries[key]
	if !ok || !item.isBuiltin {
		return nil, false
	}
	c.order.MoveToFront(item.listElem)
	return item, true
}

func (c *staticAssetCache) getThirdParty(key string, size int64, modTimeNS int64) (*cachedStaticAsset, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	item, ok := c.entries[key]
	if !ok || item.isBuiltin {
		return nil, false
	}
	if item.size != size || item.modTimeNS != modTimeNS {
		c.removeLocked(item)
		return nil, false
	}
	c.order.MoveToFront(item.listElem)
	return item, true
}

func (c *staticAssetCache) put(item *cachedStaticAsset) {
	if item == nil || int64(len(item.data)) > maxStaticAssetSingleEntryCap || int64(len(item.data)) > c.maxBytes {
		return
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if existing, ok := c.entries[item.key]; ok {
		c.removeLocked(existing)
	}
	item.listElem = c.order.PushFront(item)
	c.entries[item.key] = item
	c.totalBytes += int64(len(item.data))
	for (c.totalBytes > c.maxBytes || len(c.entries) > c.maxEntries) && c.order.Len() > 0 {
		back := c.order.Back()
		if back == nil {
			break
		}
		if victim, ok := back.Value.(*cachedStaticAsset); ok {
			c.removeLocked(victim)
		} else {
			c.order.Remove(back)
		}
	}
}

func (c *staticAssetCache) removeLocked(item *cachedStaticAsset) {
	delete(c.entries, item.key)
	c.totalBytes -= int64(len(item.data))
	if item.listElem != nil {
		c.order.Remove(item.listElem)
		item.listElem = nil
	}
}

func computeAssetETag(data []byte) string {
	sum := sha256.Sum256(data)
	return `"` + hex.EncodeToString(sum[:8]) + `"`
}

func ifNoneMatchMatches(headerVal string, etag string) bool {
	if strings.TrimSpace(headerVal) == "" || etag == "" {
		return false
	}
	for _, raw := range strings.Split(headerVal, ",") {
		candidate := strings.TrimSpace(raw)
		if candidate == "*" {
			return true
		}
		candidate = strings.TrimPrefix(candidate, "W/")
		if candidate == etag {
			return true
		}
	}
	return false
}

func isJavaScriptAssetExt(cleanEntry string) bool {
	switch strings.ToLower(path.Ext(cleanEntry)) {
	case ".js", ".mjs":
		return true
	default:
		return false
	}
}

func isStaticCacheableAssetExt(cleanEntry string) bool {
	switch strings.ToLower(path.Ext(cleanEntry)) {
	case ".svg", ".png", ".jpg", ".jpeg", ".webp":
		return true
	default:
		return false
	}
}

func readDiskAssetWithCache(cache *staticAssetCache, realEntry string, info os.FileInfo, cacheable bool) ([]byte, string, error) {
	if cacheable {
		cacheKey := "third:" + realEntry
		modNS := info.ModTime().UnixNano()
		if hit, ok := cache.getThirdParty(cacheKey, info.Size(), modNS); ok {
			return hit.data, hit.etag, nil
		}
		data, err := os.ReadFile(realEntry) //nolint:gosec // G703: realEntry verified under realRoot via EvalSymlinks + filepath.Rel
		if err != nil {
			return nil, "", err
		}
		etag := computeAssetETag(data)
		cache.put(&cachedStaticAsset{
			key:       cacheKey,
			data:      data,
			etag:      etag,
			size:      info.Size(),
			modTimeNS: modNS,
			isBuiltin: false,
		})
		return data, etag, nil
	}
	data, err := os.ReadFile(realEntry) //nolint:gosec // G703: realEntry verified under realRoot via EvalSymlinks + filepath.Rel
	if err != nil {
		return nil, "", err
	}
	return data, "", nil
}

// NewAssetMiddleware 返回拦截 /extensions-assets/<id>/<entry> 的只读 HTTP 中间件。
// 仅允许 GET/HEAD 与安全的模块/图标资产（.js/.mjs/.svg/.png/.jpg/.jpeg/.webp），严格校验扩展 ID 与路径边界防止目录穿越。
func NewAssetMiddleware(service *Service, builtinAssetsFS fs.FS, userDir string) func(http.Handler) http.Handler {
	cache := newStaticAssetCache(maxStaticAssetCacheBytes, maxStaticAssetCacheEntries)

	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if !strings.HasPrefix(r.URL.Path, AssetRoutePrefix) {
				next.ServeHTTP(w, r)
				return
			}
			// ADR-0020: 所有 /extensions-assets/* 响应（含 304 与 4xx/5xx）均强制带 nosniff。
			w.Header().Set("X-Content-Type-Options", "nosniff")

			if r.Method != http.MethodGet && r.Method != http.MethodHead {
				http.Error(w, http.StatusText(http.StatusMethodNotAllowed), http.StatusMethodNotAllowed)
				return
			}

			rest := strings.TrimPrefix(r.URL.Path, AssetRoutePrefix)
			slash := strings.IndexByte(rest, '/')
			if slash <= 0 || slash == len(rest)-1 {
				http.NotFound(w, r)
				return
			}
			id := rest[:slash]
			rawEntry := rest[slash+1:]

			if !IsValidExtensionID(id) {
				http.Error(w, ErrInvalidExtensionID.Error(), http.StatusBadRequest)
				return
			}
			cleanEntry, err := sanitizeAssetEntry(rawEntry)
			if err != nil {
				http.Error(w, err.Error(), http.StatusForbidden)
				return
			}

			if service == nil {
				http.NotFound(w, r)
				return
			}
			source, installed, enabled, ok := service.lookupAssetSource(id)
			if !ok {
				http.NotFound(w, r)
				return
			}

			isJS := isJavaScriptAssetExt(cleanEntry)
			if isJS && (!installed || !enabled) {
				http.NotFound(w, r)
				return
			}

			cacheable := isStaticCacheableAssetExt(cleanEntry)
			var (
				data []byte
				etag string
			)
			switch source {
			case SourceBuiltin:
				if isJS {
					// .js/.mjs 严禁回退读 builtinAssetsFS，仅服务已安装且已启用的磁盘模块。
					var (
						realEntry string
						info      os.FileInfo
					)
					realEntry, info, err = resolveThirdPartyAsset(userDir, id, cleanEntry)
					if err == nil {
						data, etag, err = readDiskAssetWithCache(cache, realEntry, info, false)
					}
					break
				}
				servedFromDisk := false
				if installed {
					realEntry, info, diskErr := resolveThirdPartyAsset(userDir, id, cleanEntry)
					if diskErr == nil {
						data, etag, err = readDiskAssetWithCache(cache, realEntry, info, cacheable)
						servedFromDisk = true
					} else if errors.Is(diskErr, ErrPathTraversal) {
						err = diskErr
						servedFromDisk = true
					} else if !errors.Is(diskErr, os.ErrNotExist) && !errors.Is(diskErr, fs.ErrNotExist) {
						err = diskErr
						servedFromDisk = true
					}
				}
				if !servedFromDisk {
					if cacheable {
						cacheKey := "builtin:" + id + "/" + cleanEntry
						if hit, ok := cache.getBuiltin(cacheKey); ok {
							data = hit.data
							etag = hit.etag
						} else {
							data, err = readBuiltinAsset(builtinAssetsFS, id, cleanEntry)
							if err == nil {
								etag = computeAssetETag(data)
								cache.put(&cachedStaticAsset{
									key:       cacheKey,
									data:      data,
									etag:      etag,
									isBuiltin: true,
								})
							}
						}
					} else {
						err = fs.ErrNotExist
					}
				}
			case SourceThirdParty:
				// ADR-0020: 必须先完成两端 EvalSymlinks + filepath.Rel + 常规文件校验，才能查缓存或读盘。
				var (
					realEntry string
					info      os.FileInfo
				)
				realEntry, info, err = resolveThirdPartyAsset(userDir, id, cleanEntry)
				if err == nil {
					data, etag, err = readDiskAssetWithCache(cache, realEntry, info, cacheable)
				}
			default:
				http.NotFound(w, r)
				return
			}
			if err != nil {
				switch {
				case errors.Is(err, ErrPathTraversal):
					http.Error(w, err.Error(), http.StatusForbidden)
				case errors.Is(err, os.ErrNotExist), errors.Is(err, fs.ErrNotExist):
					http.NotFound(w, r)
				default:
					http.Error(w, http.StatusText(http.StatusInternalServerError), http.StatusInternalServerError)
				}
				return
			}

			contentType, isSVG := assetContentType(cleanEntry)
			if isSVG {
				// 隔离 SVG 内嵌脚本执行风险，防止第三方扩展 logo 触发宿主同源脚本执行。
				w.Header().Set("Content-Security-Policy", "sandbox")
			}
			if cacheable && etag != "" {
				w.Header().Set("ETag", etag)
				w.Header().Set("Cache-Control", "no-cache")
				if ifNoneMatchMatches(r.Header.Get("If-None-Match"), etag) {
					w.WriteHeader(http.StatusNotModified)
					return
				}
			} else {
				// .js / .mjs 严禁内存缓存并强制 no-store。
				w.Header().Set("Cache-Control", "no-store")
			}

			w.Header().Set("Content-Type", contentType)
			w.WriteHeader(http.StatusOK)
			if r.Method == http.MethodGet {
				_, _ = w.Write(data)
			}
		})
	}
}

func assetContentType(cleanEntry string) (string, bool) {
	switch strings.ToLower(path.Ext(cleanEntry)) {
	case ".js", ".mjs":
		return "text/javascript; charset=utf-8", false
	case ".svg":
		return "image/svg+xml; charset=utf-8", true
	case ".png":
		return "image/png", false
	case ".jpg", ".jpeg":
		return "image/jpeg", false
	case ".webp":
		return "image/webp", false
	default:
		return "application/octet-stream", false
	}
}

func sanitizeAssetEntry(raw string) (string, error) {
	if raw == "" || strings.Contains(raw, "\\") || strings.ContainsRune(raw, 0) {
		return "", ErrPathTraversal
	}
	trimmed := strings.TrimPrefix(raw, "./")
	if strings.HasPrefix(trimmed, "/") || trimmed == "" {
		return "", ErrPathTraversal
	}
	for _, seg := range strings.Split(trimmed, "/") {
		if seg == "" || seg == "." || seg == ".." {
			return "", ErrPathTraversal
		}
	}
	cleaned := path.Clean(trimmed)
	if cleaned == "." || cleaned == ".." || strings.HasPrefix(cleaned, "../") || strings.HasPrefix(cleaned, "/") {
		return "", ErrPathTraversal
	}
	switch strings.ToLower(path.Ext(cleaned)) {
	case ".js", ".mjs", ".svg", ".png", ".jpg", ".jpeg", ".webp":
		return cleaned, nil
	default:
		return "", ErrPathTraversal
	}
}

func readBuiltinAsset(builtinAssetsFS fs.FS, id, cleanEntry string) ([]byte, error) {
	if builtinAssetsFS == nil {
		return nil, fs.ErrNotExist
	}
	target := path.Join(id, cleanEntry)
	return fs.ReadFile(builtinAssetsFS, target)
}

func resolveThirdPartyAsset(userDir, id, cleanEntry string) (string, os.FileInfo, error) {
	if strings.TrimSpace(userDir) == "" {
		return "", nil, fs.ErrNotExist
	}
	extRoot := filepath.Join(userDir, id)
	realRoot, err := filepath.EvalSymlinks(extRoot)
	if err != nil {
		return "", nil, err
	}
	candidate := filepath.Join(realRoot, filepath.FromSlash(cleanEntry))
	realEntry, err := filepath.EvalSymlinks(candidate)
	if err != nil {
		return "", nil, err
	}
	rel, err := filepath.Rel(realRoot, realEntry)
	if err != nil || rel == "." || rel == ".." || strings.HasPrefix(rel, ".."+string(os.PathSeparator)) {
		return "", nil, ErrPathTraversal
	}
	info, err := os.Stat(realEntry) //nolint:gosec // G703: realEntry verified under realRoot via EvalSymlinks + filepath.Rel
	if err != nil {
		return "", nil, err
	}
	if !info.Mode().IsRegular() {
		return "", nil, ErrPathTraversal
	}
	return realEntry, info, nil
}
