package cache

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"log/slog"
	"strconv"
	"sync"
	"time"

	"github.com/redis/go-redis/v9"
)

const (
	envelopeMagic  = "RSGW2\n"
	envelopeHdr    = len(envelopeMagic) + sha256.Size // 38 bytes
	tooLargeMarker = "__RSGW2_TOO_LARGE__"
)

// L2Cache defines the optional distributed cache interface.
type L2Cache interface {
	Get(ctx context.Context, cacheKey string) ([]byte, bool, error)
	Set(ctx context.Context, cacheKey string, payload []byte, ttl time.Duration) error
	Delete(ctx context.Context, cacheKey string) error
	Ping(ctx context.Context) error
	Close() error
}

var (
	// ErrCircuitOpen indicates L2 requests are temporarily bypassed after repeated failures.
	ErrCircuitOpen = errors.New("l2 circuit open")
	// ErrL2Busy indicates the bounded L2 concurrency budget is saturated.
	ErrL2Busy = errors.New("l2 concurrency budget saturated")

	// getBoundedScript checks STRLEN before GET so oversized values are never copied into Lua memory.
	getBoundedScript = redis.NewScript(`
local len = redis.call('STRLEN', KEYS[1])
if len == 0 then
  return false
end
if len > tonumber(ARGV[1]) then
  return ARGV[2]
end
local v = redis.call('GET', KEYS[1])
if not v then
  return false
end
if #v > tonumber(ARGV[1]) then
  return ARGV[2]
end
return v
`)
)

type RedisOptions struct {
	URL              string
	KeyPrefix        string
	Timeout          time.Duration
	MaxPayloadBytes  int64
	MaxConcurrency   int
	FailureThreshold int
	Cooldown         time.Duration
	Logger           *slog.Logger
	Now              func() time.Time
}

type RedisL2 struct {
	client          *redis.Client
	prefix          string
	timeout         time.Duration
	maxPayloadBytes int64
	maxRawBytes     int64
	sem             chan struct{}
	logger          *slog.Logger
	breaker         *circuitBreaker
}

func NewRedisL2(opts RedisOptions) (*RedisL2, error) {
	parsed, err := redis.ParseURL(opts.URL)
	if err != nil {
		return nil, errors.New("invalid REDIS_URL")
	}
	if opts.Timeout <= 0 {
		opts.Timeout = 500 * time.Millisecond
	}
	if opts.MaxPayloadBytes <= 0 {
		opts.MaxPayloadBytes = 10 << 20
	}
	if opts.MaxConcurrency <= 0 {
		opts.MaxConcurrency = 2
	}
	if opts.FailureThreshold <= 0 {
		opts.FailureThreshold = 3
	}
	if opts.Cooldown <= 0 {
		opts.Cooldown = 30 * time.Second
	}
	if opts.KeyPrefix == "" {
		opts.KeyPrefix = "rss-gateway:"
	}
	logger := opts.Logger
	if logger == nil {
		logger = slog.Default()
	}
	nowFn := opts.Now
	if nowFn == nil {
		nowFn = time.Now
	}

	parsed.DialTimeout = opts.Timeout
	parsed.ReadTimeout = opts.Timeout
	parsed.WriteTimeout = opts.Timeout
	parsed.PoolTimeout = opts.Timeout
	parsed.MaxRetries = 0
	parsed.PoolSize = opts.MaxConcurrency * 2

	return &RedisL2{
		client:          redis.NewClient(parsed),
		prefix:          opts.KeyPrefix,
		timeout:         opts.Timeout,
		maxPayloadBytes: opts.MaxPayloadBytes,
		maxRawBytes:     opts.MaxPayloadBytes + int64(envelopeHdr),
		sem:             make(chan struct{}, opts.MaxConcurrency),
		logger:          logger,
		breaker: &circuitBreaker{
			threshold: opts.FailureThreshold,
			cooldown:  opts.Cooldown,
			now:       nowFn,
		},
	}, nil
}

func (r *RedisL2) keyFor(cacheKey string) string {
	sum := sha256.Sum256([]byte(cacheKey))
	return r.prefix + "entries:v1:" + hex.EncodeToString(sum[:])
}

func (r *RedisL2) Get(ctx context.Context, cacheKey string) ([]byte, bool, error) {
	select {
	case r.sem <- struct{}{}:
		defer func() { <-r.sem }()
	default:
		return nil, false, ErrL2Busy
	}
	if !r.breaker.allow() {
		return nil, false, ErrCircuitOpen
	}

	opCtx, cancel := context.WithTimeout(ctx, r.timeout)
	defer cancel()

	fullKey := r.keyFor(cacheKey)
	res, err := getBoundedScript.Run(opCtx, r.client, []string{fullKey}, strconv.FormatInt(r.maxRawBytes, 10), tooLargeMarker).Result()
	if errors.Is(err, redis.Nil) {
		r.breaker.recordSuccess()
		return nil, false, nil
	}
	if err != nil {
		if errors.Is(ctx.Err(), context.Canceled) {
			r.breaker.releaseProbe()
		} else {
			r.breaker.recordFailure()
		}
		return nil, false, errors.New("l2 get failed")
	}
	r.breaker.recordSuccess()

	raw, ok := res.(string)
	if !ok {
		return nil, false, nil
	}
	if raw == tooLargeMarker {
		r.logger.Warn("l2_entry_too_large")
		_ = r.deleteDirect(ctx, fullKey)
		return nil, false, nil
	}

	payload, valid := decodeEnvelope([]byte(raw), r.maxPayloadBytes)
	if !valid {
		r.logger.Warn("l2_entry_invalid_envelope")
		_ = r.deleteDirect(ctx, fullKey)
		return nil, false, nil
	}
	return payload, true, nil
}

func (r *RedisL2) Set(ctx context.Context, cacheKey string, payload []byte, ttl time.Duration) error {
	if int64(len(payload)) == 0 || int64(len(payload)) > r.maxPayloadBytes {
		return nil
	}
	select {
	case r.sem <- struct{}{}:
		defer func() { <-r.sem }()
	default:
		return ErrL2Busy
	}
	if !r.breaker.allow() {
		return ErrCircuitOpen
	}

	opCtx, cancel := context.WithTimeout(ctx, r.timeout)
	defer cancel()

	env := encodeEnvelope(payload)
	if err := r.client.Set(opCtx, r.keyFor(cacheKey), env, ttl).Err(); err != nil {
		if errors.Is(ctx.Err(), context.Canceled) {
			r.breaker.releaseProbe()
		} else {
			r.breaker.recordFailure()
		}
		return errors.New("l2 set failed")
	}
	r.breaker.recordSuccess()
	return nil
}

func (r *RedisL2) Delete(ctx context.Context, cacheKey string) error {
	select {
	case r.sem <- struct{}{}:
		defer func() { <-r.sem }()
	default:
		return ErrL2Busy
	}
	if !r.breaker.allow() {
		return ErrCircuitOpen
	}
	return r.deleteDirect(ctx, r.keyFor(cacheKey))
}

func (r *RedisL2) deleteDirect(ctx context.Context, fullKey string) error {
	opCtx, cancel := context.WithTimeout(ctx, r.timeout)
	defer cancel()
	if err := r.client.Del(opCtx, fullKey).Err(); err != nil {
		if errors.Is(ctx.Err(), context.Canceled) {
			r.breaker.releaseProbe()
		} else {
			r.breaker.recordFailure()
		}
		return errors.New("l2 delete failed")
	}
	r.breaker.recordSuccess()
	return nil
}

func (r *RedisL2) Ping(ctx context.Context) error {
	opCtx, cancel := context.WithTimeout(ctx, r.timeout)
	defer cancel()
	if err := r.client.Ping(opCtx).Err(); err != nil {
		return errors.New("l2 ping failed")
	}
	return nil
}

func (r *RedisL2) Close() error {
	return r.client.Close()
}

func encodeEnvelope(payload []byte) []byte {
	sum := sha256.Sum256(payload)
	out := make([]byte, envelopeHdr+len(payload))
	copy(out, envelopeMagic)
	copy(out[len(envelopeMagic):], sum[:])
	copy(out[envelopeHdr:], payload)
	return out
}

func decodeEnvelope(raw []byte, maxPayloadBytes int64) ([]byte, bool) {
	if len(raw) <= envelopeHdr {
		return nil, false
	}
	if !bytes.HasPrefix(raw, []byte(envelopeMagic)) {
		return nil, false
	}
	payload := raw[envelopeHdr:]
	if int64(len(payload)) > maxPayloadBytes {
		return nil, false
	}
	expected := raw[len(envelopeMagic):envelopeHdr]
	actual := sha256.Sum256(payload)
	if !bytes.Equal(expected, actual[:]) {
		return nil, false
	}
	cp := make([]byte, len(payload))
	copy(cp, payload)
	return cp, true
}

type breakerState int

const (
	stateClosed breakerState = iota
	stateOpen
	stateHalfOpen
)

type circuitBreaker struct {
	mu          sync.Mutex
	state       breakerState
	failures    int
	threshold   int
	cooldown    time.Duration
	openUntil   time.Time
	probeActive bool
	now         func() time.Time
}

func (b *circuitBreaker) allow() bool {
	b.mu.Lock()
	defer b.mu.Unlock()

	switch b.state {
	case stateClosed:
		return true
	case stateOpen:
		if !b.now().Before(b.openUntil) {
			b.state = stateHalfOpen
			b.probeActive = true
			return true
		}
		return false
	case stateHalfOpen:
		if !b.probeActive {
			b.probeActive = true
			return true
		}
		return false
	default:
		return false
	}
}

func (b *circuitBreaker) recordSuccess() {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.state = stateClosed
	b.failures = 0
	b.probeActive = false
}

func (b *circuitBreaker) releaseProbe() {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.state == stateHalfOpen {
		b.probeActive = false
	}
}

func (b *circuitBreaker) recordFailure() {
	b.mu.Lock()
	defer b.mu.Unlock()

	if b.state == stateHalfOpen {
		b.state = stateOpen
		b.openUntil = b.now().Add(b.cooldown)
		b.probeActive = false
		return
	}
	b.failures++
	if b.failures >= b.threshold {
		b.state = stateOpen
		b.openUntil = b.now().Add(b.cooldown)
		b.failures = 0
		b.probeActive = false
	}
}
