// cspell:ignore CGNAT

package remote

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"sync/atomic"
	"testing"
	"time"
)

func TestValidatePublicIP(t *testing.T) {
	blocked := []string{
		"127.0.0.1",
		"127.255.255.254",
		"::1",
		"::ffff:127.0.0.1",
		"0.0.0.0",
		"0.1.2.3",
		"::",
		"10.0.0.1",
		"172.16.0.1",
		"192.168.1.1",
		"169.254.169.254",
		"::ffff:169.254.169.254",
		"100.64.0.1",
		"100.127.255.254",
		"198.18.0.1",
		"224.0.0.1",
		"240.0.0.1",
		"255.255.255.255",
		"fe80::1",
		"fc00::1",
		"fd12:3456::1",
		"64:ff9b::1.2.3.4",
		"64:ff9b:1::1",
		"2002:7f00:0001::1",
		"2001:0000:4136:e378::1",
	}
	for _, raw := range blocked {
		ip := net.ParseIP(raw)
		if ip == nil {
			t.Fatalf("failed to parse IP %q", raw)
		}
		if err := ValidatePublicIP(ip); !errors.Is(err, ErrSSRFBlocked) {
			t.Errorf("expected ErrSSRFBlocked for %s, got %v", raw, err)
		}
	}

	allowed := []string{
		"1.1.1.1",
		"8.8.8.8",
		"93.184.216.34",
		"2606:4700:4700::1111",
	}
	for _, raw := range allowed {
		ip := net.ParseIP(raw)
		if ip == nil {
			t.Fatalf("failed to parse IP %q", raw)
		}
		if err := ValidatePublicIP(ip); err != nil {
			t.Errorf("expected allowed for %s, got %v", raw, err)
		}
	}
}

func TestSSRFSafeClient_BlocksLoopbackAndProxyEnv(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	defer srv.Close()

	// 即使设置 HTTP_PROXY 环境变量，Proxy: nil 仍须阻止访问本机地址。
	t.Setenv("HTTP_PROXY", srv.URL)
	t.Setenv("HTTPS_PROXY", srv.URL)

	client := NewSSRFSafeClient(3 * time.Second)
	req, err := http.NewRequestWithContext(context.Background(), http.MethodGet, srv.URL, nil)
	if err != nil {
		t.Fatalf("new request: %v", err)
	}
	_, err = client.Do(req)
	if !errors.Is(err, ErrSSRFBlocked) {
		t.Fatalf("expected ErrSSRFBlocked for loopback server, got %v", err)
	}
}

func TestSSRFSafeClient_BlocksIfAnyResolvedIPPrivate(t *testing.T) {
	client := newSSRFSafeClientWithLookup(2*time.Second, func(_ context.Context, _ string) ([]net.IPAddr, error) {
		return []net.IPAddr{
			{IP: net.ParseIP("93.184.216.34")},
			{IP: net.ParseIP("127.0.0.1")},
		}, nil
	}, nil)

	req, err := http.NewRequestWithContext(context.Background(), http.MethodGet, "http://dual.example.test/", nil)
	if err != nil {
		t.Fatalf("new request: %v", err)
	}
	_, err = client.Do(req)
	if !errors.Is(err, ErrSSRFBlocked) {
		t.Fatalf("expected ErrSSRFBlocked when any resolved IP is private, got %v", err)
	}
}

func TestSSRFSafeClient_BlocksTooManyRedirectsAndBadScheme(t *testing.T) {
	client := NewSSRFSafeClient(2 * time.Second)
	dummyReq, _ := http.NewRequest(http.MethodGet, "file:///etc/passwd", nil)
	if err := client.CheckRedirect(dummyReq, []*http.Request{dummyReq}); !errors.Is(err, ErrSSRFBlocked) {
		t.Fatalf("expected ErrSSRFBlocked for file:// redirect, got %v", err)
	}

	httpReq, _ := http.NewRequest(http.MethodGet, "https://example.com/hop9", nil)
	via := make([]*http.Request, maxSSRFRedirects+1)
	for i := range via {
		via[i] = httpReq
	}
	if err := client.CheckRedirect(httpReq, via); !errors.Is(err, ErrSSRFBlocked) {
		t.Fatalf("expected ErrSSRFBlocked for >%d redirects, got %v", maxSSRFRedirects, err)
	}
}

func TestValidatePublicIP_BlocksTransitionAndReservedRanges(t *testing.T) {
	blocked := []string{
		"::127.0.0.1",
		"::169.254.169.254",
		"::ffff:0:127.0.0.1",
		"fec0::1",
		"192.0.0.1",
		"192.88.99.1",
		"192.0.2.1",
		"198.51.100.1",
		"203.0.113.1",
		"2001:db8::1",
	}
	for _, raw := range blocked {
		ip := net.ParseIP(raw)
		if ip == nil {
			t.Fatalf("failed to parse test IP %q", raw)
		}
		if err := ValidatePublicIP(ip); !errors.Is(err, ErrSSRFBlocked) {
			t.Errorf("ValidatePublicIP(%q): expected ErrSSRFBlocked, got %v", raw, err)
		}
	}
}

func TestSSRFSafeClient_BlocksDNSRebindingAndRedirectToLoopback(t *testing.T) {
	var calls atomic.Int32
	client := newSSRFSafeClientWithLookup(2*time.Second, func(_ context.Context, _ string) ([]net.IPAddr, error) {
		if calls.Add(1) == 1 {
			return []net.IPAddr{{IP: net.ParseIP("93.184.216.34")}}, nil
		}
		return []net.IPAddr{{IP: net.ParseIP("127.0.0.1")}}, nil
	}, &net.Dialer{Timeout: 50 * time.Millisecond})

	req1, _ := http.NewRequestWithContext(context.Background(), http.MethodGet, "http://rebind.example.test:1/", nil)
	_, _ = client.Do(req1)
	req2, _ := http.NewRequestWithContext(context.Background(), http.MethodGet, "http://rebind.example.test:1/", nil)
	_, err := client.Do(req2)
	if !errors.Is(err, ErrSSRFBlocked) {
		t.Fatalf("expected ErrSSRFBlocked on rebind to loopback, got %v", err)
	}

	// 2. True 2-hop 302 redirect: hop 1 serves 302 -> http://127.0.0.1:80/secret,
	//    hop 2 flows through the real SSRF-safe Transport and must be blocked by DialContext.
	redirectClient := NewSSRFSafeClient(2 * time.Second)
	baseTransport := redirectClient.Transport
	var hop1Served atomic.Int32
	redirectClient.Transport = roundTripperFunc(func(r *http.Request) (*http.Response, error) {
		if r.URL.Host == "public.example.test" {
			hop1Served.Add(1)
			return &http.Response{
				StatusCode: http.StatusFound,
				Header:     http.Header{"Location": {"http://127.0.0.1:80/secret"}},
				Body:       http.NoBody,
				Request:    r,
			}, nil
		}
		return baseTransport.RoundTrip(r)
	})
	req3, _ := http.NewRequestWithContext(context.Background(), http.MethodGet, "http://public.example.test/start", nil)
	_, err = redirectClient.Do(req3)
	if hop1Served.Load() != 1 {
		t.Fatalf("expected hop-1 redirect handler to execute once, got %d", hop1Served.Load())
	}
	if !errors.Is(err, ErrSSRFBlocked) {
		t.Fatalf("expected ErrSSRFBlocked on 302 redirect hop to loopback, got %v", err)
	}
}

type roundTripperFunc func(*http.Request) (*http.Response, error)

func (f roundTripperFunc) RoundTrip(r *http.Request) (*http.Response, error) {
	return f(r)
}

func TestSSRFSafeRangeClient_AllowsSystemProxyWithoutLocalDNSFailure(t *testing.T) {
	var proxyHits atomic.Int32
	proxySrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		proxyHits.Add(1)
		w.WriteHeader(http.StatusPartialContent)
	}))
	defer proxySrv.Close()

	proxyURL, err := url.Parse(proxySrv.URL)
	if err != nil {
		t.Fatalf("parse proxy url: %v", err)
	}

	// 模拟本机 DNS 为 Fake-IP（198.18.0.42）或本地解析失败；命中系统代理时应交给代理做远端解析而非本地误杀。
	client := newSSRFSafeRangeClientWithLookup(
		3*time.Second,
		func(*http.Request) (*url.URL, error) { return proxyURL, nil },
		func(_ context.Context, _ string) ([]net.IPAddr, error) {
			return []net.IPAddr{{IP: net.ParseIP("198.18.0.42")}}, nil
		},
		nil,
	)

	req, _ := http.NewRequestWithContext(context.Background(), http.MethodGet, "http://cdn.example.test/video.mp4", nil)
	resp, err := client.Do(req)
	if err != nil {
		t.Fatalf("expected proxied domain request to succeed, got %v", err)
	}
	resp.Body.Close()
	if proxyHits.Load() != 1 {
		t.Fatalf("expected 1 proxy hit, got %d", proxyHits.Load())
	}

	// 即使走了系统代理，localhost 与私网/Fake-IP 字面量地址仍必须被 SSRF 拦截。
	for _, blockedURL := range []string{
		"http://localhost/secret.mp4",
		"http://nas.local/secret.mp4",
		"http://127.0.0.1/secret.mp4",
		"http://169.254.169.254/latest/meta-data/",
		"http://198.18.0.42/secret.mp4",
	} {
		badReq, _ := http.NewRequestWithContext(context.Background(), http.MethodGet, blockedURL, nil)
		if _, err := client.Do(badReq); !errors.Is(err, ErrSSRFBlocked) {
			t.Fatalf("expected ErrSSRFBlocked for %s via proxy, got %v", blockedURL, err)
		}
	}
}

func TestSSRFSafeRangeClient_AllowsDomainResolvedTUNFakeIPAndMultiHopRedirects(t *testing.T) {
	if err := validateRangeResolvedIP(net.ParseIP("198.18.0.42")); err != nil {
		t.Fatalf("expected domain-resolved TUN Fake-IP to be allowed, got %v", err)
	}
	for _, raw := range []string{"127.0.0.1", "10.0.0.1", "192.168.1.1", "169.254.169.254"} {
		if err := validateRangeResolvedIP(net.ParseIP(raw)); !errors.Is(err, ErrSSRFBlocked) {
			t.Fatalf("expected %s to remain blocked, got %v", raw, err)
		}
	}

	// 字面量 Fake-IP 在直连模式下仍被拒绝。
	directClient := NewSSRFSafeRangeClient(2*time.Second, nil)
	litReq, _ := http.NewRequestWithContext(context.Background(), http.MethodGet, "http://198.18.0.42/v.mp4", nil)
	if _, err := directClient.Do(litReq); !errors.Is(err, ErrSSRFBlocked) {
		t.Fatalf("expected literal Fake-IP to be blocked, got %v", err)
	}

	// Range 客户端允许最多 8 跳重定向，第 9 跳拒绝。
	hopReq, _ := http.NewRequest(http.MethodGet, "https://edge.example.test/v.mp4", nil)
	via5 := []*http.Request{hopReq, hopReq, hopReq, hopReq, hopReq}
	if err := directClient.CheckRedirect(hopReq, via5); err != nil {
		t.Fatalf("expected 5 redirects to be allowed for range client, got %v", err)
	}
	via9 := make([]*http.Request, 9)
	for i := range via9 {
		via9[i] = hopReq
	}
	if err := directClient.CheckRedirect(hopReq, via9); !errors.Is(err, ErrSSRFBlocked) {
		t.Fatalf("expected 9 redirects to be blocked for range client, got %v", err)
	}
}

func TestSSRFSafeRangeClient_BlocksLocalHostsUnderDirectTUNFakeIPAndNoDuplicateDirectDial(t *testing.T) {
	// 1. 直连模式下即使本地 TUN Fake-IP 解析器把 localhost / .local 映射到 198.18.0.x，仍必须在 DialContext 被拦截。
	var lookupCalls atomic.Int32
	fakeIPDirect := newSSRFSafeRangeClientWithLookup(
		2*time.Second,
		nil,
		func(_ context.Context, _ string) ([]net.IPAddr, error) {
			lookupCalls.Add(1)
			return []net.IPAddr{{IP: net.ParseIP("198.18.0.42")}}, nil
		},
		&net.Dialer{Timeout: 50 * time.Millisecond},
	)
	for _, localURL := range []string{"http://localhost/v.mp4", "http://printer.local/v.mp4"} {
		req, _ := http.NewRequestWithContext(context.Background(), http.MethodGet, localURL, nil)
		if _, err := fakeIPDirect.Do(req); !errors.Is(err, ErrSSRFBlocked) {
			t.Fatalf("expected ErrSSRFBlocked for %s under direct TUN Fake-IP, got %v", localURL, err)
		}
	}
	if lookupCalls.Load() != 0 {
		t.Fatalf("expected disallowed local hosts to fail before DNS lookup, got %d lookups", lookupCalls.Load())
	}

	// 2. 当 proxy 函数返回 (nil, nil)（直连）且直连失败时，只应拨号一次，不得经 proxyfallback 重复直连重试。
	var directLookups atomic.Int32
	clientWithNilProxy := newSSRFSafeRangeClientWithLookup(
		2*time.Second,
		func(*http.Request) (*url.URL, error) { return nil, nil },
		func(_ context.Context, _ string) ([]net.IPAddr, error) {
			directLookups.Add(1)
			return nil, &net.DNSError{Err: "no such host", Name: "unreachable.example.test", IsNotFound: true}
		},
		&net.Dialer{Timeout: 50 * time.Millisecond},
	)
	req, _ := http.NewRequestWithContext(context.Background(), http.MethodGet, "http://unreachable.example.test/v.mp4", nil)
	if _, err := clientWithNilProxy.Do(req); err == nil {
		t.Fatal("expected DNS error for unreachable host")
	}
	if got := directLookups.Load(); got != 1 {
		t.Fatalf("expected exactly 1 direct lookup (no duplicate proxyfallback retry), got %d", got)
	}
}

func TestSSRFSafeRangeClient_ProxyPrecheckBlocksPrivateDNSAndAllowsLookupFailure(t *testing.T) {
	var proxyHits atomic.Int32
	proxySrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		proxyHits.Add(1)
		w.WriteHeader(http.StatusPartialContent)
	}))
	defer proxySrv.Close()

	proxyURL, err := url.Parse(proxySrv.URL)
	if err != nil {
		t.Fatalf("parse proxy url: %v", err)
	}

	// 1. 代理启用时，域名解析到私网/回环/元数据 IP 必须在转发给代理前被拦截。
	for _, privateIP := range []string{"10.0.0.5", "169.254.169.254", "127.0.0.1"} {
		client := newSSRFSafeRangeClientWithLookup(
			3*time.Second,
			func(*http.Request) (*url.URL, error) { return proxyURL, nil },
			func(_ context.Context, _ string) ([]net.IPAddr, error) {
				return []net.IPAddr{{IP: net.ParseIP(privateIP)}}, nil
			},
			nil,
		)
		req, _ := http.NewRequestWithContext(context.Background(), http.MethodGet, "http://internal.example.test/video.mp4", nil)
		if _, err := client.Do(req); !errors.Is(err, ErrSSRFBlocked) {
			t.Fatalf("expected ErrSSRFBlocked when host resolves to %s via proxy, got %v", privateIP, err)
		}
	}
	if got := proxyHits.Load(); got != 0 {
		t.Fatalf("expected 0 proxy hits for private-resolved hosts, got %d", got)
	}

	// 2. 本地 DNS 解析失败（仅代理侧可解析的域名）仍允许转发给代理执行远端解析。
	fallbackClient := newSSRFSafeRangeClientWithLookup(
		3*time.Second,
		func(*http.Request) (*url.URL, error) { return proxyURL, nil },
		func(_ context.Context, host string) ([]net.IPAddr, error) {
			return nil, &net.DNSError{Err: "no such host", Name: host, IsNotFound: true}
		},
		nil,
	)
	req, _ := http.NewRequestWithContext(context.Background(), http.MethodGet, "http://proxy-only.example.test/video.mp4", nil)
	resp, err := fallbackClient.Do(req)
	if err != nil {
		t.Fatalf("expected proxy-only host to succeed when local DNS fails, got %v", err)
	}
	resp.Body.Close()
	if got := proxyHits.Load(); got != 1 {
		t.Fatalf("expected 1 proxy hit when local DNS fails, got %d", got)
	}
}

func TestSSRFSafeRangeClient_ProxyPrecheckAllowsPoisonedNonPrivateDNS(t *testing.T) {
	var proxyHits atomic.Int32
	proxySrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		proxyHits.Add(1)
		w.WriteHeader(http.StatusPartialContent)
	}))
	defer proxySrv.Close()

	proxyURL, err := url.Parse(proxySrv.URL)
	if err != nil {
		t.Fatalf("parse proxy url: %v", err)
	}

	// 1. 命中系统代理时，本地 DNS 污染返回的非内网保留/过渡段（如 Teredo 2001::/32 与公网 IPv4 混排）
	//    不得阻断代理远端解析。
	poisonedCases := [][]string{
		{"162.125.2.5", "2001::9df0:b28"},
		{"2001::629f:6c3a"},
		{"2002::1"},
		{"2001:db8::1"},
		{"192.0.2.1"},
		{"198.51.100.1"},
		{"203.0.113.1"},
		{"100::1"},
		{"240.0.0.1"},
	}
	for i, ips := range poisonedCases {
		resolved := make([]net.IPAddr, 0, len(ips))
		for _, raw := range ips {
			resolved = append(resolved, net.IPAddr{IP: net.ParseIP(raw)})
		}
		client := newSSRFSafeRangeClientWithLookup(
			3*time.Second,
			func(*http.Request) (*url.URL, error) { return proxyURL, nil },
			func(_ context.Context, _ string) ([]net.IPAddr, error) { return resolved, nil },
			nil,
		)
		req, _ := http.NewRequestWithContext(context.Background(), http.MethodGet, "http://poisoned.example.test/video.mp4", nil)
		resp, err := client.Do(req)
		if err != nil {
			t.Fatalf("case %d (%v): expected proxied request to bypass local DNS pollution, got %v", i, ips, err)
		}
		resp.Body.Close()
	}
	if got := int(proxyHits.Load()); got != len(poisonedCases) {
		t.Fatalf("expected %d proxy hits, got %d", len(poisonedCases), got)
	}

	// 2. 即使走系统代理，字面量 Teredo IP 仍必须在入口被拦截。
	litClient := newSSRFSafeRangeClientWithLookup(
		3*time.Second,
		func(*http.Request) (*url.URL, error) { return proxyURL, nil },
		nil,
		nil,
	)
	litReq, _ := http.NewRequestWithContext(context.Background(), http.MethodGet, "http://[2001::9df0:b28]/video.mp4", nil)
	if _, err := litClient.Do(litReq); !errors.Is(err, ErrSSRFBlocked) {
		t.Fatalf("expected literal Teredo IP to remain blocked via proxy, got %v", err)
	}

	// 3. 即使走系统代理，CGNAT/ULA/Link-Local/Loopback 等内网地址仍必须被本地预检拦截。
	for _, internalIP := range []string{"127.0.0.1", "::1", "10.0.0.5", "192.168.1.1", "169.254.169.254", "100.64.0.1", "fc00::1", "fe80::1", "::127.0.0.1"} {
		client := newSSRFSafeRangeClientWithLookup(
			3*time.Second,
			func(*http.Request) (*url.URL, error) { return proxyURL, nil },
			func(_ context.Context, _ string) ([]net.IPAddr, error) {
				return []net.IPAddr{{IP: net.ParseIP(internalIP)}}, nil
			},
			nil,
		)
		req, _ := http.NewRequestWithContext(context.Background(), http.MethodGet, "http://internal.example.test/video.mp4", nil)
		if _, err := client.Do(req); !errors.Is(err, ErrSSRFBlocked) {
			t.Fatalf("expected internal IP %s to remain blocked via proxy, got %v", internalIP, err)
		}
	}

	// 4. 直连模式下（无系统代理），域名解析出 2001::/32 仍必须被拦截。
	directClient := newSSRFSafeRangeClientWithLookup(
		2*time.Second,
		nil,
		func(_ context.Context, _ string) ([]net.IPAddr, error) {
			return []net.IPAddr{{IP: net.ParseIP("2001::9df0:b28")}}, nil
		},
		&net.Dialer{Timeout: 50 * time.Millisecond},
	)
	directReq, _ := http.NewRequestWithContext(context.Background(), http.MethodGet, "http://poisoned.example.test/video.mp4", nil)
	if _, err := directClient.Do(directReq); !errors.Is(err, ErrSSRFBlocked) {
		t.Fatalf("expected direct mode to block Teredo IP, got %v", err)
	}
}

func TestSSRFSafeFetcher_FollowsProxyRedirectsAndBlocksLocalhost(t *testing.T) {
	var proxyHits atomic.Int32
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		proxyHits.Add(1)
		switch r.URL.Host + r.URL.Path {
		case "origin.example.test/":
			w.Header().Set("Location", "http://landing.example.test/")
			w.WriteHeader(http.StatusMovedPermanently)
		case "landing.example.test/":
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("<html><head><title>Rotated Landing Page</title></head></html>"))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer proxy.Close()

	t.Setenv("HTTP_PROXY", proxy.URL)
	t.Setenv("HTTPS_PROXY", proxy.URL)
	t.Setenv("NO_PROXY", "")

	f := NewSSRFSafeFetcher(2 * time.Second)
	meta, reach, err := f.FetchURL(context.Background(), "http://origin.example.test/")
	if err != nil {
		t.Fatalf("FetchURL via proxy failed: %v", err)
	}
	if reach != ReachabilityAvailable {
		t.Fatalf("expected ReachabilityAvailable via proxy + 301, got %v", reach)
	}
	if meta == nil || meta.Title != "Rotated Landing Page" {
		t.Fatalf("expected title Rotated Landing Page, got %+v", meta)
	}
	if proxyHits.Load() < 2 {
		t.Fatalf("expected proxy to handle both hop 1 and hop 2, got %d hits", proxyHits.Load())
	}

	// SSRF 边界不因启用代理而放宽：回环地址仍必须拦截。
	_, _, err = f.FetchURL(context.Background(), "http://127.0.0.1:8080/secret")
	if !errors.Is(err, ErrSSRFBlocked) {
		t.Fatalf("expected ErrSSRFBlocked for loopback even with proxy enabled, got %v", err)
	}
}
