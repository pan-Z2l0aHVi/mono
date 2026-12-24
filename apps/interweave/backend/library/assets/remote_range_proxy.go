// cspell:ignore matroska msvideo sess mdat pnot
package assets

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"log"
	"mime"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

const (
	rangeProxyPathPrefix         = "/t/"
	rangeProxyTokenBytes         = 32
	rangeProxyDefaultMaxBytes    = 24 << 20 // 24 MiB
	rangeProxyDefaultMaxRequests = 64
	rangeProxyDefaultTimeout     = 20 * time.Second
	rangeProxyReadHeaderTimeout  = 5 * time.Second
	rangeProxyIdleTimeout        = 30 * time.Second
	rangeProxyShutdownTimeout    = 300 * time.Millisecond
	rangeProxyDrainTimeout       = 1500 * time.Millisecond
	rangeProxyMagicPeekBytes     = 512
	rangeProxyCopyChunkBytes     = 32 << 10
	// 使用 Safari UA，避免伪装 Chrome 且缺少 Sec-CH-UA 头时触发 Cloudflare 403 challenge。
	rangeProxyUserAgent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15"
)

var (
	errRangeProxyClosed      = errors.New("range proxy: closed")
	errRangeNotSupported     = errors.New("range proxy: upstream does not support byte ranges")
	errRangeBudgetExhausted  = errors.New("range proxy: session budget exhausted")
	errRangeDeterministic4xx = errors.New("range proxy: deterministic upstream rejection")
)

var allowedRangeProxyExts = map[string]struct{}{
	".mp4":  {},
	".mov":  {},
	".m4v":  {},
	".webm": {},
	".mkv":  {},
	".avi":  {},
	".ogv":  {},
	".ogg":  {},
	".mpeg": {},
	".mpg":  {},
	".ts":   {},
	".flv":  {},
	".wmv":  {},
}

var allowedProgressiveVideoMIMEs = map[string]struct{}{
	"video/mp4":                {},
	"video/quicktime":          {},
	"video/webm":               {},
	"video/x-matroska":         {},
	"video/ogg":                {},
	"video/x-msvideo":          {},
	"video/mpeg":               {},
	"video/mp2t":               {},
	"video/x-flv":              {},
	"video/x-ms-wmv":           {},
	"video/x-m4v":              {},
	"video/3gpp":               {},
	"video/3gpp2":              {},
	"application/mp4":          {},
	"application/octet-stream": {},
	"binary/octet-stream":      {},
	"":                         {},
}

// RemoteRangeProxyOptions 配置受控本机 Loopback Range 代理。
type RemoteRangeProxyOptions struct {
	Client      *http.Client
	UserAgent   string
	MaxBytes    int64
	MaxRequests int64
	Timeout     time.Duration
	Logger      func(format string, args ...any)
}

// RangeProxySession 表示单次远程视频抽帧的一次性 Loopback Range 会话。
type RangeProxySession struct {
	URL     string
	Release func()

	state *rangeProxySessionState
}

// LocalHits 返回原生解码器实际命中本机代理的请求次数。
// 若抽帧失败且 LocalHits() == 0，通常意味着本机 PAC/系统代理劫持导致请求未到达回环，不应写负缓存。
func (s *RangeProxySession) LocalHits() int64 {
	if s == nil || s.state == nil {
		return 0
	}
	return s.state.localHits.Load()
}

// DeterministicFailure 报告该会话是否触发了确定性失败（预算耗尽、不支持 Range、非容器 MIME/魔数、上游 403/404/410）。
func (s *RangeProxySession) DeterministicFailure() bool {
	if s == nil || s.state == nil {
		return false
	}
	return s.state.deterministicFailure.Load()
}

// PersistentFailure 报告该会话是否触发了可跨重启持久化负缓存的永久性失败（仅限 404/410、非视频 MIME 或非视频魔数）；
// 403（可能为签名过期或防盗链瞬时拒绝）、预算耗尽与 ETag 漂移不属于持久化失败。
func (s *RangeProxySession) PersistentFailure() bool {
	if s == nil || s.state == nil {
		return false
	}
	return s.state.persistentFailure.Load()
}

// UpstreamNotFoundOrGone 报告该会话是否在从未收到成功响应（200/206）的前提下明确收到上游 404 或 410；
// 200 text/html 挑战页、HLS/DASH MIME、魔数不匹配、403 或预算耗尽均不置位，避免误标可用链接失效。
func (s *RangeProxySession) UpstreamNotFoundOrGone() bool {
	if s == nil || s.state == nil {
		return false
	}
	return s.state.upstreamNotFoundOrGone.Load() && !s.state.gotSuccess.Load()
}

// RangeUnsupported 报告上游源是否声明不支持字节 Range 请求（如 Accept-Ranges: none 或非零 Range 返回 200）。
func (s *RangeProxySession) RangeUnsupported() bool {
	if s == nil || s.state == nil {
		return false
	}
	return s.state.rangeUnsupported.Load()
}

// BudgetExhausted 报告该会话是否因字节上限或请求次数上限触发预算熔断。
func (s *RangeProxySession) BudgetExhausted() bool {
	if s == nil || s.state == nil {
		return false
	}
	return s.state.budgetExhausted.Load()
}

// LastUpstreamStatus 返回最近一次上游 HTTP 响应状态码（0 表示尚未收到响应或网络错误）。
func (s *RangeProxySession) LastUpstreamStatus() int {
	if s == nil || s.state == nil {
		return 0
	}
	return int(s.state.lastUpstreamStatus.Load())
}

// LastUpstreamErr 返回最近一次上游出站错误文案，便于定位失败原因。
func (s *RangeProxySession) LastUpstreamErr() string {
	if s == nil || s.state == nil {
		return ""
	}
	if v, ok := s.state.lastUpstreamErr.Load().(string); ok {
		return v
	}
	return ""
}

type rangeProxySessionState struct {
	token             string
	targetURL         string
	ctx               context.Context
	cancel            context.CancelFunc
	remainingBytes    atomic.Int64
	remainingRequests atomic.Int64
	localHits         atomic.Int64

	deterministicFailure   atomic.Bool
	persistentFailure      atomic.Bool
	upstreamNotFoundOrGone atomic.Bool
	gotSuccess             atomic.Bool
	rangeUnsupported       atomic.Bool
	budgetExhausted        atomic.Bool
	lastUpstreamStatus     atomic.Int32
	lastUpstreamErr        atomic.Value // string

	resolvedMu  sync.RWMutex
	resolvedURL string

	identityMu         sync.Mutex
	identityLocked     bool
	lockedETag         string
	lockedLastModified string
}

// RemoteRangeProxy 在 127.0.0.1:0 上提供受控的一次性 Token HTTP Range 代理，
// 将三端原生媒体框架的远程视频抽帧流量 100% 收口到 Go 侧受控出站客户端（SSRF + proxyfallback + 硬预算）。
type RemoteRangeProxy struct {
	server      *http.Server
	listener    net.Listener
	addr        string
	client      *http.Client
	userAgent   string
	maxBytes    int64
	maxRequests int64
	timeout     time.Duration
	logf        func(format string, args ...any)

	baseCtx    context.Context
	cancelBase context.CancelFunc

	sessionsMu sync.Mutex
	sessions   map[string]*rangeProxySessionState

	closingMu      sync.RWMutex
	closing        bool
	activeHandlers sync.WaitGroup
	closeOnce      sync.Once
}

// NewRemoteRangeProxy 启动监听 127.0.0.1:0 的受控 Range 代理。
func NewRemoteRangeProxy(opts RemoteRangeProxyOptions) (*RemoteRangeProxy, error) {
	if opts.Client == nil {
		return nil, errors.New("remote range proxy requires non-nil http client")
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, fmt.Errorf("listen remote range proxy: %w", err)
	}
	maxBytes := opts.MaxBytes
	if maxBytes <= 0 {
		maxBytes = rangeProxyDefaultMaxBytes
	}
	maxReq := opts.MaxRequests
	if maxReq <= 0 {
		maxReq = rangeProxyDefaultMaxRequests
	}
	timeout := opts.Timeout
	if timeout <= 0 {
		timeout = rangeProxyDefaultTimeout
	}
	logf := opts.Logger
	if logf == nil {
		logf = log.Printf
	}
	ua := strings.TrimSpace(opts.UserAgent)
	if ua == "" {
		ua = rangeProxyUserAgent
	}

	baseCtx, cancelBase := context.WithCancel(context.Background())
	p := &RemoteRangeProxy{
		listener:    ln,
		addr:        ln.Addr().String(),
		client:      opts.Client,
		userAgent:   ua,
		maxBytes:    maxBytes,
		maxRequests: maxReq,
		timeout:     timeout,
		logf:        logf,
		baseCtx:     baseCtx,
		cancelBase:  cancelBase,
		sessions:    make(map[string]*rangeProxySessionState),
	}
	p.server = &http.Server{
		Handler:           http.HandlerFunc(p.serveHTTP),
		ReadHeaderTimeout: rangeProxyReadHeaderTimeout,
		IdleTimeout:       rangeProxyIdleTimeout,
		BaseContext: func(net.Listener) context.Context {
			return baseCtx
		},
	}

	go func() {
		if err := p.server.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			p.logf("interweave: remote range proxy exited unexpectedly: %v", err)
		}
	}()

	return p, nil
}

// Acquire 为单个远程视频 URL 注册一次性 Loopback Range 端点，返回后调用方须确保 defer sess.Release()。
func (p *RemoteRangeProxy) Acquire(ctx context.Context, targetURL string, extHint string) (*RangeProxySession, error) {
	if p == nil {
		return nil, errRangeProxyClosed
	}
	if !isHTTPURL(targetURL) {
		return nil, fmt.Errorf("range proxy: unsupported target url scheme")
	}

	p.closingMu.RLock()
	if p.closing {
		p.closingMu.RUnlock()
		return nil, errRangeProxyClosed
	}
	p.closingMu.RUnlock()

	token, err := generateRangeProxyToken()
	if err != nil {
		return nil, err
	}
	safeExt := sanitizeRangeProxyExt(extHint)

	sessCtx, sessCancel := context.WithTimeout(ctx, p.timeout)
	stopBase := context.AfterFunc(p.baseCtx, sessCancel)

	state := &rangeProxySessionState{
		token:     token,
		targetURL: targetURL,
		ctx:       sessCtx,
		cancel:    sessCancel,
	}
	state.remainingBytes.Store(p.maxBytes)
	state.remainingRequests.Store(p.maxRequests)

	p.closingMu.RLock()
	if p.closing {
		p.closingMu.RUnlock()
		stopBase()
		sessCancel()
		return nil, errRangeProxyClosed
	}
	p.sessionsMu.Lock()
	p.sessions[token] = state
	p.sessionsMu.Unlock()
	p.closingMu.RUnlock()

	var releaseOnce sync.Once
	release := func() {
		releaseOnce.Do(func() {
			stopBase()
			sessCancel()
			p.sessionsMu.Lock()
			delete(p.sessions, token)
			p.sessionsMu.Unlock()
		})
	}

	return &RangeProxySession{
		URL:     fmt.Sprintf("http://%s%s%s/video%s", p.addr, rangeProxyPathPrefix, token, safeExt),
		Release: release,
		state:   state,
	}, nil
}

// Close 幂等且有界地关停 Range 代理，拒绝新 Session 并排空在途请求。
func (p *RemoteRangeProxy) Close() {
	if p == nil {
		return
	}
	p.closeOnce.Do(func() {
		p.closingMu.Lock()
		p.closing = true
		p.closingMu.Unlock()

		p.sessionsMu.Lock()
		for tok, st := range p.sessions {
			st.cancel()
			delete(p.sessions, tok)
		}
		p.sessionsMu.Unlock()

		p.cancelBase()

		shutdownCtx, cancel := context.WithTimeout(context.Background(), rangeProxyShutdownTimeout)
		err := p.server.Shutdown(shutdownCtx)
		cancel()
		if err != nil {
			_ = p.server.Close()
		}

		drained := make(chan struct{})
		go func() {
			p.activeHandlers.Wait()
			close(drained)
		}()
		timer := time.NewTimer(rangeProxyDrainTimeout)
		defer timer.Stop()
		select {
		case <-drained:
		case <-timer.C:
			p.logf("interweave: remote range proxy drain timed out after %s", rangeProxyDrainTimeout)
		}
	})
}

func (p *RemoteRangeProxy) serveHTTP(w http.ResponseWriter, r *http.Request) {
	p.closingMu.RLock()
	if p.closing {
		p.closingMu.RUnlock()
		http.Error(w, http.StatusText(http.StatusServiceUnavailable), http.StatusServiceUnavailable)
		return
	}
	p.activeHandlers.Add(1)
	p.closingMu.RUnlock()
	defer p.activeHandlers.Done()

	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")

	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.Header().Set("Allow", "GET, HEAD")
		http.Error(w, http.StatusText(http.StatusMethodNotAllowed), http.StatusMethodNotAllowed)
		return
	}

	// 本机回环与防 DNS Rebinding 门控：RemoteAddr 与 Host 必须严格为 127.0.0.1，且禁止携带 Origin。
	if !isLoopbackRemoteAddr(r.RemoteAddr) || r.Host != p.addr || r.Header.Get("Origin") != "" {
		http.Error(w, http.StatusText(http.StatusForbidden), http.StatusForbidden)
		return
	}

	token, ok := extractRangeProxyToken(r.URL.Path)
	if !ok {
		http.NotFound(w, r)
		return
	}

	sess := p.lookupSessionConstantTime(token)
	if sess == nil || sess.ctx.Err() != nil {
		http.NotFound(w, r)
		return
	}
	sess.localHits.Add(1)

	if sess.remainingRequests.Add(-1) < 0 {
		sess.budgetExhausted.Store(true)
		sess.deterministicFailure.Store(true)
		http.Error(w, http.StatusText(http.StatusTooManyRequests), http.StatusTooManyRequests)
		return
	}

	reqCtx, cancelReq := context.WithCancel(r.Context())
	stopSess := context.AfterFunc(sess.ctx, cancelReq)
	defer func() {
		stopSess()
		cancelReq()
	}()

	clientRange := strings.TrimSpace(r.Header.Get("Range"))
	var (
		expandedPrefixProbe bool
		requestedPrefixEnd  int64
	)
	if r.Method == http.MethodGet {
		if end, ok := parseZeroPrefixRangeEnd(clientRange); ok && end < rangeProxyMagicPeekBytes-1 {
			expandedPrefixProbe = true
			requestedPrefixEnd = end
		}
	}

	buildUpstreamReq := func(target string) (*http.Request, error) {
		upReq, reqErr := http.NewRequestWithContext(reqCtx, r.Method, target, nil)
		if reqErr != nil {
			return nil, reqErr
		}
		upReq.Header.Set("User-Agent", p.userAgent)
		upReq.Header.Set("Accept", "*/*")
		upReq.Header.Set("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.8")
		if ref := originRefererForTarget(sess.targetURL, target); ref != "" {
			upReq.Header.Set("Referer", ref)
		}
		if expandedPrefixProbe {
			upReq.Header.Set("Range", fmt.Sprintf("bytes=0-%d", rangeProxyMagicPeekBytes-1))
		} else if clientRange != "" {
			upReq.Header.Set("Range", clientRange)
		}
		if ifRange := strings.TrimSpace(r.Header.Get("If-Range")); ifRange != "" {
			upReq.Header.Set("If-Range", ifRange)
		}
		return upReq, nil
	}

	upstreamURL, usedResolved := sess.currentUpstreamURL()
	upReq, err := buildUpstreamReq(upstreamURL)
	if err != nil {
		http.Error(w, http.StatusText(http.StatusBadGateway), http.StatusBadGateway)
		return
	}

	upResp, err := p.client.Do(upReq)
	needResolvedFallback := usedResolved && (err != nil ||
		upResp.StatusCode == http.StatusUnauthorized ||
		upResp.StatusCode == http.StatusForbidden ||
		upResp.StatusCode == http.StatusNotFound ||
		upResp.StatusCode == http.StatusGone)
	if needResolvedFallback {
		// 缓存的重定向边缘节点不可达或签名失效时，清空缓存并回退原始入口重试一次。
		if upResp != nil && upResp.Body != nil {
			_ = upResp.Body.Close()
		}
		sess.clearResolvedURL()
		if retryReq, retryBuildErr := buildUpstreamReq(sess.targetURL); retryBuildErr == nil {
			upResp, err = p.client.Do(retryReq)
		}
	}
	if err != nil {
		sess.lastUpstreamErr.Store(err.Error())
		http.Error(w, http.StatusText(http.StatusBadGateway), http.StatusBadGateway)
		return
	}
	sess.lastUpstreamStatus.Store(int32(upResp.StatusCode))
	defer upResp.Body.Close()

	// 绝不透传上游 3xx Location 给本机原生客户端；超过跳数上限或非白名单状态统一拦截。
	switch upResp.StatusCode {
	case http.StatusOK, http.StatusPartialContent, http.StatusRequestedRangeNotSatisfiable:
		if upResp.StatusCode == http.StatusOK || upResp.StatusCode == http.StatusPartialContent {
			sess.gotSuccess.Store(true)
		}
		if upResp.Request != nil && upResp.Request.URL != nil {
			sess.cacheResolvedURL(upResp.Request.URL.String())
		}
	case http.StatusForbidden:
		sess.deterministicFailure.Store(true)
		http.Error(w, http.StatusText(upResp.StatusCode), upResp.StatusCode)
		return
	case http.StatusNotFound, http.StatusGone:
		sess.deterministicFailure.Store(true)
		sess.persistentFailure.Store(true)
		sess.upstreamNotFoundOrGone.Store(true)
		http.Error(w, http.StatusText(upResp.StatusCode), upResp.StatusCode)
		return
	default:
		http.Error(w, http.StatusText(http.StatusBadGateway), http.StatusBadGateway)
		return
	}

	if upResp.StatusCode == http.StatusRequestedRangeNotSatisfiable {
		copyAllowedRangeHeaders(w.Header(), upResp.Header)
		w.WriteHeader(http.StatusRequestedRangeNotSatisfiable)
		return
	}

	if !isAllowedProgressiveVideoMIME(upResp.Header.Get("Content-Type")) {
		sess.deterministicFailure.Store(true)
		sess.persistentFailure.Store(true)
		http.Error(w, http.StatusText(http.StatusUnsupportedMediaType), http.StatusUnsupportedMediaType)
		return
	}

	// 同一 Session 内锁定首个合法响应的 ETag / Last-Modified，防止首包伪装、后续 Range 切换清单。
	if !sess.checkOrLockIdentity(upResp.Header.Get("ETag"), upResp.Header.Get("Last-Modified")) {
		sess.deterministicFailure.Store(true)
		http.Error(w, http.StatusText(http.StatusBadGateway), http.StatusBadGateway)
		return
	}

	// 200 OK 区分策略：
	// 1) 客户端请求起始偏移 > 0 的 Range 或后缀 Range（bytes=-N），上游仍返 200 OK → 立即早停；
	// 2) Content-Length > maxBytes 且上游显式返回 Accept-Ranges: none → 立即早停；
	// 3) 偏移 0 / 无 Range 的 200 OK 允许在 maxBytes 原子预算内流式转发。
	if r.Method == http.MethodGet && upResp.StatusCode == http.StatusOK {
		if isNonZeroOrSuffixRange(clientRange) {
			sess.rangeUnsupported.Store(true)
			sess.deterministicFailure.Store(true)
			cancelReq()
			http.Error(w, http.StatusText(http.StatusBadGateway), http.StatusBadGateway)
			return
		}
		if upResp.ContentLength > p.maxBytes && strings.EqualFold(strings.TrimSpace(upResp.Header.Get("Accept-Ranges")), "none") {
			sess.rangeUnsupported.Store(true)
			sess.deterministicFailure.Store(true)
			cancelReq()
			http.Error(w, http.StatusText(http.StatusBadGateway), http.StatusBadGateway)
			return
		}
	}

	if r.Method == http.MethodHead {
		copyAllowedRangeHeaders(w.Header(), upResp.Header)
		w.WriteHeader(upResp.StatusCode)
		return
	}

	// 偏移 0 首包强校验渐进式视频容器魔数白名单，防止 application/octet-stream 携带 HLS/DASH 清单绕过。
	var peeked []byte
	if responseStartsAtZero(upResp.StatusCode, upResp.Header.Get("Content-Range")) {
		buf := make([]byte, rangeProxyMagicPeekBytes)
		n, readErr := io.ReadFull(upResp.Body, buf)
		if readErr != nil && !errors.Is(readErr, io.EOF) && !errors.Is(readErr, io.ErrUnexpectedEOF) {
			http.Error(w, http.StatusText(http.StatusBadGateway), http.StatusBadGateway)
			return
		}
		peeked = buf[:n]
		if n > 0 && sess.remainingBytes.Add(-int64(n)) < 0 {
			sess.budgetExhausted.Store(true)
			sess.deterministicFailure.Store(true)
			cancelReq()
			http.Error(w, http.StatusText(http.StatusRequestEntityTooLarge), http.StatusRequestEntityTooLarge)
			return
		}
		if !isAllowedProgressiveVideoMagic(peeked) {
			sess.deterministicFailure.Store(true)
			sess.persistentFailure.Store(true)
			cancelReq()
			http.Error(w, http.StatusText(http.StatusUnsupportedMediaType), http.StatusUnsupportedMediaType)
			return
		}
	}

	if expandedPrefixProbe && (upResp.StatusCode == http.StatusPartialContent || upResp.StatusCode == http.StatusOK) {
		if len(peeked) == 0 {
			sess.deterministicFailure.Store(true)
			cancelReq()
			http.Error(w, http.StatusText(http.StatusBadGateway), http.StatusBadGateway)
			return
		}
		clientEnd := requestedPrefixEnd
		if int64(len(peeked)) <= clientEnd {
			clientEnd = int64(len(peeked)) - 1
		}
		var cr string
		if upResp.StatusCode == http.StatusPartialContent {
			cr = rewriteZeroPrefixContentRange(upResp.Header.Get("Content-Range"), clientEnd)
		} else if upResp.ContentLength > 0 {
			cr = "bytes 0-" + strconv.FormatInt(clientEnd, 10) + "/" + strconv.FormatInt(upResp.ContentLength, 10)
		} else {
			cr = "bytes 0-" + strconv.FormatInt(clientEnd, 10) + "/*"
		}
		if cr == "" {
			sess.deterministicFailure.Store(true)
			cancelReq()
			http.Error(w, http.StatusText(http.StatusBadGateway), http.StatusBadGateway)
			return
		}
		slice := peeked[:clientEnd+1]
		copyAllowedRangeHeaders(w.Header(), upResp.Header)
		w.Header().Set("Content-Range", cr)
		w.Header().Set("Content-Length", strconv.Itoa(len(slice)))
		w.WriteHeader(http.StatusPartialContent)
		_, _ = w.Write(slice)
		cancelReq()
		return
	}

	copyAllowedRangeHeaders(w.Header(), upResp.Header)
	w.WriteHeader(upResp.StatusCode)

	if len(peeked) > 0 {
		if _, err := w.Write(peeked); err != nil {
			cancelReq()
			return
		}
	}

	chunk := make([]byte, rangeProxyCopyChunkBytes)
	for {
		n, readErr := upResp.Body.Read(chunk)
		if n > 0 {
			if sess.remainingBytes.Add(-int64(n)) < 0 {
				sess.budgetExhausted.Store(true)
				sess.deterministicFailure.Store(true)
				cancelReq()
				_ = upResp.Body.Close()
				return
			}
			if _, writeErr := w.Write(chunk[:n]); writeErr != nil {
				cancelReq()
				_ = upResp.Body.Close()
				return
			}
		}
		if readErr != nil {
			return
		}
	}
}

func (p *RemoteRangeProxy) lookupSessionConstantTime(token string) *rangeProxySessionState {
	if len(token) != rangeProxyTokenBytes*2 {
		return nil
	}
	p.sessionsMu.Lock()
	defer p.sessionsMu.Unlock()
	var matched *rangeProxySessionState
	for tok, st := range p.sessions {
		if len(tok) == len(token) && subtle.ConstantTimeCompare([]byte(tok), []byte(token)) == 1 {
			matched = st
		}
	}
	return matched
}

func (s *rangeProxySessionState) currentUpstreamURL() (string, bool) {
	s.resolvedMu.RLock()
	defer s.resolvedMu.RUnlock()
	if s.resolvedURL != "" {
		return s.resolvedURL, true
	}
	return s.targetURL, false
}

func (s *rangeProxySessionState) cacheResolvedURL(finalURL string) {
	if finalURL == "" || finalURL == s.targetURL || !isHTTPURL(finalURL) {
		return
	}
	s.resolvedMu.Lock()
	if s.resolvedURL == "" {
		s.resolvedURL = finalURL
	}
	s.resolvedMu.Unlock()
}

func (s *rangeProxySessionState) clearResolvedURL() {
	s.resolvedMu.Lock()
	s.resolvedURL = ""
	s.resolvedMu.Unlock()
}

func originRefererForTarget(originURL, targetURL string) string {
	orig, err := url.Parse(strings.TrimSpace(originURL))
	if err != nil || orig.Scheme == "" || orig.Host == "" {
		return ""
	}
	if strings.EqualFold(orig.Scheme, "https") {
		if tgt, err := url.Parse(strings.TrimSpace(targetURL)); err == nil && strings.EqualFold(tgt.Scheme, "http") {
			// 遵循 Referrer-Policy（strict-origin-when-cross-origin）：HTTPS 降级到 HTTP 时不发送 Referer。
			return ""
		}
	}
	return orig.Scheme + "://" + orig.Host + "/"
}

func (s *rangeProxySessionState) checkOrLockIdentity(etag, lastMod string) bool {
	etag = strings.TrimSpace(etag)
	lastMod = strings.TrimSpace(lastMod)
	s.identityMu.Lock()
	defer s.identityMu.Unlock()
	if !s.identityLocked {
		if etag != "" || lastMod != "" {
			s.lockedETag = etag
			s.lockedLastModified = lastMod
			s.identityLocked = true
		}
		return true
	}
	if s.lockedETag != "" && etag != "" && etag != s.lockedETag {
		return false
	}
	if s.lockedLastModified != "" && lastMod != "" && lastMod != s.lockedLastModified {
		return false
	}
	return true
}

func generateRangeProxyToken() (string, error) {
	var raw [rangeProxyTokenBytes]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return "", fmt.Errorf("generate range proxy token: %w", err)
	}
	return hex.EncodeToString(raw[:]), nil
}

func sanitizeRangeProxyExt(extHint string) string {
	ext := strings.ToLower(strings.TrimSpace(extHint))
	if ext != "" && !strings.HasPrefix(ext, ".") {
		ext = "." + ext
	}
	if _, ok := allowedRangeProxyExts[ext]; ok {
		return ext
	}
	return ".mp4"
}

func extractRangeProxyToken(path string) (string, bool) {
	if !strings.HasPrefix(path, rangeProxyPathPrefix) {
		return "", false
	}
	rest := strings.TrimPrefix(path, rangeProxyPathPrefix)
	slash := strings.IndexByte(rest, '/')
	if slash <= 0 {
		return "", false
	}
	return rest[:slash], true
}

func isLoopbackRemoteAddr(remoteAddr string) bool {
	host, _, err := net.SplitHostPort(remoteAddr)
	if err != nil {
		host = remoteAddr
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.Equal(net.IPv4(127, 0, 0, 1))
}

func copyAllowedRangeHeaders(dst, src http.Header) {
	for _, key := range []string{
		"Content-Type",
		"Content-Length",
		"Content-Range",
		"Accept-Ranges",
		"ETag",
		"Last-Modified",
	} {
		if val := src.Get(key); val != "" {
			dst.Set(key, val)
		}
	}
}

func isAllowedProgressiveVideoMIME(contentType string) bool {
	ct := strings.TrimSpace(contentType)
	if ct == "" {
		return true
	}
	mediaType, _, err := mime.ParseMediaType(ct)
	if err != nil {
		return false
	}
	mediaType = strings.ToLower(strings.TrimSpace(mediaType))
	if strings.Contains(mediaType, "mpegurl") ||
		strings.Contains(mediaType, "dash+xml") ||
		strings.Contains(mediaType, "xml") ||
		strings.HasPrefix(mediaType, "text/") {
		return false
	}
	_, ok := allowedProgressiveVideoMIMEs[mediaType]
	return ok
}

// splitFirstByteRange 提取 Range 头的首段起止字符串并标记是否存在多段范围。
func splitFirstByteRange(rangeHeader string) (startStr, endStr string, multi, ok bool) {
	s := strings.TrimSpace(rangeHeader)
	if !strings.HasPrefix(strings.ToLower(s), "bytes=") {
		return "", "", false, false
	}
	spec := strings.TrimSpace(s[len("bytes="):])
	if comma := strings.IndexByte(spec, ','); comma >= 0 {
		multi = true
		spec = strings.TrimSpace(spec[:comma])
	}
	dash := strings.IndexByte(spec, '-')
	if dash < 0 {
		return "", "", multi, false
	}
	return strings.TrimSpace(spec[:dash]), strings.TrimSpace(spec[dash+1:]), multi, true
}

// isNonZeroOrSuffixRange 判断客户端 Range 头是否请求起始偏移 > 0 或后缀范围（如 bytes=-65536）。
func isNonZeroOrSuffixRange(rangeHeader string) bool {
	startStr, _, _, ok := splitFirstByteRange(rangeHeader)
	if !ok {
		return false
	}
	if startStr == "" {
		// 后缀范围：bytes=-N（播放器常用于探测文件尾 moov）
		return true
	}
	start, err := strconv.ParseInt(startStr, 10, 64)
	return err == nil && start > 0
}

// parseZeroPrefixRangeEnd 解析单段偏移 0 的显式有界 Range（如 bytes=0-1），供小包探测扩展至魔数校验长度。
func parseZeroPrefixRangeEnd(rangeHeader string) (int64, bool) {
	startStr, endStr, multi, ok := splitFirstByteRange(rangeHeader)
	if !ok || multi || startStr == "" || endStr == "" {
		return 0, false
	}
	start, err := strconv.ParseInt(startStr, 10, 64)
	if err != nil || start != 0 {
		return 0, false
	}
	end, err := strconv.ParseInt(endStr, 10, 64)
	if err != nil || end < 0 {
		return 0, false
	}
	return end, true
}

func rewriteZeroPrefixContentRange(upstreamContentRange string, clientEnd int64) string {
	s := strings.TrimSpace(upstreamContentRange)
	slash := strings.LastIndexByte(s, '/')
	if slash < 0 || slash == len(s)-1 {
		return ""
	}
	total := strings.TrimSpace(s[slash+1:])
	return fmt.Sprintf("bytes 0-%d/%s", clientEnd, total)
}

func responseStartsAtZero(statusCode int, contentRange string) bool {
	if statusCode == http.StatusOK {
		return true
	}
	if statusCode != http.StatusPartialContent {
		return false
	}
	s := strings.TrimSpace(contentRange)
	return strings.HasPrefix(strings.ToLower(s), "bytes 0-")
}

// isAllowedProgressiveVideoMagic 执行偏移 0 首包渐进式视频容器魔数白名单校验。
func isAllowedProgressiveVideoMagic(b []byte) bool {
	if len(b) < 4 {
		return false
	}
	// ISO BMFF (MP4 / MOV / M4V / 3GP)
	if len(b) >= 8 {
		box := string(b[4:8])
		switch box {
		case "ftyp", "moov", "mdat", "wide", "free", "skip", "pnot":
			return true
		}
	}
	// EBML (MKV / WebM)
	if b[0] == 0x1a && b[1] == 0x45 && b[2] == 0xdf && b[3] == 0xa3 {
		return true
	}
	// AVI: RIFF....AVI
	if len(b) >= 12 && bytes.Equal(b[0:4], []byte("RIFF")) && bytes.Equal(b[8:12], []byte("AVI ")) {
		return true
	}
	// Ogg
	if bytes.Equal(b[0:4], []byte("OggS")) {
		return true
	}
	// MPEG-PS pack start code
	if b[0] == 0x00 && b[1] == 0x00 && b[2] == 0x01 && b[3] == 0xba {
		return true
	}
	// FLV
	if bytes.Equal(b[0:4], []byte{'F', 'L', 'V', 0x01}) {
		return true
	}
	// ASF / WMV
	if len(b) >= 8 && bytes.Equal(b[0:8], []byte{0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11}) {
		return true
	}
	// MPEG-TS：防 ASCII 'G'（0x47）文本误判，校验至少 2~3 个 188 字节同步间隔
	if b[0] == 0x47 {
		if len(b) >= 377 && b[188] == 0x47 && b[376] == 0x47 {
			return true
		}
		if len(b) < 377 && len(b) >= 189 && b[188] == 0x47 {
			return true
		}
	}
	return false
}
