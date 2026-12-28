package service

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"log/slog"
	"net/url"
	"strconv"
	"sync"
	"time"

	"golang.org/x/sync/singleflight"

	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/cache"
	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/feedproxy"
	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/miniflux"
	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/source"
)

const defaultRegistryTTL = 5 * time.Minute

var (
	ErrSourceDisabled          = errors.New("source feed is disabled")
	ErrSourceMigrationRequired = errors.New("source feed requires migration")
	ErrUpstreamUnavailable     = errors.New("upstream unavailable")
	ErrUpstreamError           = errors.New("upstream error")
	ErrShuttingDown            = errors.New("service shutting down")
	ErrServiceBusy             = errors.New("service busy")
	ErrInternal                = errors.New("internal error")
)

// MinifluxAPI captures the read + create-only Miniflux operations used by Service.
// PUT, PATCH, and DELETE are deliberately excluded.
type MinifluxAPI interface {
	ListFeeds(ctx context.Context) ([]miniflux.Feed, error)
	GetFeed(ctx context.Context, feedID int64) (miniflux.Feed, error)
	CreateFeed(ctx context.Context, feedURL, username, password string) (int64, error)
	ListFeedEntries(ctx context.Context, feedID int64, limit, offset int) (miniflux.EntriesPage, error)
}

type Options struct {
	Normalizer       *source.Normalizer
	Miniflux         MinifluxAPI
	L1               *cache.L1Cache
	L2               cache.L2Cache
	FeedProxyToken   string
	Secrets          []string
	CacheTTL         time.Duration
	UpstreamTimeout  time.Duration
	MaxResponseBytes int64
	MaxConcurrency   int
	RegistryTTL      time.Duration
	Logger           *slog.Logger
	Now              func() time.Time
}

type Service struct {
	normalizer       *source.Normalizer
	miniflux         MinifluxAPI
	l1               *cache.L1Cache
	l2               cache.L2Cache
	feedProxyToken   string
	secretForms      [][]byte
	secretsRaw       []string
	cacheTTL         time.Duration
	sharedTimeout    time.Duration
	maxResponseBytes int64
	sourceSem        chan struct{}
	logger           *slog.Logger
	registry         *feedRegistry

	entriesSF singleflight.Group
	ensureSF  singleflight.Group

	lifecycleMu   sync.Mutex
	closing       bool
	sharedWG      sync.WaitGroup
	serviceCtx    context.Context
	cancelService context.CancelFunc
}

type EntriesRequest struct {
	Canonical source.Canonical
	Limit     int
	Offset    int
}

type EntriesResult struct {
	Payload   []byte
	ETag      string
	Cacheable bool
}

// Public wire types (strict allowlist; never include feed_url, user_id, username, or password).
type entriesResponse struct {
	Source  string         `json:"source"`
	Feed    feedResponse   `json:"feed"`
	Entries []entryPayload `json:"entries"`
	Total   int            `json:"total"`
	Limit   int            `json:"limit"`
	Offset  int            `json:"offset"`
}

type feedResponse struct {
	ID          int64  `json:"id"`
	Title       string `json:"title"`
	SiteURL     string `json:"site_url,omitempty"`
	Description string `json:"description,omitempty"`
	Language    string `json:"language,omitempty"`
	CheckedAt   string `json:"checked_at,omitempty"`
}

type entryPayload struct {
	ID          int64              `json:"id"`
	Title       string             `json:"title"`
	URL         string             `json:"url"`
	CommentsURL string             `json:"comments_url,omitempty"`
	Author      string             `json:"author,omitempty"`
	PublishedAt string             `json:"published_at,omitempty"`
	UpdatedAt   string             `json:"updated_at,omitempty"`
	Content     string             `json:"content"`
	ReadingTime int                `json:"reading_time"`
	Language    string             `json:"language,omitempty"`
	Enclosures  []enclosurePayload `json:"enclosures"`
	Tags        []string           `json:"tags"`
}

type enclosurePayload struct {
	URL      string `json:"url"`
	MimeType string `json:"mime_type"`
	Size     int64  `json:"size"`
}

func New(opts Options) (*Service, error) {
	if opts.Normalizer == nil {
		return nil, errors.New("service normalizer is required")
	}
	if opts.Miniflux == nil {
		return nil, errors.New("service miniflux client is required")
	}
	if opts.FeedProxyToken == "" {
		return nil, errors.New("service feed proxy token is required")
	}
	if opts.CacheTTL <= 0 {
		opts.CacheTTL = 45 * time.Second
	}
	if opts.UpstreamTimeout <= 0 {
		opts.UpstreamTimeout = 60 * time.Second
	}
	if opts.MaxResponseBytes <= 0 {
		opts.MaxResponseBytes = 10 << 20
	}
	if opts.MaxConcurrency <= 0 {
		opts.MaxConcurrency = 2
	}
	regTTL := opts.RegistryTTL
	if regTTL <= 0 {
		regTTL = defaultRegistryTTL
	}
	logger := opts.Logger
	if logger == nil {
		logger = slog.Default()
	}

	serviceCtx, cancelService := context.WithCancel(context.Background())

	rawSecrets := make([]string, 0, len(opts.Secrets))
	for _, s := range opts.Secrets {
		if s != "" {
			rawSecrets = append(rawSecrets, s)
		}
	}

	return &Service{
		normalizer:       opts.Normalizer,
		miniflux:         opts.Miniflux,
		l1:               opts.L1,
		l2:               opts.L2,
		feedProxyToken:   opts.FeedProxyToken,
		secretsRaw:       rawSecrets,
		secretForms:      buildSecretForms(rawSecrets),
		cacheTTL:         opts.CacheTTL,
		sharedTimeout:    opts.UpstreamTimeout + 5*time.Second,
		maxResponseBytes: opts.MaxResponseBytes,
		sourceSem:        make(chan struct{}, opts.MaxConcurrency),
		logger:           logger,
		registry:         newFeedRegistry(regTTL, opts.Now),
		serviceCtx:       serviceCtx,
		cancelService:    cancelService,
	}, nil
}

// BeginShutdown stops accepting new shared singleflight tasks.
func (s *Service) BeginShutdown() {
	s.lifecycleMu.Lock()
	s.closing = true
	s.lifecycleMu.Unlock()
}

// CancelInFlight cancels the lifecycle context for shared upstream work.
func (s *Service) CancelInFlight() {
	s.cancelService()
}

// WaitShutdown waits for in-flight shared tasks up to ctx deadline.
func (s *Service) WaitShutdown(ctx context.Context) bool {
	s.BeginShutdown()
	done := make(chan struct{})
	go func() {
		s.sharedWG.Wait()
		close(done)
	}()
	select {
	case <-done:
		return true
	case <-ctx.Done():
		return false
	}
}

func (s *Service) GetEntries(ctx context.Context, req EntriesRequest) (EntriesResult, error) {
	cacheKey := req.Canonical.Key + "\n" + strconv.Itoa(req.Limit) + "\n" + strconv.Itoa(req.Offset)
	cacheable := req.Offset == 0 && req.Limit <= 100

	if cacheable && s.l1 != nil {
		if item, ok := s.l1.Get(cacheKey); ok {
			return EntriesResult{Payload: item.Payload, ETag: item.ETag, Cacheable: true}, nil
		}
	}

	if cacheable && s.l2 != nil {
		if payload, ok, err := s.l2.Get(ctx, cacheKey); err != nil {
			if !errors.Is(err, cache.ErrCircuitOpen) && !errors.Is(err, cache.ErrL2Busy) {
				s.logger.Warn("l2_get_error")
			}
		} else if ok {
			etag := computeETag(payload)
			if s.l1 != nil {
				s.l1.Set(cacheKey, cache.Item{Payload: payload, ETag: etag})
			}
			return EntriesResult{Payload: payload, ETag: etag, Cacheable: true}, nil
		}
	}

	val, err := s.doShared(ctx, cacheKey, func(taskCtx context.Context) (EntriesResult, error) {
		select {
		case s.sourceSem <- struct{}{}:
			defer func() { <-s.sourceSem }()
		default:
			return EntriesResult{}, ErrServiceBusy
		}

		res, fetchErr := s.fetchAndBuild(taskCtx, req, cacheable)
		if fetchErr != nil {
			return EntriesResult{}, fetchErr
		}

		if cacheable {
			if s.l1 != nil {
				s.l1.Set(cacheKey, cache.Item{Payload: res.Payload, ETag: res.ETag})
			}
			if s.l2 != nil {
				if setErr := s.l2.Set(taskCtx, cacheKey, res.Payload, s.cacheTTL); setErr != nil {
					if !errors.Is(setErr, cache.ErrCircuitOpen) && !errors.Is(setErr, cache.ErrL2Busy) {
						s.logger.Warn("l2_set_error")
					}
				}
			}
		}
		return res, nil
	})
	if err != nil {
		return EntriesResult{}, err
	}
	return val, nil
}

func (s *Service) doShared(ctx context.Context, key string, fn func(context.Context) (EntriesResult, error)) (EntriesResult, error) {
	s.lifecycleMu.Lock()
	if s.closing {
		s.lifecycleMu.Unlock()
		return EntriesResult{}, ErrShuttingDown
	}
	s.sharedWG.Add(1)
	s.lifecycleMu.Unlock()

	ch := s.entriesSF.DoChan(key, func() (res any, err error) {
		defer func() {
			if recovered := recover(); recovered != nil {
				s.logger.Error("shared_task_panic_recovered", "panic_type", fmt.Sprintf("%T", recovered))
				res = nil
				err = ErrInternal
			}
		}()
		taskCtx, cancel := context.WithTimeout(s.serviceCtx, s.sharedTimeout)
		defer cancel()
		return fn(taskCtx)
	})

	select {
	case out := <-ch:
		s.sharedWG.Done()
		if out.Err != nil {
			return EntriesResult{}, out.Err
		}
		return out.Val.(EntriesResult), nil
	case <-ctx.Done():
		go func() {
			<-ch
			s.sharedWG.Done()
		}()
		return EntriesResult{}, ctx.Err()
	}
}

func (s *Service) fetchAndBuild(ctx context.Context, req EntriesRequest, cacheable bool) (EntriesResult, error) {
	feed, err := s.ensureFeed(ctx, req.Canonical)
	if err != nil {
		return EntriesResult{}, err
	}

	page, err := s.miniflux.ListFeedEntries(ctx, feed.ID, req.Limit, req.Offset)
	if err != nil {
		return EntriesResult{}, s.mapMinifluxError("list_entries", err)
	}

	// Media proxy boundary check (fail-closed) and strict field allowlisting.
	entries := make([]entryPayload, 0, len(page.Entries))
	for _, e := range page.Entries {
		if s.normalizer.ContainsMinifluxOrigin(e.Content) {
			s.logger.Warn("media_proxy_origin_blocked", "feed_id", feed.ID, "entry_id", e.ID, "field", "content")
			return EntriesResult{}, ErrUpstreamError
		}
		enclosures := make([]enclosurePayload, 0, len(e.Enclosures))
		for _, enc := range e.Enclosures {
			if s.normalizer.MatchesMinifluxOrigin(enc.URL) || s.normalizer.ContainsMinifluxOrigin(enc.URL) {
				s.logger.Warn("media_proxy_origin_blocked", "feed_id", feed.ID, "entry_id", e.ID, "field", "enclosure_url")
				return EntriesResult{}, ErrUpstreamError
			}
			enclosures = append(enclosures, enclosurePayload{
				URL:      enc.URL,
				MimeType: enc.MimeType,
				Size:     enc.Size,
			})
		}
		tags := make([]string, 0, len(e.Tags))
		tags = append(tags, e.Tags...)

		ep := entryPayload{
			ID:          e.ID,
			Title:       e.Title,
			URL:         e.URL,
			CommentsURL: e.CommentsURL,
			Author:      e.Author,
			Content:     e.Content,
			ReadingTime: e.ReadingTime,
			Language:    e.Language,
			Enclosures:  enclosures,
			Tags:        tags,
		}
		if !e.PublishedAt.IsZero() {
			ep.PublishedAt = e.PublishedAt.UTC().Format(time.RFC3339)
		}
		if !e.ChangedAt.IsZero() {
			ep.UpdatedAt = e.ChangedAt.UTC().Format(time.RFC3339)
		}
		entries = append(entries, ep)
	}

	feedResp := feedResponse{
		ID:          feed.ID,
		Title:       feed.Title,
		Description: feed.Description,
		Language:    feed.Language,
	}
	if !s.normalizer.ShouldOmitSiteURL(feed.SiteURL, s.secretsRaw) {
		feedResp.SiteURL = feed.SiteURL
	}
	if !feed.CheckedAt.IsZero() {
		feedResp.CheckedAt = feed.CheckedAt.UTC().Format(time.RFC3339)
	}

	respObj := entriesResponse{
		Source:  req.Canonical.PublicURL,
		Feed:    feedResp,
		Entries: entries,
		Total:   page.Total,
		Limit:   req.Limit,
		Offset:  req.Offset,
	}

	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(respObj); err != nil {
		return EntriesResult{}, ErrInternal
	}
	payload := bytes.TrimSuffix(buf.Bytes(), []byte("\n"))

	if int64(len(payload)) > s.maxResponseBytes {
		s.logger.Warn("response_payload_too_large", "feed_id", feed.ID, "bytes", len(payload))
		return EntriesResult{}, ErrUpstreamError
	}

	if containsAnyBytes(payload, s.secretForms) {
		s.logger.Warn("response_secret_reflection_blocked", "feed_id", feed.ID)
		return EntriesResult{}, ErrUpstreamError
	}

	return EntriesResult{
		Payload:   payload,
		ETag:      computeETag(payload),
		Cacheable: cacheable,
	}, nil
}

func (s *Service) ensureFeed(ctx context.Context, canon source.Canonical) (feedCandidate, error) {
	v, err, _ := s.ensureSF.Do(canon.Key, func() (any, error) {
		return s.ensureFeedLocked(ctx, canon)
	})
	if err != nil {
		return feedCandidate{}, err
	}
	return v.(feedCandidate), nil
}

func (s *Service) ensureFeedLocked(ctx context.Context, canon source.Canonical) (feedCandidate, error) {
	res := s.registry.lookup(canon.Key)
	if res.fresh {
		cand, found, err := s.resolveFromLookup(ctx, canon.Key, res)
		if err != nil || found {
			return cand, err
		}
	}

	// Refresh registry on miss or stale snapshot.
	if err := s.refreshRegistry(ctx); err != nil {
		return feedCandidate{}, err
	}
	res = s.registry.lookup(canon.Key)
	cand, found, err := s.resolveFromLookup(ctx, canon.Key, res)
	if err != nil || found {
		return cand, err
	}

	// Create new canonical feed pointing to internal feed proxy (never contains RSSHUB_ACCESS_KEY).
	feedID, err := s.miniflux.CreateFeed(ctx, canon.FeedURL, feedproxy.BasicAuthUsername, s.feedProxyToken)
	if err != nil {
		// On create failure (possible duplicate/race), refresh once and re-check.
		if refreshErr := s.refreshRegistry(ctx); refreshErr == nil {
			res = s.registry.lookup(canon.Key)
			cand, found, resolveErr := s.resolveFromLookup(ctx, canon.Key, res)
			if resolveErr != nil {
				return feedCandidate{}, resolveErr
			}
			if found {
				return cand, nil
			}
		}
		return feedCandidate{}, s.mapMinifluxError("create_feed", err)
	}

	created, err := s.miniflux.GetFeed(ctx, feedID)
	if err != nil {
		return feedCandidate{}, s.mapMinifluxError("get_feed", err)
	}

	cls, parsed, parseErr := s.normalizer.ParseFeedURL(created.FeedURL)
	if parseErr != nil || cls != source.FeedCanonical || parsed.Key != canon.Key {
		s.logger.Warn("created_feed_url_mismatch", "feed_id", created.ID)
		return feedCandidate{}, ErrUpstreamError
	}

	cand = feedCandidate{
		ID:             created.ID,
		Title:          created.Title,
		SiteURL:        created.SiteURL,
		Description:    created.Description,
		Language:       created.Language,
		CheckedAt:      created.CheckedAt,
		Disabled:       created.Disabled,
		ExactCanonical: created.FeedURL == canon.FeedURL,
	}
	s.registry.upsertCanonical(canon.Key, cand)
	if cand.Disabled {
		return feedCandidate{}, ErrSourceDisabled
	}
	return cand, nil
}

func (s *Service) resolveFromLookup(ctx context.Context, key string, res lookupResult) (feedCandidate, bool, error) {
	if res.hasLegacy {
		return feedCandidate{}, false, ErrSourceMigrationRequired
	}
	if len(res.candidates) == 0 {
		return feedCandidate{}, false, nil
	}

	enabled := make([]feedCandidate, 0, len(res.candidates))
	for _, c := range res.candidates {
		if !c.Disabled {
			enabled = append(enabled, c)
		}
	}
	if len(enabled) == 0 {
		return feedCandidate{}, false, ErrSourceDisabled
	}
	if len(enabled) == 1 {
		return enabled[0], true, nil
	}

	if res.hasChosenID {
		for _, c := range enabled {
			if c.ID == res.chosenID {
				return c, true, nil
			}
		}
	}

	chosen, err := s.selectBestCandidate(ctx, enabled)
	if err != nil {
		return feedCandidate{}, false, err
	}
	s.registry.setChosenIfGeneration(res.generation, key, chosen.ID)
	s.logger.Warn("multiple_canonical_feeds_selected", "candidate_count", len(enabled), "chosen_feed_id", chosen.ID)
	return chosen, true, nil
}

func (s *Service) selectBestCandidate(ctx context.Context, enabled []feedCandidate) (feedCandidate, error) {
	type scored struct {
		cand  feedCandidate
		total int
	}
	var best scored
	hasBest := false

	for _, c := range enabled {
		page, err := s.miniflux.ListFeedEntries(ctx, c.ID, 1, 0)
		if err != nil {
			return feedCandidate{}, s.mapMinifluxError("count_entries", err)
		}
		cur := scored{cand: c, total: page.Total}
		if !hasBest || isBetterCandidate(cur.cand, cur.total, best.cand, best.total) {
			best = cur
			hasBest = true
		}
	}
	return best.cand, nil
}

func isBetterCandidate(a feedCandidate, aTotal int, b feedCandidate, bTotal int) bool {
	if aTotal != bTotal {
		return aTotal > bTotal
	}
	if a.ExactCanonical != b.ExactCanonical {
		return a.ExactCanonical
	}
	if !a.CheckedAt.Equal(b.CheckedAt) {
		return a.CheckedAt.After(b.CheckedAt)
	}
	return a.ID > b.ID
}

func (s *Service) refreshRegistry(ctx context.Context) error {
	expectedGen := s.registry.currentGeneration()
	feeds, err := s.miniflux.ListFeeds(ctx)
	if err != nil {
		return s.mapMinifluxError("list_feeds", err)
	}

	candidates := make(map[string][]feedCandidate)
	legacyKeys := make(map[string]int)
	ignoredCount := 0
	legacyCount := 0

	for _, f := range feeds {
		cls, canon, parseErr := s.normalizer.ParseFeedURL(f.FeedURL)
		if parseErr != nil || cls == source.FeedIgnored {
			ignoredCount++
			continue
		}
		if cls == source.FeedLegacy {
			legacyKeys[canon.Key]++
			legacyCount++
			continue
		}
		candidates[canon.Key] = append(candidates[canon.Key], feedCandidate{
			ID:             f.ID,
			Title:          f.Title,
			SiteURL:        f.SiteURL,
			Description:    f.Description,
			Language:       f.Language,
			CheckedAt:      f.CheckedAt,
			Disabled:       f.Disabled,
			ExactCanonical: f.FeedURL == canon.FeedURL,
		})
	}

	if ignoredCount > 0 {
		s.logger.Warn("registry_ignored_feeds", "count", ignoredCount)
	}
	if legacyCount > 0 {
		s.logger.Warn("registry_legacy_feeds_detected", "count", legacyCount)
	}

	s.registry.replaceIfUnchanged(expectedGen, candidates, legacyKeys)
	return nil
}

func (s *Service) mapMinifluxError(action string, err error) error {
	if errors.Is(err, miniflux.ErrUnavailable) {
		s.logger.Warn("miniflux_unavailable", "action", action)
		return ErrUpstreamUnavailable
	}
	if errors.Is(err, miniflux.ErrResponseTooLarge) {
		s.logger.Warn("miniflux_response_too_large", "action", action)
		return ErrUpstreamError
	}
	var upErr *miniflux.UpstreamError
	if errors.As(err, &upErr) {
		s.logger.Warn("miniflux_upstream_error", "action", action, "status", upErr.Status, "reason", upErr.Reason)
		return ErrUpstreamError
	}
	s.logger.Warn("miniflux_error", "action", action)
	return ErrUpstreamError
}

func computeETag(payload []byte) string {
	sum := sha256.Sum256(payload)
	return `"` + hex.EncodeToString(sum[:16]) + `"`
}

func buildSecretForms(secrets []string) [][]byte {
	seen := make(map[string]struct{}, len(secrets)*3)
	var out [][]byte
	add := func(s string) {
		if s == "" {
			return
		}
		if _, exists := seen[s]; exists {
			return
		}
		seen[s] = struct{}{}
		out = append(out, []byte(s))
	}
	for _, secret := range secrets {
		if secret == "" {
			continue
		}
		add(secret)
		add(url.QueryEscape(secret))
		add(url.PathEscape(secret))
		add(html.EscapeString(secret))
		// JSON-escaped form (e.g., for quotes, backslashes, control chars, or non-ASCII).
		if encoded, err := json.Marshal(secret); err == nil && len(encoded) >= 2 {
			add(string(encoded[1 : len(encoded)-1]))
		}
		// HTML-safe JSON escaped variant just in case upstream encodes < > &.
		var buf bytes.Buffer
		enc := json.NewEncoder(&buf)
		enc.SetEscapeHTML(true)
		if err := enc.Encode(secret); err == nil {
			trimmed := bytes.TrimSuffix(buf.Bytes(), []byte("\n"))
			if len(trimmed) >= 2 {
				add(string(trimmed[1 : len(trimmed)-1]))
			}
		}
	}
	return out
}

func containsAnyBytes(body []byte, forms [][]byte) bool {
	for _, f := range forms {
		if bytes.Contains(body, f) {
			return true
		}
	}
	return false
}
