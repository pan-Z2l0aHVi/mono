package remote

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"golang.org/x/net/http/httpproxy"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/proxyfallback"
)

// ProxyFunc 按 http.Transport.Proxy 的形状从系统设置解析代理；返回 (nil, nil) 表示直连。
// 类型别名让装配处与平台实现共享同一个签名。
type ProxyFunc = func(*http.Request) (*url.URL, error)

// FetcherOption 在装配期定制 Fetcher。
type FetcherOption func(*Fetcher)

// ConditionalHeaders 描述发往上游的 HTTP 条件请求头，用于 Stale-While-Revalidate 回源校验。
type ConditionalHeaders struct {
	IfNoneMatch     string
	IfModifiedSince string
}

// StreamResult 描述 GetStreamWithMeta / GetStreamConditional 返回的流式响应及元数据。
// 当 StatusCode == http.StatusNotModified (304) 时 Body 为 nil，调用方无需关闭响应体。
type StreamResult struct {
	Body               io.ReadCloser
	ContentType        string
	ContentDisposition string
	ContentLength      int64
	StatusCode         int
	ETag               string
	LastModified       string
	CacheControl       string
}

// HTTPStatusError 表示远端返回了非 2xx/3xx 的 HTTP 状态码，供调用方区分确定性失败（如 404/410）与瞬时故障。
type HTTPStatusError struct {
	URL         string
	StatusCode  int
	ContentType string
	RetryAfter  time.Duration
}

func (e *HTTPStatusError) Error() string {
	return fmt.Sprintf("fetch %s: HTTP %d", e.URL, e.StatusCode)
}

// HTTPStatus 返回底层 HTTP 状态码，供调用方通过接口解耦判断。
func (e *HTTPStatusError) HTTPStatus() int {
	return e.StatusCode
}

const defaultMaxIdleConnsPerHost = 16

func newPooledTransport(proxy ProxyFunc) *http.Transport {
	var tr *http.Transport
	if base, ok := http.DefaultTransport.(*http.Transport); ok {
		tr = base.Clone()
	} else {
		tr = &http.Transport{}
	}
	tr.ForceAttemptHTTP2 = true
	tr.MaxIdleConnsPerHost = defaultMaxIdleConnsPerHost
	tr.Proxy = proxy
	return tr
}

func parseRetryAfter(raw string, now time.Time) time.Duration {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return 0
	}
	if secs, err := strconv.Atoi(trimmed); err == nil {
		if secs <= 0 {
			return 0
		}
		return time.Duration(secs) * time.Second
	}
	if until, err := http.ParseTime(trimmed); err == nil {
		if d := until.Sub(now); d > 0 {
			return d
		}
	}
	return 0
}

const (
	// envProbeUseProxy 控制 URL 探测是否遵循代理配置（HTTP_PROXY/HTTPS_PROXY/NO_PROXY 与系统代理）。
	// 默认开启；设为 "0" / "false" / "off" / "no" 时强制直连。
	envProbeUseProxy = "INTERWEAVE_PROBE_USE_PROXY"
	// maxProbeRedirects 限制探测路径的最大重定向跳数，避免重定向环路并覆盖多跳域名轮换。
	maxProbeRedirects = 10
)

type envProxySnapshot struct {
	httpProxy       string
	httpProxyLower  string
	httpsProxy      string
	httpsProxyLower string
	noProxy         string
	noProxyLower    string
}

type cachedEnvProxyEntry struct {
	snap envProxySnapshot
	fn   func(*url.URL) (*url.URL, error)
}

var cachedEnvProxy atomic.Pointer[cachedEnvProxyEntry]

func readEnvProxySnapshot() envProxySnapshot {
	return envProxySnapshot{
		httpProxy:       os.Getenv("HTTP_PROXY"),
		httpProxyLower:  os.Getenv("http_proxy"),
		httpsProxy:      os.Getenv("HTTPS_PROXY"),
		httpsProxyLower: os.Getenv("https_proxy"),
		noProxy:         os.Getenv("NO_PROXY"),
		noProxyLower:    os.Getenv("no_proxy"),
	}
}

// DynamicEnvProxy 按请求动态感知 HTTP_PROXY / HTTPS_PROXY / NO_PROXY 变更，
// 同时缓存已编译的 httpproxy.ProxyFunc，避免每请求重复解析代理 URL 与 NO_PROXY 规则。
func DynamicEnvProxy(req *http.Request) (*url.URL, error) {
	if req == nil || req.URL == nil {
		return nil, nil
	}
	snap := readEnvProxySnapshot()
	if entry := cachedEnvProxy.Load(); entry != nil && entry.snap == snap {
		return entry.fn(req.URL)
	}
	fn := httpproxy.FromEnvironment().ProxyFunc()
	cachedEnvProxy.Store(&cachedEnvProxyEntry{snap: snap, fn: fn})
	return fn(req.URL)
}

// ProbeProxyEnabledFromEnv 读取环境变量开关，默认开启代理。
func ProbeProxyEnabledFromEnv() bool {
	raw := strings.TrimSpace(strings.ToLower(os.Getenv(envProbeUseProxy)))
	switch raw {
	case "0", "false", "off", "no":
		return false
	default:
		return true
	}
}

// ToggleableProxy 为代理解析函数叠加可配置的运行时开关；关闭时返回 (nil, nil) 走直连。
func ToggleableProxy(proxy ProxyFunc, enabled func() bool) ProxyFunc {
	if proxy == nil {
		return nil
	}
	return func(req *http.Request) (*url.URL, error) {
		if enabled != nil {
			if !enabled() {
				return nil, nil
			}
		} else if !ProbeProxyEnabledFromEnv() {
			return nil, nil
		}
		return proxy(req)
	}
}

var (
	errTooManyRedirects         = errors.New("stopped after too many redirects")
	errDisallowedRedirectScheme = errors.New("disallowed redirect scheme")
)

func newDefaultCheckRedirect(maxRedirects int) func(*http.Request, []*http.Request) error {
	return func(req *http.Request, via []*http.Request) error {
		if len(via) > maxRedirects {
			return fmt.Errorf("%w (max %d)", errTooManyRedirects, maxRedirects)
		}
		scheme := strings.ToLower(strings.TrimSpace(req.URL.Scheme))
		if scheme != "http" && scheme != "https" {
			return fmt.Errorf("%w %q", errDisallowedRedirectScheme, req.URL.Scheme)
		}
		stripSensitiveRedirectHeaders(req, via)
		return nil
	}
}

// WithProxy 注入系统代理解析。读取 OS 设置的能力在 backend/native（见 native.SystemProxy），
// remote 只接收注入：出站 HTTP 的边界在 remote，OS 边界在 native，装配在 main.go。
// 代理进程退出后残留的系统配置不应拖垮抓取：代理连接失败时 GET 请求回退直连。
func WithProxy(proxy ProxyFunc) FetcherOption {
	return func(f *Fetcher) {
		f.proxy = proxy
		f.rebuildProxyTransport()
	}
}

// WithProxyEnabled 注入运行时代理总开关（如设置项或测试开关）；为 nil 时回落环境变量开关。
func WithProxyEnabled(enabled func() bool) FetcherOption {
	return func(f *Fetcher) {
		f.proxyEnabled = enabled
		f.rebuildProxyTransport()
	}
}

func (f *Fetcher) effectiveProxy() ProxyFunc {
	base := f.proxy
	if base == nil {
		base = DynamicEnvProxy
	}
	return ToggleableProxy(base, f.proxyEnabled)
}

// ProxyFunc 返回当前 Fetcher 实际生效的代理解析函数（含运行时开关），供 SSRF-safe Fetcher 复用。
func (f *Fetcher) ProxyFunc() ProxyFunc {
	if f == nil {
		return ToggleableProxy(DynamicEnvProxy, nil)
	}
	return f.effectiveProxy()
}

func (f *Fetcher) rebuildProxyTransport() {
	if f.customTransport {
		return
	}
	// Transport 的 Proxy 每个请求都会被调用，系统设置与开关变化因此按请求生效；
	// 单例 Transport 保住连接池，不为每次请求重建。
	if f.proxy != nil {
		f.client.Transport = proxyfallback.New(
			newPooledTransport(f.effectiveProxy()),
			newPooledTransport(nil),
		)
		return
	}
	f.client.Transport = newPooledTransport(f.effectiveProxy())
}

// WithTransport 注入自定义 http.RoundTripper（用于离线单测隔离 Fetcher 自身出站请求，不影响 RangeProxyClient）。
// 传 nil 时保留默认 pooled transport；与 WithProxy 同时使用时按 option 传入顺序后者覆盖前者。
func WithTransport(rt http.RoundTripper) FetcherOption {
	return func(f *Fetcher) {
		if rt != nil {
			f.customTransport = true
			f.client.Transport = rt
		}
	}
}

// NewFetcher 建立Fetcher：默认 10 秒总时限（纳入预算的产品规则），可经 FetcherOption 定制。
func NewFetcher(options ...FetcherOption) *Fetcher {
	f := &Fetcher{
		client: &http.Client{
			Timeout:       10 * time.Second,
			CheckRedirect: newDefaultCheckRedirect(maxProbeRedirects),
		},
	}
	f.rebuildProxyTransport()
	for _, option := range options {
		option(f)
	}
	return f
}

// GetStream 发起一次 GET 并把未读的响应体交回调用方，由调用方负责关闭；非 2xx/3xx 视为失败。
// 壁纸下载这类「要正文、不要解析」的读取走这里，与 FetchURL 的元数据读取分开：
// GetStream 不做任何内容解析，也不把正文驻留内存。
func (f *Fetcher) GetStream(ctx context.Context, targetURL string) (io.ReadCloser, error) {
	res, err := f.GetStreamWithMeta(ctx, targetURL)
	if err != nil {
		return nil, err
	}
	return res.Body, nil
}

// GetDownloadStream 面向用户主动触发的文件下载：复用连接池与系统代理回退，
// 不施加 Fetcher 的 10 秒短总时限，改为完全由调用方 ctx 控制超时与取消；
// 仅接受最终 2xx 响应，避免未自动跳转的 3xx 空体被当成完整文件落盘。
func (f *Fetcher) GetDownloadStream(ctx context.Context, targetURL string) (io.ReadCloser, error) {
	res, err := f.GetDownloadStreamWithMeta(ctx, targetURL)
	if err != nil {
		return nil, err
	}
	return res.Body, nil
}

func originRefererForDownload(originURL, targetURL string) string {
	orig, err := url.Parse(strings.TrimSpace(originURL))
	if err != nil || orig.Host == "" {
		return ""
	}
	origScheme := strings.ToLower(orig.Scheme)
	if origScheme != "http" && origScheme != "https" {
		return ""
	}
	if target, err := url.Parse(strings.TrimSpace(targetURL)); err == nil && target.Scheme != "" {
		if origScheme == "https" && strings.EqualFold(target.Scheme, "http") {
			return ""
		}
	}
	return origScheme + "://" + orig.Host + "/"
}

// GetDownloadStreamWithMeta 与 GetDownloadStream 相同，额外返回 Content-Type、Content-Disposition 与 Content-Length，
// 并附带与浏览器一致的 Accept / Accept-Language / Referer 请求头（跨重定向遵循 strict-origin-when-cross-origin），
// 避免防盗链媒体 CDN 返回 403 或 HTML 拦截页。
func (f *Fetcher) GetDownloadStreamWithMeta(ctx context.Context, targetURL string) (StreamResult, error) {
	baseCheck := newDefaultCheckRedirect(maxProbeRedirects)
	client := &http.Client{
		Transport: f.client.Transport,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if err := baseCheck(req, via); err != nil {
				return err
			}
			req.Header.Set("User-Agent", DefaultUserAgent)
			req.Header.Set("Accept", "*/*")
			req.Header.Set("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.8")
			if ref := originRefererForDownload(targetURL, req.URL.String()); ref != "" {
				req.Header.Set("Referer", ref)
			} else {
				req.Header.Del("Referer")
			}
			return nil
		},
	}
	return f.doDownloadStreamRequest(ctx, client, targetURL)
}

func (f *Fetcher) doDownloadStreamRequest(ctx context.Context, client *http.Client, targetURL string) (StreamResult, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, targetURL, nil)
	if err != nil {
		return StreamResult{}, err
	}
	req.Header.Set("User-Agent", DefaultUserAgent)
	req.Header.Set("Accept", "*/*")
	req.Header.Set("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.8")
	if ref := originRefererForDownload(targetURL, targetURL); ref != "" {
		req.Header.Set("Referer", ref)
	}
	resp, err := client.Do(req)
	if err != nil {
		return StreamResult{}, err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= http.StatusMultipleChoices {
		var retryAfter time.Duration
		if resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode == http.StatusServiceUnavailable {
			retryAfter = parseRetryAfter(resp.Header.Get("Retry-After"), time.Now())
		}
		_ = resp.Body.Close()
		return StreamResult{}, &HTTPStatusError{
			URL:         targetURL,
			StatusCode:  resp.StatusCode,
			ContentType: resp.Header.Get("Content-Type"),
			RetryAfter:  retryAfter,
		}
	}
	return StreamResult{
		Body:               resp.Body,
		ContentType:        resp.Header.Get("Content-Type"),
		ContentDisposition: resp.Header.Get("Content-Disposition"),
		ContentLength:      resp.ContentLength,
		StatusCode:         resp.StatusCode,
		ETag:               resp.Header.Get("ETag"),
		LastModified:       resp.Header.Get("Last-Modified"),
		CacheControl:       resp.Header.Get("Cache-Control"),
	}, nil
}

// GetStreamWithMeta 发起一次 GET 并返回响应体、Content-Type、Content-Length、缓存验证头与状态码；
// 仅 2xx（及条件请求下的 304）视为成功，其余非 2xx（含未自动跳转的 3xx）会关闭 Body 并返回 *HTTPStatusError。
func (f *Fetcher) GetStreamWithMeta(ctx context.Context, targetURL string) (StreamResult, error) {
	return f.GetStreamConditional(ctx, targetURL, ConditionalHeaders{})
}

// GetStreamConditional 发起带可选条件请求头（If-None-Match / If-Modified-Since）的 GET 请求。
// 若上游返回 304 Not Modified，立即关闭响应体并返回 Body=nil 与最新响应头（ETag / Last-Modified / Cache-Control）；
// 其余非 2xx（含未自动跳转的 3xx 如 300/302）一律返回 *HTTPStatusError。
func (f *Fetcher) GetStreamConditional(ctx context.Context, targetURL string, cond ConditionalHeaders) (StreamResult, error) {
	return f.doStreamRequest(ctx, f.client, targetURL, cond, http.StatusMultipleChoices, true)
}

func (f *Fetcher) doStreamRequest(
	ctx context.Context,
	client *http.Client,
	targetURL string,
	cond ConditionalHeaders,
	maxSuccessExclusive int,
	allowNotModified bool,
) (StreamResult, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, targetURL, nil)
	if err != nil {
		return StreamResult{}, err
	}
	req.Header.Set("User-Agent", DefaultUserAgent)
	if cond.IfNoneMatch != "" {
		req.Header.Set("If-None-Match", cond.IfNoneMatch)
	}
	if cond.IfModifiedSince != "" {
		req.Header.Set("If-Modified-Since", cond.IfModifiedSince)
	}
	resp, err := client.Do(req)
	if err != nil {
		return StreamResult{}, err
	}
	if allowNotModified && resp.StatusCode == http.StatusNotModified {
		_ = resp.Body.Close()
		return StreamResult{
			Body:         nil,
			StatusCode:   http.StatusNotModified,
			ETag:         resp.Header.Get("ETag"),
			LastModified: resp.Header.Get("Last-Modified"),
			CacheControl: resp.Header.Get("Cache-Control"),
		}, nil
	}
	if resp.StatusCode < 200 || resp.StatusCode >= maxSuccessExclusive {
		var retryAfter time.Duration
		if resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode == http.StatusServiceUnavailable {
			retryAfter = parseRetryAfter(resp.Header.Get("Retry-After"), time.Now())
		}
		_ = resp.Body.Close()
		return StreamResult{}, &HTTPStatusError{
			URL:         targetURL,
			StatusCode:  resp.StatusCode,
			ContentType: resp.Header.Get("Content-Type"),
			RetryAfter:  retryAfter,
		}
	}
	return StreamResult{
		Body:               resp.Body,
		ContentType:        resp.Header.Get("Content-Type"),
		ContentDisposition: resp.Header.Get("Content-Disposition"),
		ContentLength:      resp.ContentLength,
		StatusCode:         resp.StatusCode,
		ETag:               resp.Header.Get("ETag"),
		LastModified:       resp.Header.Get("Last-Modified"),
		CacheControl:       resp.Header.Get("Cache-Control"),
	}, nil
}

// RangeProxyClient 构建复用当前系统代理配置但强制执行双路径 SSRF 校验与禁压缩的受控 Range 客户端。
func (f *Fetcher) RangeProxyClient(timeout time.Duration) *http.Client {
	var proxy ProxyFunc
	if f != nil {
		proxy = f.proxy
	}
	if proxy == nil {
		proxy = http.ProxyFromEnvironment
	}
	return NewSSRFSafeRangeClient(timeout, proxy)
}
