package mcp

import (
	"context"
	"strings"

	mcpSDK "github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
)

func toRSSFeedDTO(v core.RSSFeedView) RSSFeedDTO {
	lastError := ""
	if v.LastError != nil {
		lastError = *v.LastError
	}
	var lastPolledAt int64
	if v.LastPolledAt != nil {
		lastPolledAt = *v.LastPolledAt
	}
	return RSSFeedDTO{
		FeedID:            v.ID,
		FeedURL:           redactURLUserinfo(v.FeedURL),
		Title:             v.Title,
		SiteURL:           redactURLUserinfo(v.SiteURL),
		TagID:             v.TagID,
		TagName:           v.TagName,
		TagColor:          string(v.TagColor),
		Enabled:           v.Enabled,
		PollIntervalSec:   v.PollIntervalSec,
		InitialLimit:      v.InitialLimit,
		Status:            string(v.Status),
		LastError:         lastError,
		ConsecutiveErrors: v.ConsecutiveErrors,
		LastPolledAt:      lastPolledAt,
		ItemCount:         v.ResourceCount,
		CreatedAt:         v.CreatedAt,
	}
}

func registerRSSTools(
	srv *mcpSDK.Server,
	rssCoord RSSCoordinator,
	heavySem chan struct{},
	logf func(format string, args ...any),
) {
	if rssCoord == nil {
		return
	}

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "rss_list_feeds",
		Description: "List all configured RSS/Atom/JSON Feed subscriptions with status, protected tag info, poll interval, and imported item count.",
		Annotations: readOnlyAnnotations("List RSS Feeds"),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, _ RSSListFeedsInput) (*mcpSDK.CallToolResult, RSSListFeedsOutput, error) {
		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		views, err := rssCoord.ListRSSFeeds(callCtx)
		if err != nil {
			return mapToolError[RSSListFeedsOutput](err, logf)
		}
		feeds := make([]RSSFeedDTO, len(views))
		for i, v := range views {
			feeds[i] = toRSSFeedDTO(v)
		}
		return nil, RSSListFeedsOutput{Feeds: feeds}, nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "rss_preview_feed",
		Description: "Preview an RSS, Atom, or JSON Feed URL before subscribing: validates SSRF-safe reachability, parses feed title and item count, and checks suggested tag name conflicts.",
		Annotations: makeAnnotations("Preview RSS Feed", true, false, true, true),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in RSSPreviewFeedInput) (*mcpSDK.CallToolResult, RSSFeedPreviewDTO, error) {
		if strings.TrimSpace(in.FeedURL) == "" {
			return toolErrorResult("invalid_argument", "feedUrl is required", nil), RSSFeedPreviewDTO{}, nil
		}
		release, ok := acquireHeavySem(heavySem)
		if !ok {
			return toolErrorResult("overloaded", "too many concurrent heavy operations; retry shortly", nil), RSSFeedPreviewDTO{}, nil
		}
		defer release()

		callCtx, cancel := context.WithTimeout(ctx, longToolCallTimeout)
		defer cancel()

		preview, err := rssCoord.PreviewRSSFeed(callCtx, in.FeedURL)
		if err != nil {
			return mapToolError[RSSFeedPreviewDTO](err, logf)
		}
		return nil, RSSFeedPreviewDTO{
			FeedURL:          redactURLUserinfo(preview.FeedURL),
			Title:            preview.Title,
			SiteURL:          redactURLUserinfo(preview.SiteURL),
			ItemCount:        preview.ItemCount,
			SuggestedTagName: preview.SuggestedTagName,
			ExistingTag:      preview.ExistingTag,
			TagConflict:      preview.TagConflict,
		}, nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "rss_add_feed",
		Description: "Subscribe to an RSS/Atom/JSON Feed URL, bind a protected semantic tag (auto-derived if tagName omitted), and start the initial backfill asynchronously.",
		Annotations: makeAnnotations("Add RSS Feed", false, false, false, true),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in RSSAddFeedInput) (*mcpSDK.CallToolResult, RSSFeedDTO, error) {
		if strings.TrimSpace(in.FeedURL) == "" {
			return toolErrorResult("invalid_argument", "feedUrl is required", nil), RSSFeedDTO{}, nil
		}
		if in.PollIntervalSec < 0 || (in.PollIntervalSec > 0 && in.PollIntervalSec < 60) {
			return toolErrorResult("invalid_argument", "pollIntervalSec must be >= 60 when specified", nil), RSSFeedDTO{}, nil
		}
		if in.InitialLimit < 0 || in.InitialLimit > 200 {
			return toolErrorResult("invalid_argument", "initialLimit must be between 1 and 200 when specified", nil), RSSFeedDTO{}, nil
		}

		release, ok := acquireHeavySem(heavySem)
		if !ok {
			return toolErrorResult("overloaded", "too many concurrent heavy operations; retry shortly", nil), RSSFeedDTO{}, nil
		}
		defer release()

		callCtx, cancel := context.WithTimeout(ctx, longToolCallTimeout)
		defer cancel()

		view, err := rssCoord.AddRSSFeed(callCtx, core.AddRSSFeedInput{
			FeedURL:         in.FeedURL,
			TagName:         in.TagName,
			PollIntervalSec: in.PollIntervalSec,
			InitialLimit:    in.InitialLimit,
		})
		if err != nil {
			return mapToolError[RSSFeedDTO](err, logf)
		}
		return nil, toRSSFeedDTO(view), nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "rss_remove_feed",
		Description: "Unsubscribe from an RSS feed and unprotect its tag. By default (removeUnedited=false) all imported resources are kept; setting removeUnedited=true removes unedited RSS-only resources exclusively owned by this feed.",
		Annotations: makeAnnotations("Remove RSS Feed", false, true, false, false),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in RSSRemoveFeedInput) (*mcpSDK.CallToolResult, RSSRemoveFeedOutput, error) {
		feedID := strings.TrimSpace(in.FeedID)
		if feedID == "" {
			return toolErrorResult("invalid_argument", "feedId is required", nil), RSSRemoveFeedOutput{}, nil
		}
		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		removedIDs, err := rssCoord.RemoveRSSFeed(callCtx, feedID, in.RemoveUnedited)
		if err != nil {
			return mapToolError[RSSRemoveFeedOutput](err, logf)
		}
		if removedIDs == nil {
			removedIDs = []string{}
		}
		return nil, RSSRemoveFeedOutput{
			FeedID:             feedID,
			RemovedResourceIDs: removedIDs,
		}, nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "rss_set_feed_enabled",
		Description: "Enable or disable background polling for an RSS feed subscription.",
		Annotations: makeAnnotations("Set RSS Feed Enabled", false, false, true, false),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in RSSSetFeedEnabledInput) (*mcpSDK.CallToolResult, RSSFeedDTO, error) {
		feedID := strings.TrimSpace(in.FeedID)
		if feedID == "" {
			return toolErrorResult("invalid_argument", "feedId is required", nil), RSSFeedDTO{}, nil
		}
		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		view, err := rssCoord.SetRSSFeedEnabled(callCtx, feedID, in.Enabled)
		if err != nil {
			return mapToolError[RSSFeedDTO](err, logf)
		}
		return nil, toRSSFeedDTO(view), nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "rss_refresh_feed",
		Description: "Immediately poll an RSS feed subscription for new items and return the updated feed status.",
		Annotations: makeAnnotations("Refresh RSS Feed", false, false, true, true),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in RSSRefreshFeedInput) (*mcpSDK.CallToolResult, RSSFeedDTO, error) {
		feedID := strings.TrimSpace(in.FeedID)
		if feedID == "" {
			return toolErrorResult("invalid_argument", "feedId is required", nil), RSSFeedDTO{}, nil
		}

		release, ok := acquireHeavySem(heavySem)
		if !ok {
			return toolErrorResult("overloaded", "too many concurrent heavy operations; retry shortly", nil), RSSFeedDTO{}, nil
		}
		defer release()

		callCtx, cancel := context.WithTimeout(ctx, longToolCallTimeout)
		defer cancel()

		view, err := rssCoord.RefreshRSSFeed(callCtx, feedID)
		if err != nil {
			return mapToolError[RSSFeedDTO](err, logf)
		}
		return nil, toRSSFeedDTO(view), nil
	})
}
