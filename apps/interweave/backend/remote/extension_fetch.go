package remote

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

const (
	extensionFetchClientTimeout  = 60 * time.Second
	defaultExtensionFetchTimeout = 15 * time.Second
	maxExtensionFetchTimeout     = 30 * time.Second
	defaultExtensionFetchMaxBody = 4 * 1024 * 1024  // 4 MiB
	maxExtensionFetchMaxBody     = 10 * 1024 * 1024 // 10 MiB
)

var allowedExtensionFetchRequestHeaders = map[string]string{
	"Accept":            "Accept",
	"If-None-Match":     "If-None-Match",
	"If-Modified-Since": "If-Modified-Since",
	"User-Agent":        "User-Agent",
	"Accept-Language":   "Accept-Language",
	"Cache-Control":     "Cache-Control",
}

var extensionFetchResponseHeaders = []string{
	"Content-Type",
	"ETag",
	"Last-Modified",
	"Cache-Control",
	"Retry-After",
	"Content-Length",
}

// ExtensionFetchRequest 描述扩展进程发起的受控只读出站 HTTP 请求。
type ExtensionFetchRequest struct {
	Method       string
	URL          string
	Headers      map[string]string
	TimeoutMs    int
	MaxBodyBytes int
}

// ExtensionFetchResponse 描述受控出站 HTTP 请求的响应结果。
type ExtensionFetchResponse struct {
	StatusCode int
	Headers    map[string]string
	Body       []byte
	FinalURL   string
	Truncated  bool
}

// ExtensionFetcher 为扩展宿主提供带 SSRF 防护、超时与响应体上限的只读出站抓取能力。
type ExtensionFetcher struct {
	client *http.Client
}

// NewExtensionFetcher 构建使用 SSRF 安全客户端的 ExtensionFetcher，客户端硬顶 60s。
func NewExtensionFetcher(proxy ProxyFunc) *ExtensionFetcher {
	return &ExtensionFetcher{
		client: NewSSRFSafeClientWithProxy(extensionFetchClientTimeout, proxy),
	}
}

func newExtensionFetcherWithClient(client *http.Client) *ExtensionFetcher {
	return &ExtensionFetcher{client: client}
}

func resolveExtensionFetchTimeout(timeoutMs int) time.Duration {
	if timeoutMs <= 0 {
		return defaultExtensionFetchTimeout
	}
	d := time.Duration(timeoutMs) * time.Millisecond
	if d > maxExtensionFetchTimeout {
		return maxExtensionFetchTimeout
	}
	return d
}

func resolveExtensionFetchMaxBodyBytes(maxBytes int) int {
	if maxBytes <= 0 {
		return defaultExtensionFetchMaxBody
	}
	if maxBytes > maxExtensionFetchMaxBody {
		return maxExtensionFetchMaxBody
	}
	return maxBytes
}

// Fetch 执行一次受控的 GET/HEAD 出站请求。
func (f *ExtensionFetcher) Fetch(ctx context.Context, req ExtensionFetchRequest) (ExtensionFetchResponse, error) {
	if f == nil || f.client == nil {
		return ExtensionFetchResponse{}, errors.New("extension fetcher is not initialized")
	}
	if ctx == nil {
		ctx = context.Background()
	}

	method := strings.ToUpper(strings.TrimSpace(req.Method))
	if method == "" {
		method = http.MethodGet
	}
	if method != http.MethodGet && method != http.MethodHead {
		return ExtensionFetchResponse{}, fmt.Errorf("extension fetch: unsupported method %q (only GET and HEAD are allowed)", req.Method)
	}

	rawURL := strings.TrimSpace(req.URL)
	parsed, err := url.Parse(rawURL)
	if err != nil || parsed == nil {
		return ExtensionFetchResponse{}, fmt.Errorf("%w: invalid URL %q", ErrSSRFBlocked, req.URL)
	}
	scheme := strings.ToLower(strings.TrimSpace(parsed.Scheme))
	if scheme != "http" && scheme != "https" {
		return ExtensionFetchResponse{}, fmt.Errorf("%w: disallowed scheme %q", ErrSSRFBlocked, parsed.Scheme)
	}
	if strings.TrimSpace(parsed.Hostname()) == "" {
		return ExtensionFetchResponse{}, fmt.Errorf("%w: empty host", ErrSSRFBlocked)
	}

	timeout := resolveExtensionFetchTimeout(req.TimeoutMs)
	reqCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	httpReq, err := http.NewRequestWithContext(reqCtx, method, parsed.String(), nil)
	if err != nil {
		return ExtensionFetchResponse{}, err
	}

	for key, value := range req.Headers {
		canonical, ok := allowedExtensionFetchRequestHeaders[http.CanonicalHeaderKey(strings.TrimSpace(key))]
		if !ok {
			continue
		}
		trimmed := strings.TrimSpace(value)
		if trimmed != "" {
			httpReq.Header.Set(canonical, trimmed)
		}
	}

	resp, err := f.client.Do(httpReq)
	if err != nil {
		return ExtensionFetchResponse{}, err
	}
	defer resp.Body.Close()

	maxBody := resolveExtensionFetchMaxBodyBytes(req.MaxBodyBytes)
	var body []byte
	truncated := false
	if resp.Body != nil {
		data, readErr := io.ReadAll(io.LimitReader(resp.Body, int64(maxBody)+1))
		if readErr != nil {
			return ExtensionFetchResponse{}, fmt.Errorf("extension fetch: read response body: %w", readErr)
		}
		if len(data) > maxBody {
			body = data[:maxBody]
			truncated = true
		} else {
			body = data
		}
	}

	headers := make(map[string]string)
	for _, name := range extensionFetchResponseHeaders {
		if val := resp.Header.Get(name); val != "" {
			headers[name] = val
		}
	}

	finalURL := parsed.String()
	if resp.Request != nil && resp.Request.URL != nil {
		finalURL = resp.Request.URL.String()
	}

	return ExtensionFetchResponse{
		StatusCode: resp.StatusCode,
		Headers:    headers,
		Body:       body,
		FinalURL:   finalURL,
		Truncated:  truncated,
	}, nil
}
