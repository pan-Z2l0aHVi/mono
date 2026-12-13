package remote

import (
	"bytes"
	"context"
	"io"
	"net/http"
	"net/url"
	"path"
	"regexp"
	"strings"

	"golang.org/x/net/html"
)

const (
	maxSPARedirectHTMLBytes     = 32 * 1024
	maxSPARedirectAncestorDepth = 5
)

var (
	staticJSRedirectRe = regexp.MustCompile(`(?i)(?:window\.)?location(?:\.href\s*=|\.(?:replace|assign)\s*\()\s*['"]([^'"]+)['"]`)
	jsRedirectAssignRe = regexp.MustCompile(`(?i)(?:window\.)?location(?:\.href)?\s*=[^=]`)
	nonHTMLAssetExts   = map[string]struct{}{
		".png": {}, ".jpg": {}, ".jpeg": {}, ".webp": {}, ".gif": {}, ".bmp": {}, ".avif": {}, ".svg": {}, ".ico": {},
		".mp4": {}, ".webm": {}, ".mov": {}, ".mkv": {}, ".m4v": {}, ".avi": {},
		".mp3": {}, ".wav": {}, ".flac": {}, ".ogg": {}, ".m4a": {}, ".aac": {}, ".opus": {},
		".pdf": {}, ".doc": {}, ".docx": {}, ".xls": {}, ".xlsx": {}, ".ppt": {}, ".pptx": {}, ".epub": {},
		".zip": {}, ".gz": {}, ".tar": {}, ".7z": {}, ".rar": {},
		".json": {}, ".xml": {}, ".js": {}, ".mjs": {}, ".cjs": {}, ".css": {}, ".wasm": {}, ".map": {},
		".woff": {}, ".woff2": {}, ".ttf": {}, ".otf": {}, ".eot": {},
		".txt": {}, ".csv": {}, ".md": {},
	}
)

func hasNonHTMLFileExtension(u *url.URL) bool {
	if u == nil {
		return false
	}
	ext := strings.ToLower(path.Ext(u.Path))
	if ext == "" {
		return false
	}
	_, blocked := nonHTMLAssetExts[ext]
	return blocked
}

func parseMetaRefreshTarget(content string) string {
	idx := strings.Index(strings.ToLower(content), "url=")
	if idx < 0 {
		return ""
	}
	target := strings.TrimSpace(content[idx+4:])
	target = strings.Trim(target, `"'`)
	return strings.TrimSpace(target)
}

func scriptContainsClientRedirect(script string) (staticTarget string, isJSRedirect bool) {
	lower := strings.ToLower(script)
	if !strings.Contains(lower, "location") {
		return "", false
	}
	if m := staticJSRedirectRe.FindStringSubmatch(script); len(m) == 2 {
		candidate := strings.TrimSpace(m[1])
		// 仅接受完整的静态路径/URL，排除 `'/' + var` 等动态拼接片段。
		afterIdx := strings.Index(script, m[0])
		if afterIdx >= 0 {
			rest := strings.TrimSpace(script[afterIdx+len(m[0]):])
			if !strings.HasPrefix(rest, "+") {
				return candidate, true
			}
		}
	}
	if strings.Contains(lower, "location.replace(") ||
		strings.Contains(lower, "location.assign(") ||
		jsRedirectAssignRe.MatchString(script) {
		return "", true
	}
	return "", false
}

// detectClientRedirect404 检测 404 HTML 是否为静态托管 SPA 的客户端跳转桩页
// （如 GitHub Pages 404.html 的 location.replace 或 <meta http-equiv="refresh">）。
func detectClientRedirect404(body []byte) (staticTarget string, isJSRedirect bool) {
	if len(body) == 0 {
		return "", false
	}
	z := html.NewTokenizer(bytes.NewReader(body))
	inScript := false
	var scriptBuf strings.Builder

	for {
		tt := z.Next()
		switch tt {
		case html.ErrorToken:
			return "", isJSRedirect
		case html.StartTagToken, html.SelfClosingTagToken:
			tok := z.Token()
			tag := strings.ToLower(tok.Data)
			if tag == "meta" {
				var httpEquiv, content string
				for _, attr := range tok.Attr {
					switch strings.ToLower(attr.Key) {
					case "http-equiv":
						httpEquiv = strings.ToLower(strings.TrimSpace(attr.Val))
					case "content":
						content = attr.Val
					}
				}
				if httpEquiv == "refresh" {
					if target := parseMetaRefreshTarget(content); target != "" {
						return target, false
					}
				}
			} else if tag == "script" && tt == html.StartTagToken {
				inScript = true
				scriptBuf.Reset()
			}
		case html.TextToken:
			if inScript {
				scriptBuf.Write(z.Text())
			}
		case html.EndTagToken:
			if strings.EqualFold(string(z.Token().Data), "script") && inScript {
				inScript = false
				if target, jsRedirect := scriptContainsClientRedirect(scriptBuf.String()); target != "" {
					return target, true
				} else if jsRedirect {
					isJSRedirect = true
				}
			}
		}
	}
}

func ancestorDirectoryURLs(parsed *url.URL, maxDepth int) []*url.URL {
	if parsed == nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
		return nil
	}
	trimmed := strings.TrimSuffix(parsed.Path, "/")
	if trimmed == "" || trimmed == "/" {
		return nil
	}

	var out []*url.URL
	cur := trimmed
	for len(out) < maxDepth {
		idx := strings.LastIndex(cur, "/")
		if idx < 0 {
			break
		}
		parentPath := cur[:idx+1]
		if parentPath == "" {
			parentPath = "/"
		}
		u := &url.URL{
			Scheme: parsed.Scheme,
			Host:   parsed.Host,
			Path:   parentPath,
		}
		out = append(out, u)
		if parentPath == "/" {
			break
		}
		cur = strings.TrimSuffix(parentPath, "/")
	}
	return out
}

func (f *Fetcher) doHTMLGet(ctx context.Context, target string) (*http.Response, *url.URL, bool) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return nil, nil, false
	}
	req.Header.Set("User-Agent", DefaultUserAgent)
	req.Header.Set("Accept", acceptHeader)
	req.Header.Set("Accept-Language", acceptLanguage)

	resp, err := f.client.Do(req)
	if err != nil {
		return nil, nil, false
	}
	finalURL := req.URL
	if resp.Request != nil && resp.Request.URL != nil {
		finalURL = resp.Request.URL
	}
	return resp, finalURL, true
}

func (f *Fetcher) fetchHTMLPage(ctx context.Context, target string) (*http.Response, *url.URL, bool) {
	resp, finalURL, ok := f.doHTMLGet(ctx, target)
	if !ok {
		return nil, nil, false
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 || !isHTMLMediaType(resp.Header.Get("Content-Type")) {
		_ = resp.Body.Close()
		return nil, nil, false
	}
	return resp, finalURL, true
}

// resolveSPARedirectFromResponse 从 HTTP 404 的 HTML 响应中读取前段片段，
// 若其为客户端跳转桩页则尝试解析到最终 2xx HTML 入口页。
// 调用方负责关闭返回的 *http.Response.Body；入参 resp.Body 仍由调用方负责关闭。
func (f *Fetcher) resolveSPARedirectFromResponse(ctx context.Context, resp *http.Response, fallbackURL *url.URL) (*http.Response, *url.URL, bool) {
	if resp == nil || resp.StatusCode != http.StatusNotFound || !isHTMLMediaType(resp.Header.Get("Content-Type")) {
		return nil, nil, false
	}
	pageURL := fallbackURL
	if resp.Request != nil && resp.Request.URL != nil {
		pageURL = resp.Request.URL
	}
	snippet, _ := io.ReadAll(io.LimitReader(resp.Body, maxSPARedirectHTMLBytes))
	return f.resolveSPARedirectPage(ctx, pageURL, snippet)
}

// resolveSPARedirectPage 在目标网页返回 404 HTML 且包含客户端跳转脚本 / meta refresh 时，
// 尝试解析静态跳转目标或逐级回溯祖先目录寻找 SPA 入口页（2xx text/html）。
// 调用方负责关闭返回的 *http.Response.Body。
func (f *Fetcher) resolveSPARedirectPage(ctx context.Context, parsedPage *url.URL, body404 []byte) (*http.Response, *url.URL, bool) {
	if f == nil || f.client == nil || parsedPage == nil || hasNonHTMLFileExtension(parsedPage) {
		return nil, nil, false
	}
	staticTarget, isJSRedirect := detectClientRedirect404(body404)
	if staticTarget != "" {
		if resolved := resolveHTTPURL(parsedPage, staticTarget); resolved != "" && resolved != parsedPage.String() {
			if resp, finalURL, ok := f.fetchHTMLPage(ctx, resolved); ok {
				return resp, finalURL, true
			}
		}
	}
	if !isJSRedirect {
		return nil, nil, false
	}
	for _, ancestor := range ancestorDirectoryURLs(parsedPage, maxSPARedirectAncestorDepth) {
		if ctx.Err() != nil {
			return nil, nil, false
		}
		if resp, finalURL, ok := f.fetchHTMLPage(ctx, ancestor.String()); ok {
			return resp, finalURL, true
		}
	}
	return nil, nil, false
}

// ProbeSPARedirectHTML 在待预览 URL 探测遇到 HTTP 404 时检测其是否为静态托管 SPA 跳转页。
// 若成功解析到 2xx HTML 入口页，返回其 Content-Type 与 true，并立刻关闭响应体。
func (f *Fetcher) ProbeSPARedirectHTML(ctx context.Context, targetURL string) (string, bool) {
	if f == nil || f.client == nil {
		return "", false
	}
	parsedPage, err := url.Parse(strings.TrimSpace(targetURL))
	if err != nil || (parsedPage.Scheme != "http" && parsedPage.Scheme != "https") || parsedPage.Host == "" {
		return "", false
	}
	if hasNonHTMLFileExtension(parsedPage) {
		return "", false
	}

	resp, finalURL, ok := f.doHTMLGet(ctx, parsedPage.String())
	if !ok {
		return "", false
	}
	defer resp.Body.Close()

	spaResp, _, ok := f.resolveSPARedirectFromResponse(ctx, resp, finalURL)
	if !ok {
		return "", false
	}
	ct := spaResp.Header.Get("Content-Type")
	_ = spaResp.Body.Close()
	return ct, true
}
