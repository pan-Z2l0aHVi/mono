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
	accessKey      string
	accessKeyForms [][]byte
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

	return &Proxy{
		normalizer:     opts.Normalizer,
		rsshubBase:     &url.URL{Scheme: strings.ToLower(base.Scheme), Host: base.Host},
		accessKey:      opts.AccessKey,
		accessKeyForms: buildSecretForms(opts.AccessKey),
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
		p.logger.Warn("upstream_secret_echo_blocked",
			"request_id", reqID,
			"path", logPath,
			"upstream_status", upstreamStatus,
		)
		w.Header().Set("Cache-Control", "no-store")
		writeStatus(http.StatusBadGateway)
		return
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
	add(url.QueryEscape(secret))
	add(url.PathEscape(secret))
	add(html.EscapeString(secret))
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
