// cspell:ignore nolint gosec

package extensions

import (
	"errors"
	"io/fs"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
)

// NewAssetMiddleware 返回拦截 /extensions-assets/<id>/<entry> 的只读 HTTP 中间件。
// 仅允许 GET/HEAD 与 .js/.mjs 模块资产，严格校验扩展 ID 与路径边界防止目录穿越。
func NewAssetMiddleware(service *Service, builtinAssetsFS fs.FS, userDir string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if !strings.HasPrefix(r.URL.Path, AssetRoutePrefix) {
				next.ServeHTTP(w, r)
				return
			}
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
			source, ok := service.lookupSource(id)
			if !ok {
				http.NotFound(w, r)
				return
			}

			var data []byte
			switch source {
			case SourceBuiltin:
				data, err = readBuiltinAsset(builtinAssetsFS, id, cleanEntry)
			case SourceThirdParty:
				data, err = readThirdPartyAsset(userDir, id, cleanEntry)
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

			w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
			w.Header().Set("X-Content-Type-Options", "nosniff")
			w.Header().Set("Cache-Control", "no-store")
			w.WriteHeader(http.StatusOK)
			if r.Method == http.MethodGet {
				_, _ = w.Write(data)
			}
		})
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
	ext := strings.ToLower(path.Ext(cleaned))
	if ext != ".js" && ext != ".mjs" {
		return "", ErrPathTraversal
	}
	return cleaned, nil
}

func readBuiltinAsset(builtinAssetsFS fs.FS, id, cleanEntry string) ([]byte, error) {
	if builtinAssetsFS == nil {
		return nil, fs.ErrNotExist
	}
	target := path.Join(id, cleanEntry)
	return fs.ReadFile(builtinAssetsFS, target)
}

func readThirdPartyAsset(userDir, id, cleanEntry string) ([]byte, error) {
	if strings.TrimSpace(userDir) == "" {
		return nil, fs.ErrNotExist
	}
	extRoot := filepath.Join(userDir, id)
	realRoot, err := filepath.EvalSymlinks(extRoot)
	if err != nil {
		return nil, err
	}
	candidate := filepath.Join(realRoot, filepath.FromSlash(cleanEntry))
	realEntry, err := filepath.EvalSymlinks(candidate)
	if err != nil {
		return nil, err
	}
	rel, err := filepath.Rel(realRoot, realEntry)
	if err != nil || rel == "." || rel == ".." || strings.HasPrefix(rel, ".."+string(os.PathSeparator)) {
		return nil, ErrPathTraversal
	}
	info, err := os.Stat(realEntry) //nolint:gosec // G703: realEntry verified under realRoot via EvalSymlinks + filepath.Rel
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, ErrPathTraversal
	}
	return os.ReadFile(realEntry) //nolint:gosec // G703: realEntry verified under realRoot via EvalSymlinks + filepath.Rel
}
