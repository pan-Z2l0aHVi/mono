// cspell:ignore moov
package remote

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"net/url"
	"path"
	"strconv"
	"strings"
	"time"

	"golang.org/x/net/html"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/formatprobe"
)

// 常规浏览器请求头：使用 Safari UA（不携带 Chrome Sec-CH-UA 也不会触发 Cloudflare 403 challenge），
// 同时避免站点因自定义 UA 后缀或缺失 Accept 头直接 403 拒绝探测。
const (
	DefaultUserAgent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15"
	acceptHeader     = "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8"
	acceptLanguage   = "zh-CN,zh;q=0.9,en;q=0.8"
)

// 只保存 URL 的基础展示上下文，不保存远程正文。
type URLMetadata struct {
	Title       string `json:"title"`
	SiteName    string `json:"site_name"`
	Description string `json:"description"`
	FaviconURL  string `json:"favicon_url"`
	// 响应的 Content-Type（去参数后的 media type，如 "image/png"）。展示层用它把直链图片
	// 归类为 image；非 HTML 内容也有值，这是直链资源唯一的类型证据。
	ContentType string `json:"content_type,omitempty"`
	// EmbedBlocked 为 true 表示目标站点通过 X-Frame-Options 或 CSP frame-ancestors
	// 明确禁止跨源 iframe 嵌入；前端预览据此直接展示回退空态与「在浏览器中打开」入口。
	EmbedBlocked bool `json:"embed_blocked,omitempty"`
	// 直链图像、视频或音频探测到的展示宽高与时长（ms）。
	MediaWidth  int   `json:"media_width,omitempty"`
	MediaHeight int   `json:"media_height,omitempty"`
	DurationMs  int64 `json:"duration_ms,omitempty"`
	// Artwork 是本次抓取到的远程音频内嵌封面原始字节；只在本次调用内有效，
	// 不进入 metadata_json，也不跨请求保留。
	Artwork []byte `json:"-"`
}

// Reachability 区分「服务端明确拒绝」与「本次无法判定」：
// 断网、DNS 失败或超时都不是链接失效的证据，三者塌缩成同一个 false 会误伤整个 URL 资源库。
type Reachability int

const (
	// 本次请求无法判定（网络不可达、超时、DNS 或解析失败）。
	ReachabilityUnknown Reachability = iota
	// 服务端以 2xx/3xx 明确接受。
	ReachabilityAvailable
	// 服务端以 4xx/5xx 明确拒绝。
	ReachabilityUnavailable
)

// 将远程读取限制为用户触发的一次短时操作。构造在 fetch.go：默认 10 秒总时限，
// 可经 WithProxy 注入系统代理解析。
const (
	defaultTransientRetryCount = 1
	defaultTransientRetryDelay = 200 * time.Millisecond
	deadlinkCanaryPath         = "/__interweave_deadlink_probe_9f4b2c7e"
)

type Fetcher struct {
	client          *http.Client
	proxy           ProxyFunc
	proxyEnabled    func() bool
	customTransport bool
	// faviconFallbackBuilders 仅用于测试注入第三方 favicon 兜底服务；为 nil 时使用默认公开兜底列表。
	faviconFallbackBuilders []func(host string) string
	// faviconLookupIP 仅用于测试注入 DNS 解析；为 nil 时使用 net.DefaultResolver.LookupIPAddr。
	faviconLookupIP func(ctx context.Context, host string) ([]net.IPAddr, error)
	// faviconPlaceholderHashes 仅用于测试注入第三方默认占位图摘要集合；为 nil 时使用默认摘要表。
	faviconPlaceholderHashes map[string]struct{}
}

// 以一次请求判断入口可达性；展示信息缺失不应否定可达性。
// 错误与 Reachability 分开表达：调用方需要区分「明确不可用」与「本次无法判定」。
func (f *Fetcher) FetchURL(ctx context.Context, targetURL string) (*URLMetadata, Reachability, error) {
	req, err := f.newProbeRequest(ctx, targetURL)
	if err != nil {
		return nil, ReachabilityUnknown, err
	}

	resp, err := f.doWithTransientRetry(ctx, req)
	if err != nil {
		// 所有传输层与 DNS 解析失败（含离线或 cgo resolver 返回的 IsNotFound）统一返回
		// ReachabilityUnknown，交由上层 inconclusive 保护路径处理，避免网络故障误标失效。
		return nil, ReachabilityUnknown, err
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 400 {
		// 401/403/405/418/429 多为登录门控、反爬或方法限制，说明目标站点本身可达，
		// 不应将正常链接直接标为「失效」；404/410/5xx 等仍判为明确不可用。
		switch resp.StatusCode {
		case http.StatusUnauthorized, http.StatusForbidden, http.StatusMethodNotAllowed, http.StatusTeapot, http.StatusTooManyRequests:
			// 401/403/405/418/429 的响应体通常是错误页或 WAF challenge（text/html），
			// 不能写入 ContentType，否则会污染 .mp4/.jpg/.mp3 等直链的类型判定。
			meta := &URLMetadata{
				EmbedBlocked: isEmbedBlocked(resp.Header),
			}
			return meta, ReachabilityAvailable, nil
		case http.StatusNotFound:
			if spaResp, spaURL, ok := f.resolveSPARedirectFromResponse(ctx, resp, req.URL); ok {
				defer spaResp.Body.Close()
				meta := &URLMetadata{
					EmbedBlocked: isEmbedBlocked(spaResp.Header),
					ContentType:  mediaTypeOf(spaResp.Header.Get("Content-Type")),
				}
				parseHTMLMetadata(io.LimitReader(spaResp.Body, 1024*1024), spaURL.String(), meta)
				return meta, ReachabilityAvailable, nil
			}
			return nil, ReachabilityUnavailable, nil
		default:
			return nil, ReachabilityUnavailable, nil
		}
	}

	finalURLObj := req.URL
	if resp.Request != nil && resp.Request.URL != nil {
		finalURLObj = resp.Request.URL
	}
	// 保留「所有路径都 301/3xx 回首页算死链」判定：仅当原始 URL 带具体子路径且重定向落回首页时，
	// 用一个不存在的随机路径做探针；若探针同样 3xx 回同一首页，说明站点把所有失效页静默导向首页。
	// 根路径域名轮换（如 https://origin.example.com/ -> 301 -> https://landing.example.net/）不触发此判定。
	if f.isAllPathsRedirectToHomepage(ctx, req.URL, finalURLObj) {
		return nil, ReachabilityUnavailable, nil
	}

	finalURL := finalURLObj.String()
	meta := &URLMetadata{
		EmbedBlocked: isEmbedBlocked(resp.Header),
	}
	contentType := resp.Header.Get("Content-Type")
	meta.ContentType = mediaTypeOf(contentType)

	// 非 HTML 内容仍可作为可用入口保留；若为直链图像或视频，读取前段字节并按需用 Range 探测宽高与时长。
	if !strings.Contains(strings.ToLower(contentType), "text/html") {
		f.probeRemoteMedia(ctx, resp.Body, finalURL, resp.ContentLength, meta)
		return meta, ReachabilityAvailable, nil
	}

	// 限制元数据读取成本，避免将纳入流程变为内容抓取。
	bodyReader := io.LimitReader(resp.Body, 1024*1024)
	parseHTMLMetadata(bodyReader, finalURL, meta)

	return meta, ReachabilityAvailable, nil
}

func (f *Fetcher) newProbeRequest(ctx context.Context, targetURL string) (*http.Request, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, targetURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", DefaultUserAgent)
	req.Header.Set("Accept", acceptHeader)
	req.Header.Set("Accept-Language", acceptLanguage)
	return req, nil
}

func (f *Fetcher) doWithTransientRetry(ctx context.Context, req *http.Request) (*http.Response, error) {
	var lastErr error
	for attempt := 0; attempt <= defaultTransientRetryCount; attempt++ {
		attemptReq := req.Clone(ctx)
		resp, err := f.client.Do(attemptReq)
		if err == nil {
			return resp, nil
		}
		lastErr = err
		if attempt == defaultTransientRetryCount || !isRetryableProbeError(ctx, err) {
			return nil, err
		}
		timer := time.NewTimer(defaultTransientRetryDelay)
		select {
		case <-ctx.Done():
			timer.Stop()
			return nil, lastErr
		case <-timer.C:
		}
	}
	return nil, lastErr
}

func isRetryableProbeError(ctx context.Context, err error) bool {
	if err == nil || ctx.Err() != nil {
		return false
	}
	if errors.Is(err, ErrSSRFBlocked) || errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
		return false
	}
	if !isProxyConnectError(err) && isDefinitiveDNSNotFound(err) {
		return false
	}
	// 重定向超限或非法跳转协议不是瞬时网络抖动，不重试。
	if errors.Is(err, errTooManyRedirects) || errors.Is(err, errDisallowedRedirectScheme) {
		return false
	}
	return true
}

func isDefinitiveDNSNotFound(err error) bool {
	var dnsErr *net.DNSError
	return errors.As(err, &dnsErr) && dnsErr.IsNotFound && !dnsErr.IsTemporary
}

func isProxyConnectError(err error) bool {
	var opErr *net.OpError
	return errors.As(err, &opErr) && opErr.Op == "proxyconnect"
}

func isNonRootPath(u *url.URL) bool {
	if u == nil {
		return false
	}
	p := strings.TrimSpace(u.Path)
	return p != "" && p != "/"
}

func isHomepageLikeURL(u *url.URL) bool {
	if u == nil || u.RawQuery != "" {
		return false
	}
	p := strings.Trim(strings.TrimSpace(u.Path), "/")
	if p == "" {
		return true
	}
	// 兼容将全站死链 301 到多语言首页根路径（如 /en、/cn、/zh-cn、/ja）的站点。
	switch strings.ToLower(p) {
	case "en", "zh", "cn", "zh-cn", "zh-tw", "ja", "jp", "ko", "kr":
		return true
	default:
		return false
	}
}

func sameHomepageURL(a, b *url.URL) bool {
	if a == nil || b == nil {
		return false
	}
	return strings.EqualFold(a.Scheme, b.Scheme) &&
		strings.EqualFold(a.Host, b.Host) &&
		strings.Trim(strings.TrimSpace(a.Path), "/") == strings.Trim(strings.TrimSpace(b.Path), "/") &&
		a.RawQuery == b.RawQuery
}

func (f *Fetcher) isAllPathsRedirectToHomepage(ctx context.Context, origURL, finalURL *url.URL) bool {
	if !isNonRootPath(origURL) || !isHomepageLikeURL(finalURL) {
		return false
	}
	if sameHomepageURL(origURL, finalURL) {
		return false
	}
	canaryURL := &url.URL{
		Scheme: origURL.Scheme,
		Host:   origURL.Host,
		Path:   deadlinkCanaryPath,
	}
	canaryReq, err := f.newProbeRequest(ctx, canaryURL.String())
	if err != nil {
		return false
	}
	canaryResp, err := f.client.Do(canaryReq)
	if err != nil || canaryResp == nil {
		return false
	}
	_, _ = io.Copy(io.Discard, io.LimitReader(canaryResp.Body, 4096))
	_ = canaryResp.Body.Close()

	if canaryResp.StatusCode < 200 || canaryResp.StatusCode >= 300 {
		return false
	}
	if canaryResp.Request == nil || canaryResp.Request.URL == nil {
		return false
	}
	return sameHomepageURL(canaryResp.Request.URL, finalURL)
}

// isEmbedBlocked 检查响应头是否通过 X-Frame-Options 或 CSP frame-ancestors 禁止跨源 iframe 嵌入。
func isEmbedBlocked(headers http.Header) bool {
	for _, raw := range headers.Values("X-Frame-Options") {
		val := strings.ToUpper(strings.TrimSpace(raw))
		if val == "" {
			continue
		}
		if strings.Contains(val, "DENY") || strings.Contains(val, "SAMEORIGIN") || strings.HasPrefix(val, "ALLOW-FROM") {
			return true
		}
	}
	for _, policyHeader := range headers.Values("Content-Security-Policy") {
		// 单个 CSP 头可能以逗号拼接多份策略。
		for _, policy := range strings.Split(policyHeader, ",") {
			for _, directive := range strings.Split(policy, ";") {
				fields := strings.Fields(strings.TrimSpace(directive))
				if len(fields) == 0 || !strings.EqualFold(fields[0], "frame-ancestors") {
					continue
				}
				allowsAny := false
				for _, src := range fields[1:] {
					lower := strings.ToLower(src)
					if lower == "*" || lower == "http:" || lower == "https:" {
						allowsAny = true
						break
					}
				}
				if !allowsAny {
					return true
				}
			}
		}
	}
	return false
}

// mediaTypeOf 取 Content-Type 的 media type 部分并小写："Image/PNG; charset=binary" → "image/png"。
// 展示层用它判断直链图片；解析失败或为空都返回空串。
func mediaTypeOf(contentType string) string {
	mediaType, _, err := mime.ParseMediaType(contentType)
	if err != nil {
		return strings.ToLower(strings.TrimSpace(strings.SplitN(contentType, ";", 2)[0]))
	}
	return strings.ToLower(mediaType)
}

func parseHTMLMetadata(r io.Reader, baseURLStr string, meta *URLMetadata) {
	parsedBase, _ := url.Parse(baseURLStr)
	z := html.NewTokenizer(r)

	inTitle := false

	for {
		tt := z.Next()
		switch tt {
		case html.ErrorToken:
			return
		case html.StartTagToken, html.SelfClosingTagToken:
			t := z.Token()
			tagName := strings.ToLower(t.Data)

			if tagName == "body" {
				return
			}
			if tagName == "title" {
				inTitle = true
			} else if tagName == "meta" {
				var property, name, content string
				for _, attr := range t.Attr {
					key := strings.ToLower(attr.Key)
					if key == "property" {
						property = strings.ToLower(attr.Val)
					} else if key == "name" {
						name = strings.ToLower(attr.Val)
					} else if key == "content" {
						content = attr.Val
					}
				}

				if (property == "og:title" || property == "twitter:title") && meta.Title == "" {
					meta.Title = strings.TrimSpace(content)
				}
				if (property == "og:site_name" || name == "application-name") && meta.SiteName == "" {
					meta.SiteName = strings.TrimSpace(content)
				}
				if (property == "og:description" || name == "description" || property == "twitter:description") && meta.Description == "" {
					meta.Description = strings.TrimSpace(content)
				}
			} else if tagName == "link" {
				var rel, href string
				for _, attr := range t.Attr {
					key := strings.ToLower(attr.Key)
					if key == "rel" {
						rel = strings.ToLower(attr.Val)
					} else if key == "href" {
						href = attr.Val
					}
				}
				if (strings.Contains(rel, "icon") || rel == "shortcut icon") && meta.FaviconURL == "" && href != "" {
					if parsedBase != nil {
						resolved, err := parsedBase.Parse(href)
						if err == nil {
							meta.FaviconURL = resolved.String()
						}
					} else {
						meta.FaviconURL = href
					}
				}
			}
		case html.TextToken:
			if inTitle && meta.Title == "" {
				meta.Title = strings.TrimSpace(string(z.Text()))
			}
		case html.EndTagToken:
			t := z.Token()
			endTag := strings.ToLower(t.Data)
			if endTag == "title" {
				inTitle = false
			} else if endTag == "head" {
				return
			}
		}
	}
}

const (
	maxRemoteImageProbeBytes      = 2 * 1024 * 1024
	maxRemoteVideoProbeBytes      = 512 * 1024
	maxRemoteAudioProbeBytes      = 2 * 1024 * 1024
	maxRemoteRangeChunkBytes      = 512 * 1024
	maxRemoteProbeRangeRequests   = 4
	maxRemoteProbeRangeTotalBytes = 2 * 1024 * 1024
	// 封面扫描与 Probe 一样从 offset 0 遍历容器；moov 在尾部时会再次跨 box 跳转，
	// 无法复用 Probe 已定位的 moov，因此预算与 probe 同档。
	maxRemoteArtworkRangeRequests   = 4
	maxRemoteArtworkRangeTotalBytes = 2 * 1024 * 1024
)

// remoteMediaKind 是远程直链的展示分类；none 表示不进入媒体探测。
type remoteMediaKind uint8

const (
	remoteMediaNone remoteMediaKind = iota
	remoteMediaImage
	remoteMediaVideo
	remoteMediaAudio
)

func (f *Fetcher) probeRemoteMedia(ctx context.Context, body io.Reader, targetURL string, contentLength int64, meta *URLMetadata) {
	if body == nil || meta == nil {
		return
	}
	kind := classifyRemoteMedia(meta.ContentType, targetURL)
	if kind == remoteMediaNone {
		return
	}
	limit := int64(maxRemoteImageProbeBytes)
	switch kind {
	case remoteMediaVideo:
		limit = maxRemoteVideoProbeBytes
	case remoteMediaAudio:
		limit = maxRemoteAudioProbeBytes
	}
	buf, err := io.ReadAll(io.LimitReader(body, limit))
	if err != nil && len(buf) == 0 {
		return
	}

	desc, _ := formatprobe.Probe(bytes.NewReader(buf), int64(len(buf)))
	var ranged *remoteRangeReader
	if f != nil && f.client != nil && contentLength > int64(len(buf)) &&
		(kind == remoteMediaVideo || kind == remoteMediaAudio) && descriptorMissing(kind, desc) {
		ranged = &remoteRangeReader{
			ctx:    ctx,
			client: f.client,
			url:    targetURL,
			size:   contentLength,
			head:   buf,
		}
		if extra, ok := formatprobe.Probe(ranged, contentLength); ok {
			desc = mergeDescriptor(desc, extra)
		}
	}
	applyDescriptor(meta, desc)

	if kind != remoteMediaAudio {
		return
	}
	// 音频封面只尝试一次：头部命中则结束，否则用独立的封面预算走 Range。
	if artwork, ok := formatprobe.ExtractArtwork(bytes.NewReader(buf), int64(len(buf))); ok {
		meta.Artwork = artwork.Data
		return
	}
	if ranged == nil {
		return
	}
	ranged.artwork = true
	if artwork, ok := formatprobe.ExtractArtwork(ranged, contentLength); ok {
		meta.Artwork = artwork.Data
	}
}

func descriptorMissing(kind remoteMediaKind, desc formatprobe.Descriptor) bool {
	switch kind {
	case remoteMediaImage:
		return desc.Width <= 0 || desc.Height <= 0
	case remoteMediaVideo:
		return desc.Width <= 0 || desc.Height <= 0 || desc.DurationMs <= 0
	case remoteMediaAudio:
		return desc.DurationMs <= 0
	default:
		return false
	}
}

func mergeDescriptor(base, extra formatprobe.Descriptor) formatprobe.Descriptor {
	if base.Width <= 0 {
		base.Width = extra.Width
	}
	if base.Height <= 0 {
		base.Height = extra.Height
	}
	if base.DurationMs <= 0 {
		base.DurationMs = extra.DurationMs
	}
	if base.VideoTrack == formatprobe.VideoTrackUnknown {
		base.VideoTrack = extra.VideoTrack
	}
	return base
}

func applyDescriptor(meta *URLMetadata, desc formatprobe.Descriptor) {
	if meta.MediaWidth <= 0 && desc.Width > 0 {
		meta.MediaWidth = desc.Width
	}
	if meta.MediaHeight <= 0 && desc.Height > 0 {
		meta.MediaHeight = desc.Height
	}
	if meta.DurationMs <= 0 && desc.DurationMs > 0 {
		meta.DurationMs = desc.DurationMs
	}
}

type rangeBudget struct {
	reqs  int
	bytes int64
}

// remoteRangeReader 以随机访问方式按需拉取远程字节；探测与封面使用彼此独立的预算并共享缓存。
// 单 goroutine 使用，不并发调用。
type remoteRangeReader struct {
	ctx    context.Context
	client *http.Client
	url    string
	size   int64
	head   []byte

	cacheStart int64
	cache      []byte

	probe   rangeBudget
	artwork bool
	art     rangeBudget
}

func (r *remoteRangeReader) ReadAt(p []byte, off int64) (int, error) {
	if len(p) == 0 {
		return 0, nil
	}
	if off < 0 || off >= r.size {
		return 0, io.EOF
	}
	written := 0
	for written < len(p) {
		pos := off + int64(written)
		if pos >= r.size {
			return written, io.EOF
		}
		if pos < int64(len(r.head)) {
			n := copy(p[written:], r.head[pos:])
			written += n
			continue
		}
		if len(r.cache) > 0 && pos >= r.cacheStart && pos < r.cacheStart+int64(len(r.cache)) {
			n := copy(p[written:], r.cache[pos-r.cacheStart:])
			written += n
			continue
		}
		data, err := r.fetch(pos, len(p)-written)
		if len(data) == 0 {
			return written, err
		}
		r.cacheStart = pos
		r.cache = data
		n := copy(p[written:], data)
		written += n
		if err != nil {
			return written, err
		}
	}
	return written, nil
}

func (r *remoteRangeReader) fetch(pos int64, want int) ([]byte, error) {
	budget := &r.probe
	maxReqs := maxRemoteProbeRangeRequests
	maxBytes := int64(maxRemoteProbeRangeTotalBytes)
	if r.artwork {
		budget = &r.art
		maxReqs = maxRemoteArtworkRangeRequests
		maxBytes = maxRemoteArtworkRangeTotalBytes
	}
	if budget.reqs >= maxReqs || budget.bytes >= maxBytes {
		return nil, io.EOF
	}
	chunk := int64(max(want, maxRemoteRangeChunkBytes))
	if remaining := maxBytes - budget.bytes; chunk > remaining {
		chunk = remaining
	}
	start := pos
	end := start + chunk - 1
	if end >= r.size {
		end = r.size - 1
	}
	req, err := http.NewRequestWithContext(r.ctx, http.MethodGet, r.url, nil)
	if err != nil {
		return nil, io.EOF
	}
	req.Header.Set("User-Agent", DefaultUserAgent)
	req.Header.Set("Accept", acceptHeader)
	req.Header.Set("Accept-Language", acceptLanguage)
	req.Header.Set("Range", fmt.Sprintf("bytes=%d-%d", start, end))

	budget.reqs++
	resp, err := r.client.Do(req)
	if err != nil {
		return nil, io.EOF
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusPartialContent {
		return nil, io.EOF
	}
	rangeStart, rangeEnd, rangeTotal, ok := parseContentRange(resp.Header.Get("Content-Range"))
	if !ok || rangeStart != start || rangeTotal != r.size {
		return nil, io.EOF
	}
	limit := min(rangeEnd-rangeStart+1, end-start+1)
	data, err := io.ReadAll(io.LimitReader(resp.Body, limit))
	budget.bytes += int64(len(data))
	if len(data) == 0 {
		return nil, io.EOF
	}
	if err != nil {
		return data, io.EOF
	}
	return data, nil
}

// parseContentRange 解析形如 "bytes <start>-<end>/<total>" 的 Content-Range 响应头。
func parseContentRange(header string) (start, end, total int64, ok bool) {
	trimmed := strings.TrimSpace(header)
	if len(trimmed) <= 6 || !strings.EqualFold(trimmed[:6], "bytes ") {
		return 0, 0, 0, false
	}
	spec := strings.TrimSpace(trimmed[6:])
	slashIdx := strings.IndexByte(spec, '/')
	if slashIdx <= 0 || slashIdx == len(spec)-1 {
		return 0, 0, 0, false
	}
	rangePart := spec[:slashIdx]
	totalPart := spec[slashIdx+1:]
	dashIdx := strings.IndexByte(rangePart, '-')
	if dashIdx <= 0 || dashIdx == len(rangePart)-1 {
		return 0, 0, 0, false
	}
	s, err1 := strconv.ParseInt(rangePart[:dashIdx], 10, 64)
	e, err2 := strconv.ParseInt(rangePart[dashIdx+1:], 10, 64)
	t, err3 := strconv.ParseInt(totalPart, 10, 64)
	if err1 != nil || err2 != nil || err3 != nil {
		return 0, 0, 0, false
	}
	if s < 0 || e < s || t <= e {
		return 0, 0, 0, false
	}
	return s, e, t, true
}

func classifyRemoteMedia(contentType string, targetURL string) remoteMediaKind {
	ct := strings.ToLower(strings.TrimSpace(contentType))
	switch {
	case strings.HasPrefix(ct, "image/"):
		return remoteMediaImage
	case strings.HasPrefix(ct, "video/"):
		return remoteMediaVideo
	case strings.HasPrefix(ct, "audio/"):
		return remoteMediaAudio
	}
	if ct != "" && ct != "application/octet-stream" && ct != "binary/octet-stream" {
		return remoteMediaNone
	}
	ext := ""
	if parsed, err := url.Parse(targetURL); err == nil && parsed != nil {
		ext = strings.ToLower(path.Ext(strings.TrimRight(parsed.Path, "/")))
	}
	switch ext {
	case ".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp", ".tiff", ".tif", ".avif", ".heic", ".heif":
		return remoteMediaImage
	case ".mp4", ".mov", ".m4v", ".webm", ".mkv", ".avi", ".3gp":
		return remoteMediaVideo
	case ".mp3", ".m4a", ".flac", ".wav", ".ogg", ".oga", ".opus", ".aac", ".aiff", ".aif", ".alac", ".wma":
		return remoteMediaAudio
	default:
		return remoteMediaNone
	}
}
