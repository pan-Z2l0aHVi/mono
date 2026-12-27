package rss

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/url"
	"path"
	"sort"
	"strings"
	"time"

	"github.com/mmcdole/gofeed/v2"
	"github.com/mmcdole/gofeed/v2/ext/media"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/normalize"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

const (
	// MaxFeedBodyBytes 是单个 Feed 响应体允许的最大字节数（16 MiB）。
	MaxFeedBodyBytes = 16 << 20
	// MaxFeedDepth 是 XML/JSON 解析的最大嵌套深度。
	MaxFeedDepth = 128
)

var (
	// ErrFeedTooLarge 表示 Feed 响应体超过 16 MiB 上限。
	ErrFeedTooLarge = errors.New("rss feed body exceeds 16 MiB limit")
	// ErrInvalidFeedURL 表示 Feed 地址不是合法的 http/https URL。
	ErrInvalidFeedURL = errors.New("feed URL must use http or https scheme")
)

// ParsedItem 是单条 RSS/Atom/JSON Feed 条目经 1:1 映射与归一化后的入库候选。
type ParsedItem struct {
	ItemKey        string
	GUID           string
	Link           string
	TargetURL      string
	Title          string
	PublishedAt    *int64
	FallbackWidth  int
	FallbackHeight int
	FallbackDurMs  int64
}

// FetchResult 表示一次条件抓取并解析 Feed 的结果。
type FetchResult struct {
	NotModified  bool
	Title        string
	SiteURL      string
	ETag         string
	LastModified string
	Items        []ParsedItem
}

// ValidateHTTPURL 严格校验 URL 使用 http 或 https 协议并返回归一化后的 URL。
func ValidateHTTPURL(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", ErrInvalidFeedURL
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || parsed == nil {
		return "", ErrInvalidFeedURL
	}
	scheme := strings.ToLower(parsed.Scheme)
	if scheme != "http" && scheme != "https" {
		return "", ErrInvalidFeedURL
	}
	if parsed.Host == "" {
		return "", ErrInvalidFeedURL
	}
	norm, err := normalize.URL(trimmed)
	if err != nil {
		return "", err
	}
	return norm, nil
}

// FetchAndParse 使用传入的 SSRF 安全 Fetcher 执行条件请求并解析 RSS/Atom/JSON Feed。
func FetchAndParse(
	ctx context.Context,
	fetcher *remote.Fetcher,
	feedURL string,
	cond remote.ConditionalHeaders,
) (FetchResult, error) {
	normFeedURL, err := ValidateHTTPURL(feedURL)
	if err != nil {
		return FetchResult{}, err
	}
	if fetcher == nil {
		return FetchResult{}, errors.New("rss fetcher is required")
	}

	stream, err := fetcher.GetStreamConditional(ctx, normFeedURL, cond)
	if err != nil {
		return FetchResult{}, err
	}
	if stream.Body != nil {
		defer stream.Body.Close()
	}

	if stream.StatusCode == 304 {
		return FetchResult{
			NotModified:  true,
			ETag:         stream.ETag,
			LastModified: stream.LastModified,
		}, nil
	}

	// 读取最多 MaxFeedBodyBytes + 1 字节以显式检测超限，避免静默截断产生模糊解析错误。
	rawBody, err := io.ReadAll(io.LimitReader(stream.Body, MaxFeedBodyBytes+1))
	if err != nil {
		return FetchResult{}, fmt.Errorf("read feed body: %w", err)
	}
	if int64(len(rawBody)) > MaxFeedBodyBytes {
		return FetchResult{}, ErrFeedTooLarge
	}

	parsed, err := ParseBytes(rawBody, normFeedURL)
	if err != nil {
		return FetchResult{}, err
	}
	parsed.ETag = stream.ETag
	parsed.LastModified = stream.LastModified
	return parsed, nil
}

// ParseBytes 解析原始 RSS/Atom/JSON Feed 字节并映射为去重后的 1:1 条目列表。
func ParseBytes(rawBody []byte, baseFeedURL string) (FetchResult, error) {
	parser := gofeed.NewParser(
		gofeed.WithMaxDocumentSize(MaxFeedBodyBytes),
		gofeed.WithMaxDepth(MaxFeedDepth),
	)
	feed, err := parser.Parse(bytes.NewReader(rawBody))
	if err != nil {
		return FetchResult{}, fmt.Errorf("parse feed: %w", err)
	}

	siteURL := ""
	if normSite, ok := resolveHTTPURL(baseFeedURL, feed.Link); ok {
		siteURL = normSite
	}

	seenKeys := make(map[string]struct{}, len(feed.Items))
	items := make([]ParsedItem, 0, len(feed.Items))
	for i := range feed.Items {
		mapped, ok := extractItem(&feed.Items[i], baseFeedURL)
		if !ok {
			continue
		}
		if _, dup := seenKeys[mapped.ItemKey]; dup {
			continue
		}
		seenKeys[mapped.ItemKey] = struct{}{}
		items = append(items, mapped)
	}

	// 按发布时间倒序稳定排列（无时间戳的条目排在后面，保持原文档顺序），便于首次拉取截断最新 N 条。
	sort.SliceStable(items, func(i, j int) bool {
		pi, pj := items[i].PublishedAt, items[j].PublishedAt
		switch {
		case pi != nil && pj != nil:
			return *pi > *pj
		case pi != nil && pj == nil:
			return true
		default:
			return false
		}
	})

	return FetchResult{
		Title:   strings.TrimSpace(feed.Title),
		SiteURL: siteURL,
		Items:   items,
	}, nil
}

type mediaCandidate struct {
	url      string
	priority int // 3=video, 2=audio, 1=image
	width    int
	height   int
	durMs    int64
}

func extractItem(item *gofeed.Item, baseFeedURL string) (ParsedItem, bool) {
	if item == nil {
		return ParsedItem{}, false
	}

	// 1. 收集 Enclosures 与 Media RSS 候选，严格校验 http/https scheme，按 video > audio > image 择优。
	var best *mediaCandidate
	consider := func(rawURL string, mimeType string, medium string, width int, height int, dur time.Duration) {
		normURL, ok := resolveHTTPURL(baseFeedURL, rawURL)
		if !ok {
			return
		}
		priority := mediaPriority(normURL, mimeType, medium)
		if priority <= 0 {
			return
		}
		cand := mediaCandidate{
			url:      normURL,
			priority: priority,
			width:    max(0, width),
			height:   max(0, height),
			durMs:    max(int64(0), dur.Milliseconds()),
		}
		if best == nil || cand.priority > best.priority {
			c := cand
			best = &c
		}
	}

	for _, enc := range item.Enclosures {
		consider(enc.URL, enc.Type, "", 0, 0, 0)
	}
	if mediaExt, ok := media.Decode(item.Extensions); ok {
		for _, mc := range mediaExt.Content {
			consider(mc.URL, mc.Type, mc.Medium, mc.Width, mc.Height, mc.Duration)
		}
		for _, grp := range mediaExt.Groups {
			for _, mc := range grp.Content {
				consider(mc.URL, mc.Type, mc.Medium, mc.Width, mc.Height, mc.Duration)
			}
		}
	}

	linkURL, _ := resolveHTTPURL(baseFeedURL, item.Link)

	targetURL := ""
	var fbW, fbH int
	var fbDur int64
	if best != nil {
		targetURL = best.url
		fbW = best.width
		fbH = best.height
		fbDur = best.durMs
	} else if linkURL != "" {
		targetURL = linkURL
	}
	if targetURL == "" {
		return ParsedItem{}, false
	}

	guid := strings.TrimSpace(item.ID)
	itemKey := guid
	if itemKey == "" {
		itemKey = targetURL
	}

	var pubAt *int64
	if !item.Published.IsZero() {
		v := item.Published.UnixMilli()
		pubAt = &v
	} else if !item.Updated.IsZero() {
		v := item.Updated.UnixMilli()
		pubAt = &v
	}

	return ParsedItem{
		ItemKey:        itemKey,
		GUID:           guid,
		Link:           linkURL,
		TargetURL:      targetURL,
		Title:          strings.TrimSpace(item.Title),
		PublishedAt:    pubAt,
		FallbackWidth:  fbW,
		FallbackHeight: fbH,
		FallbackDurMs:  fbDur,
	}, true
}

func resolveHTTPURL(baseURL string, raw string) (string, bool) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", false
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || parsed == nil {
		return "", false
	}
	if !parsed.IsAbs() && baseURL != "" {
		if base, bErr := url.Parse(baseURL); bErr == nil && base != nil {
			parsed = base.ResolveReference(parsed)
		}
	}
	scheme := strings.ToLower(parsed.Scheme)
	if scheme != "http" && scheme != "https" {
		return "", false
	}
	if parsed.Host == "" {
		return "", false
	}
	norm, err := normalize.URL(parsed.String())
	if err != nil {
		return "", false
	}
	return norm, true
}

func mediaPriority(normURL string, mimeType string, medium string) int {
	m := strings.ToLower(strings.TrimSpace(medium))
	switch m {
	case "video":
		return 3
	case "audio":
		return 2
	case "image":
		return 1
	}

	ct := strings.ToLower(strings.TrimSpace(mimeType))
	if idx := strings.IndexByte(ct, ';'); idx >= 0 {
		ct = strings.TrimSpace(ct[:idx])
	}
	switch {
	case strings.HasPrefix(ct, "video/"):
		return 3
	case strings.HasPrefix(ct, "audio/"):
		return 2
	case strings.HasPrefix(ct, "image/"):
		return 1
	}

	parsed, err := url.Parse(normURL)
	if err != nil {
		return 0
	}
	ext := strings.ToLower(path.Ext(parsed.Path))
	switch ext {
	case ".mp4", ".webm", ".mov", ".m4v", ".mkv", ".ogv":
		return 3
	case ".mp3", ".m4a", ".ogg", ".oga", ".opus", ".wav", ".flac", ".aac":
		return 2
	case ".jpg", ".jpeg", ".png", ".gif", ".webp", ".avif", ".bmp", ".svg":
		return 1
	default:
		return 0
	}
}
