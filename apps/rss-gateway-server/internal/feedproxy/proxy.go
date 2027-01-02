package feedproxy

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"runtime/debug"
	"strings"
	"sync/atomic"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/source"
)

const (
	BasicAuthUsername = "rss-gateway"
	maxRedirects      = 3
)

var (
	allowedRequestHeaders = []string{
		"Accept",
		"If-None-Match",
		"If-Modified-Since",
		"User-Agent",
	}
	allowedResponseHeaders = []string{
		"Content-Type",
		"ETag",
		"Last-Modified",
		"Cache-Control",
		"Expires",
		"Retry-After",
	}
)

type Options struct {
	Normalizer     *source.Normalizer
	RSSHubBaseURL  string
	PublicBaseURL  string
	AccessKey      string
	BasicToken     string
	Timeout        time.Duration
	MaxBodyBytes   int64
	MaxConcurrency int
	Draining       *atomic.Bool
	Logger         *slog.Logger
	Transport      http.RoundTripper
}

type Proxy struct {
	normalizer     *source.Normalizer
	rsshubBase     *url.URL
	rsshubPrefixes []string
	accessKey      string
	accessKeyForms [][]byte
	accessKeySet   map[string]struct{}
	userDigest     [32]byte
	tokenDigest    [32]byte
	maxBodyBytes   int64
	timeout        time.Duration
	sem            chan struct{}
	draining       *atomic.Bool
	logger         *slog.Logger
	client         *http.Client
}

func New(opts Options) (*Proxy, error) {
	if opts.Normalizer == nil {
		return nil, errors.New("feedproxy normalizer is required")
	}
	base, err := url.Parse(strings.TrimSpace(opts.RSSHubBaseURL))
	if err != nil || base.Scheme == "" || base.Host == "" || base.User != nil || (base.Path != "" && base.Path != "/") || base.RawQuery != "" || base.Fragment != "" {
		return nil, errors.New("feedproxy RSSHubBaseURL must be a valid origin-only URL")
	}
	if opts.AccessKey == "" {
		return nil, errors.New("feedproxy AccessKey is required")
	}
	if opts.BasicToken == "" {
		return nil, errors.New("feedproxy BasicToken is required")
	}
	if opts.Timeout <= 0 {
		opts.Timeout = 20 * time.Second
	}
	if opts.MaxBodyBytes <= 0 {
		opts.MaxBodyBytes = 8 << 20
	}
	if opts.MaxConcurrency <= 0 {
		opts.MaxConcurrency = 2
	}
	logger := opts.Logger
	if logger == nil {
		logger = slog.Default()
	}

	transport := opts.Transport
	if transport == nil {
		transport = &http.Transport{
			Proxy:                 nil,
			DialContext:           (&net.Dialer{Timeout: 5 * time.Second, KeepAlive: 30 * time.Second}).DialContext,
			MaxIdleConns:          opts.MaxConcurrency,
			MaxIdleConnsPerHost:   opts.MaxConcurrency,
			MaxConnsPerHost:       opts.MaxConcurrency,
			IdleConnTimeout:       30 * time.Second,
			TLSHandshakeTimeout:   5 * time.Second,
			ResponseHeaderTimeout: opts.Timeout,
			DisableCompression:    true,
		}
	}

	client := &http.Client{
		Transport: transport,
		Timeout:   opts.Timeout,
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}

	rsshubBase := &url.URL{Scheme: strings.ToLower(base.Scheme), Host: strings.ToLower(base.Host)}
	prefixes := buildOriginPrefixes(rsshubBase)
	if rawPub := strings.TrimSpace(opts.PublicBaseURL); rawPub != "" {
		if pub, pErr := url.Parse(rawPub); pErr == nil && pub.Scheme != "" && pub.Host != "" && pub.User == nil && (pub.Path == "" || pub.Path == "/") && pub.RawQuery == "" && pub.Fragment == "" {
			pubBase := &url.URL{Scheme: strings.ToLower(pub.Scheme), Host: strings.ToLower(pub.Host)}
			prefixes = append(prefixes, buildOriginPrefixes(pubBase)...)
		}
	}
	secretForms := buildSecretForms(opts.AccessKey)
	secretSet := make(map[string]struct{}, len(secretForms))
	for _, f := range secretForms {
		secretSet[string(f)] = struct{}{}
	}

	return &Proxy{
		normalizer:     opts.Normalizer,
		rsshubBase:     rsshubBase,
		rsshubPrefixes: prefixes,
		accessKey:      opts.AccessKey,
		accessKeyForms: secretForms,
		accessKeySet:   secretSet,
		userDigest:     sha256.Sum256([]byte(BasicAuthUsername)),
		tokenDigest:    sha256.Sum256([]byte(opts.BasicToken)),
		maxBodyBytes:   opts.MaxBodyBytes,
		timeout:        opts.Timeout,
		sem:            make(chan struct{}, opts.MaxConcurrency),
		draining:       opts.Draining,
		logger:         logger,
		client:         client,
	}, nil
}

func (p *Proxy) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	started := time.Now()
	reqID := requestIDFromHeader(r.Header.Get("X-Request-ID"))
	logPath := "[invalid]"
	status := http.StatusOK
	upstreamStatus := 0
	wroteHeader := false
	panicked := false
	writeStatus := func(code int) {
		status = code
		wroteHeader = true
		w.WriteHeader(code)
	}

	defer func() {
		if recovered := recover(); recovered != nil {
			panicked = true
			p.logger.Error("feedproxy_panic_recovered",
				"request_id", reqID,
				"method", r.Method,
				"path", logPath,
				"panic_type", fmt.Sprintf("%T", recovered),
				"stack", string(debug.Stack()),
			)
			if !wroteHeader {
				w.Header().Set("Cache-Control", "no-store")
				writeStatus(http.StatusInternalServerError)
			}
		}
		args := []any{
			"request_id", reqID,
			"method", r.Method,
			"path", logPath,
			"status", status,
			"duration_ms", time.Since(started).Milliseconds(),
			"upstream_status", upstreamStatus,
		}
		if panicked {
			args = append(args, "panicked", true)
		}
		p.logger.Info("feedproxy_request", args...)
	}()

	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("X-Request-ID", reqID)

	if r.Method != http.MethodGet {
		w.Header().Set("Allow", http.MethodGet)
		w.Header().Set("Cache-Control", "no-store")
		writeStatus(http.StatusMethodNotAllowed)
		return
	}

	if p.draining != nil && p.draining.Load() {
		w.Header().Set("Retry-After", "5")
		w.Header().Set("Cache-Control", "no-store")
		writeStatus(http.StatusServiceUnavailable)
		return
	}

	if !p.checkBasicAuth(r) {
		w.Header().Set("WWW-Authenticate", `Basic realm="rss-gateway-feed-proxy"`)
		w.Header().Set("Cache-Control", "no-store")
		writeStatus(http.StatusUnauthorized)
		return
	}

	canon, err := p.normalizer.ParseProxyRequest(r.URL)
	if err != nil {
		w.Header().Set("Cache-Control", "no-store")
		writeStatus(http.StatusBadRequest)
		return
	}
	logPath = canon.Path

	select {
	case p.sem <- struct{}{}:
		defer func() { <-p.sem }()
	default:
		w.Header().Set("Retry-After", "5")
		w.Header().Set("Cache-Control", "no-store")
		writeStatus(http.StatusServiceUnavailable)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), p.timeout)
	defer cancel()

	currentCanon := canon
	var resp *http.Response
	for hop := 0; hop <= maxRedirects; hop++ {
		targetURL, buildErr := p.buildUpstreamURL(currentCanon)
		if buildErr != nil {
			w.Header().Set("Cache-Control", "no-store")
			writeStatus(http.StatusBadGateway)
			return
		}

		req, reqErr := http.NewRequestWithContext(ctx, http.MethodGet, targetURL.String(), nil)
		if reqErr != nil {
			w.Header().Set("Cache-Control", "no-store")
			writeStatus(http.StatusBadGateway)
			return
		}
		for _, hdr := range allowedRequestHeaders {
			if v := r.Header.Get(hdr); v != "" {
				req.Header.Set(hdr, v)
			}
		}
		req.Header.Set("Accept-Encoding", "identity")

		resp, err = p.client.Do(req)
		if err != nil {
			w.Header().Set("Cache-Control", "no-store")
			if isTimeoutError(err) || errors.Is(ctx.Err(), context.DeadlineExceeded) {
				writeStatus(http.StatusGatewayTimeout)
			} else {
				writeStatus(http.StatusBadGateway)
			}
			return
		}

		upstreamStatus = resp.StatusCode
		if !isRedirectStatus(resp.StatusCode) {
			break
		}

		loc := resp.Header.Get("Location")
		_ = resp.Body.Close()
		resp = nil

		if hop == maxRedirects {
			w.Header().Set("Cache-Control", "no-store")
			writeStatus(http.StatusBadGateway)
			return
		}

		nextCanon, valErr := p.normalizer.ValidateRedirectTarget(targetURL, loc)
		if valErr != nil {
			w.Header().Set("Cache-Control", "no-store")
			writeStatus(http.StatusBadGateway)
			return
		}
		currentCanon = nextCanon
	}

	if resp == nil {
		w.Header().Set("Cache-Control", "no-store")
		writeStatus(http.StatusBadGateway)
		return
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		copyAllowedHeaders(w.Header(), resp.Header)
		if resp.StatusCode != http.StatusNotModified {
			w.Header().Set("Cache-Control", "no-store")
		}
		writeStatus(resp.StatusCode)
		return
	}

	// Reject compressed upstream bodies across all Content-Encoding header lines/tokens.
	for _, rawEnc := range resp.Header.Values("Content-Encoding") {
		for _, part := range strings.Split(rawEnc, ",") {
			enc := strings.TrimSpace(strings.ToLower(part))
			if enc != "" && enc != "identity" {
				w.Header().Set("Cache-Control", "no-store")
				writeStatus(http.StatusBadGateway)
				return
			}
		}
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, p.maxBodyBytes+1))
	if err != nil {
		w.Header().Set("Cache-Control", "no-store")
		if isTimeoutError(err) || errors.Is(ctx.Err(), context.DeadlineExceeded) {
			writeStatus(http.StatusGatewayTimeout)
		} else {
			writeStatus(http.StatusBadGateway)
		}
		return
	}
	if int64(len(body)) > p.maxBodyBytes {
		w.Header().Set("Cache-Control", "no-store")
		writeStatus(http.StatusBadGateway)
		return
	}

	if containsAnyBytes(body, p.accessKeyForms) {
		// RSSHub echoes the requested self-link (including ?key=...) in RSS/Atom/JSON
		// feeds (e.g. <atom:link href="http://rsshub:1200/route?key=..." rel="self"/>).
		// Strip only the access key query parameter from RSSHUB_BASE_URL URLs, then
		// re-run the full fail-closed secret scan so any unexpected leak still fails 502.
		body = stripRSSHubSelfLinkKey(body, p.rsshubPrefixes, p.accessKeySet)
		if containsAnyBytes(body, p.accessKeyForms) {
			p.logger.Warn("upstream_secret_echo_blocked",
				"request_id", reqID,
				"path", logPath,
				"upstream_status", upstreamStatus,
			)
			w.Header().Set("Cache-Control", "no-store")
			writeStatus(http.StatusBadGateway)
			return
		}
	}

	copyAllowedHeaders(w.Header(), resp.Header)
	writeStatus(resp.StatusCode)
	_, _ = w.Write(body)
}

func (p *Proxy) checkBasicAuth(r *http.Request) bool {
	user, pass, ok := r.BasicAuth()
	if !ok {
		return false
	}
	uDigest := sha256.Sum256([]byte(user))
	pDigest := sha256.Sum256([]byte(pass))
	uOK := subtle.ConstantTimeCompare(uDigest[:], p.userDigest[:]) == 1
	pOK := subtle.ConstantTimeCompare(pDigest[:], p.tokenDigest[:]) == 1
	return uOK && pOK
}

func (p *Proxy) buildUpstreamURL(canon source.Canonical) (*url.URL, error) {
	decodedPath, err := url.PathUnescape(canon.Path)
	if err != nil {
		return nil, err
	}
	values, err := url.ParseQuery(canon.Query)
	if err != nil {
		return nil, err
	}
	values.Del("key")
	values.Del("token")
	for k := range values {
		lk := strings.ToLower(k)
		if lk == "key" || lk == "token" {
			delete(values, k)
		}
	}
	values.Set("key", p.accessKey)

	return &url.URL{
		Scheme:   p.rsshubBase.Scheme,
		Host:     p.rsshubBase.Host,
		Path:     decodedPath,
		RawPath:  canon.Path,
		RawQuery: values.Encode(),
	}, nil
}

func copyAllowedHeaders(dst, src http.Header) {
	for _, hdr := range allowedResponseHeaders {
		if v := src.Get(hdr); v != "" {
			dst.Set(hdr, v)
		}
	}
}

func isRedirectStatus(code int) bool {
	switch code {
	case http.StatusMovedPermanently,
		http.StatusFound,
		http.StatusSeeOther,
		http.StatusTemporaryRedirect,
		http.StatusPermanentRedirect:
		return true
	default:
		return false
	}
}

func isTimeoutError(err error) bool {
	var netErr net.Error
	return errors.As(err, &netErr) && netErr.Timeout()
}

func buildSecretForms(secret string) [][]byte {
	seen := make(map[string]struct{}, 5)
	var out [][]byte
	add := func(candidate string) {
		if candidate == "" {
			return
		}
		if _, exists := seen[candidate]; exists {
			return
		}
		seen[candidate] = struct{}{}
		out = append(out, []byte(candidate))
	}
	add(secret)
	qEsc := url.QueryEscape(secret)
	add(qEsc)
	add(url.PathEscape(secret))
	add(html.EscapeString(secret))
	add(html.EscapeString(qEsc))
	if encoded, err := json.Marshal(secret); err == nil && len(encoded) >= 2 {
		add(string(encoded[1 : len(encoded)-1]))
	}
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(true)
	if err := enc.Encode(secret); err == nil {
		trimmed := bytes.TrimSuffix(buf.Bytes(), []byte("\n"))
		if len(trimmed) >= 2 {
			add(string(trimmed[1 : len(trimmed)-1]))
		}
	}
	return out
}

func buildOriginPrefixes(base *url.URL) []string {
	scheme := strings.ToLower(base.Scheme)
	host := strings.ToLower(base.Host)
	hosts := []string{host}
	if base.Port() == "" {
		if scheme == "http" {
			hosts = append(hosts, host+":80")
		} else if scheme == "https" {
			hosts = append(hosts, host+":443")
		}
	}
	out := make([]string, 0, len(hosts)*2)
	for _, h := range hosts {
		out = append(out, scheme+"://"+h+"/")
		out = append(out, scheme+`:\/\/`+h+`\/`)
	}
	return out
}

// stripRSSHubSelfLinkKey removes key=<accessKey> query parameters exclusively from URLs
// targeting RSSHUB_BASE_URL (supporting plain '&', HTML '&amp;', and JSON '\u0026'
// delimiters as well as JSON-escaped '\/' slashes). Non-RSSHub URLs and body text are
// untouched so the subsequent containsAnyBytes scan remains fail-closed.
func stripRSSHubSelfLinkKey(body []byte, prefixes []string, keySet map[string]struct{}) []byte {
	var out bytes.Buffer
	pos := 0
	n := len(body)
	modified := false

	for pos < n {
		matchStart, prefixLen := findNextPrefixASCIIFold(body, pos, prefixes)
		if matchStart < 0 {
			if !modified {
				return body
			}
			out.Write(body[pos:])
			return out.Bytes()
		}

		urlEnd := scanURLEnd(body, matchStart+prefixLen)
		rawURL := body[matchStart:urlEnd]
		cleaned, changed := stripKeyParamFromURL(rawURL, keySet)
		if changed {
			if !modified {
				out.Grow(len(body))
				modified = true
			}
			out.Write(body[pos:matchStart])
			out.Write(cleaned)
		} else if modified {
			out.Write(body[pos:urlEnd])
		}
		pos = urlEnd
	}
	if !modified {
		return body
	}
	return out.Bytes()
}

func findNextPrefixASCIIFold(body []byte, from int, prefixes []string) (int, int) {
	bestIdx := -1
	bestLen := 0
	n := len(body)
	for i := from; i < n; i++ {
		b := body[i]
		if b != 'h' && b != 'H' {
			continue
		}
		if i > 0 {
			prev := body[i-1]
			if (prev >= 'a' && prev <= 'z') || (prev >= 'A' && prev <= 'Z') || (prev >= '0' && prev <= '9') || prev == '/' || prev == '.' || prev == '_' || prev == '-' {
				continue
			}
		}
		for _, p := range prefixes {
			if i+len(p) <= n && equalFoldASCII(body[i:i+len(p)], p) {
				if bestIdx < 0 || i < bestIdx {
					bestIdx = i
					bestLen = len(p)
				}
				break
			}
		}
		if bestIdx >= 0 {
			return bestIdx, bestLen
		}
	}
	return -1, 0
}

func equalFoldASCII(b []byte, lowerPrefix string) bool {
	if len(b) != len(lowerPrefix) {
		return false
	}
	for i := 0; i < len(lowerPrefix); i++ {
		c := b[i]
		if c >= 'A' && c <= 'Z' {
			c += 'a' - 'A'
		}
		if c != lowerPrefix[i] {
			return false
		}
	}
	return true
}

func scanURLEnd(body []byte, start int) int {
	i := start
	for i < len(body) {
		switch body[i] {
		case '"', '\'', '<', '>', ' ', '\t', '\r', '\n', ')', ']', '}':
			return i
		}
		i++
	}
	return i
}

func stripKeyParamFromURL(rawURL []byte, keySet map[string]struct{}) ([]byte, bool) {
	qIdx := bytes.IndexByte(rawURL, '?')
	if qIdx < 0 {
		return rawURL, false
	}

	prefix := rawURL[:qIdx]
	rest := rawURL[qIdx+1:]
	var frag []byte
	if fIdx := bytes.IndexByte(rest, '#'); fIdx >= 0 {
		frag = rest[fIdx:]
		rest = rest[:fIdx]
	}

	type queryPart struct {
		sep  []byte // delimiter that preceded this param (nil for first)
		pair []byte
	}
	var parts []queryPart
	var curSep []byte
	i := 0
	segStart := 0
	for i < len(rest) {
		if sepLen := matchQueryDelimiter(rest[i:]); sepLen > 0 {
			parts = append(parts, queryPart{sep: curSep, pair: rest[segStart:i]})
			curSep = rest[i : i+sepLen]
			i += sepLen
			segStart = i
			continue
		}
		i++
	}
	parts = append(parts, queryPart{sep: curSep, pair: rest[segStart:]})

	kept := make([]queryPart, 0, len(parts))
	changed := false
	for _, pt := range parts {
		if isSecretKeyParam(pt.pair, keySet) {
			changed = true
			continue
		}
		kept = append(kept, pt)
	}
	if !changed {
		return rawURL, false
	}

	var buf bytes.Buffer
	buf.Grow(len(rawURL))
	buf.Write(prefix)
	if len(kept) > 0 {
		buf.WriteByte('?')
		for idx, pt := range kept {
			if idx > 0 {
				sep := pt.sep
				if len(sep) == 0 {
					sep = []byte("&")
				}
				buf.Write(sep)
			}
			buf.Write(pt.pair)
		}
	}
	buf.Write(frag)
	return buf.Bytes(), true
}

func matchQueryDelimiter(s []byte) int {
	if len(s) >= 5 && equalFoldASCII(s[:5], "&amp;") {
		return 5
	}
	if len(s) >= 6 && equalFoldASCII(s[:6], `\u0026`) {
		return 6
	}
	if len(s) >= 1 && s[0] == '&' {
		return 1
	}
	return 0
}

func isSecretKeyParam(pair []byte, keySet map[string]struct{}) bool {
	eq := bytes.IndexByte(pair, '=')
	if eq <= 0 {
		return false
	}
	if !equalFoldASCII(pair[:eq], "key") {
		return false
	}
	_, ok := keySet[string(pair[eq+1:])]
	return ok
}

func containsAnyBytes(body []byte, forms [][]byte) bool {
	for _, f := range forms {
		if bytes.Contains(body, f) {
			return true
		}
	}
	return false
}

func requestIDFromHeader(raw string) string {
	if len(raw) == 32 {
		valid := true
		for i := 0; i < 32; i++ {
			ch := raw[i]
			if !((ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'f') || (ch >= 'A' && ch <= 'F')) {
				valid = false
				break
			}
		}
		if valid {
			return raw
		}
	}
	var buf [16]byte
	if _, err := rand.Read(buf[:]); err != nil {
		return "00000000000000000000000000000000"
	}
	return hex.EncodeToString(buf[:])
}
