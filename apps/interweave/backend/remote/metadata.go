// cspell:ignore moov
package remote

import (
	"context"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"path"
	"strconv"
	"strings"

	"golang.org/x/net/html"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/mediaprobe"
)

// 常规浏览器请求头：避免站点因自定义 UA 后缀或缺失 Accept 头直接 403 拒绝探测。
const (
	userAgent      = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
	acceptHeader   = "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8"
	acceptLanguage = "zh-CN,zh;q=0.9,en;q=0.8"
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
	// 直链图像或视频探测到的展示宽高与时长（ms）。
	MediaWidth  int   `json:"media_width,omitempty"`
	MediaHeight int   `json:"media_height,omitempty"`
	DurationMs  int64 `json:"duration_ms,omitempty"`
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
type Fetcher struct {
	client *http.Client
	proxy  ProxyFunc
}

// 以一次请求判断入口可达性；展示信息缺失不应否定可达性。
// 错误与 Reachability 分开表达：调用方需要区分「明确不可用」与「本次无法判定」。
func (f *Fetcher) FetchURL(ctx context.Context, targetURL string) (*URLMetadata, Reachability, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, targetURL, nil)
	if err != nil {
		return nil, ReachabilityUnknown, err
	}

	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Accept", acceptHeader)
	req.Header.Set("Accept-Language", acceptLanguage)

	resp, err := f.client.Do(req)
	if err != nil {
		return nil, ReachabilityUnknown, err
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 400 {
		// 401/403/405/418/429 多为登录门控、反爬或方法限制，说明目标站点本身可达，
		// 不应将正常链接直接标为「失效」；404/410/5xx 等仍判为明确不可用。
		switch resp.StatusCode {
		case http.StatusUnauthorized, http.StatusForbidden, http.StatusMethodNotAllowed, http.StatusTeapot, http.StatusTooManyRequests:
			meta := &URLMetadata{
				ContentType:  mediaTypeOf(resp.Header.Get("Content-Type")),
				EmbedBlocked: isEmbedBlocked(resp.Header),
			}
			return meta, ReachabilityAvailable, nil
		default:
			return nil, ReachabilityUnavailable, nil
		}
	}

	meta := &URLMetadata{
		EmbedBlocked: isEmbedBlocked(resp.Header),
	}
	contentType := resp.Header.Get("Content-Type")
	meta.ContentType = mediaTypeOf(contentType)

	// 非 HTML 内容仍可作为可用入口保留；若为直链图像或视频，读取前段字节并按需用 Range 探测宽高与时长。
	if !strings.Contains(strings.ToLower(contentType), "text/html") {
		finalURL := targetURL
		if resp.Request != nil && resp.Request.URL != nil {
			finalURL = resp.Request.URL.String()
		}
		f.probeRemoteMedia(ctx, resp.Body, finalURL, resp.ContentLength, meta)
		return meta, ReachabilityAvailable, nil
	}

	// 限制元数据读取成本，避免将纳入流程变为内容抓取。
	bodyReader := io.LimitReader(resp.Body, 1024*1024)
	parseHTMLMetadata(bodyReader, targetURL, meta)

	return meta, ReachabilityAvailable, nil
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
			if strings.ToLower(t.Data) == "title" {
				inTitle = false
			}
		}
	}
}

const (
	maxRemoteImageProbeBytes      = 2 * 1024 * 1024
	maxRemoteVideoProbeBytes      = 512 * 1024
	maxRemoteVideoRangeChunkBytes = 512 * 1024
	maxRemoteVideoRangeTotalBytes = 2 * 1024 * 1024
	maxRemoteVideoRangeRequests   = 4
)

func (f *Fetcher) probeRemoteMedia(ctx context.Context, body io.Reader, targetURL string, contentLength int64, meta *URLMetadata) {
	if body == nil || meta == nil {
		return
	}
	isImage, isVideo := classifyRemoteMediaHint(meta.ContentType, targetURL)
	if !isImage && !isVideo {
		return
	}
	limit := int64(maxRemoteImageProbeBytes)
	if isVideo {
		limit = maxRemoteVideoProbeBytes
	}
	buf, err := io.ReadAll(io.LimitReader(body, limit))
	if err != nil && len(buf) == 0 {
		return
	}
	if isImage {
		if w, h, ok := mediaprobe.ProbeImageBytes(buf); ok {
			meta.MediaWidth = w
			meta.MediaHeight = h
		}
		return
	}
	if vm, ok := mediaprobe.ProbeVideoBytes(buf); ok {
		meta.MediaWidth = vm.Width
		meta.MediaHeight = vm.Height
		meta.DurationMs = vm.DurationMs
		return
	}
	// 非 faststart MP4/MOV 的 moov box 常位于文件尾部：若已知总长度且大于已读头部，用有界 HTTP Range 按需定位。
	if f != nil && f.client != nil && contentLength > int64(len(buf)) {
		rs := &remoteRangeReadSeeker{
			ctx:    ctx,
			client: f.client,
			url:    targetURL,
			size:   contentLength,
			head:   buf,
		}
		if vm, ok := mediaprobe.ProbeVideoReader(rs, contentLength); ok {
			meta.MediaWidth = vm.Width
			meta.MediaHeight = vm.Height
			meta.DurationMs = vm.DurationMs
		}
	}
}

type remoteRangeReadSeeker struct {
	ctx        context.Context
	client     *http.Client
	url        string
	size       int64
	head       []byte
	pos        int64
	cacheStart int64
	cache      []byte
	reqs       int
	bytesRead  int64
}

func (r *remoteRangeReadSeeker) Seek(offset int64, whence int) (int64, error) {
	var next int64
	switch whence {
	case io.SeekStart:
		next = offset
	case io.SeekCurrent:
		next = r.pos + offset
	case io.SeekEnd:
		next = r.size + offset
	default:
		return 0, io.ErrUnexpectedEOF
	}
	if next < 0 {
		return 0, io.ErrUnexpectedEOF
	}
	r.pos = next
	return next, nil
}

func (r *remoteRangeReadSeeker) Read(p []byte) (int, error) {
	if len(p) == 0 {
		return 0, nil
	}
	if r.pos >= r.size {
		return 0, io.EOF
	}
	// 命中首段缓存
	if r.pos < int64(len(r.head)) {
		n := copy(p, r.head[r.pos:])
		r.pos += int64(n)
		return n, nil
	}
	// 命中最近一次 Range 缓存
	if len(r.cache) > 0 && r.pos >= r.cacheStart && r.pos < r.cacheStart+int64(len(r.cache)) {
		n := copy(p, r.cache[r.pos-r.cacheStart:])
		r.pos += int64(n)
		return n, nil
	}
	if r.reqs >= maxRemoteVideoRangeRequests || r.bytesRead >= maxRemoteVideoRangeTotalBytes {
		return 0, io.EOF
	}
	// 按需拉取一段有界窗口，覆盖当前读取并吸收邻近 box header/payload 读
	chunkSize := int64(len(p))
	if chunkSize < maxRemoteVideoRangeChunkBytes {
		chunkSize = maxRemoteVideoRangeChunkBytes
	}
	remainingBudget := maxRemoteVideoRangeTotalBytes - r.bytesRead
	if chunkSize > remainingBudget {
		chunkSize = remainingBudget
	}
	start := r.pos
	end := start + chunkSize - 1
	if end >= r.size {
		end = r.size - 1
	}
	req, err := http.NewRequestWithContext(r.ctx, http.MethodGet, r.url, nil)
	if err != nil {
		return 0, io.EOF
	}
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Accept", acceptHeader)
	req.Header.Set("Accept-Language", acceptLanguage)
	req.Header.Set("Range", fmt.Sprintf("bytes=%d-%d", start, end))

	r.reqs++
	resp, err := r.client.Do(req)
	if err != nil {
		return 0, io.EOF
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusPartialContent {
		return 0, io.EOF
	}
	rangeStart, rangeEnd, rangeTotal, ok := parseContentRange(resp.Header.Get("Content-Range"))
	if !ok || rangeStart != start || rangeTotal != r.size {
		return 0, io.EOF
	}
	want := rangeEnd - rangeStart + 1
	if maxWant := end - start + 1; want > maxWant {
		want = maxWant
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, want))
	if err != nil && len(data) == 0 {
		return 0, io.EOF
	}
	if len(data) == 0 {
		return 0, io.EOF
	}
	r.bytesRead += int64(len(data))
	r.cacheStart = start
	r.cache = data
	n := copy(p, data)
	r.pos += int64(n)
	return n, nil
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

func classifyRemoteMediaHint(contentType string, targetURL string) (isImage bool, isVideo bool) {
	ct := strings.ToLower(strings.TrimSpace(contentType))
	if strings.HasPrefix(ct, "image/") {
		return true, false
	}
	if strings.HasPrefix(ct, "video/") {
		return false, true
	}
	if ct != "" && ct != "application/octet-stream" && ct != "binary/octet-stream" {
		return false, false
	}
	ext := ""
	if parsed, err := url.Parse(targetURL); err == nil && parsed != nil {
		ext = strings.ToLower(path.Ext(parsed.Path))
	}
	switch ext {
	case ".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp", ".tiff", ".tif", ".avif", ".heic", ".heif":
		return true, false
	case ".mp4", ".mov", ".m4v", ".webm", ".mkv", ".avi", ".3gp":
		return false, true
	default:
		return false, false
	}
}
