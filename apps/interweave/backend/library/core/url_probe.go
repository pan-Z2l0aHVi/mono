package core

import (
	"container/list"
	"context"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

const (
	pendingURLProbeGlobalConcurrency  = 12
	pendingURLProbeHostConcurrency    = 6
	pendingURLProbeTimeout            = 5 * time.Second
	pendingURLProbeDeterministicTTL   = 24 * time.Hour
	pendingURLProbeTransientTTL       = 30 * time.Second
	pendingURLProbeCacheMaxEntries    = 2048
	pendingURLProbeDefault429Cooldown = 3 * time.Second
	pendingURLProbeMax429Cooldown     = 5 * time.Second
)

// URLHeaderProber 抽象远端 URL 响应头流式探测能力（由 *remote.Fetcher 直接实现）。
type URLHeaderProber interface {
	GetStreamWithMeta(ctx context.Context, targetURL string) (remote.StreamResult, error)
}

// URLSPARedirectProber 是可选接口：当 URL 返回 HTTP 404 时检测其是否为静态托管 SPA 跳转页。
type URLSPARedirectProber interface {
	ProbeSPARedirectHTML(ctx context.Context, targetURL string) (contentType string, ok bool)
}

// PendingURLThumbnailAllowedKind 判断给定资源类型是否允许走待预览 URL 后端缩略图链路。
func PendingURLThumbnailAllowedKind(kind storage.ResourceKind) bool {
	return kind == storage.ResourceKindImage ||
		kind == storage.ResourceKindVideo ||
		kind == storage.ResourceKindAudio ||
		kind == storage.ResourceKindDocument ||
		kind == storage.ResourceKindWeb
}

func isHTMLContentType(contentType string) bool {
	ct := strings.ToLower(strings.TrimSpace(contentType))
	return ct == "text/html" ||
		strings.HasPrefix(ct, "text/html;") ||
		ct == "application/xhtml+xml" ||
		strings.HasPrefix(ct, "application/xhtml+xml;")
}

// PendingURLThumbnailKindForContentType 基于已探测的 HTTP Content-Type 判定待预览 URL 的资源类型及缩略图资格。
// 网页类型仅在明确返回 text/html / application/xhtml+xml 时开放 favicon 缩略图，避免 404/非 HTML 触发无效抓取。
func PendingURLThumbnailKindForContentType(location string, contentType string) (storage.ResourceKind, bool) {
	ct := strings.ToLower(strings.TrimSpace(contentType))
	if ct == "application/pdf" || strings.HasPrefix(ct, "application/pdf;") {
		return storage.ResourceKindDocument, true
	}
	kind := resourceKindForURLParts(location, ct)
	if kind == storage.ResourceKindWeb {
		return kind, isHTMLContentType(ct)
	}
	return kind, PendingURLThumbnailAllowedKind(kind)
}

type urlProbeCacheEntry struct {
	location     string
	kind         storage.ResourceKind
	thumbAllowed bool
	expiresAt    time.Time
}

type urlProbeCall struct {
	done         chan struct{}
	cancel       context.CancelFunc
	waiters      int
	finished     bool
	kind         storage.ResourceKind
	thumbAllowed bool
}

type pendingURLProber struct {
	prober             URLHeaderProber
	now                func() time.Time
	timeout            time.Duration
	deterministicTTL   time.Duration
	transientTTL       time.Duration
	default429Cooldown time.Duration
	max429Cooldown     time.Duration
	cacheMaxEntries    int
	hostConcurrency    int
	globalSem          chan struct{}

	mu            sync.Mutex
	cache         map[string]*list.Element
	lru           *list.List
	inflight      map[string]*urlProbeCall
	hostSems      map[string]*hostSemEntry
	hostCooldowns map[string]time.Time
}

func newPendingURLProber(prober URLHeaderProber) *pendingURLProber {
	if prober == nil {
		return nil
	}
	return &pendingURLProber{
		prober:             prober,
		now:                time.Now,
		timeout:            pendingURLProbeTimeout,
		deterministicTTL:   pendingURLProbeDeterministicTTL,
		transientTTL:       pendingURLProbeTransientTTL,
		default429Cooldown: pendingURLProbeDefault429Cooldown,
		max429Cooldown:     pendingURLProbeMax429Cooldown,
		cacheMaxEntries:    pendingURLProbeCacheMaxEntries,
		hostConcurrency:    pendingURLProbeHostConcurrency,
		globalSem:          make(chan struct{}, pendingURLProbeGlobalConcurrency),
		cache:              make(map[string]*list.Element, 64),
		lru:                list.New(),
		inflight:           make(map[string]*urlProbeCall),
		hostSems:           make(map[string]*hostSemEntry),
		hostCooldowns:      make(map[string]time.Time),
	}
}

// Lookup 读取未过期的探测缓存结果；仅返回缩略图被允许（媒体/PDF/HTML 网页）的命中项，避免错误回退项通过路由。
func (p *pendingURLProber) Lookup(location string) (storage.ResourceKind, bool) {
	kind, allowed, hit := p.lookupEntry(location)
	if !hit || !allowed {
		return storage.ResourceKindWeb, false
	}
	return kind, true
}

func (p *pendingURLProber) lookupEntry(location string) (storage.ResourceKind, bool, bool) {
	if p == nil || location == "" {
		return storage.ResourceKindWeb, false, false
	}
	now := p.now()
	p.mu.Lock()
	defer p.mu.Unlock()
	elem, ok := p.cache[location]
	if !ok {
		return storage.ResourceKindWeb, false, false
	}
	entry := elem.Value.(*urlProbeCacheEntry)
	if now.After(entry.expiresAt) {
		p.lru.Remove(elem)
		delete(p.cache, location)
		return storage.ResourceKindWeb, false, false
	}
	p.lru.MoveToBack(elem)
	return entry.kind, entry.thumbAllowed, true
}

func (p *pendingURLProber) storeCache(location string, kind storage.ResourceKind, thumbAllowed bool, ttl time.Duration) {
	if p == nil || location == "" || ttl <= 0 {
		return
	}
	expiresAt := p.now().Add(ttl)
	p.mu.Lock()
	defer p.mu.Unlock()
	if elem, ok := p.cache[location]; ok {
		entry := elem.Value.(*urlProbeCacheEntry)
		entry.kind = kind
		entry.thumbAllowed = thumbAllowed
		entry.expiresAt = expiresAt
		p.lru.MoveToBack(elem)
		return
	}
	elem := p.lru.PushBack(&urlProbeCacheEntry{
		location:     location,
		kind:         kind,
		thumbAllowed: thumbAllowed,
		expiresAt:    expiresAt,
	})
	p.cache[location] = elem
	for p.cacheMaxEntries > 0 && p.lru.Len() > p.cacheMaxEntries {
		oldest := p.lru.Front()
		if oldest == nil {
			break
		}
		evicted := oldest.Value.(*urlProbeCacheEntry)
		p.lru.Remove(oldest)
		delete(p.cache, evicted.location)
	}
}

type hostSemEntry struct {
	sem  chan struct{}
	refs int
}

func (p *pendingURLProber) acquireHostSemaphore(host string) *hostSemEntry {
	p.mu.Lock()
	defer p.mu.Unlock()
	entry, ok := p.hostSems[host]
	if !ok {
		entry = &hostSemEntry{sem: make(chan struct{}, p.hostConcurrency)}
		p.hostSems[host] = entry
	}
	entry.refs++
	return entry
}

func (p *pendingURLProber) releaseHostSemaphoreRef(host string, entry *hostSemEntry) {
	if host == "" || entry == nil {
		return
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	entry.refs--
	if entry.refs <= 0 && len(entry.sem) == 0 && p.hostSems[host] == entry {
		delete(p.hostSems, host)
	}
}

func (p *pendingURLProber) hostCooldownRemaining(host string) time.Duration {
	if host == "" {
		return 0
	}
	now := p.now()
	p.mu.Lock()
	defer p.mu.Unlock()
	until, ok := p.hostCooldowns[host]
	if !ok {
		return 0
	}
	if !now.Before(until) {
		delete(p.hostCooldowns, host)
		return 0
	}
	return until.Sub(now)
}

func (p *pendingURLProber) record429Cooldown(host string, retryAfter time.Duration) {
	if host == "" {
		return
	}
	cooldown := retryAfter
	if cooldown <= 0 {
		cooldown = p.default429Cooldown
	}
	if cooldown > p.max429Cooldown {
		cooldown = p.max429Cooldown
	}
	until := p.now().Add(cooldown)
	p.mu.Lock()
	defer p.mu.Unlock()
	if existing, ok := p.hostCooldowns[host]; !ok || until.After(existing) {
		p.hostCooldowns[host] = until
	}
}

// Probe 对无扩展名 HTTP(S) URL 执行受控并发读头探测：
// 先查有界 LRU 缓存，再经 singleflight 合并、per-host(6) -> global(12) 两级限流与 429 Retry-After 短冷却，
// 拿到响应头后立刻关闭 Body（零正文下载）。任何网络异常都静默回落 ResourceKindWeb。
func (p *pendingURLProber) Probe(ctx context.Context, location string) (storage.ResourceKind, bool) {
	if p == nil || p.prober == nil || location == "" {
		return storage.ResourceKindWeb, false
	}
	if kind, allowed, hit := p.lookupEntry(location); hit {
		return kind, allowed
	}
	if ctx == nil {
		ctx = context.Background()
	}
	if ctx.Err() != nil {
		return storage.ResourceKindWeb, false
	}

	p.mu.Lock()
	if elem, ok := p.cache[location]; ok {
		entry := elem.Value.(*urlProbeCacheEntry)
		if !p.now().After(entry.expiresAt) {
			p.lru.MoveToBack(elem)
			kind := entry.kind
			allowed := entry.thumbAllowed
			p.mu.Unlock()
			return kind, allowed
		}
		p.lru.Remove(elem)
		delete(p.cache, location)
	}
	call, exists := p.inflight[location]
	if !exists {
		probeCtx, cancel := context.WithTimeout(context.Background(), p.timeout)
		call = &urlProbeCall{
			done:    make(chan struct{}),
			cancel:  cancel,
			waiters: 1,
		}
		p.inflight[location] = call
		p.mu.Unlock()
		go p.executeCall(probeCtx, location, call)
	} else {
		call.waiters++
		p.mu.Unlock()
	}

	select {
	case <-call.done:
		return call.kind, call.thumbAllowed
	case <-ctx.Done():
		p.mu.Lock()
		call.waiters--
		if call.waiters == 0 && !call.finished {
			call.cancel()
		}
		p.mu.Unlock()
		return storage.ResourceKindWeb, false
	}
}

func (p *pendingURLProber) executeCall(probeCtx context.Context, location string, call *urlProbeCall) {
	kind, thumbAllowed := p.runProbe(probeCtx, location)
	p.mu.Lock()
	call.kind = kind
	call.thumbAllowed = thumbAllowed
	call.finished = true
	call.cancel()
	delete(p.inflight, location)
	close(call.done)
	p.mu.Unlock()
}

func (p *pendingURLProber) runProbe(probeCtx context.Context, location string) (storage.ResourceKind, bool) {
	host := probeHostKey(location)

	// 若该 host 处于 429 Retry-After 冷却期，在剩余超时预算内短暂等待；超时预算不足则直接跳过本次探测。
	if wait := p.hostCooldownRemaining(host); wait > 0 {
		if deadline, ok := probeCtx.Deadline(); ok && time.Until(deadline) < wait {
			return storage.ResourceKindWeb, false
		}
		timer := time.NewTimer(wait)
		select {
		case <-timer.C:
		case <-probeCtx.Done():
			timer.Stop()
			return storage.ResourceKindWeb, false
		}
	}

	// 先申请单域名槽位(6)，再申请全局槽位(12)：避免同一域名占满全部 12 个全局槽位导致其他域名饥饿。
	if host != "" {
		entry := p.acquireHostSemaphore(host)
		defer p.releaseHostSemaphoreRef(host, entry)
		select {
		case entry.sem <- struct{}{}:
			defer func() { <-entry.sem }()
		case <-probeCtx.Done():
			return storage.ResourceKindWeb, false
		}
	}

	select {
	case p.globalSem <- struct{}{}:
		defer func() { <-p.globalSem }()
	case <-probeCtx.Done():
		return storage.ResourceKindWeb, false
	}

	res, err := p.prober.GetStreamWithMeta(probeCtx, location)
	if err != nil {
		var statusErr *remote.HTTPStatusError
		if errors.As(err, &statusErr) {
			switch statusErr.StatusCode {
			case http.StatusTooManyRequests:
				p.record429Cooldown(host, statusErr.RetryAfter)
			case http.StatusNotFound:
				if spaProber, ok := p.prober.(URLSPARedirectProber); ok {
					if ct, resolved := spaProber.ProbeSPARedirectHTML(probeCtx, location); resolved {
						kind, thumbAllowed := PendingURLThumbnailKindForContentType(location, ct)
						p.storeCache(location, kind, thumbAllowed, p.deterministicTTL)
						return kind, thumbAllowed
					}
				}
			case http.StatusUnauthorized, http.StatusForbidden, http.StatusMethodNotAllowed, http.StatusTeapot:
				// 401/403/405/418 返回 HTML 时多为登录门控或 WAF/Cloudflare challenge（如 npmjs.com），
				// 与已导入资源库保持一致，开放待导入网页 favicon 缩略图链路（由 FetchWebFavicon 兜底抓取）。
				if isHTMLContentType(statusErr.ContentType) {
					kind, thumbAllowed := PendingURLThumbnailKindForContentType(location, statusErr.ContentType)
					p.storeCache(location, kind, thumbAllowed, p.deterministicTTL)
					return kind, thumbAllowed
				}
			}
		}
		// 仅由调用方主动取消（如关闭导入弹窗）触发的 context.Canceled 不写负缓存。
		if !(errors.Is(err, context.Canceled) && errors.Is(probeCtx.Err(), context.Canceled)) {
			p.storeCache(location, storage.ResourceKindWeb, false, p.transientTTL)
		}
		return storage.ResourceKindWeb, false
	}
	if res.Body != nil {
		_ = res.Body.Close()
	}

	kind, thumbAllowed := PendingURLThumbnailKindForContentType(location, res.ContentType)
	// 确定性结果（正缓存媒体/PDF/HTML 网页与明确返回非 HTML 的链接）统一 24h 长期缓存。
	p.storeCache(location, kind, thumbAllowed, p.deterministicTTL)
	return kind, thumbAllowed
}

func probeHostKey(location string) string {
	parsed, err := url.Parse(location)
	if err != nil {
		return ""
	}
	return strings.ToLower(strings.TrimSpace(parsed.Hostname()))
}
