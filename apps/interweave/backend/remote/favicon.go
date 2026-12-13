package remote

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"path"
	"sort"
	"strconv"
	"strings"

	"golang.org/x/net/html"
)

const (
	maxFaviconHTMLBytes  = 512 * 1024
	maxFaviconBytes      = 2 * 1024 * 1024
	maxFaviconCandidates = 4
	faviconAcceptHeader  = "image/png,image/webp,image/jpeg,image/gif,image/x-icon,image/vnd.microsoft.icon,*/*;q=0.5"
)

// ErrFaviconNotFound 表示未能从目标网页或同源根目录获取到可解码的光栅 favicon（确定性缺失）。
var ErrFaviconNotFound = errors.New("remote: favicon not found")

// ErrFaviconFetchTransient 表示抓取网页或候选 favicon 时遇到可恢复的瞬态传输/服务端错误（如网络错误、429、5xx）。
var ErrFaviconFetchTransient = errors.New("remote: transient favicon fetch error")

type faviconCandidate struct {
	rawURL   string
	priority int
	size     int
	order    int
}

// FetchWebFavicon 从目标网页发现并抓取最适合做缩略图的光栅 favicon（PNG/JPEG/GIF/WebP/ICO）。
// 优先按 HTML <link> 声明（apple-touch-icon > 大尺寸光栅 icon > .ico）尝试，最后回退同源 /favicon.ico。
func (f *Fetcher) FetchWebFavicon(ctx context.Context, pageURL string) ([]byte, string, error) {
	if f == nil || f.client == nil {
		return nil, "", ErrFaviconNotFound
	}
	parsedPage, err := url.Parse(strings.TrimSpace(pageURL))
	if err != nil || (parsedPage.Scheme != "http" && parsedPage.Scheme != "https") || parsedPage.Host == "" {
		return nil, "", ErrFaviconNotFound
	}

	candidates, pageTransientErr := f.discoverFaviconCandidates(ctx, parsedPage)
	firstTransientErr := pageTransientErr
	for _, cand := range candidates {
		if ctx.Err() != nil {
			return nil, "", ctx.Err()
		}
		data, ok, candErr := f.fetchFaviconBytes(ctx, cand)
		if ok {
			return data, cand, nil
		}
		if candErr != nil && firstTransientErr == nil {
			firstTransientErr = candErr
		}
	}
	if firstTransientErr != nil {
		return nil, "", fmt.Errorf("%w: %w", ErrFaviconFetchTransient, firstTransientErr)
	}
	return nil, "", ErrFaviconNotFound
}

func isTransientFaviconStatus(code int) bool {
	return code == http.StatusRequestTimeout || code == http.StatusTooManyRequests || code >= 500
}

func (f *Fetcher) discoverFaviconCandidates(ctx context.Context, parsedPage *url.URL) ([]string, error) {
	var ranked []faviconCandidate
	var pageTransientErr error
	finalURL := parsedPage

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, parsedPage.String(), nil)
	if err == nil {
		req.Header.Set("User-Agent", DefaultUserAgent)
		req.Header.Set("Accept", acceptHeader)
		req.Header.Set("Accept-Language", acceptLanguage)

		resp, doErr := f.client.Do(req)
		if doErr != nil {
			pageTransientErr = doErr
		} else {
			if resp.Request != nil && resp.Request.URL != nil {
				finalURL = resp.Request.URL
			}
			if isTransientFaviconStatus(resp.StatusCode) {
				pageTransientErr = fmt.Errorf("page HTTP %d", resp.StatusCode)
			} else if resp.StatusCode >= 200 && resp.StatusCode < 300 && isHTMLMediaType(resp.Header.Get("Content-Type")) {
				ranked = parseHTMLFaviconCandidates(io.LimitReader(resp.Body, maxFaviconHTMLBytes), finalURL)
			} else if resp.StatusCode == http.StatusNotFound && isHTMLMediaType(resp.Header.Get("Content-Type")) {
				snippet, _ := io.ReadAll(io.LimitReader(resp.Body, maxSPARedirectHTMLBytes))
				if spaResp, spaURL, ok := f.resolveSPARedirectPage(ctx, finalURL, snippet); ok {
					finalURL = spaURL
					ranked = parseHTMLFaviconCandidates(io.LimitReader(spaResp.Body, maxFaviconHTMLBytes), finalURL)
					_ = spaResp.Body.Close()
				}
			}
			_ = resp.Body.Close()
		}
	}

	sort.SliceStable(ranked, func(i, j int) bool {
		if ranked[i].priority != ranked[j].priority {
			return ranked[i].priority > ranked[j].priority
		}
		if ranked[i].size != ranked[j].size {
			return ranked[i].size > ranked[j].size
		}
		return ranked[i].order < ranked[j].order
	})

	seen := make(map[string]struct{}, maxFaviconCandidates+2)
	out := make([]string, 0, maxFaviconCandidates)
	addCandidate := func(u string) {
		if u == "" || len(out) >= maxFaviconCandidates {
			return
		}
		if _, dup := seen[u]; dup {
			return
		}
		seen[u] = struct{}{}
		out = append(out, u)
	}

	for _, c := range ranked {
		addCandidate(c.rawURL)
	}
	if root := originFaviconURL(finalURL); root != "" {
		addCandidate(root)
	}
	if root := originFaviconURL(parsedPage); root != "" {
		addCandidate(root)
	}
	return out, pageTransientErr
}

func parseHTMLFaviconCandidates(r io.Reader, baseURL *url.URL) []faviconCandidate {
	z := html.NewTokenizer(r)
	var out []faviconCandidate
	order := 0

	for {
		tt := z.Next()
		switch tt {
		case html.ErrorToken:
			return out
		case html.EndTagToken:
			if strings.EqualFold(string(z.Token().Data), "head") {
				return out
			}
		case html.StartTagToken, html.SelfClosingTagToken:
			tok := z.Token()
			if !strings.EqualFold(tok.Data, "link") {
				continue
			}
			var rel, href, linkType, sizes string
			for _, attr := range tok.Attr {
				switch strings.ToLower(attr.Key) {
				case "rel":
					rel = strings.ToLower(strings.TrimSpace(attr.Val))
				case "href":
					href = strings.TrimSpace(attr.Val)
				case "type":
					linkType = strings.ToLower(strings.TrimSpace(attr.Val))
				case "sizes":
					sizes = strings.ToLower(strings.TrimSpace(attr.Val))
				}
			}
			if href == "" || rel == "" {
				continue
			}
			priority := classifyFaviconRel(rel, linkType, href)
			if priority <= 0 {
				continue
			}
			resolved := resolveHTTPURL(baseURL, href)
			if resolved == "" {
				continue
			}
			out = append(out, faviconCandidate{
				rawURL:   resolved,
				priority: priority,
				size:     parseMaxIconSize(sizes),
				order:    order,
			})
			order++
		}
	}
}

func classifyFaviconRel(rel, linkType, href string) int {
	tokens := strings.Fields(rel)
	isAppleTouch := false
	isIcon := false
	for _, tok := range tokens {
		switch tok {
		case "mask-icon":
			return 0
		case "apple-touch-icon", "apple-touch-icon-precomposed":
			isAppleTouch = true
		case "icon":
			isIcon = true
		}
	}
	if !isAppleTouch && !isIcon {
		return 0
	}
	if isSVGFavicon(linkType, href) {
		return 0
	}
	if isAppleTouch {
		return 30
	}
	if isICOFavicon(linkType, href) {
		return 10
	}
	return 20
}

func isSVGFavicon(linkType, href string) bool {
	if strings.Contains(linkType, "svg") {
		return true
	}
	if u, err := url.Parse(href); err == nil {
		if strings.EqualFold(path.Ext(u.Path), ".svg") {
			return true
		}
	}
	return false
}

func isICOFavicon(linkType, href string) bool {
	if strings.Contains(linkType, "x-icon") || strings.Contains(linkType, "vnd.microsoft.icon") {
		return true
	}
	if u, err := url.Parse(href); err == nil {
		if strings.EqualFold(path.Ext(u.Path), ".ico") {
			return true
		}
	}
	return false
}

func parseMaxIconSize(sizes string) int {
	best := 0
	for _, field := range strings.Fields(sizes) {
		parts := strings.Split(field, "x")
		if len(parts) != 2 {
			continue
		}
		w, errW := strconv.Atoi(parts[0])
		h, errH := strconv.Atoi(parts[1])
		if errW != nil || errH != nil || w <= 0 || h <= 0 {
			continue
		}
		if edge := max(w, h); edge > best {
			best = edge
		}
	}
	return best
}

func resolveHTTPURL(baseURL *url.URL, href string) string {
	ref, err := url.Parse(href)
	if err != nil {
		return ""
	}
	if baseURL != nil {
		ref = baseURL.ResolveReference(ref)
	}
	if (ref.Scheme != "http" && ref.Scheme != "https") || ref.Host == "" {
		return ""
	}
	return ref.String()
}

func originFaviconURL(u *url.URL) string {
	if u == nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return ""
	}
	return u.Scheme + "://" + u.Host + "/favicon.ico"
}

func isHTMLMediaType(contentType string) bool {
	mt, _, err := mime.ParseMediaType(strings.TrimSpace(contentType))
	if err != nil {
		lower := strings.ToLower(contentType)
		return strings.Contains(lower, "text/html") || strings.Contains(lower, "application/xhtml+xml")
	}
	mt = strings.ToLower(strings.TrimSpace(mt))
	return mt == "text/html" || mt == "application/xhtml+xml"
}

func (f *Fetcher) fetchFaviconBytes(ctx context.Context, iconURL string) ([]byte, bool, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, iconURL, nil)
	if err != nil {
		return nil, false, nil
	}
	req.Header.Set("User-Agent", DefaultUserAgent)
	req.Header.Set("Accept", faviconAcceptHeader)
	req.Header.Set("Accept-Language", acceptLanguage)

	resp, err := f.client.Do(req)
	if err != nil {
		return nil, false, err
	}
	defer resp.Body.Close()

	if isTransientFaviconStatus(resp.StatusCode) {
		return nil, false, fmt.Errorf("icon HTTP %d", resp.StatusCode)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, false, nil
	}
	if resp.ContentLength > maxFaviconBytes {
		return nil, false, nil
	}
	ct := strings.ToLower(strings.TrimSpace(resp.Header.Get("Content-Type")))
	if strings.Contains(ct, "text/html") || strings.Contains(ct, "image/svg") || strings.Contains(ct, "text/plain") {
		return nil, false, nil
	}

	limited := io.LimitReader(resp.Body, maxFaviconBytes+1)
	data, err := io.ReadAll(limited)
	if err != nil {
		return nil, false, err
	}
	if len(data) == 0 || len(data) > maxFaviconBytes {
		return nil, false, nil
	}
	if looksLikeMarkup(data) {
		return nil, false, nil
	}
	return data, true, nil
}

func looksLikeMarkup(data []byte) bool {
	trimmed := bytes.TrimSpace(data)
	if len(trimmed) == 0 {
		return true
	}
	if trimmed[0] != '<' {
		return false
	}
	prefix := strings.ToLower(string(trimmed[:min(len(trimmed), 32)]))
	return strings.HasPrefix(prefix, "<!doctype") ||
		strings.HasPrefix(prefix, "<html") ||
		strings.HasPrefix(prefix, "<svg") ||
		strings.HasPrefix(prefix, "<?xml")
}
