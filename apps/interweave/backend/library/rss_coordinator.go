package library

import (
	"context"
	"crypto/rand"
	"errors"
	"math/big"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/rss"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

const (
	rssPollWorkers        = 4
	rssItemProbeBudget    = 5 * time.Second
	rssSchedulerTick      = 1 * time.Minute
	rssMaxBackoffDuration = 6 * time.Hour
)

var rssBackoffSteps = []time.Duration{
	5 * time.Minute,
	15 * time.Minute,
	1 * time.Hour,
	6 * time.Hour,
}

type rssFeedRun struct {
	cancel context.CancelFunc
	done   chan struct{}
}

// RSSCoordinator 负责全部 RSS 订阅的抓取调度、per-feed 并发隔离、退避重试与优雅排空。
// 零 Wails 依赖，供 GUI Service 与 MCP 共用同一套串行与生命周期语义。
type RSSCoordinator struct {
	coreLib      *core.Library
	feedFetcher  *remote.Fetcher
	probeFetcher *remote.Fetcher

	lifecycleMu sync.Mutex
	inFlight    map[string]*rssFeedRun
	removing    map[string]bool
	nextRetry   map[string]time.Time
	started     bool
	closed      bool
	rootCtx     context.Context
	rootCancel  context.CancelFunc
	wg          sync.WaitGroup
}

// NewRSSCoordinator 构造 RSS 调度协调器：Feed XML 使用 30s SSRF Fetcher，单条探测使用 8s SSRF Fetcher。
func NewRSSCoordinator(coreLib *core.Library, feedFetcher *remote.Fetcher, probeFetcher *remote.Fetcher) *RSSCoordinator {
	if feedFetcher == nil {
		feedFetcher = remote.NewSSRFSafeFetcher(30 * time.Second)
	}
	if probeFetcher == nil {
		probeFetcher = remote.NewSSRFSafeFetcher(8 * time.Second)
	}
	rootCtx, rootCancel := context.WithCancel(context.Background())
	return &RSSCoordinator{
		coreLib:      coreLib,
		feedFetcher:  feedFetcher,
		probeFetcher: probeFetcher,
		inFlight:     make(map[string]*rssFeedRun),
		removing:     make(map[string]bool),
		nextRetry:    make(map[string]time.Time),
		rootCtx:      rootCtx,
		rootCancel:   rootCancel,
	}
}

// Start 幂等启动后台 1 分钟轮询调度循环（含启动抖动与系统休眠唤醒检测）。
func (c *RSSCoordinator) Start(ctx context.Context) {
	c.lifecycleMu.Lock()
	if c.started || c.closed {
		c.lifecycleMu.Unlock()
		return
	}
	c.started = true
	if ctx != nil {
		oldCancel := c.rootCancel
		c.rootCtx, c.rootCancel = context.WithCancel(ctx)
		if oldCancel != nil {
			oldCancel()
		}
	}
	runCtx := c.rootCtx
	c.wg.Add(1)
	c.lifecycleMu.Unlock()

	go func() {
		defer c.wg.Done()
		// 启动随机抖动（1-4s），避免应用启动瞬间与本地缩略图/索引并发抢占网络。
		jitter := rssStartJitter()
		select {
		case <-runCtx.Done():
			return
		case <-time.After(jitter):
		}

		c.pollDueFeeds(runCtx)

		ticker := time.NewTicker(rssSchedulerTick)
		defer ticker.Stop()
		for {
			select {
			case <-runCtx.Done():
				return
			case <-ticker.C:
				c.pollDueFeeds(runCtx)
			}
		}
	}()
}

// Stop 幂等取消根上下文与全部在途抓取并等待排空（在 Runtime.Close 的 db.Close 之前调用）。
func (c *RSSCoordinator) Stop() {
	c.lifecycleMu.Lock()
	c.closed = true
	cancel := c.rootCancel
	for _, run := range c.inFlight {
		run.cancel()
	}
	c.lifecycleMu.Unlock()

	if cancel != nil {
		cancel()
	}
	c.wg.Wait()
}

// PreviewRSSFeed 无状态预检 RSS/Atom/JSON Feed 地址并返回建议标签及冲突提示。
func (c *RSSCoordinator) PreviewRSSFeed(ctx context.Context, rawURL string) (core.RSSFeedPreview, error) {
	normURL, err := rss.ValidateHTTPURL(rawURL)
	if err != nil {
		return core.RSSFeedPreview{}, core.ErrRSSFeedInvalid
	}
	fetched, err := rss.FetchAndParse(ctx, c.feedFetcher, normURL, remote.ConditionalHeaders{})
	if err != nil {
		return core.RSSFeedPreview{}, err
	}

	suggested := deriveSuggestedTagName(fetched.Title, normURL)
	stdTag, existingTag, tagConflict, inspectErr := c.coreLib.InspectRSSTagName(ctx, suggested)
	if inspectErr != nil {
		fallback := deriveHostFallbackTag(normURL)
		if nextStd, nextExisting, nextConflict, fallbackErr := c.coreLib.InspectRSSTagName(ctx, fallback); fallbackErr == nil {
			stdTag, existingTag, tagConflict = nextStd, nextExisting, nextConflict
		} else {
			stdTag = fallback
		}
	}

	title := strings.TrimSpace(fetched.Title)
	if title == "" {
		title = stdTag
	}
	return core.RSSFeedPreview{
		FeedURL:          normURL,
		Title:            title,
		SiteURL:          fetched.SiteURL,
		ItemCount:        len(fetched.Items),
		SuggestedTagName: stdTag,
		ExistingTag:      existingTag,
		TagConflict:      tagConflict,
	}, nil
}

// ListRSSFeeds 返回全部 RSS 订阅视图。
func (c *RSSCoordinator) ListRSSFeeds(ctx context.Context) ([]core.RSSFeedView, error) {
	return c.coreLib.ListRSSFeeds(ctx)
}

// AddRSSFeed 校验并预抓取 Feed、创建订阅与受保护标签，随即异步触发首次入库。
func (c *RSSCoordinator) AddRSSFeed(ctx context.Context, input core.AddRSSFeedInput) (core.RSSFeedView, error) {
	normURL, err := rss.ValidateHTTPURL(input.FeedURL)
	if err != nil {
		return core.RSSFeedView{}, core.ErrRSSFeedInvalid
	}
	fetched, err := rss.FetchAndParse(ctx, c.feedFetcher, normURL, remote.ConditionalHeaders{})
	if err != nil {
		return core.RSSFeedView{}, err
	}

	tagName := strings.TrimSpace(input.TagName)
	if tagName == "" {
		tagName = deriveSuggestedTagName(fetched.Title, normURL)
	}
	title := strings.TrimSpace(fetched.Title)
	if title == "" {
		title = tagName
	}

	view, err := c.coreLib.CreateRSSFeed(
		ctx,
		normURL,
		title,
		fetched.SiteURL,
		tagName,
		input.PollIntervalSec,
		input.InitialLimit,
	)
	if err != nil {
		return core.RSSFeedView{}, err
	}

	fetchedCopy := fetched
	c.startFeedPollAsync(view.ID, &fetchedCopy)
	return view, nil
}

// RemoveRSSFeed 先通过 removing 占位阻塞新轮询并排空在途任务，再执行事务退订与可选清理。
func (c *RSSCoordinator) RemoveRSSFeed(ctx context.Context, feedID string, removeUnedited bool) ([]string, error) {
	c.lifecycleMu.Lock()
	if c.removing[feedID] {
		c.lifecycleMu.Unlock()
		return nil, errors.New("rss feed removal already in progress")
	}
	c.removing[feedID] = true
	run := c.inFlight[feedID]
	if run != nil {
		run.cancel()
	}
	c.lifecycleMu.Unlock()

	defer func() {
		c.lifecycleMu.Lock()
		delete(c.removing, feedID)
		delete(c.nextRetry, feedID)
		c.lifecycleMu.Unlock()
	}()

	if run != nil {
		<-run.done
	}
	return c.coreLib.RemoveRSSFeed(ctx, feedID, removeUnedited)
}

// SetRSSFeedEnabled 切换订阅启停：停用时先排空在途轮询防竞态写入，启用时清除退避并触发异步拉取。
func (c *RSSCoordinator) SetRSSFeedEnabled(ctx context.Context, feedID string, enabled bool) (core.RSSFeedView, error) {
	if !enabled {
		c.lifecycleMu.Lock()
		if c.removing[feedID] {
			c.lifecycleMu.Unlock()
			return core.RSSFeedView{}, errors.New("rss feed is being modified")
		}
		c.removing[feedID] = true
		run := c.inFlight[feedID]
		if run != nil {
			run.cancel()
		}
		c.lifecycleMu.Unlock()

		defer func() {
			c.lifecycleMu.Lock()
			delete(c.removing, feedID)
			c.lifecycleMu.Unlock()
		}()

		if run != nil {
			<-run.done
		}
		return c.coreLib.SetRSSFeedEnabled(ctx, feedID, false)
	}

	view, err := c.coreLib.SetRSSFeedEnabled(ctx, feedID, true)
	if err != nil {
		return core.RSSFeedView{}, err
	}
	c.lifecycleMu.Lock()
	delete(c.nextRetry, feedID)
	c.lifecycleMu.Unlock()
	c.startFeedPollAsync(feedID, nil)
	return view, nil
}

// RefreshRSSFeed 手动立即刷新指定订阅；若该订阅已在轮询中则等待其完成并返回最新视图。
func (c *RSSCoordinator) RefreshRSSFeed(ctx context.Context, feedID string) (core.RSSFeedView, error) {
	if _, err := c.coreLib.GetRSSFeed(ctx, feedID); err != nil {
		return core.RSSFeedView{}, err
	}

	run, pollCtx, started, blocked := c.acquireFeedRun(ctx, feedID)
	if blocked {
		return core.RSSFeedView{}, core.ErrRSSFeedNotFound
	}
	if !started {
		select {
		case <-run.done:
		case <-ctx.Done():
			return core.RSSFeedView{}, ctx.Err()
		}
		return c.coreLib.GetRSSFeed(ctx, feedID)
	}

	defer c.releaseFeedRun(feedID, run)
	pollErr := c.executeFeedPoll(pollCtx, feedID, nil)
	view, getErr := c.coreLib.GetRSSFeed(ctx, feedID)
	if pollErr != nil {
		return view, pollErr
	}
	return view, getErr
}

func (c *RSSCoordinator) pollDueFeeds(ctx context.Context) {
	feeds, err := c.coreLib.ListEnabledRSSFeeds(ctx)
	if err != nil {
		return
	}
	now := time.Now()
	for _, feed := range feeds {
		if ctx.Err() != nil {
			return
		}
		if !c.isFeedDue(feed.ID, feed.LastPolledAt, feed.PollIntervalSec, now) {
			continue
		}
		c.startFeedPollAsync(feed.ID, nil)
	}
}

func (c *RSSCoordinator) isFeedDue(feedID string, lastPolledAt *int64, pollIntervalSec int, now time.Time) bool {
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()
	if c.closed || c.removing[feedID] || c.inFlight[feedID] != nil {
		return false
	}
	if retryAt, ok := c.nextRetry[feedID]; ok {
		return !now.Before(retryAt)
	}
	if lastPolledAt == nil {
		return true
	}
	interval := time.Duration(max(pollIntervalSec, core.MinRSSPollIntervalSec)) * time.Second
	return now.Sub(time.UnixMilli(*lastPolledAt)) >= interval
}

func (c *RSSCoordinator) startFeedPollAsync(feedID string, preFetched *rss.FetchResult) {
	c.lifecycleMu.Lock()
	if c.closed || c.removing[feedID] || c.inFlight[feedID] != nil {
		c.lifecycleMu.Unlock()
		return
	}
	pollCtx, cancel := context.WithCancel(c.rootCtx)
	run := &rssFeedRun{
		cancel: cancel,
		done:   make(chan struct{}),
	}
	c.inFlight[feedID] = run
	c.wg.Add(1)
	c.lifecycleMu.Unlock()

	go func() {
		defer c.releaseFeedRun(feedID, run)
		_ = c.executeFeedPoll(pollCtx, feedID, preFetched)
	}()
}

func (c *RSSCoordinator) acquireFeedRun(parentCtx context.Context, feedID string) (run *rssFeedRun, pollCtx context.Context, started bool, blocked bool) {
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()
	if c.closed || c.removing[feedID] {
		return nil, nil, false, true
	}
	if existing := c.inFlight[feedID]; existing != nil {
		return existing, nil, false, false
	}
	pollCtx, cancel := context.WithCancel(c.rootCtx)
	if parentCtx != nil {
		stop := context.AfterFunc(parentCtx, cancel)
		origCancel := cancel
		cancel = func() {
			stop()
			origCancel()
		}
	}
	run = &rssFeedRun{
		cancel: cancel,
		done:   make(chan struct{}),
	}
	c.inFlight[feedID] = run
	c.wg.Add(1)
	return run, pollCtx, true, false
}

func (c *RSSCoordinator) releaseFeedRun(feedID string, run *rssFeedRun) {
	run.cancel()
	c.lifecycleMu.Lock()
	if c.inFlight[feedID] == run {
		delete(c.inFlight, feedID)
	}
	c.lifecycleMu.Unlock()
	close(run.done)
	c.wg.Done()
}

func (c *RSSCoordinator) executeFeedPoll(ctx context.Context, feedID string, preFetched *rss.FetchResult) error {
	// 调用方通过 startFeedPollAsync / acquireFeedRun 统一执行 wg.Add(1)，并 defer c.releaseFeedRun 配平 wg.Done()。
	feed, err := c.coreLib.GetRSSFeed(ctx, feedID)
	if err != nil {
		return err
	}
	if !feed.Enabled {
		return nil
	}

	c.coreLib.EmitRSSFeedChanged(ctx, feedID, true)
	defer func() {
		c.coreLib.EmitRSSFeedChanged(context.Background(), feedID, false)
	}()

	var fetched rss.FetchResult
	if preFetched != nil {
		fetched = *preFetched
	} else {
		var fetchErr error
		fetched, fetchErr = rss.FetchAndParse(ctx, c.feedFetcher, feed.FeedURL, remote.ConditionalHeaders{
			IfNoneMatch:     feed.ETag,
			IfModifiedSince: feed.LastModified,
		})
		if fetchErr != nil {
			if ctx.Err() != nil {
				return ctx.Err()
			}
			now := time.Now()
			backoff := computeRSSBackoff(fetchErr, feed.ConsecutiveErrors)
			c.lifecycleMu.Lock()
			c.nextRetry[feedID] = now.Add(backoff)
			c.lifecycleMu.Unlock()
			_ = c.coreLib.MarkRSSFeedPollError(context.Background(), feedID, fetchErr.Error(), now.UnixMilli())
			return fetchErr
		}
	}

	nowMs := time.Now().UnixMilli()
	if fetched.NotModified {
		c.lifecycleMu.Lock()
		delete(c.nextRetry, feedID)
		c.lifecycleMu.Unlock()
		return c.coreLib.MarkRSSFeedPollNotModified(ctx, feedID, fetched.ETag, fetched.LastModified, nowMs)
	}

	skipKeys, err := c.coreLib.ListRSSSkipKeys(ctx, feedID)
	if err != nil {
		return err
	}

	candidates := make([]rss.ParsedItem, 0, len(fetched.Items))
	for _, it := range fetched.Items {
		if _, skip := skipKeys[it.ItemKey]; skip {
			continue
		}
		candidates = append(candidates, it)
	}

	// 首次拉取按发布时间倒序截断至 initial_limit（默认 50，范围 1-200），
	// 并记录溢出条目的 item_key，在首轮成功提交 last_polled_at 时一并写入墓碑防止后续增量刷新补录回流。
	var overflowTombstoneKeys []string
	if feed.LastPolledAt == nil && feed.InitialLimit > 0 && len(candidates) > feed.InitialLimit {
		overflow := candidates[feed.InitialLimit:]
		overflowTombstoneKeys = make([]string, 0, len(overflow))
		for _, it := range overflow {
			overflowTombstoneKeys = append(overflowTombstoneKeys, it.ItemKey)
		}
		candidates = candidates[:feed.InitialLimit]
	}

	type probedCandidate struct {
		item  rss.ParsedItem
		probe core.RSSProbeResult
		err   error
		ok    bool
	}
	probed := make([]probedCandidate, len(candidates))

	if len(candidates) > 0 {
		workerCount := min(rssPollWorkers, len(candidates))
		jobs := make(chan int, len(candidates))
		for i := range candidates {
			jobs <- i
		}
		close(jobs)

		var pwg sync.WaitGroup
		for w := 0; w < workerCount; w++ {
			pwg.Add(1)
			go func() {
				defer pwg.Done()
				for idx := range jobs {
					if ctx.Err() != nil {
						return
					}
					it := candidates[idx]
					res, pErr := c.coreLib.ProbeRSSURL(ctx, it.TargetURL, c.probeFetcher, rssItemProbeBudget)
					if pErr != nil {
						if errors.Is(pErr, remote.ErrSSRFBlocked) {
							// SSRF 策略拦截属于永久拒绝，跳过该条目且不毒化健康订阅的 ETag。
							continue
						}
						// 其余探测失败（非永久 SSRF 拒绝）记录下来，避免推进 ETag/Last-Modified 导致后续 304 漏抓。
						probed[idx] = probedCandidate{item: it, err: pErr}
						continue
					}
					probed[idx] = probedCandidate{item: it, probe: res, ok: true}
				}
			}()
		}
		pwg.Wait()
	}

	if ctx.Err() != nil {
		return ctx.Err()
	}

	var addedIDs []string
	var updatedIDs []string
	var probeErrCount int
	var firstProbeErr error
	var commitErrCount int
	var firstCommitErr error
	for _, pc := range probed {
		if !pc.ok {
			if pc.err != nil {
				probeErrCount++
				if firstProbeErr == nil {
					firstProbeErr = pc.err
				}
			}
			continue
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		out, cErr := c.coreLib.CommitRSSItem(ctx, core.RSSItemCommitInput{
			FeedID:         feed.ID,
			TagID:          feed.TagID,
			ItemKey:        pc.item.ItemKey,
			ItemGUID:       pc.item.GUID,
			ItemLink:       pc.item.Link,
			TargetURL:      pc.item.TargetURL,
			Title:          pc.item.Title,
			PublishedAt:    pc.item.PublishedAt,
			FallbackWidth:  pc.item.FallbackWidth,
			FallbackHeight: pc.item.FallbackHeight,
			FallbackDurMs:  pc.item.FallbackDurMs,
			Probe:          pc.probe,
		})
		if cErr != nil {
			commitErrCount++
			if firstCommitErr == nil {
				firstCommitErr = cErr
			}
			continue
		}
		if out.Skipped {
			// 订阅在写事务期间已被停用或退订，先将此前已提交的资源变更通知前端再中止剩余条目写入。
			if len(addedIDs) > 0 || len(updatedIDs) > 0 {
				c.coreLib.EmitRSSBatchApplied(feedID, addedIDs, updatedIDs, nil)
				c.coreLib.NotifyRSSLibraryChanged(core.LibraryChangeScopeTags, append(addedIDs, updatedIDs...))
			}
			return nil
		}
		if out.Created {
			addedIDs = append(addedIDs, out.ResourceID)
		} else if out.Updated {
			updatedIDs = append(updatedIDs, out.ResourceID)
		}
	}

	if probeErrCount > 0 || commitErrCount > 0 {
		if len(addedIDs) > 0 || len(updatedIDs) > 0 {
			c.coreLib.EmitRSSBatchApplied(feedID, addedIDs, updatedIDs, nil)
		}
		firstErr := firstCommitErr
		if firstErr == nil {
			firstErr = firstProbeErr
		}
		// 部分或全部条目探测/写入失败：不推进 ETag / Last-Modified，保留下次轮询重试机会。
		now := time.Now()
		backoff := computeRSSBackoff(firstErr, feed.ConsecutiveErrors)
		c.lifecycleMu.Lock()
		c.nextRetry[feedID] = now.Add(backoff)
		c.lifecycleMu.Unlock()
		_ = c.coreLib.MarkRSSFeedPollError(ctx, feedID, firstErr.Error(), now.UnixMilli())
		return firstErr
	}

	if ctx.Err() != nil {
		return ctx.Err()
	}
	if err := c.coreLib.MarkRSSFeedPollSuccess(
		ctx,
		feedID,
		fetched.Title,
		fetched.SiteURL,
		fetched.ETag,
		fetched.LastModified,
		nowMs,
		overflowTombstoneKeys,
	); err != nil {
		return err
	}

	c.lifecycleMu.Lock()
	delete(c.nextRetry, feedID)
	c.lifecycleMu.Unlock()

	if len(addedIDs) > 0 || len(updatedIDs) > 0 {
		c.coreLib.EmitRSSBatchApplied(feedID, addedIDs, updatedIDs, nil)
		c.coreLib.NotifyRSSLibraryChanged(core.LibraryChangeScopeTags, append(addedIDs, updatedIDs...))
	}
	return nil
}

func computeRSSBackoff(err error, consecutiveErrors int) time.Duration {
	var httpErr *remote.HTTPStatusError
	if errors.As(err, &httpErr) && httpErr.RetryAfter > 0 {
		return min(httpErr.RetryAfter, rssMaxBackoffDuration)
	}
	idx := consecutiveErrors
	if idx < 0 {
		idx = 0
	}
	if idx >= len(rssBackoffSteps) {
		idx = len(rssBackoffSteps) - 1
	}
	return rssBackoffSteps[idx]
}

func deriveSuggestedTagName(feedTitle string, feedURL string) string {
	cleaned := strings.TrimSpace(feedTitle)
	if cleaned != "" {
		// 标签名去除多余空白并截断过长标题，保证可读性。
		cleaned = strings.Join(strings.Fields(cleaned), " ")
		runes := []rune(cleaned)
		if len(runes) > 32 {
			cleaned = string(runes[:32])
		}
		return cleaned
	}
	return deriveHostFallbackTag(feedURL)
}

func deriveHostFallbackTag(feedURL string) string {
	if parsed, err := url.Parse(feedURL); err == nil && parsed != nil && parsed.Hostname() != "" {
		return parsed.Hostname()
	}
	return "rss"
}

func rssStartJitter() time.Duration {
	n, err := rand.Int(rand.Reader, big.NewInt(3000))
	if err != nil {
		return 1500 * time.Millisecond
	}
	return time.Duration(1000+n.Int64()) * time.Millisecond
}
