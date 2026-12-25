// cspell:ignore CGNAT SIIT Mihomo NXDOMAIN

package remote

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/proxyfallback"
)

// ErrSSRFBlocked 表示目标 URL 或其解析出的 IP 命中受限内网/环回/保留网段或非法协议。
var ErrSSRFBlocked = errors.New("outbound request blocked by SSRF policy")

const (
	maxSSRFRedirects          = 8
	maxRangeProxyRedirects    = 8
	defaultDNSCacheTTL        = 15 * time.Second
	defaultDNSCacheMaxEntries = 512
)

type dnsCacheEntry struct {
	addrs     []net.IPAddr
	expiresAt time.Time
}

// boundedDNSCache 为出站 Transport 提供有界短 TTL 的正结果 DNS 缓存：
//   - 仅缓存非空正结果，绝不缓存错误/空结果（避免瞬时 DNS 故障被黏住）；
//   - 容量上限 maxEntries，满时先清过期项再逐出最早过期项；
//   - 命中缓存的 IP 仍由调用方每次执行 SSRF 策略校验，不绕过任何安全检查。
type boundedDNSCache struct {
	mu         sync.RWMutex
	ttl        time.Duration
	maxEntries int
	now        func() time.Time
	entries    map[string]dnsCacheEntry
}

func newBoundedDNSCache(ttl time.Duration, maxEntries int) *boundedDNSCache {
	if ttl <= 0 {
		ttl = defaultDNSCacheTTL
	}
	if maxEntries <= 0 {
		maxEntries = defaultDNSCacheMaxEntries
	}
	return &boundedDNSCache{
		ttl:        ttl,
		maxEntries: maxEntries,
		now:        time.Now,
		entries:    make(map[string]dnsCacheEntry),
	}
}

func (c *boundedDNSCache) lookup(ctx context.Context, host string, base ipLookupFunc) ([]net.IPAddr, error) {
	if c == nil {
		return base(ctx, host)
	}
	key := strings.ToLower(strings.TrimSpace(host))
	now := c.now()

	c.mu.RLock()
	if entry, ok := c.entries[key]; ok && now.Before(entry.expiresAt) {
		c.mu.RUnlock()
		return entry.addrs, nil
	}
	c.mu.RUnlock()

	addrs, err := base(ctx, host)
	if err != nil || len(addrs) == 0 {
		return addrs, err
	}

	cloned := make([]net.IPAddr, len(addrs))
	copy(cloned, addrs)

	c.mu.Lock()
	now = c.now()
	if len(c.entries) >= c.maxEntries {
		var oldestKey string
		var oldestExp time.Time
		for k, v := range c.entries {
			if !now.Before(v.expiresAt) {
				delete(c.entries, k)
				continue
			}
			if oldestKey == "" || v.expiresAt.Before(oldestExp) {
				oldestKey = k
				oldestExp = v.expiresAt
			}
		}
		if len(c.entries) >= c.maxEntries && oldestKey != "" {
			delete(c.entries, oldestKey)
		}
	}
	c.entries[key] = dnsCacheEntry{
		addrs:     cloned,
		expiresAt: now.Add(c.ttl),
	}
	c.mu.Unlock()
	return cloned, nil
}

func (c *boundedDNSCache) evict(host string) {
	if c == nil {
		return
	}
	key := strings.ToLower(strings.TrimSpace(host))
	c.mu.Lock()
	delete(c.entries, key)
	c.mu.Unlock()
}

// tunFakeIPPrefix 对应 RFC 2544 网段，桌面端 Clash/Mihomo/Surge/Sing-box 等 TUN Fake-IP 模式普遍使用该网段映射域名。
var tunFakeIPPrefix = netip.MustParsePrefix("198.18.0.0/15")

var blockedPrefixes = mustParsePrefixes(
	"0.0.0.0/8",       // RFC 1122 "this network"
	"100.64.0.0/10",   // RFC 6598 CGNAT
	"192.0.0.0/24",    // RFC 6890 IETF protocol assignments (incl. DS-Lite / NAT64 discovery)
	"192.0.2.0/24",    // RFC 5737 TEST-NET-1
	"192.88.99.0/24",  // RFC 7526 6to4 relay anycast
	"198.18.0.0/15",   // RFC 2544 benchmark
	"198.51.100.0/24", // RFC 5737 TEST-NET-2
	"203.0.113.0/24",  // RFC 5737 TEST-NET-3
	"240.0.0.0/4",     // RFC 1112 reserved + 255.255.255.255/32 broadcast
	"::/96",           // RFC 4291 deprecated IPv4-compatible IPv6 (e.g. ::127.0.0.1)
	"::ffff:0:0:0/96", // RFC 2765 SIIT IPv4-translated
	"64:ff9b::/96",    // RFC 6052 NAT64 well-known prefix
	"64:ff9b:1::/48",  // RFC 8215 NAT64 local-use prefix
	"100::/64",        // RFC 6666 discard-only
	"2001::/32",       // RFC 4380 Teredo
	"2001:db8::/32",   // RFC 3849 documentation
	"2002::/16",       // RFC 3056 6to4
	"fc00::/7",        // IPv6 unique local
	"fe80::/10",       // IPv6 link-local
	"fec0::/10",       // RFC 3879 deprecated IPv6 site-local
)

func mustParsePrefixes(cidrs ...string) []netip.Prefix {
	out := make([]netip.Prefix, 0, len(cidrs))
	for _, cidr := range cidrs {
		out = append(out, netip.MustParsePrefix(cidr))
	}
	return out
}

// ValidatePublicIP 校验单个 IP 是否允许出站访问；先 Unmap IPv4-mapped IPv6 再拦截环回/私网/链路本地/未指定/保留段。
func ValidatePublicIP(ip net.IP) error {
	addr, ok := netip.AddrFromSlice(ip)
	if !ok {
		return fmt.Errorf("%w: invalid IP address", ErrSSRFBlocked)
	}
	addr = addr.Unmap()
	if !addr.IsValid() ||
		addr.IsLoopback() ||
		addr.IsPrivate() ||
		addr.IsLinkLocalUnicast() ||
		addr.IsLinkLocalMulticast() ||
		addr.IsMulticast() ||
		addr.IsUnspecified() ||
		addr.IsInterfaceLocalMulticast() {
		return fmt.Errorf("%w: non-public IP %s", ErrSSRFBlocked, addr.String())
	}
	for _, prefix := range blockedPrefixes {
		if prefix.Contains(addr) {
			return fmt.Errorf("%w: blocked range IP %s", ErrSSRFBlocked, addr.String())
		}
	}
	return nil
}

// ipLookupFunc 允许测试注入可控 DNS 解析器而不依赖外部网络。
type ipLookupFunc func(ctx context.Context, host string) ([]net.IPAddr, error)

// NewSSRFSafeClient 构建受限出站 HTTP 客户端：
//   - 仅允许 http/https，Proxy: nil 禁代理穿透；
//   - 保持 req.URL.Host 为原始域名且不改写共享 TLSConfig（保留原生 TLS SNI 与 HTTP/2 协商）；
//   - 在 Transport.DialContext 中解析 DNS、校验全部返回 IP 后直连已校验字面量 IP（消除 DNS Rebinding TOCTOU）；
//   - CheckRedirect 限制跳转 <= 8 次并每跳重检协议。
func NewSSRFSafeClient(timeout time.Duration) *http.Client {
	return newSSRFSafeClientWithLookup(timeout, nil, nil)
}

func isDisallowedLocalHost(host string) bool {
	h := strings.ToLower(strings.TrimSpace(host))
	return h == "localhost" || strings.HasSuffix(h, ".localhost") || strings.HasSuffix(h, ".local")
}

// stripSensitiveRedirectHeaders 在跨源重定向时剥离敏感认证与会话请求头，防止凭据泄露至第三方源。
func stripSensitiveRedirectHeaders(req *http.Request, via []*http.Request) {
	if req == nil || len(via) == 0 {
		return
	}
	prev := via[len(via)-1]
	if prev == nil || prev.URL == nil || req.URL == nil {
		return
	}
	sameOrigin := strings.EqualFold(prev.URL.Scheme, req.URL.Scheme) &&
		strings.EqualFold(prev.URL.Host, req.URL.Host)
	if !sameOrigin {
		req.Header.Del("Authorization")
		req.Header.Del("Proxy-Authorization")
		req.Header.Del("Cookie")
	}
}

func newSSRFCheckRedirect(maxRedirects int) func(*http.Request, []*http.Request) error {
	return func(req *http.Request, via []*http.Request) error {
		if len(via) > maxRedirects {
			return fmt.Errorf("%w: too many redirects (max %d)", ErrSSRFBlocked, maxRedirects)
		}
		scheme := strings.ToLower(strings.TrimSpace(req.URL.Scheme))
		if scheme != "http" && scheme != "https" {
			return fmt.Errorf("%w: disallowed redirect scheme %q", ErrSSRFBlocked, req.URL.Scheme)
		}
		stripSensitiveRedirectHeaders(req, via)
		return nil
	}
}

func newSSRFDirectTransport(
	lookup ipLookupFunc,
	dialer *net.Dialer,
	disableCompression bool,
	resolvedIPValidator func(net.IP) error,
	dnsCache *boundedDNSCache,
) *http.Transport {
	baseLookup := lookup
	if baseLookup == nil {
		baseLookup = net.DefaultResolver.LookupIPAddr
		if dnsCache == nil {
			dnsCache = newBoundedDNSCache(defaultDNSCacheTTL, defaultDNSCacheMaxEntries)
		}
	}
	if dialer == nil {
		dialer = &net.Dialer{
			Timeout:   5 * time.Second,
			KeepAlive: 30 * time.Second,
		}
	}
	if resolvedIPValidator == nil {
		resolvedIPValidator = ValidatePublicIP
	}

	return &http.Transport{
		Proxy:                 nil, // 显式禁止环境变量代理穿透内网拦截
		DisableCompression:    disableCompression,
		ForceAttemptHTTP2:     true,
		MaxIdleConns:          32,
		MaxIdleConnsPerHost:   16,
		IdleConnTimeout:       30 * time.Second,
		TLSHandshakeTimeout:   5 * time.Second,
		ExpectContinueTimeout: 1 * time.Second,
		DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			host, port, err := net.SplitHostPort(addr)
			if err != nil {
				return nil, fmt.Errorf("%w: invalid address %q", ErrSSRFBlocked, addr)
			}
			if isDisallowedLocalHost(host) {
				return nil, fmt.Errorf("%w: disallowed local host %q", ErrSSRFBlocked, host)
			}
			// 字面量 IP 始终走 ValidatePublicIP；域名先解析再按策略校验全部返回的 IP。
			var validIPs []net.IP
			usedCache := false
			if parsed := net.ParseIP(host); parsed != nil {
				if err := ValidatePublicIP(parsed); err != nil {
					return nil, err
				}
				validIPs = []net.IP{parsed}
			} else {
				var addrs []net.IPAddr
				if dnsCache != nil {
					usedCache = true
					addrs, err = dnsCache.lookup(ctx, host, baseLookup)
				} else {
					addrs, err = baseLookup(ctx, host)
				}
				if err != nil {
					return nil, err
				}
				if len(addrs) == 0 {
					return nil, fmt.Errorf("%w: host %q resolved to no addresses", ErrSSRFBlocked, host)
				}
				validIPs = make([]net.IP, 0, len(addrs))
				for _, ipAddr := range addrs {
					if err := resolvedIPValidator(ipAddr.IP); err != nil {
						return nil, err
					}
					validIPs = append(validIPs, ipAddr.IP)
				}
			}

			var lastErr error
			for _, ip := range validIPs {
				conn, err := dialer.DialContext(ctx, network, net.JoinHostPort(ip.String(), port))
				if err == nil {
					return conn, nil
				}
				lastErr = err
			}
			if usedCache {
				dnsCache.evict(host)
			}
			return nil, lastErr
		},
	}
}

func newSSRFSafeClientWithLookup(
	timeout time.Duration,
	lookup ipLookupFunc,
	dialer *net.Dialer,
) *http.Client {
	if timeout <= 0 {
		timeout = 8 * time.Second
	}
	return &http.Client{
		Timeout:       timeout,
		Transport:     newSSRFDirectTransport(lookup, dialer, false, ValidatePublicIP, nil),
		CheckRedirect: newSSRFCheckRedirect(maxSSRFRedirects),
	}
}

// NewSSRFSafeClientWithProxy 构建支持系统/环境代理与 SSRF 校验的出站客户端：
//   - 未命中代理（或代理关闭）：直连并严格校验所有解析 IP 为公网 IP；
//   - 命中代理：对本地 DNS 做预检（拦截环回/私网/链路本地/内网转换段），交由代理执行远端解析，
//     代理连接失败时回退到 SSRF 直连 Transport；
//   - CheckRedirect 限制 <= 8 跳且每跳重检协议。
func NewSSRFSafeClientWithProxy(timeout time.Duration, proxy ProxyFunc) *http.Client {
	return newSSRFSafeClientWithProxyAndLookup(timeout, proxy, nil, nil)
}

func newSSRFSafeClientWithProxyAndLookup(
	timeout time.Duration,
	proxy ProxyFunc,
	lookup ipLookupFunc,
	dialer *net.Dialer,
) *http.Client {
	if timeout <= 0 {
		timeout = 8 * time.Second
	}
	var sharedDNSCache *boundedDNSCache
	if lookup == nil {
		sharedDNSCache = newBoundedDNSCache(defaultDNSCacheTTL, defaultDNSCacheMaxEntries)
	}
	directTransport := newSSRFDirectTransport(lookup, dialer, false, ValidatePublicIP, sharedDNSCache)

	var rt http.RoundTripper = directTransport
	if proxy != nil {
		proxyDialer := dialer
		if proxyDialer == nil {
			proxyDialer = &net.Dialer{
				Timeout:   5 * time.Second,
				KeepAlive: 30 * time.Second,
			}
		}
		rawProxyTransport := &http.Transport{
			Proxy:                 proxy,
			ForceAttemptHTTP2:     true,
			MaxIdleConns:          32,
			MaxIdleConnsPerHost:   16,
			IdleConnTimeout:       30 * time.Second,
			TLSHandshakeTimeout:   5 * time.Second,
			ExpectContinueTimeout: 1 * time.Second,
			DialContext:           proxyDialer.DialContext,
		}
		rt = &ssrfProxyPrecheckTransport{
			proxied:  proxyfallback.New(rawProxyTransport, directTransport),
			direct:   directTransport,
			proxy:    proxy,
			lookup:   lookup,
			dnsCache: sharedDNSCache,
		}
	}

	return &http.Client{
		Timeout:       timeout,
		Transport:     rt,
		CheckRedirect: newSSRFCheckRedirect(maxSSRFRedirects),
	}
}

// NewSSRFSafeFetcher 构建使用受限 SSRF 安全客户端的 Fetcher，专供 MCP 触发的 URL 探测与下载使用。
// 默认遵循环境变量代理配置（HTTP_PROXY/HTTPS_PROXY/NO_PROXY）与 INTERWEAVE_PROBE_USE_PROXY 开关。
func NewSSRFSafeFetcher(timeout time.Duration) *Fetcher {
	return NewSSRFSafeFetcherWithProxy(timeout, ToggleableProxy(DynamicEnvProxy, nil))
}

// NewSSRFSafeFetcherWithProxy 构建带指定代理解析函数（如 macOS/Windows/Linux 系统代理 + 环境变量回落）的 SSRF 安全 Fetcher。
func NewSSRFSafeFetcherWithProxy(timeout time.Duration, proxy ProxyFunc) *Fetcher {
	return &Fetcher{
		client: NewSSRFSafeClientWithProxy(timeout, proxy),
		proxy:  proxy,
	}
}

// ValidateTargetURL 校验出站目标 URL（供系统代理路径的请求与每跳重定向预检使用）：
// 仅允许 http/https，拒绝 localhost/.local、非公网字面量 IP，并通过 DNS 预解析校验全部返回 IP。
func ValidateTargetURL(ctx context.Context, rawURL *url.URL) error {
	return validateTargetURLWithLookup(ctx, rawURL, net.DefaultResolver.LookupIPAddr)
}

// proxyPrecheckBlockedPrefixes 专供系统代理路径的本地 DNS 预检：
// 仅拦截可能指向本机/内网/运营商内网或内嵌 IPv4 转换段的地址，
// 放行非内网保留/过渡段（如 DNS 污染常见的 Teredo 2001::/32、6to4、TEST-NET），交给代理按原始域名执行远端解析；
// 若代理建连失败回退直连，directTransport 仍会用完整的 validateRangeResolvedIP 校验。
var proxyPrecheckBlockedPrefixes = mustParsePrefixes(
	"0.0.0.0/8",       // RFC 1122 "this network"
	"100.64.0.0/10",   // RFC 6598 CGNAT
	"::/96",           // RFC 4291 deprecated IPv4-compatible IPv6 (e.g. ::127.0.0.1)
	"::ffff:0:0:0/96", // RFC 2765 SIIT IPv4-translated
	"64:ff9b::/96",    // RFC 6052 NAT64 well-known prefix
	"64:ff9b:1::/48",  // RFC 8215 NAT64 local-use prefix
	"fec0::/10",       // RFC 3879 deprecated IPv6 site-local
)

// validateProxyPrecheckIP 专供命中系统代理时的本地 DNS 预检：
// 仅拦截环回/私网/链路本地/元数据/组播/未指定及内网转换段，避免本地 DNS 污染（如返回 2001::/32 Teredo 假地址）误杀代理出站。
func validateProxyPrecheckIP(ip net.IP) error {
	addr, ok := netip.AddrFromSlice(ip)
	if !ok {
		return fmt.Errorf("%w: invalid IP address", ErrSSRFBlocked)
	}
	addr = addr.Unmap()
	if !addr.IsValid() ||
		addr.IsLoopback() ||
		addr.IsPrivate() ||
		addr.IsLinkLocalUnicast() ||
		addr.IsLinkLocalMulticast() ||
		addr.IsMulticast() ||
		addr.IsUnspecified() ||
		addr.IsInterfaceLocalMulticast() {
		return fmt.Errorf("%w: non-public IP %s", ErrSSRFBlocked, addr.String())
	}
	for _, prefix := range proxyPrecheckBlockedPrefixes {
		if prefix.Contains(addr) {
			return fmt.Errorf("%w: blocked range IP %s", ErrSSRFBlocked, addr.String())
		}
	}
	return nil
}

// validateRangeResolvedIP 专供 RangeProxy 域名解析结果校验：
// 在严格拦截环回/私网/链路本地/保留段的基础上，放行域名解析出的 TUN Fake-IP（198.18.0.0/15）；
// 字面量 IP 仍走 ValidatePublicIP，不允许直接请求 http://198.18.x.x。
func validateRangeResolvedIP(ip net.IP) error {
	if err := ValidatePublicIP(ip); err != nil {
		if addr, ok := netip.AddrFromSlice(ip); ok && tunFakeIPPrefix.Contains(addr.Unmap()) {
			return nil
		}
		return err
	}
	return nil
}

func validateTargetURLSyntaxAndLiteralIP(rawURL *url.URL) (host string, isLiteralIP bool, err error) {
	if rawURL == nil {
		return "", false, fmt.Errorf("%w: nil target URL", ErrSSRFBlocked)
	}
	scheme := strings.ToLower(strings.TrimSpace(rawURL.Scheme))
	if scheme != "http" && scheme != "https" {
		return "", false, fmt.Errorf("%w: disallowed scheme %q", ErrSSRFBlocked, rawURL.Scheme)
	}
	host = strings.ToLower(strings.TrimSpace(rawURL.Hostname()))
	if host == "" {
		return "", false, fmt.Errorf("%w: empty host", ErrSSRFBlocked)
	}
	if isDisallowedLocalHost(host) {
		return "", false, fmt.Errorf("%w: disallowed local host %q", ErrSSRFBlocked, host)
	}
	if parsed := net.ParseIP(host); parsed != nil {
		return host, true, ValidatePublicIP(parsed)
	}
	return host, false, nil
}

func validateTargetURLWithLookup(ctx context.Context, rawURL *url.URL, lookup ipLookupFunc) error {
	host, isLiteralIP, err := validateTargetURLSyntaxAndLiteralIP(rawURL)
	if err != nil || isLiteralIP {
		return err
	}
	if lookup == nil {
		lookup = net.DefaultResolver.LookupIPAddr
	}
	addrs, err := lookup(ctx, host)
	if err != nil {
		return err
	}
	if len(addrs) == 0 {
		return fmt.Errorf("%w: host %q resolved to no addresses", ErrSSRFBlocked, host)
	}
	for _, ipAddr := range addrs {
		if err := ValidatePublicIP(ipAddr.IP); err != nil {
			return err
		}
	}
	return nil
}

type ssrfProxyPrecheckTransport struct {
	proxied  http.RoundTripper
	direct   http.RoundTripper
	proxy    ProxyFunc
	lookup   ipLookupFunc
	dnsCache *boundedDNSCache
}

func (t *ssrfProxyPrecheckTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	// 无论是否命中系统代理，都先强校验协议、localhost/.local 与字面量 IP。
	host, isLiteralIP, err := validateTargetURLSyntaxAndLiteralIP(req.URL)
	if err != nil {
		return nil, err
	}
	// 仅在请求实际命中系统代理时才走 proxied（含 proxyfallback 单次回退直连）。
	// 命中代理前对域名做一次尽力而为的本地 DNS 预检：若本地解析出私网/回环/链路本地/内网转换段 IP
	// 则拦截；放行 TUN Fake-IP（198.18.0.0/15）与 DNS 污染常见的非内网保留/过渡段（如 2001::/32 Teredo）
	// 以及本地解析失败场景，交给代理按原始域名执行远端解析。
	if t.proxy != nil {
		if proxyURL, err := t.proxy(req); err == nil && proxyURL != nil {
			if !isLiteralIP {
				lookup := t.lookup
				if lookup == nil {
					lookup = net.DefaultResolver.LookupIPAddr
				}
				var addrs []net.IPAddr
				var lookupErr error
				if t.dnsCache != nil && t.lookup == nil {
					addrs, lookupErr = t.dnsCache.lookup(req.Context(), host, lookup)
				} else {
					addrs, lookupErr = lookup(req.Context(), host)
				}
				if lookupErr == nil {
					for _, ipAddr := range addrs {
						if err := validateProxyPrecheckIP(ipAddr.IP); err != nil {
							return nil, err
						}
					}
				}
			}
			return t.proxied.RoundTrip(req)
		}
	}
	// 未命中系统代理（直连/绕过列表）直接走 direct 一次，避免经 proxyfallback 重复拨号。
	return t.direct.RoundTrip(req)
}

func (t *ssrfProxyPrecheckTransport) CloseIdleConnections() {
	if closer, ok := t.proxied.(interface{ CloseIdleConnections() }); ok {
		closer.CloseIdleConnections()
	}
	if closer, ok := t.direct.(interface{ CloseIdleConnections() }); ok {
		closer.CloseIdleConnections()
	}
}

// NewSSRFSafeRangeClient 构建专用于 RemoteRangeProxy 的受控 Range 出站客户端：
//   - DisableCompression: true，避免自动解压破坏字节偏移与 Content-Length；
//   - 直连路径（含代理建连失败回退直连）：DialContext 校验公网 IP 并拦截 localhost/.local（放行域名解析出的 TUN Fake-IP 198.18.0.0/15）；
//   - 系统代理路径（proxy != nil）：强校验协议、localhost/.local 与字面量 IP，命中代理时交给代理执行远端 DNS，未命中代理时直走 direct 避免重复拨号；
//   - CheckRedirect 限制 <= 8 跳且每跳重检协议，兼容多级 CDN 签名重定向。
func NewSSRFSafeRangeClient(timeout time.Duration, proxy ProxyFunc) *http.Client {
	return newSSRFSafeRangeClientWithLookup(timeout, proxy, nil, nil)
}

func newSSRFSafeRangeClientWithLookup(
	timeout time.Duration,
	proxy ProxyFunc,
	lookup ipLookupFunc,
	dialer *net.Dialer,
) *http.Client {
	if timeout <= 0 {
		timeout = 10 * time.Second
	}
	var sharedDNSCache *boundedDNSCache
	if lookup == nil {
		sharedDNSCache = newBoundedDNSCache(defaultDNSCacheTTL, defaultDNSCacheMaxEntries)
	}
	directTransport := newSSRFDirectTransport(lookup, dialer, true, validateRangeResolvedIP, sharedDNSCache)

	var rt http.RoundTripper = directTransport
	if proxy != nil {
		proxyDialer := dialer
		if proxyDialer == nil {
			proxyDialer = &net.Dialer{
				Timeout:   5 * time.Second,
				KeepAlive: 30 * time.Second,
			}
		}
		rawProxyTransport := &http.Transport{
			Proxy:                 proxy,
			DisableCompression:    true,
			ForceAttemptHTTP2:     true,
			MaxIdleConns:          32,
			MaxIdleConnsPerHost:   16,
			IdleConnTimeout:       30 * time.Second,
			TLSHandshakeTimeout:   5 * time.Second,
			ExpectContinueTimeout: 1 * time.Second,
			DialContext:           proxyDialer.DialContext,
		}
		rt = &ssrfProxyPrecheckTransport{
			proxied:  proxyfallback.New(rawProxyTransport, directTransport),
			direct:   directTransport,
			proxy:    proxy,
			lookup:   lookup,
			dnsCache: sharedDNSCache,
		}
	}

	return &http.Client{
		Timeout:       timeout,
		Transport:     rt,
		CheckRedirect: newSSRFCheckRedirect(maxRangeProxyRedirects),
	}
}
