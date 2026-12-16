package password

// cspell:ignore nolint gosec

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"fmt"
	"log/slog"
	"strconv"
	"strings"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/domain"
	"golang.org/x/crypto/argon2"
)

type Params struct {
	MemoryKiB   uint32
	Iterations  uint32
	Parallelism uint8
	SaltLength  uint32
	KeyLength   uint32
}

func DefaultParams() Params {
	return Params{
		MemoryKiB:   65536,
		Iterations:  3,
		Parallelism: 1,
		SaltLength:  16,
		KeyLength:   32,
	}
}

type Hasher struct {
	params       Params
	sem          chan struct{}
	queueTimeout time.Duration
	dummyHash    string
	logger       *slog.Logger
}

func NewHasher(params Params, maxConcurrency int, queueTimeout time.Duration, logger *slog.Logger) (*Hasher, error) {
	if params.MemoryKiB == 0 || params.Iterations == 0 || params.Parallelism == 0 || params.SaltLength == 0 || params.KeyLength == 0 {
		return nil, fmt.Errorf("invalid argon2id parameters")
	}
	if maxConcurrency < 1 {
		return nil, fmt.Errorf("maxConcurrency must be >= 1")
	}
	if queueTimeout <= 0 {
		return nil, fmt.Errorf("queueTimeout must be positive")
	}
	if logger == nil {
		logger = slog.Default()
	}

	h := &Hasher{
		params:       params,
		sem:          make(chan struct{}, maxConcurrency),
		queueTimeout: queueTimeout,
		logger:       logger,
	}
	dummy, err := h.hashRaw("dummy-password-for-constant-timing")
	if err != nil {
		return nil, fmt.Errorf("init dummy hash: %w", err)
	}
	h.dummyHash = dummy
	return h, nil
}

func (h *Hasher) acquire(ctx context.Context) (func(), error) {
	timer := time.NewTimer(h.queueTimeout)
	defer timer.Stop()

	select {
	case h.sem <- struct{}{}:
		return func() { <-h.sem }, nil
	case <-timer.C:
		h.logger.Warn("argon2id concurrency semaphore saturated", "queue_timeout", h.queueTimeout)
		return nil, domain.ErrRateLimited
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

func (h *Hasher) Hash(ctx context.Context, password string) (string, error) {
	release, err := h.acquire(ctx)
	if err != nil {
		return "", err
	}
	defer release()
	return h.hashRaw(password)
}

func (h *Hasher) Verify(ctx context.Context, password, encodedHash string) (bool, error) {
	release, err := h.acquire(ctx)
	if err != nil {
		return false, err
	}
	defer release()
	return verifyRaw(password, encodedHash)
}

func (h *Hasher) VerifyDummy(ctx context.Context, password string) error {
	_, err := h.Verify(ctx, password, h.dummyHash)
	return err
}

func (h *Hasher) hashRaw(password string) (string, error) {
	salt := make([]byte, h.params.SaltLength)
	if _, err := rand.Read(salt); err != nil {
		return "", fmt.Errorf("generate salt: %w", err)
	}
	key := argon2.IDKey([]byte(password), salt, h.params.Iterations, h.params.MemoryKiB, h.params.Parallelism, h.params.KeyLength)
	b64Salt := base64.RawStdEncoding.EncodeToString(salt)
	b64Key := base64.RawStdEncoding.EncodeToString(key)
	return fmt.Sprintf("$argon2id$v=%d$m=%d,t=%d,p=%d$%s$%s",
		argon2.Version, h.params.MemoryKiB, h.params.Iterations, h.params.Parallelism, b64Salt, b64Key), nil
}

func verifyRaw(password, encodedHash string) (bool, error) {
	parts := strings.Split(encodedHash, "$")
	if len(parts) != 6 || parts[1] != "argon2id" {
		return false, fmt.Errorf("invalid argon2id hash format")
	}
	var version int
	if _, err := fmt.Sscanf(parts[2], "v=%d", &version); err != nil || version != argon2.Version {
		return false, fmt.Errorf("unsupported argon2id version")
	}

	var memory uint32
	var iterations uint32
	var parallelism uint8
	for _, kv := range strings.Split(parts[3], ",") {
		pair := strings.SplitN(kv, "=", 2)
		if len(pair) != 2 {
			return false, fmt.Errorf("invalid argon2id parameter")
		}
		val, err := strconv.ParseUint(pair[1], 10, 32)
		if err != nil || val == 0 {
			return false, fmt.Errorf("invalid argon2id parameter value")
		}
		switch pair[0] {
		case "m":
			memory = uint32(val)
		case "t":
			iterations = uint32(val)
		case "p":
			if val > 255 {
				return false, fmt.Errorf("invalid argon2id parallelism")
			}
			parallelism = uint8(val)
		default:
			return false, fmt.Errorf("unknown argon2id parameter")
		}
	}
	const (
		maxVerifyMemoryKiB   = 256 * 1024
		maxVerifyIterations  = 16
		maxVerifyParallelism = 8
		maxVerifyKeyBytes    = 1024
	)
	if memory == 0 || iterations == 0 || parallelism == 0 {
		return false, fmt.Errorf("incomplete argon2id parameters")
	}
	if memory > maxVerifyMemoryKiB || iterations > maxVerifyIterations || parallelism > maxVerifyParallelism {
		return false, fmt.Errorf("invalid argon2id parameters")
	}

	salt, err := base64.RawStdEncoding.DecodeString(parts[4])
	if err != nil || len(salt) == 0 {
		return false, fmt.Errorf("invalid argon2id salt")
	}
	expectedKey, err := base64.RawStdEncoding.DecodeString(parts[5])
	if err != nil || len(expectedKey) == 0 || len(expectedKey) > maxVerifyKeyBytes {
		return false, fmt.Errorf("invalid argon2id key")
	}

	keyLen := uint32(len(expectedKey)) //nolint:gosec // bounded by maxVerifyKeyBytes (1024)
	computed := argon2.IDKey([]byte(password), salt, iterations, memory, parallelism, keyLen)
	return subtle.ConstantTimeCompare(computed, expectedKey) == 1, nil
}
