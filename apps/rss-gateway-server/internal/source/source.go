package source

import (
	"errors"
	"net/url"
	"path"
	"strconv"
	"strings"
)

const MaxSourceBytes = 2048

var (
	ErrInvalidSource = errors.New("invalid source")

	reservedFirstSegments = map[string]struct{}{
		"healthz":     {},
		"readyz":      {},
		"metrics":     {},
		"favicon.ico": {},
		"robots.txt":  {},
		"logo.png":    {},
	}
)

// FeedClassification describes how a Miniflux feed URL relates to this gateway.
type FeedClassification int

const (
	FeedIgnored FeedClassification = iota
	FeedCanonical
	FeedLegacy
)

// Canonical is the normalized, secret-free identity of an RSSHub route.
type Canonical struct {
	Path      string // Canonical escaped path, e.g. "/bilibili/popular/all"
	Query     string // Query without key/token, encoded with sorted keys
	Key       string // Path or Path+"?"+Query
	PublicURL string // PUBLIC_BASE_URL + Path + Query
	FeedURL   string // FEED_PROXY_BASE_URL + Path + Query (never contains secrets)
}

type origin struct {
	scheme string
	host   string // lowercase hostname (bracketed for IPv6) + optional non-default port
}

func (o origin) equal(other origin) bool {
	return o.scheme == other.scheme && o.host == other.host
}

// Normalizer validates and canonicalizes client sources, feed proxy paths, and Miniflux feed URLs.
type Normalizer struct {
	publicBase        *url.URL
	publicOrigin      origin
	rsshubOrigin      origin
	feedProxyBase     *url.URL
	feedProxyOrigin   origin
	minifluxOrigin    origin
	minifluxPubOrigin origin
	blockedPrefixes   []string
}

type Options struct {
	PublicBaseURL         string
	RSSHubBaseURL         string
	FeedProxyBaseURL      string
	MinifluxBaseURL       string
	MinifluxPublicBaseURL string
	BlockedPrefixes       []string
}

func NewNormalizer(opts Options) (*Normalizer, error) {
	pubURL, pubOrg, err := parseOriginURL(opts.PublicBaseURL)
	if err != nil {
		return nil, errors.New("invalid public base origin")
	}
	_, rssOrg, err := parseOriginURL(opts.RSSHubBaseURL)
	if err != nil {
		return nil, errors.New("invalid rsshub base origin")
	}
	fpURL, fpOrg, err := parseOriginURL(opts.FeedProxyBaseURL)
	if err != nil {
		return nil, errors.New("invalid feed proxy base origin")
	}
	_, mfOrg, err := parseOriginURL(opts.MinifluxBaseURL)
	if err != nil {
		return nil, errors.New("invalid miniflux base origin")
	}
	_, mfPubOrg, err := parseOriginURL(opts.MinifluxPublicBaseURL)
	if err != nil {
		return nil, errors.New("invalid miniflux public base origin")
	}

	blocked := make([]string, 0, len(opts.BlockedPrefixes))
	for _, p := range opts.BlockedPrefixes {
		trimmed := strings.ToLower(strings.TrimRight(strings.TrimSpace(p), "/"))
		if trimmed == "" {
			continue
		}
		if !strings.HasPrefix(trimmed, "/") || containsControl(trimmed) || strings.ContainsAny(trimmed, "?#\\") {
			return nil, errors.New("invalid blocked prefix")
		}
		blocked = append(blocked, trimmed)
	}

	return &Normalizer{
		publicBase:        pubURL,
		publicOrigin:      pubOrg,
		rsshubOrigin:      rssOrg,
		feedProxyBase:     fpURL,
		feedProxyOrigin:   fpOrg,
		minifluxOrigin:    mfOrg,
		minifluxPubOrigin: mfPubOrg,
		blockedPrefixes:   blocked,
	}, nil
}

// ParseClientSource validates and normalizes a client-supplied source query parameter.
func (n *Normalizer) ParseClientSource(raw string) (Canonical, error) {
	s := strings.TrimSpace(raw)
	if s == "" || len(s) > MaxSourceBytes || containsControl(s) {
		return Canonical{}, ErrInvalidSource
	}

	var u *url.URL
	var err error
	if strings.HasPrefix(s, "/") {
		// Reject protocol-relative URLs like "//evil.com/path".
		if strings.HasPrefix(s, "//") {
			return Canonical{}, ErrInvalidSource
		}
		u, err = url.Parse(s)
		if err != nil || u.Opaque != "" || u.Scheme != "" || u.Host != "" || u.User != nil || u.Fragment != "" {
			return Canonical{}, ErrInvalidSource
		}
	} else {
		u, err = url.Parse(s)
		if err != nil || u.Opaque != "" || u.User != nil || u.Fragment != "" {
			return Canonical{}, ErrInvalidSource
		}
		org, ok := extractOrigin(u)
		if !ok || (!org.equal(n.publicOrigin) && !org.equal(n.rsshubOrigin)) {
			return Canonical{}, ErrInvalidSource
		}
	}

	return n.canonicalizeURL(u)
}

// ParseProxyRequest validates an inbound feed-proxy relative URI (path + optional query).
func (n *Normalizer) ParseProxyRequest(u *url.URL) (Canonical, error) {
	if u == nil {
		return Canonical{}, ErrInvalidSource
	}
	raw := u.RequestURI()
	if raw == "" || len(raw) > MaxSourceBytes || containsControl(raw) {
		return Canonical{}, ErrInvalidSource
	}
	if u.Opaque != "" || u.Scheme != "" || u.Host != "" || u.User != nil || u.Fragment != "" {
		return Canonical{}, ErrInvalidSource
	}
	if !strings.HasPrefix(u.Path, "/") || strings.HasPrefix(u.Path, "//") {
		return Canonical{}, ErrInvalidSource
	}
	return n.canonicalizeURL(u)
}

// ParseFeedURL classifies a Miniflux feed URL as canonical, legacy, or ignored.
// Only known origins {FEED_PROXY_BASE_URL, RSSHUB_BASE_URL, PUBLIC_BASE_URL} can be legacy.
func (n *Normalizer) ParseFeedURL(raw string) (FeedClassification, Canonical, error) {
	s := strings.TrimSpace(raw)
	if s == "" || len(s) > MaxSourceBytes || containsControl(s) {
		return FeedIgnored, Canonical{}, nil
	}
	u, err := url.Parse(s)
	if err != nil || u.Opaque != "" {
		return FeedIgnored, Canonical{}, nil
	}
	org, ok := extractOrigin(u)
	if !ok {
		return FeedIgnored, Canonical{}, nil
	}

	isFeedProxy := org.equal(n.feedProxyOrigin)
	isKnownLegacyOrigin := org.equal(n.rsshubOrigin) || org.equal(n.publicOrigin)
	if !isFeedProxy && !isKnownLegacyOrigin {
		return FeedIgnored, Canonical{}, nil
	}

	// Known origin carrying userinfo or fragment is never canonical; fail closed as legacy.
	if u.User != nil || u.Fragment != "" {
		canon, canonErr := n.canonicalizeURL(u)
		if canonErr != nil {
			return FeedIgnored, Canonical{}, canonErr
		}
		return FeedLegacy, canon, nil
	}

	canon, err := n.canonicalizeURL(u)
	if err != nil {
		// Malformed path/query on a known origin cannot be safely used for fetching.
		return FeedIgnored, Canonical{}, err
	}

	hasSecretParam, err := rawQueryHasSecretParam(u.RawQuery)
	if err != nil {
		return FeedIgnored, Canonical{}, err
	}

	if isFeedProxy && !hasSecretParam {
		return FeedCanonical, canon, nil
	}
	return FeedLegacy, canon, nil
}

// ValidateRedirectTarget verifies that a redirect Location stays on RSSHUB_BASE_URL origin
// and resolves to an allowed canonical route (stripping any key/token from Location).
func (n *Normalizer) ValidateRedirectTarget(current *url.URL, location string) (Canonical, error) {
	if current == nil || strings.TrimSpace(location) == "" || len(location) > MaxSourceBytes || containsControl(location) {
		return Canonical{}, ErrInvalidSource
	}
	loc, err := url.Parse(strings.TrimSpace(location))
	if err != nil || loc.Opaque != "" || loc.User != nil || loc.Fragment != "" {
		return Canonical{}, ErrInvalidSource
	}
	target := current.ResolveReference(loc)
	if target.Opaque != "" || target.User != nil || target.Fragment != "" {
		return Canonical{}, ErrInvalidSource
	}
	org, ok := extractOrigin(target)
	if !ok || !org.equal(n.rsshubOrigin) {
		return Canonical{}, ErrInvalidSource
	}
	return n.canonicalizeURL(target)
}

// MatchesMinifluxOrigin reports whether raw is a URL whose origin matches
// MINIFLUX_BASE_URL or MINIFLUX_PUBLIC_BASE_URL.
func (n *Normalizer) MatchesMinifluxOrigin(raw string) bool {
	s := strings.TrimSpace(raw)
	if s == "" {
		return false
	}
	u, err := url.Parse(s)
	if err != nil || u.Opaque != "" {
		return false
	}
	org, ok := extractOrigin(u)
	if !ok {
		return false
	}
	return org.equal(n.minifluxOrigin) || org.equal(n.minifluxPubOrigin)
}

// ContainsMinifluxOrigin reports whether text references MINIFLUX_BASE_URL or
// MINIFLUX_PUBLIC_BASE_URL origin (case-insensitive, covering normalized origin forms).
func (n *Normalizer) ContainsMinifluxOrigin(text string) bool {
	if text == "" {
		return false
	}
	lower := strings.ToLower(text)
	for _, org := range []origin{n.minifluxOrigin, n.minifluxPubOrigin} {
		if containsOriginSubstring(lower, org) {
			return true
		}
	}
	return false
}

// ShouldOmitSiteURL reports whether feed.site_url points to any internal/gateway origin
// or contains any configured secret value.
func (n *Normalizer) ShouldOmitSiteURL(raw string, secrets []string) bool {
	s := strings.TrimSpace(raw)
	if s == "" {
		return true
	}
	for _, secret := range secrets {
		if secret != "" && strings.Contains(s, secret) {
			return true
		}
	}
	u, err := url.Parse(s)
	if err != nil || u.Opaque != "" {
		return true
	}
	org, ok := extractOrigin(u)
	if !ok {
		return true
	}
	return org.equal(n.publicOrigin) ||
		org.equal(n.rsshubOrigin) ||
		org.equal(n.feedProxyOrigin) ||
		org.equal(n.minifluxOrigin) ||
		org.equal(n.minifluxPubOrigin)
}

func (n *Normalizer) canonicalizeURL(u *url.URL) (Canonical, error) {
	// Reject encoded slashes and backslashes in raw escaped path.
	rawEscaped := u.EscapedPath()
	lowerEscaped := strings.ToLower(rawEscaped)
	if strings.Contains(lowerEscaped, "%2f") || strings.Contains(lowerEscaped, "%5c") {
		return Canonical{}, ErrInvalidSource
	}

	decodedPath := u.Path
	if decodedPath == "" || !strings.HasPrefix(decodedPath, "/") {
		return Canonical{}, ErrInvalidSource
	}
	if containsControl(decodedPath) || strings.ContainsAny(decodedPath, "?#\\") {
		return Canonical{}, ErrInvalidSource
	}

	// Reject any ".." segment before cleaning.
	for _, seg := range strings.Split(decodedPath, "/") {
		if seg == ".." {
			return Canonical{}, ErrInvalidSource
		}
	}
	// Also reject percent-encoded double-dot segments just in case (e.g. %2e%2e).
	for _, seg := range strings.Split(rawEscaped, "/") {
		if strings.EqualFold(seg, "%2e%2e") || strings.EqualFold(seg, ".%2e") || strings.EqualFold(seg, "%2e.") {
			return Canonical{}, ErrInvalidSource
		}
	}

	cleaned := path.Clean(decodedPath)
	if cleaned == "/" || !strings.HasPrefix(cleaned, "/") || strings.Contains(cleaned, "..") {
		return Canonical{}, ErrInvalidSource
	}

	lowerCleaned := strings.ToLower(cleaned)
	firstSeg := strings.SplitN(strings.TrimPrefix(lowerCleaned, "/"), "/", 2)[0]
	if _, reserved := reservedFirstSegments[firstSeg]; reserved {
		return Canonical{}, ErrInvalidSource
	}

	for _, prefix := range n.blockedPrefixes {
		if lowerCleaned == prefix || strings.HasPrefix(lowerCleaned, prefix+"/") {
			return Canonical{}, ErrInvalidSource
		}
	}

	canonicalPath := (&url.URL{Path: cleaned}).EscapedPath()

	values, err := url.ParseQuery(u.RawQuery)
	if err != nil {
		return Canonical{}, ErrInvalidSource
	}
	values.Del("key")
	values.Del("token")
	// Also strip case variants for defense in depth.
	for k := range values {
		lk := strings.ToLower(k)
		if lk == "key" || lk == "token" {
			delete(values, k)
		}
	}
	canonicalQuery := values.Encode()

	key := canonicalPath
	if canonicalQuery != "" {
		key = canonicalPath + "?" + canonicalQuery
	}

	publicURL := (&url.URL{
		Scheme:   n.publicBase.Scheme,
		Host:     n.publicBase.Host,
		Path:     cleaned,
		RawPath:  canonicalPath,
		RawQuery: canonicalQuery,
	}).String()

	feedURL := (&url.URL{
		Scheme:   n.feedProxyBase.Scheme,
		Host:     n.feedProxyBase.Host,
		Path:     cleaned,
		RawPath:  canonicalPath,
		RawQuery: canonicalQuery,
	}).String()

	return Canonical{
		Path:      canonicalPath,
		Query:     canonicalQuery,
		Key:       key,
		PublicURL: publicURL,
		FeedURL:   feedURL,
	}, nil
}

func rawQueryHasSecretParam(rawQuery string) (bool, error) {
	if rawQuery == "" {
		return false, nil
	}
	values, err := url.ParseQuery(rawQuery)
	if err != nil {
		return false, ErrInvalidSource
	}
	for k := range values {
		lk := strings.ToLower(k)
		if lk == "key" || lk == "token" {
			return true, nil
		}
	}
	return false, nil
}

func parseOriginURL(raw string) (*url.URL, origin, error) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Opaque != "" || u.User != nil || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" {
		return nil, origin{}, ErrInvalidSource
	}
	if u.Path != "" && u.Path != "/" {
		return nil, origin{}, ErrInvalidSource
	}
	org, ok := extractOrigin(u)
	if !ok {
		return nil, origin{}, ErrInvalidSource
	}
	return &url.URL{Scheme: org.scheme, Host: org.host}, org, nil
}

func extractOrigin(u *url.URL) (origin, bool) {
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return origin{}, false
	}
	hostname := strings.TrimSuffix(strings.ToLower(u.Hostname()), ".")
	if hostname == "" {
		return origin{}, false
	}
	port := u.Port()
	if port != "" {
		p, err := strconv.Atoi(port)
		if err != nil || p < 1 || p > 65535 {
			return origin{}, false
		}
		if (scheme == "http" && p == 80) || (scheme == "https" && p == 443) {
			port = ""
		}
	}
	host := hostname
	if strings.Contains(host, ":") {
		host = "[" + host + "]"
	}
	if port != "" {
		host = host + ":" + port
	}
	return origin{scheme: scheme, host: host}, true
}

func containsOriginSubstring(lowerText string, org origin) bool {
	hostPart := org.host
	portPart := ""
	if strings.HasPrefix(org.host, "[") {
		if idx := strings.IndexByte(org.host, ']'); idx >= 0 && idx+1 < len(org.host) && org.host[idx+1] == ':' {
			hostPart = org.host[:idx+1]
			portPart = org.host[idx+1:] // includes leading ':'
		}
	} else if idx := strings.LastIndexByte(org.host, ':'); idx >= 0 {
		hostPart = org.host[:idx]
		portPart = org.host[idx:]
	}

	hosts := []string{hostPart, hostPart + "."}
	var ports []string
	if portPart != "" {
		ports = []string{portPart}
	} else {
		ports = []string{""}
		if org.scheme == "https" {
			ports = append(ports, ":443", ":0443")
		} else if org.scheme == "http" {
			ports = append(ports, ":80", ":080")
		}
	}

	for _, h := range hosts {
		for _, p := range ports {
			hp := h + p
			if matchHostBoundary(lowerText, org.scheme+"://"+hp, false) {
				return true
			}
			if matchHostBoundary(lowerText, "//"+hp, true) {
				return true
			}
		}
	}
	return false
}

func matchHostBoundary(lowerText, base string, isProtocolRelative bool) bool {
	start := 0
	for {
		idx := strings.Index(lowerText[start:], base)
		if idx < 0 {
			return false
		}
		absStart := start + idx
		if isProtocolRelative && absStart > 0 {
			prev := lowerText[absStart-1]
			// Avoid matching "//host" when preceded by a URL authority/path character (e.g. "https://other.com//host").
			if (prev >= 'a' && prev <= 'z') || (prev >= '0' && prev <= '9') || prev == '-' || prev == '.' || prev == '_' || prev == '/' {
				start = absStart + 1
				continue
			}
		}
		end := absStart + len(base)
		if end == len(lowerText) {
			return true
		}
		ch := lowerText[end]
		if ch == '/' || ch == '?' || ch == '#' || ch == '"' || ch == '\'' || ch == ' ' || ch == '\t' || ch == '\r' || ch == '\n' || ch == '<' || ch == '>' || ch == ')' || ch == '\\' {
			return true
		}
		start = absStart + 1
	}
}

func containsControl(s string) bool {
	for i := 0; i < len(s); i++ {
		if s[i] < 0x20 || s[i] == 0x7f {
			return true
		}
	}
	return false
}
