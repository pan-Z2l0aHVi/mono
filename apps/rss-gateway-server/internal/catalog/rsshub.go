// cspell:ignore nolint gosec
package catalog

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/source"
)

var (
	errNamespaceRequestFailed = errors.New("rsshub namespace request failed")
	errNamespaceStatus        = errors.New("rsshub namespace unexpected status")
	errNamespaceEncoded       = errors.New("rsshub namespace unexpected content encoding")
	errNamespaceTooLarge      = errors.New("rsshub namespace response too large")
	errNamespaceInvalidJSON   = errors.New("rsshub namespace invalid json")
)

type namespaceFetcher struct {
	baseURL     string
	accessKey   string
	maxBytes    int64
	client      *http.Client
	normalizer  *source.Normalizer
	secretsRaw  []string
	secretForms [][]byte
	logger      *slog.Logger
}

type namespaceFetcherOptions struct {
	RSSHubBaseURL string
	AccessKey     string
	Timeout       time.Duration
	MaxBytes      int64
	Normalizer    *source.Normalizer
	SecretsRaw    []string
	SecretForms   [][]byte
	Logger        *slog.Logger
}

func newNamespaceFetcher(opts namespaceFetcherOptions) *namespaceFetcher {
	timeout := opts.Timeout
	if timeout <= 0 {
		timeout = 15 * time.Second
	}
	maxBytes := opts.MaxBytes
	if maxBytes <= 0 {
		maxBytes = 16 << 20
	}
	logger := opts.Logger
	if logger == nil {
		logger = slog.Default()
	}

	transport := &http.Transport{
		Proxy:                 nil,
		DisableCompression:    true,
		MaxIdleConns:          2,
		MaxIdleConnsPerHost:   2,
		MaxConnsPerHost:       2,
		IdleConnTimeout:       30 * time.Second,
		ResponseHeaderTimeout: timeout,
		DialContext: (&net.Dialer{
			Timeout:   5 * time.Second,
			KeepAlive: 30 * time.Second,
		}).DialContext,
	}

	return &namespaceFetcher{
		baseURL:     strings.TrimRight(opts.RSSHubBaseURL, "/"),
		accessKey:   opts.AccessKey,
		maxBytes:    maxBytes,
		normalizer:  opts.Normalizer,
		secretsRaw:  opts.SecretsRaw,
		secretForms: opts.SecretForms,
		logger:      logger,
		client: &http.Client{
			Transport: transport,
			Timeout:   timeout,
			CheckRedirect: func(*http.Request, []*http.Request) error {
				return http.ErrUseLastResponse
			},
		},
	}
}

func (f *namespaceFetcher) Fetch(ctx context.Context) ([]rawEntry, error) {
	if f.baseURL == "" {
		return nil, errNamespaceRequestFailed
	}

	target := f.baseURL + "/api/namespace"
	if f.accessKey != "" {
		target += "?key=" + url.QueryEscape(f.accessKey)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil) //nolint:gosec // G704: validated internal RSSHUB_BASE_URL origin.
	if err != nil {
		return nil, errNamespaceRequestFailed
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Accept-Encoding", "identity")

	resp, err := f.client.Do(req) //nolint:gosec // G704: validated internal RSSHUB_BASE_URL origin.
	if err != nil {
		// Discard raw *url.Error so ?key=<RSSHUB_ACCESS_KEY> can never leak upward.
		return nil, errNamespaceRequestFailed
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode != http.StatusOK {
		f.logger.Warn("catalog_rsshub_namespace_unexpected_status", "status", resp.StatusCode)
		return nil, errNamespaceStatus
	}
	if !isIdentityEncoding(resp.Header.Values("Content-Encoding")) {
		f.logger.Warn("catalog_rsshub_namespace_unexpected_encoding")
		return nil, errNamespaceEncoded
	}

	return f.decodeStream(resp.Body)
}

func isIdentityEncoding(values []string) bool {
	for _, raw := range values {
		for _, part := range strings.Split(raw, ",") {
			enc := strings.ToLower(strings.TrimSpace(part))
			if enc == "" || enc == "identity" {
				continue
			}
			return false
		}
	}
	return true
}

type countingLimitReader struct {
	r        io.Reader
	max      int64
	read     int64
	exceeded bool
}

func (c *countingLimitReader) Read(p []byte) (int, error) {
	if c.exceeded {
		return 0, errNamespaceTooLarge
	}
	remaining := (c.max + 1) - c.read
	if remaining <= 0 {
		c.exceeded = true
		return 0, errNamespaceTooLarge
	}
	if int64(len(p)) > remaining {
		p = p[:remaining]
	}
	n, err := c.r.Read(p)
	c.read += int64(n)
	if c.read > c.max {
		c.exceeded = true
		return n, errNamespaceTooLarge
	}
	return n, err
}

type rsshubLocalized struct {
	Name        string `json:"name"`
	Description string `json:"description"`
}

type rsshubFeatures struct {
	RequireConfig    json.RawMessage `json:"requireConfig"`
	RequirePuppeteer bool            `json:"requirePuppeteer"`
	AntiCrawler      bool            `json:"antiCrawler"`
	NSFW             bool            `json:"nsfw"`
}

type rsshubRoute struct {
	Path        json.RawMessage  `json:"path"`
	Name        string           `json:"name"`
	URL         string           `json:"url"`
	Description string           `json:"description"`
	Zh          *rsshubLocalized `json:"zh"`
	Features    *rsshubFeatures  `json:"features"`
}

type rsshubNamespace struct {
	Name        string                 `json:"name"`
	URL         string                 `json:"url"`
	Description string                 `json:"description"`
	Zh          *rsshubLocalized       `json:"zh"`
	Routes      map[string]rsshubRoute `json:"routes"`
}

func (f *namespaceFetcher) decodeStream(body io.Reader) ([]rawEntry, error) {
	cr := &countingLimitReader{r: body, max: f.maxBytes}
	dec := json.NewDecoder(cr)

	tok, err := dec.Token()
	if err != nil {
		if cr.exceeded || errors.Is(err, errNamespaceTooLarge) {
			return nil, errNamespaceTooLarge
		}
		return nil, errNamespaceInvalidJSON
	}
	delim, ok := tok.(json.Delim)
	if !ok || delim != '{' {
		return nil, errNamespaceInvalidJSON
	}

	seen := make(map[string]struct{})
	var entries []rawEntry
	droppedUnsafe := 0

	for dec.More() {
		keyTok, keyErr := dec.Token()
		if keyErr != nil {
			if cr.exceeded || errors.Is(keyErr, errNamespaceTooLarge) {
				return nil, errNamespaceTooLarge
			}
			return nil, errNamespaceInvalidJSON
		}
		nsKey, ok := keyTok.(string)
		if !ok {
			return nil, errNamespaceInvalidJSON
		}

		var ns rsshubNamespace
		if decErr := dec.Decode(&ns); decErr != nil {
			if cr.exceeded || errors.Is(decErr, errNamespaceTooLarge) {
				return nil, errNamespaceTooLarge
			}
			return nil, errNamespaceInvalidJSON
		}

		extracted, dropped := f.extractNamespaceEntries(nsKey, ns, seen)
		droppedUnsafe += dropped
		entries = append(entries, extracted...)
	}

	endTok, err := dec.Token()
	if err != nil {
		if cr.exceeded || errors.Is(err, errNamespaceTooLarge) {
			return nil, errNamespaceTooLarge
		}
		return nil, errNamespaceInvalidJSON
	}
	if endDelim, ok := endTok.(json.Delim); !ok || endDelim != '}' {
		return nil, errNamespaceInvalidJSON
	}
	if _, extraErr := dec.Token(); extraErr != io.EOF {
		if cr.exceeded || errors.Is(extraErr, errNamespaceTooLarge) {
			return nil, errNamespaceTooLarge
		}
		return nil, errNamespaceInvalidJSON
	}
	if cr.exceeded {
		return nil, errNamespaceTooLarge
	}

	if droppedUnsafe > 0 {
		f.logger.Warn("catalog_rsshub_dropped_unsafe_entries", "count", droppedUnsafe)
	}
	return entries, nil
}

func (f *namespaceFetcher) extractNamespaceEntries(
	nsKey string,
	ns rsshubNamespace,
	seen map[string]struct{},
) ([]rawEntry, int) {
	if !isValidNamespaceKey(nsKey) || len(ns.Routes) == 0 {
		return nil, 0
	}

	nsDisplay := preferLocalized(ns.Zh, ns.Name)
	nsDesc := preferLocalizedDesc(ns.Zh, ns.Description)

	routeKeys := make([]string, 0, len(ns.Routes))
	for rk := range ns.Routes {
		routeKeys = append(routeKeys, rk)
	}
	sort.Strings(routeKeys)

	var out []rawEntry
	droppedUnsafe := 0

	for _, routeKey := range routeKeys {
		route := ns.Routes[routeKey]
		if !isStableRoute(route.Features) {
			continue
		}

		paths := extractConcretePaths(nsKey, routeKey, route.Path)
		if len(paths) == 0 {
			continue
		}

		routeDisplay := preferLocalized(route.Zh, route.Name)
		title := buildRouteTitle(nsDisplay, routeDisplay)
		if title == "" {
			continue
		}

		desc := preferLocalizedDesc(route.Zh, route.Description)
		if desc == "" {
			desc = nsDesc
		}
		rawSite := route.URL
		if strings.TrimSpace(rawSite) == "" {
			rawSite = ns.URL
		}

		aliases := buildRouteAliases(nsKey, ns, route)

		for _, rawPath := range paths {
			canon, err := f.normalizer.ParseClientSource(rawPath)
			if err != nil {
				continue
			}
			if _, exists := seen[canon.Key]; exists {
				continue
			}

			entry := rawEntry{
				Source:      canon.Key,
				Title:       title,
				Description: normalizeDescription(desc),
				Platform:    normalizePlatform("", canon.Path),
				SiteURL:     normalizeSiteURL(rawSite, f.normalizer, f.secretsRaw, f.secretForms),
				Aliases:     aliases,
				Tier:        tierRSSHub,
			}
			if !isSafeEntryFields(entry, f.normalizer, f.secretForms) {
				droppedUnsafe++
				continue
			}

			seen[canon.Key] = struct{}{}
			out = append(out, entry)
		}
	}

	return out, droppedUnsafe
}

func isValidNamespaceKey(nsKey string) bool {
	if nsKey == "" || strings.ContainsAny(nsKey, "/\\:*{}?+() \t\r\n") || containsControlRune(nsKey) {
		return false
	}
	if nsKey == "." || nsKey == ".." {
		return false
	}
	return true
}

func isStableRoute(features *rsshubFeatures) bool {
	if features == nil {
		return true
	}
	if features.AntiCrawler || features.RequirePuppeteer || features.NSFW {
		return false
	}
	return !hasRequiredConfig(features.RequireConfig)
}

type requireConfigItem struct {
	Name     string `json:"name"`
	Optional bool   `json:"optional"`
}

// hasRequiredConfig returns true (fail-closed) if requireConfig mandates any
// non-optional config or cannot be safely parsed.
func hasRequiredConfig(raw json.RawMessage) bool {
	trimmed := strings.TrimSpace(string(raw))
	if trimmed == "" || trimmed == "null" || trimmed == "false" {
		return false
	}
	if trimmed == "true" {
		return true
	}
	var items []requireConfigItem
	if err := json.Unmarshal(raw, &items); err != nil {
		return true
	}
	for _, item := range items {
		if !item.Optional {
			return true
		}
	}
	return false
}

func extractConcretePaths(nsKey, routeKey string, pathRaw json.RawMessage) []string {
	candidates := make([]string, 0, 2)
	if len(pathRaw) > 0 {
		trimmed := strings.TrimSpace(string(pathRaw))
		if trimmed != "" && trimmed != "null" {
			var single string
			if err := json.Unmarshal(pathRaw, &single); err == nil {
				candidates = append(candidates, single)
			} else {
				var multi []string
				if err := json.Unmarshal(pathRaw, &multi); err == nil {
					candidates = append(candidates, multi...)
				}
			}
		}
	}
	if len(candidates) == 0 {
		candidates = append(candidates, routeKey)
	}

	seen := make(map[string]struct{}, len(candidates))
	out := make([]string, 0, len(candidates))
	for _, cand := range candidates {
		if strings.ContainsAny(cand, ":*{}?+()\\") || containsControlOrSpace(cand) {
			continue
		}
		var full string
		if cand == "" || cand == "/" {
			full = "/" + nsKey
		} else if strings.HasPrefix(cand, "/") {
			full = "/" + nsKey + cand
		} else {
			full = "/" + nsKey + "/" + cand
		}
		if _, dup := seen[full]; dup {
			continue
		}
		seen[full] = struct{}{}
		out = append(out, full)
	}
	return out
}

func preferLocalized(zh *rsshubLocalized, fallback string) string {
	if zh != nil && strings.TrimSpace(zh.Name) != "" {
		return strings.TrimSpace(zh.Name)
	}
	return strings.TrimSpace(fallback)
}

func preferLocalizedDesc(zh *rsshubLocalized, fallback string) string {
	if zh != nil && strings.TrimSpace(zh.Description) != "" {
		return strings.TrimSpace(zh.Description)
	}
	return strings.TrimSpace(fallback)
}

func buildRouteTitle(nsName, routeName string) string {
	nsName = strings.TrimSpace(nsName)
	routeName = strings.TrimSpace(routeName)
	switch {
	case nsName != "" && routeName != "" && !strings.EqualFold(nsName, routeName):
		return nsName + " · " + routeName
	case routeName != "":
		return routeName
	default:
		return nsName
	}
}

func buildRouteAliases(nsKey string, ns rsshubNamespace, route rsshubRoute) []string {
	var raw []string
	raw = append(raw, nsKey, ns.Name, route.Name)
	if ns.Zh != nil {
		raw = append(raw, ns.Zh.Name)
	}
	if route.Zh != nil {
		raw = append(raw, route.Zh.Name)
	}
	return dedupeNonEmptyStrings(raw)
}
