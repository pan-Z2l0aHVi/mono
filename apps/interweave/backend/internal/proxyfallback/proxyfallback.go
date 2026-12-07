// Package proxyfallback 在代理连接失败时把安全的幂等请求改走直连。
//
// 系统代理配置常常在代理进程退出后残留（系统设置或环境变量仍指向已关闭的本地端口）。
// 这里只在代理尚未建立连接就失败时回退直连；代理返回的 HTTP 响应仍按代理结果处理，
// 不绕过代理自身的规则与鉴权。
package proxyfallback

import (
	"context"
	"errors"
	"io"
	"net"
	"net/http"
)

// Transport 先走 Proxy；代理连接失败时对 GET/HEAD 改走 Direct。
type Transport struct {
	proxy  http.RoundTripper
	direct http.RoundTripper
}

// New 组装「代理优先、直连兜底」的 RoundTripper。
// proxy 必须自行配置代理解析，direct 必须显式不读代理（Proxy: nil）。
func New(proxy, direct http.RoundTripper) *Transport {
	return &Transport{proxy: proxy, direct: direct}
}

func (t *Transport) RoundTrip(req *http.Request) (*http.Response, error) {
	resp, err := t.proxy.RoundTrip(req)
	if err == nil || resp != nil {
		return resp, err
	}
	if !canRetryDirect(req, err) {
		return nil, err
	}
	return t.direct.RoundTrip(req.Clone(req.Context()))
}

// CloseIdleConnections 同时释放代理与直连两条连接池。
func (t *Transport) CloseIdleConnections() {
	if closer, ok := t.proxy.(interface{ CloseIdleConnections() }); ok {
		closer.CloseIdleConnections()
	}
	if closer, ok := t.direct.(interface{ CloseIdleConnections() }); ok {
		closer.CloseIdleConnections()
	}
}

func canRetryDirect(req *http.Request, err error) bool {
	if req.Method != http.MethodGet && req.Method != http.MethodHead {
		return false
	}
	// 只有无正文的请求才能保证重放不产生副作用；本应用的出站请求都是 GET。
	if req.Body != nil {
		return false
	}
	if req.Context().Err() != nil {
		return false
	}
	return isConnectionFailure(err)
}

// isConnectionFailure 只认连接建立阶段的失败：代理端口拒绝、不可达，或隧道在收到响应前断开。
// 代理在 CONNECT 阶段返回的非 200 状态（如 407）是代理自身的业务结果，不是连接失败，
// 保留给调用方处理，不静默绕过代理。
func isConnectionFailure(err error) bool {
	if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
		return false
	}
	if errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) {
		return true
	}
	var opErr *net.OpError
	if !errors.As(err, &opErr) {
		var dnsErr *net.DNSError
		return errors.As(err, &dnsErr)
	}
	switch opErr.Op {
	case "dial":
		return true
	case "proxyconnect":
		// net/http 对代理连接失败统一包成 proxyconnect；继续看内层真正原因。
		return isDialCause(opErr.Err)
	default:
		return false
	}
}

func isDialCause(err error) bool {
	if errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) {
		return true
	}
	var dnsErr *net.DNSError
	if errors.As(err, &dnsErr) {
		return true
	}
	var inner *net.OpError
	if errors.As(err, &inner) {
		return inner.Op == "dial" || inner.Timeout()
	}
	return false
}

var _ http.RoundTripper = (*Transport)(nil)
var _ interface{ CloseIdleConnections() } = (*Transport)(nil)
