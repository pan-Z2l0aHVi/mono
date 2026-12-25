package remote

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"path"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"golang.org/x/net/html"
)

const (
	maxFaviconHTMLBytes     = 512 * 1024
	maxFaviconBytes         = 2 * 1024 * 1024
	maxFaviconCandidates    = 4
	faviconFallbackTimeout  = 3 * time.Second
	faviconDNSLookupTimeout = 1 * time.Second
	faviconAcceptHeader     = "image/png,image/webp,image/jpeg,image/gif,image/x-icon,image/vnd.microsoft.icon,*/*;q=0.5"
)

var defaultFaviconFallbackBuilders = []func(host string) string{
	func(host string) string {
		return "https://www.google.com/s2/favicons?domain=" + url.QueryEscape(host) + "&sz=128"
	},
	func(host string) string {
		return "https://icons.duckduckgo.com/ip3/" + url.PathEscape(host) + ".ico"
	},
}

// thirdPartyDefaultFaviconSHA256 记录第三方 favicon 服务在域名无图标时返回的默认地球占位图摘要。
// 虽然多数情况下上游会配合 HTTP 404 或空响应体，但经代理或边缘缓存时偶有 HTTP 200 返回默认图，
// 在此做二次兜底过滤，避免覆盖应用自身的 fallback 图标（同时不误杀 16x16 的真实站点图标）。
var thirdPartyDefaultFaviconSHA256 = map[string]struct{}{
	"59bfe9bc385ad69f50793ce4a53397316d7a875a7148a63c16df9b674c6cda64": {}, // Google S2 default globe PNG
	"e5db88ea2322863ca17817b99d60006c625a31cff0dad49cf05d3c6d16a75c17": {}, // DuckDuckGo ip3 default globe PNG
}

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
// 抓取顺序：
//  1. 按目标网页 HTML <link> 声明（apple-touch-icon > 大尺寸光栅 icon > .ico）尝试；
//  2. 回退同源 /favicon.ico；
//  3. 前两步均未命中时，仅对公网域名（排除 localhost、IP 字面量、.local/.internal/.home.arpa/.lan/.corp 等私有后缀/标签，
//     以及本机 DNS 解析落入私网/环回/保留段的域名）将主机名发往第三方公开 favicon 缓存服务（默认 Google S2、DuckDuckGo）
//     兜底并过滤已知默认地球占位图；此时返回的 iconURL 为第三方服务地址。若所有尝试均失败且此前遇到过 5xx/429/网络瞬态错误，
//     返回 ErrFaviconFetchTransient。
func (f *Fetcher) FetchWebFavicon(ctx context.Context, pageURL string) ([]byte, string, error) {
	if f == nil || f.client == nil {
		return nil, "", ErrFaviconNotFound
	}
	parsedPage, err := url.Parse(strings.TrimSpace(pageURL))
	if err != nil || (parsedPage.Scheme != "http" && parsedPage.Scheme != "https") || parsedPage.Host == "" {
		return nil, "", ErrFaviconNotFound
	}

	candidates, finalURL, pageTransientErr := f.discoverFaviconCandidates(ctx, parsedPage)
	firstTransientErr := pageTransientErr
	if data, iconURL, candErr, ok := f.probeFaviconCandidatesParallel(ctx, candidates); ok {
		return data, iconURL, nil
	} else if ctx.Err() != nil {
		return nil, "", ctx.Err()
	} else if candErr != nil && firstTransientErr == nil {
		firstTransientErr = candErr
	}

	// 直连网页与同源 /favicon.ico 均未命中时（例如 Cloudflare 403 challenge 拦截了 npmjs.com），
	// 仅对公网域名回退公开 favicon 缓存服务，绝不把 localhost、内网域名或 IP 发往第三方。
	if fallbackHost := f.pickPublicFaviconHost(ctx, finalURL, parsedPage); fallbackHost != "" {
		for _, fallbackURL := range f.faviconFallbackURLs(fallbackHost) {
			if ctx.Err() != nil {
				return nil, "", ctx.Err()
			}
			subCtx, cancel := context.WithTimeout(ctx, faviconFallbackTimeout)
			data, ok, _ := f.fetchFaviconBytes(subCtx, fallbackURL)
			cancel()
			if ok && !f.isThirdPartyDefaultFavicon(data) {
				return data, fallbackURL, nil
			}
		}
	}

	if firstTransientErr != nil {
		return nil, "", fmt.Errorf("%w: %w", ErrFaviconFetchTransient, firstTransientErr)
	}
	return nil, "", ErrFaviconNotFound
}

type faviconProbeResult struct {
	idx  int
	data []byte
	ok   bool
	err  error
}

// probeFaviconCandidatesParallel 并发探测最多 maxFaviconCandidates 个候选图标，
// 同时严格保持优先级序（apple-touch-icon > 大尺寸光栅 icon > .ico > /favicon.ico）：
// 当高优先级前缀全部失败且当前最高优先级候选成功时立即 cancel 其余低优先级请求并返回。
func (f *Fetcher) probeFaviconCandidatesParallel(ctx context.Context, candidates []string) ([]byte, string, error, bool) {
	n := len(candidates)
	if n == 0 {
		return nil, "", nil, false
	}
	if ctx.Err() != nil {
		return nil, "", ctx.Err(), false
	}
	if n == 1 {
		data, ok, err := f.fetchFaviconBytes(ctx, candidates[0])
		return data, candidates[0], err, ok
	}

	probeCtx, cancel := context.WithCancel(ctx)
	defer cancel()

	ch := make(chan faviconProbeResult, n)
	var wg sync.WaitGroup
	for i, cand := range candidates {
		wg.Add(1)
		go func(idx int, target string) {
			defer wg.Done()
			data, ok, err := f.fetchFaviconBytes(probeCtx, target)
			ch <- faviconProbeResult{idx: idx, data: data, ok: ok, err: err}
		}(i, cand)
	}

	results := make([]faviconProbeResult, n)
	done := make([]bool, n)
	nextPriority := 0
	completed := 0

	for completed < n {
		r := <-ch
		results[r.idx] = r
		done[r.idx] = true
		completed++

		for nextPriority < n && done[nextPriority] {
			if results[nextPriority].ok {
				cancel()
				wg.Wait()
				return results[nextPriority].data, candidates[nextPriority], nil, true
			}
			nextPriority++
		}
	}

	wg.Wait()
	var firstErr error
	for i := 0; i < n; i++ {
		if results[i].err != nil {
			firstErr = results[i].err
			break
		}
	}
	return nil, "", firstErr, false
}

func isTransientFaviconStatus(code int) bool {
	return code == http.StatusRequestTimeout || code == http.StatusTooManyRequests || code >= 500
}

func (f *Fetcher) discoverFaviconCandidates(ctx context.Context, parsedPage *url.URL) ([]string, *url.URL, error) {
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
			} else if spaResp, spaURL, ok := f.resolveSPARedirectFromResponse(ctx, resp, finalURL); ok {
				finalURL = spaURL
				ranked = parseHTMLFaviconCandidates(io.LimitReader(spaResp.Body, maxFaviconHTMLBytes), finalURL)
				_ = spaResp.Body.Close()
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
	return out, finalURL, pageTransientErr
}

func (f *Fetcher) faviconFallbackURLs(host string) []string {
	builders := f.faviconFallbackBuilders
	if builders == nil {
		builders = defaultFaviconFallbackBuilders
	}
	out := make([]string, 0, len(builders))
	for _, build := range builders {
		if build == nil {
			continue
		}
		if u := strings.TrimSpace(build(host)); u != "" {
			out = append(out, u)
		}
	}
	return out
}

func (f *Fetcher) pickPublicFaviconHost(ctx context.Context, urls ...*url.URL) string {
	for _, u := range urls {
		if u == nil {
			continue
		}
		h := strings.ToLower(strings.TrimSuffix(strings.TrimSpace(u.Hostname()), "."))
		if !isPublicFaviconHost(h) {
			continue
		}
		if f.resolvesToNonPublicIP(ctx, h) {
			continue
		}
		return h
	}
	return ""
}

func (f *Fetcher) resolvesToNonPublicIP(ctx context.Context, host string) bool {
	lookup := f.faviconLookupIP
	if lookup == nil {
		lookup = net.DefaultResolver.LookupIPAddr
	}
	dnsCtx, cancel := context.WithTimeout(ctx, faviconDNSLookupTimeout)
	defer cancel()
	addrs, err := lookup(dnsCtx, host)
	if err != nil || len(addrs) == 0 {
		// 系统代理环境下本机 DNS 可能无法解析外网域名；解析失败时不误杀，回退到字面量校验。
		return false
	}
	for _, addr := range addrs {
		if ValidatePublicIP(addr.IP) != nil {
			return true
		}
	}
	return false
}

func isPublicFaviconHost(host string) bool {
	if host == "" || !strings.Contains(host, ".") {
		return false
	}
	if _, err := netip.ParseAddr(host); err == nil {
		return false
	}
	for _, suffix := range []string{
		".localhost", ".local", ".internal", ".invalid", ".test", ".example",
		".home.arpa", ".lan", ".home", ".corp", ".intranet",
	} {
		if strings.HasSuffix(host, suffix) {
			return false
		}
	}
	for _, label := range []string{
		".corp.", ".internal.", ".lan.", ".local.", ".home.", ".intranet.",
	} {
		if strings.Contains(host, label) {
			return false
		}
	}
	return true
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

func (f *Fetcher) isThirdPartyDefaultFavicon(data []byte) bool {
	hashes := f.faviconPlaceholderHashes
	if hashes == nil {
		hashes = thirdPartyDefaultFaviconSHA256
	}
	sum := sha256.Sum256(data)
	_, ok := hashes[hex.EncodeToString(sum[:])]
	return ok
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
