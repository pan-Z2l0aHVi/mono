// cspell:ignore CGNAT SIIT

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
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/proxyfallback"
)

// ErrSSRFBlocked 表示目标 URL 或其解析出的 IP 命中受限内网/环回/保留网段或非法协议。
var ErrSSRFBlocked = errors.New("outbound request blocked by SSRF policy")

const maxSSRFRedirects = 3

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
//   - CheckRedirect 限制跳转 <= 3 次并每跳重检协议。
func NewSSRFSafeClient(timeout time.Duration) *http.Client {
	return newSSRFSafeClientWithLookup(timeout, nil, nil)
}

func newSSRFSafeClientWithLookup(
	timeout time.Duration,
	lookup ipLookupFunc,
	dialer *net.Dialer,
) *http.Client {
	if timeout <= 0 {
		timeout = 8 * time.Second
	}
	if lookup == nil {
		lookup = net.DefaultResolver.LookupIPAddr
	}
	if dialer == nil {
		dialer = &net.Dialer{
			Timeout:   5 * time.Second,
			KeepAlive: 30 * time.Second,
		}
	}

	transport := &http.Transport{
		Proxy:                 nil, // 显式禁止环境变量代理穿透内网拦截
		ForceAttemptHTTP2:     true,
		MaxIdleConns:          16,
		IdleConnTimeout:       30 * time.Second,
		TLSHandshakeTimeout:   5 * time.Second,
		ExpectContinueTimeout: 1 * time.Second,
		DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			host, port, err := net.SplitHostPort(addr)
			if err != nil {
				return nil, fmt.Errorf("%w: invalid address %q", ErrSSRFBlocked, addr)
			}
			// 字面量 IP 直接校验；域名先解析再校验全部返回的 IP。
			var validIPs []net.IP
			if parsed := net.ParseIP(host); parsed != nil {
				if err := ValidatePublicIP(parsed); err != nil {
					return nil, err
				}
				validIPs = []net.IP{parsed}
			} else {
				addrs, err := lookup(ctx, host)
				if err != nil {
					return nil, err
				}
				if len(addrs) == 0 {
					return nil, fmt.Errorf("%w: host %q resolved to no addresses", ErrSSRFBlocked, host)
				}
				validIPs = make([]net.IP, 0, len(addrs))
				for _, ipAddr := range addrs {
					if err := ValidatePublicIP(ipAddr.IP); err != nil {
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
			return nil, lastErr
		},
	}

	return &http.Client{
		Timeout:   timeout,
		Transport: transport,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) > maxSSRFRedirects {
				return fmt.Errorf("%w: too many redirects (max %d)", ErrSSRFBlocked, maxSSRFRedirects)
			}
			scheme := strings.ToLower(strings.TrimSpace(req.URL.Scheme))
			if scheme != "http" && scheme != "https" {
				return fmt.Errorf("%w: disallowed redirect scheme %q", ErrSSRFBlocked, req.URL.Scheme)
			}
			return nil
		},
	}
}

// NewSSRFSafeFetcher 构建使用受限 SSRF 安全客户端的 Fetcher，专供 MCP 触发的 URL 探测与下载使用。
func NewSSRFSafeFetcher(timeout time.Duration) *Fetcher {
	return &Fetcher{
		client: NewSSRFSafeClient(timeout),
	}
}

// ValidateTargetURL 校验出站目标 URL（供系统代理路径的请求与每跳重定向预检使用）：
// 仅允许 http/https，拒绝 localhost/.local、非公网字面量 IP，并通过 DNS 预解析校验全部返回 IP。
func ValidateTargetURL(ctx context.Context, rawURL *url.URL) error {
	return validateTargetURLWithLookup(ctx, rawURL, net.DefaultResolver.LookupIPAddr)
}

func validateTargetURLWithLookup(ctx context.Context, rawURL *url.URL, lookup ipLookupFunc) error {
	if rawURL == nil {
		return fmt.Errorf("%w: nil target URL", ErrSSRFBlocked)
	}
	scheme := strings.ToLower(strings.TrimSpace(rawURL.Scheme))
	if scheme != "http" && scheme != "https" {
		return fmt.Errorf("%w: disallowed scheme %q", ErrSSRFBlocked, rawURL.Scheme)
	}
	host := strings.ToLower(strings.TrimSpace(rawURL.Hostname()))
	if host == "" {
		return fmt.Errorf("%w: empty host", ErrSSRFBlocked)
	}
	if host == "localhost" || strings.HasSuffix(host, ".localhost") || strings.HasSuffix(host, ".local") {
		return fmt.Errorf("%w: disallowed local host %q", ErrSSRFBlocked, host)
	}
	if parsed := net.ParseIP(host); parsed != nil {
		return ValidatePublicIP(parsed)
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
	base   http.RoundTripper
	lookup ipLookupFunc
}

func (t *ssrfProxyPrecheckTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	if err := validateTargetURLWithLookup(req.Context(), req.URL, t.lookup); err != nil {
		return nil, err
	}
	return t.base.RoundTrip(req)
}

func (t *ssrfProxyPrecheckTransport) CloseIdleConnections() {
	if closer, ok := t.base.(interface{ CloseIdleConnections() }); ok {
		closer.CloseIdleConnections()
	}
}

// NewSSRFSafeRangeClient 构建专用于 RemoteRangeProxy 的受控 Range 出站客户端：
//   - DisableCompression: true，避免自动解压破坏字节偏移与 Content-Length；
//   - 直连路径（含代理建连失败回退直连）：沿用 DialContext 全解析 IP 校验并直连已校验字面量 IP；
//   - 系统代理路径（proxy != nil）：放行代理服务器自身地址拨号，同时在发往代理前对初始请求与每一跳重定向
//     强制执行目标 URL 与 DNS 预解析公网 IP 校验；
//   - CheckRedirect 限制 <= 3 跳且每跳重检协议。
func NewSSRFSafeRangeClient(timeout time.Duration, proxy ProxyFunc) *http.Client {
	return newSSRFSafeRangeClientWithLookup(timeout, proxy, nil, nil)
}

func newSSRFSafeRangeClientWithLookup(
	timeout time.Duration,
	proxy ProxyFunc,
	lookup ipLookupFunc,
	dialer *net.Dialer,
) *http.Client {
	directClient := newSSRFSafeClientWithLookup(timeout, lookup, dialer)
	directTransport := directClient.Transport.(*http.Transport)
	directTransport.DisableCompression = true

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
			MaxIdleConns:          16,
			IdleConnTimeout:       30 * time.Second,
			TLSHandshakeTimeout:   5 * time.Second,
			ExpectContinueTimeout: 1 * time.Second,
			DialContext:           proxyDialer.DialContext,
		}
		precheckedProxy := &ssrfProxyPrecheckTransport{
			base:   rawProxyTransport,
			lookup: lookup,
		}
		rt = proxyfallback.New(precheckedProxy, directTransport)
	}

	return &http.Client{
		Timeout:       directClient.Timeout,
		Transport:     rt,
		CheckRedirect: directClient.CheckRedirect,
	}
}
