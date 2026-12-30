package catalog

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/source"
)

var defaultBackoffSchedule = []time.Duration{
	30 * time.Second,
	2 * time.Minute,
	10 * time.Minute,
	30 * time.Minute,
}

type Options struct {
	Normalizer       *source.Normalizer
	RSSHubBaseURL    string
	RSSHubAccessKey  string
	SeedDir          string
	RefreshInterval  time.Duration
	NamespaceMaxByte int64
	NamespaceTimeout time.Duration
	MaxResponseBytes int64
	Secrets          []string
	ActiveSources    ActiveSourcesProvider
	Logger           *slog.Logger
	// Optional test hook to inject a custom namespace fetcher function.
	FetchNamespace func(ctx context.Context) ([]rawEntry, error)
}

type mergedSnapshot struct {
	rsshubGen   uint64
	minifluxGen uint64
	entries     []indexedEntry // pre-sorted in default order
}

// Service manages the in-memory source discovery catalog combining curated seeds,
// active Miniflux canonical feeds, and periodic RSSHub /api/namespace snapshots.
type Service struct {
	normalizer       *source.Normalizer
	secretsRaw       []string
	secretForms      [][]byte
	maxResponseBytes int64
	refreshInterval  time.Duration
	activeSources    ActiveSourcesProvider
	fetchNamespace   func(ctx context.Context) ([]rawEntry, error)
	logger           *slog.Logger

	seeds []rawEntry

	rsshubMu      sync.RWMutex
	rsshubEntries []rawEntry
	rsshubGen     uint64

	mergedMu        sync.RWMutex
	merged          *mergedSnapshot
	lastMinifluxGen uint64
	lastMiniflux    []ActiveSource

	lifecycleMu sync.Mutex
	started     bool
	closed      bool
	bgCtx       context.Context
	bgCancel    context.CancelFunc
	wg          sync.WaitGroup
}

func New(opts Options) (*Service, error) {
	if opts.Normalizer == nil {
		return nil, errors.New("catalog normalizer is required")
	}
	logger := opts.Logger
	if logger == nil {
		logger = slog.Default()
	}
	refreshInterval := opts.RefreshInterval
	if refreshInterval <= 0 {
		refreshInterval = 6 * time.Hour
	}
	maxResp := opts.MaxResponseBytes
	if maxResp <= 0 || maxResp > maxSourcesRespBytes {
		maxResp = maxSourcesRespBytes
	}

	secretForms := source.BuildSecretForms(opts.Secrets)
	seeds, err := loadSeeds(opts.Normalizer, opts.SeedDir, opts.Secrets, secretForms)
	if err != nil {
		return nil, err
	}

	fetchFn := opts.FetchNamespace
	if fetchFn == nil {
		fetcher := newNamespaceFetcher(namespaceFetcherOptions{
			RSSHubBaseURL: opts.RSSHubBaseURL,
			AccessKey:     opts.RSSHubAccessKey,
			Timeout:       opts.NamespaceTimeout,
			MaxBytes:      opts.NamespaceMaxByte,
			Normalizer:    opts.Normalizer,
			SecretsRaw:    opts.Secrets,
			SecretForms:   secretForms,
			Logger:        logger,
		})
		fetchFn = fetcher.Fetch
	}

	bgCtx, bgCancel := context.WithCancel(context.Background())

	s := &Service{
		normalizer:       opts.Normalizer,
		secretsRaw:       opts.Secrets,
		secretForms:      secretForms,
		maxResponseBytes: maxResp,
		refreshInterval:  refreshInterval,
		activeSources:    opts.ActiveSources,
		fetchNamespace:   fetchFn,
		logger:           logger,
		seeds:            seeds,
		bgCtx:            bgCtx,
		bgCancel:         bgCancel,
	}

	// Build initial seed-only snapshot eagerly so the first request is instant.
	s.merged = s.buildMergedSnapshot(0, 0, nil, nil)
	return s, nil
}

// Start launches the asynchronous RSSHub namespace refresh loop.
// Calling Start multiple times or after CancelInFlight is a safe no-op.
func (s *Service) Start() {
	s.lifecycleMu.Lock()
	if s.started || s.closed {
		s.lifecycleMu.Unlock()
		return
	}
	s.started = true
	s.wg.Add(1)
	s.lifecycleMu.Unlock()

	go s.refreshLoop()
}

// CancelInFlight cancels background refresh work and prevents future Start calls.
func (s *Service) CancelInFlight() {
	s.lifecycleMu.Lock()
	s.closed = true
	s.lifecycleMu.Unlock()
	s.bgCancel()
}

// WaitShutdown waits for the background refresh loop to exit up to ctx deadline.
func (s *Service) WaitShutdown(ctx context.Context) bool {
	s.CancelInFlight()
	done := make(chan struct{})
	go func() {
		s.wg.Wait()
		close(done)
	}()
	select {
	case <-done:
		return true
	case <-ctx.Done():
		return false
	}
}

func (s *Service) refreshLoop() {
	defer s.wg.Done()
	defer func() {
		if rec := recover(); rec != nil {
			s.logger.Error("catalog_refresh_loop_panic")
		}
	}()

	failures := 0
	for {
		if s.bgCtx.Err() != nil {
			return
		}
		if s.refreshOnce(s.bgCtx) {
			failures = 0
		} else {
			failures++
		}

		delay := s.nextRefreshDelay(failures)
		timer := time.NewTimer(delay)
		select {
		case <-s.bgCtx.Done():
			timer.Stop()
			return
		case <-timer.C:
		}
	}
}

func (s *Service) nextRefreshDelay(failures int) time.Duration {
	if failures <= 0 {
		return s.refreshInterval
	}
	idx := failures - 1
	if idx >= len(defaultBackoffSchedule) {
		idx = len(defaultBackoffSchedule) - 1
	}
	d := defaultBackoffSchedule[idx]
	if d > s.refreshInterval {
		return s.refreshInterval
	}
	return d
}

func (s *Service) refreshOnce(ctx context.Context) bool {
	entries, err := s.fetchNamespace(ctx)
	if err != nil {
		if ctx.Err() == nil {
			s.logger.Warn("catalog_rsshub_refresh_failed", "reason", err.Error())
		}
		return false
	}

	s.rsshubMu.Lock()
	s.rsshubEntries = entries
	s.rsshubGen++
	gen := s.rsshubGen
	s.rsshubMu.Unlock()

	s.logger.Info("catalog_rsshub_refresh_succeeded", "routes", len(entries), "generation", gen)
	return true
}

func (s *Service) SearchSources(ctx context.Context, req SearchRequest) (SearchResult, error) {
	tokens, err := ParseQuery(req.Query)
	if err != nil {
		return SearchResult{}, err
	}

	snap := s.currentSnapshot(ctx)

	var matched []indexedEntry
	if len(tokens) == 0 {
		matched = snap.entries
	} else {
		matched = searchSnapshot(snap.entries, tokens)
	}

	total := len(matched)
	limit := req.Limit
	if limit <= 0 {
		limit = 20
	}
	offset := req.Offset
	if offset < 0 {
		offset = 0
	}

	var page []SourceCard
	if offset < total {
		end := offset + limit
		if end > total {
			end = total
		}
		page = make([]SourceCard, 0, end-offset)
		for _, item := range matched[offset:end] {
			page = append(page, item.card)
		}
	} else {
		page = []SourceCard{}
	}

	resp := sourcesResponse{
		Sources: page,
		Total:   total,
		Limit:   limit,
		Offset:  offset,
		HasMore: len(page) > 0 && offset+len(page) < total,
	}

	payload, err := encodeJSON(resp)
	if err != nil {
		return SearchResult{}, ErrUpstreamError
	}
	if int64(len(payload)) > s.maxResponseBytes {
		s.logger.Warn("catalog_response_too_large", "bytes", len(payload))
		return SearchResult{}, ErrUpstreamError
	}
	if source.ContainsAnySecret(payload, s.secretForms) || s.normalizer.ContainsMinifluxOrigin(string(payload)) {
		s.logger.Warn("catalog_response_safety_guard_triggered")
		return SearchResult{}, ErrUpstreamError
	}

	return SearchResult{
		Payload: payload,
		ETag:    computeETag(payload),
	}, nil
}

func (s *Service) currentSnapshot(ctx context.Context) *mergedSnapshot {
	s.rsshubMu.RLock()
	rsshubGen := s.rsshubGen
	s.rsshubMu.RUnlock()

	var minifluxSources []ActiveSource
	var minifluxGen uint64
	if s.activeSources != nil {
		minifluxSources, minifluxGen = s.activeSources(ctx)
	}

	s.mergedMu.RLock()
	cur := s.merged
	s.mergedMu.RUnlock()

	if cur != nil && cur.rsshubGen >= rsshubGen && cur.minifluxGen >= minifluxGen {
		return cur
	}

	s.mergedMu.Lock()
	defer s.mergedMu.Unlock()

	if minifluxGen > s.lastMinifluxGen {
		s.lastMinifluxGen = minifluxGen
		s.lastMiniflux = minifluxSources
	}

	s.rsshubMu.RLock()
	latestRSSHubGen := s.rsshubGen
	latestRSSHubEntries := s.rsshubEntries
	s.rsshubMu.RUnlock()

	if s.merged != nil && s.merged.rsshubGen >= latestRSSHubGen && s.merged.minifluxGen >= s.lastMinifluxGen {
		return s.merged
	}
	s.merged = s.buildMergedSnapshot(latestRSSHubGen, s.lastMinifluxGen, s.lastMiniflux, latestRSSHubEntries)
	return s.merged
}

func (s *Service) buildMergedSnapshot(
	rsshubGen uint64,
	minifluxGen uint64,
	minifluxSources []ActiveSource,
	rsshubEntries []rawEntry,
) *mergedSnapshot {
	bySource := make(map[string]rawEntry, len(s.seeds)+len(minifluxSources)+len(rsshubEntries))

	// Layer 1 (lowest priority): RSSHub namespace routes.
	for _, entry := range rsshubEntries {
		bySource[entry.Source] = entry
	}

	// Layer 2 (medium priority): active canonical Miniflux feeds.
	droppedMiniflux := 0
	for _, mf := range minifluxSources {
		canon, err := s.normalizer.ParseClientSource(mf.Source)
		if err != nil {
			continue
		}
		title := strings.TrimSpace(mf.Title)
		if title == "" {
			title = canon.Key
		}
		entry := rawEntry{
			Source:      canon.Key,
			Title:       title,
			Description: normalizeDescription(mf.Description),
			Platform:    normalizePlatform(mf.Platform, canon.Path),
			SiteURL:     normalizeSiteURL(mf.SiteURL, s.normalizer, s.secretsRaw, s.secretForms),
			Tier:        tierMiniflux,
		}
		if !isSafeEntryFields(entry, s.normalizer, s.secretForms) {
			droppedMiniflux++
			continue
		}
		if existing, ok := bySource[canon.Key]; ok {
			bySource[canon.Key] = mergeRawEntry(entry, existing)
		} else {
			bySource[canon.Key] = entry
		}
	}
	if droppedMiniflux > 0 {
		s.logger.Warn("catalog_miniflux_dropped_unsafe_entries", "count", droppedMiniflux)
	}

	// Layer 3 (highest priority): curated seeds.
	for _, seed := range s.seeds {
		if existing, ok := bySource[seed.Source]; ok {
			bySource[seed.Source] = mergeRawEntry(seed, existing)
		} else {
			bySource[seed.Source] = seed
		}
	}

	indexed := make([]indexedEntry, 0, len(bySource))
	for _, raw := range bySource {
		indexed = append(indexed, buildIndexedEntry(raw))
	}

	sort.Slice(indexed, func(i, j int) bool {
		if indexed[i].baseScore != indexed[j].baseScore {
			return indexed[i].baseScore > indexed[j].baseScore
		}
		return indexed[i].card.Source < indexed[j].card.Source
	})

	return &mergedSnapshot{
		rsshubGen:   rsshubGen,
		minifluxGen: minifluxGen,
		entries:     indexed,
	}
}

func mergeRawEntry(high, low rawEntry) rawEntry {
	out := high
	if out.Title == "" {
		out.Title = low.Title
	}
	if out.Description == "" {
		out.Description = low.Description
	}
	if out.Platform == "" {
		out.Platform = low.Platform
	}
	if out.SiteURL == "" {
		out.SiteURL = low.SiteURL
	}
	combined := make([]string, 0, len(high.Aliases)+len(low.Aliases)+2)
	combined = append(combined, high.Aliases...)
	combined = append(combined, low.Aliases...)
	if low.Title != "" && !strings.EqualFold(low.Title, high.Title) {
		combined = append(combined, low.Title)
	}
	out.Aliases = dedupeNonEmptyStrings(combined)
	return out
}

func buildIndexedEntry(raw rawEntry) indexedEntry {
	baseScore := 0
	switch raw.Tier {
	case tierSeed:
		baseScore = 200 + raw.Weight
	case tierMiniflux:
		baseScore = 100
	default:
		baseScore = 0
	}

	aliasesLower := make([]string, 0, len(raw.Aliases))
	compactParts := make([]string, 0, 3+len(raw.Aliases))
	compactParts = append(compactParts, raw.Title, raw.Platform, raw.Source)
	for _, a := range raw.Aliases {
		lower := strings.ToLower(a)
		if lower != "" {
			aliasesLower = append(aliasesLower, lower)
			compactParts = append(compactParts, lower)
		}
	}

	return indexedEntry{
		card: SourceCard{
			Source:      raw.Source,
			Title:       raw.Title,
			Description: raw.Description,
			Platform:    raw.Platform,
			SiteURL:     raw.SiteURL,
		},
		tier:          raw.Tier,
		weight:        raw.Weight,
		baseScore:     baseScore,
		titleLower:    strings.ToLower(raw.Title),
		platformLower: strings.ToLower(raw.Platform),
		sourceLower:   strings.ToLower(raw.Source),
		descLower:     strings.ToLower(raw.Description),
		aliasesLower:  aliasesLower,
		compactText:   compactSearchText(compactParts...),
	}
}

type scoredEntry struct {
	entry indexedEntry
	score int
}

func searchSnapshot(entries []indexedEntry, tokens []string) []indexedEntry {
	var hits []scoredEntry
	for _, e := range entries {
		totalTokenScore := 0
		matchedAll := true
		for _, tok := range tokens {
			s := scoreToken(e, tok)
			if s == 0 {
				matchedAll = false
				break
			}
			totalTokenScore += s
		}
		if !matchedAll {
			continue
		}
		hits = append(hits, scoredEntry{
			entry: e,
			score: e.baseScore + totalTokenScore,
		})
	}

	sort.Slice(hits, func(i, j int) bool {
		if hits[i].score != hits[j].score {
			return hits[i].score > hits[j].score
		}
		return hits[i].entry.card.Source < hits[j].entry.card.Source
	})

	out := make([]indexedEntry, len(hits))
	for i := range hits {
		out[i] = hits[i].entry
	}
	return out
}

func scoreToken(e indexedEntry, tok string) int {
	best := 0
	if e.titleLower == tok || e.platformLower == tok {
		return 100
	}
	for _, a := range e.aliasesLower {
		if a == tok {
			return 100
		}
		if strings.HasPrefix(a, tok) && best < 60 {
			best = 60
		} else if strings.Contains(a, tok) && best < 30 {
			best = 30
		}
	}
	if best < 60 && (strings.HasPrefix(e.titleLower, tok) || strings.HasPrefix(e.platformLower, tok)) {
		best = 60
	}
	if best < 30 && (strings.Contains(e.titleLower, tok) || strings.Contains(e.platformLower, tok)) {
		best = 30
	}
	if best < 10 && (strings.Contains(e.sourceLower, tok) || strings.Contains(e.descLower, tok) || strings.Contains(e.compactText, tok)) {
		best = 10
	}
	return best
}

func encodeJSON(v any) ([]byte, error) {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(v); err != nil {
		return nil, err
	}
	return bytes.TrimSuffix(buf.Bytes(), []byte("\n")), nil
}
