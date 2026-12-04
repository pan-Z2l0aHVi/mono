package normalize

import (
	"errors"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"golang.org/x/text/unicode/norm"
)

var whitespaceRegex = regexp.MustCompile(`\s+`)

// 将同一语义标签收敛为稳定身份，同时保留用户可见的大小写与符号。
func TagName(input string) (string, error) {
	// 先统一 Unicode 表示，避免视觉相同的标签分裂。
	normalized := norm.NFC.String(input)

	trimmed := strings.TrimSpace(normalized)
	if trimmed == "" {
		return "", errors.New("tag name cannot be empty")
	}

	// 避免内部空白差异制造重复标签。
	collapsed := whitespaceRegex.ReplaceAllString(trimmed, " ")

	return collapsed, nil
}

// 仅消除等价写法，不改变用户提供入口的语义。
func URL(input string) (string, error) {
	trimmed := strings.TrimSpace(input)
	if trimmed == "" {
		return "", errors.New("URL cannot be empty")
	}

	parsed, err := url.Parse(trimmed)
	if err != nil {
		return "", err
	}

	scheme := strings.ToLower(parsed.Scheme)
	if scheme != "http" && scheme != "https" {
		return "", errors.New("URL scheme must be http or https")
	}
	parsed.Scheme = scheme

	host := strings.ToLower(parsed.Hostname())
	if host == "" {
		return "", errors.New("URL must contain a valid host")
	}
	port := parsed.Port()
	if port != "" && !((scheme == "http" && port == "80") || (scheme == "https" && port == "443")) {
		parsed.Host = net.JoinHostPort(host, port)
	} else if strings.Contains(host, ":") {
		parsed.Host = "[" + host + "]"
	} else {
		parsed.Host = host
	}

	if parsed.Path == "" {
		parsed.Path = "/"
	} else if len(parsed.Path) > 1 && strings.HasSuffix(parsed.Path, "/") {
		parsed.Path = strings.TrimRight(parsed.Path, "/")
		if parsed.Path == "" {
			parsed.Path = "/"
		}
	}

	if parsed.RawQuery != "" {
		q := parsed.Query()
		removed := false
		for k := range q {
			if strings.HasPrefix(strings.ToLower(k), "utm_") {
				delete(q, k)
				removed = true
			}
		}
		if removed {
			parsed.RawQuery = q.Encode()
		}
	}

	out := parsed.String()
	if _, err := url.Parse(out); err != nil {
		return "", err
	}
	return out, nil
}

// 以稳定的绝对路径引用本地内容。
func FilePath(input string) (string, error) {
	trimmed := strings.TrimSpace(input)
	if trimmed == "" {
		return "", errors.New("file path cannot be empty")
	}
	if !filepath.IsAbs(trimmed) {
		return "", errors.New("file path must be absolute")
	}

	clean := filepath.Clean(trimmed)
	if resolved, err := filepath.EvalSymlinks(clean); err == nil {
		return filepath.Clean(resolved), nil
	}
	return resolveExistingAncestorSymlinks(clean), nil
}

func resolveExistingAncestorSymlinks(clean string) string {
	cur := clean
	var tail []string
	for {
		parent := filepath.Dir(cur)
		base := filepath.Base(cur)
		if parent == cur {
			break
		}
		tail = append(tail, base)
		if resolved, err := filepath.EvalSymlinks(parent); err == nil {
			parts := make([]string, 0, len(tail)+1)
			parts = append(parts, resolved)
			for i := len(tail) - 1; i >= 0; i-- {
				parts = append(parts, tail[i])
			}
			return filepath.Clean(filepath.Join(parts...))
		} else if !errors.Is(err, os.ErrNotExist) {
			break
		}
		cur = parent
	}
	return clean
}
