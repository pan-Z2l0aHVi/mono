package password

import (
	"context"
	"encoding/base64"
	"errors"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/domain"
)

func TestDefaultParams(t *testing.T) {
	p := DefaultParams()
	if p.MemoryKiB != 65536 || p.Iterations != 3 || p.Parallelism != 1 || p.SaltLength != 16 || p.KeyLength != 32 {
		t.Fatalf("unexpected production Argon2id defaults: %+v", p)
	}
}

func TestHashAndVerify(t *testing.T) {
	fast := Params{MemoryKiB: 1024, Iterations: 1, Parallelism: 1, SaltLength: 16, KeyLength: 32}
	h, err := NewHasher(fast, 2, time.Second, nil)
	if err != nil {
		t.Fatalf("NewHasher failed: %v", err)
	}

	hash, err := h.Hash(context.Background(), "StrongPass123!")
	if err != nil {
		t.Fatalf("Hash failed: %v", err)
	}

	ok, err := h.Verify(context.Background(), "StrongPass123!", hash)
	if err != nil || !ok {
		t.Fatalf("Verify expected true, got ok=%v err=%v", ok, err)
	}

	ok, err = h.Verify(context.Background(), "WrongPass!", hash)
	if err != nil || ok {
		t.Fatalf("Verify expected false for wrong password, got ok=%v err=%v", ok, err)
	}
}

func TestConcurrencySemaphoreFailFast(t *testing.T) {
	fast := Params{MemoryKiB: 1024, Iterations: 1, Parallelism: 1, SaltLength: 16, KeyLength: 32}
	h, err := NewHasher(fast, 1, 25*time.Millisecond, nil)
	if err != nil {
		t.Fatalf("NewHasher failed: %v", err)
	}

	// Manually occupy the single semaphore slot.
	h.sem <- struct{}{}
	defer func() { <-h.sem }()

	_, err = h.Hash(context.Background(), "StrongPass123!")
	if !errors.Is(err, domain.ErrRateLimited) {
		t.Fatalf("expected ErrRateLimited when semaphore is full, got %v", err)
	}
}

func TestVerifyRejectsExcessiveParameters(t *testing.T) {
	fast := Params{MemoryKiB: 1024, Iterations: 1, Parallelism: 1, SaltLength: 16, KeyLength: 32}
	h, err := NewHasher(fast, 2, time.Second, nil)
	if err != nil {
		t.Fatalf("NewHasher failed: %v", err)
	}

	malicious := "$argon2id$v=19$m=4194304,t=3,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
	ok, err := h.Verify(context.Background(), "StrongPass123!", malicious)
	if err == nil || ok {
		t.Fatalf("expected error rejecting excessive memory parameter, got ok=%v err=%v", ok, err)
	}
}

func TestVerifyRejectsOversizedKeyLength(t *testing.T) {
	fast := Params{MemoryKiB: 1024, Iterations: 1, Parallelism: 1, SaltLength: 16, KeyLength: 32}
	h, err := NewHasher(fast, 2, time.Second, nil)
	if err != nil {
		t.Fatalf("NewHasher failed: %v", err)
	}

	salt := base64.RawStdEncoding.EncodeToString(make([]byte, 16))
	oversizedKey := base64.RawStdEncoding.EncodeToString(make([]byte, 1025))
	encoded := "$argon2id$v=19$m=1024,t=1,p=1$" + salt + "$" + oversizedKey

	ok, err := h.Verify(context.Background(), "StrongPass123!", encoded)
	if err == nil || ok {
		t.Fatalf("expected error rejecting oversized key length, got ok=%v err=%v", ok, err)
	}
}
