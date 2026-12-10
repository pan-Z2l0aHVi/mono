package token

import (
	"bytes"
	"errors"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/domain"
)

func TestAccessTokenSignVerifyAndRejectInvalid(t *testing.T) {
	secret := "0123456789abcdef0123456789abcdef"
	mgr, err := NewManager(secret, "user-server", 15*time.Minute)
	if err != nil {
		t.Fatalf("NewManager failed: %v", err)
	}

	uid := uuid.New()
	sid := uuid.New()
	signed, _, err := mgr.SignAccessToken(uid, sid)
	if err != nil {
		t.Fatalf("SignAccessToken failed: %v", err)
	}

	got, err := mgr.VerifyAccessToken(signed)
	if err != nil {
		t.Fatalf("VerifyAccessToken failed: %v", err)
	}
	if got.UserID != uid || got.SessionID != sid {
		t.Fatalf("claims mismatch: got=%+v", got)
	}

	// Reject token without exp
	noExp := jwt.NewWithClaims(jwt.SigningMethodHS256, AccessClaims{
		SessionID: sid.String(),
		RegisteredClaims: jwt.RegisteredClaims{
			Subject: uid.String(),
			Issuer:  "user-server",
		},
	})
	noExpSigned, err := noExp.SignedString([]byte(secret))
	if err != nil {
		t.Fatalf("sign noExp failed: %v", err)
	}
	if _, err := mgr.VerifyAccessToken(noExpSigned); !errors.Is(err, domain.ErrUnauthenticated) {
		t.Fatalf("expected ErrUnauthenticated for token without exp, got %v", err)
	}

	// Reject wrong algorithm (HS512)
	hs512 := jwt.NewWithClaims(jwt.SigningMethodHS512, AccessClaims{
		SessionID: sid.String(),
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   uid.String(),
			Issuer:    "user-server",
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Minute)),
		},
	})
	hs512Signed, err := hs512.SignedString([]byte(secret))
	if err != nil {
		t.Fatalf("sign hs512 failed: %v", err)
	}
	if _, err := mgr.VerifyAccessToken(hs512Signed); !errors.Is(err, domain.ErrUnauthenticated) {
		t.Fatalf("expected ErrUnauthenticated for HS512 token, got %v", err)
	}

	// Reject expired token beyond leeway
	mgr.now = func() time.Time { return time.Now().Add(16 * time.Minute) }
	if _, err := mgr.VerifyAccessToken(signed); !errors.Is(err, domain.ErrUnauthenticated) {
		t.Fatalf("expected ErrUnauthenticated for expired token, got %v", err)
	}
}

func TestRefreshTokenGeneration(t *testing.T) {
	raw1, hash1, err := GenerateRefreshToken()
	if err != nil {
		t.Fatalf("GenerateRefreshToken failed: %v", err)
	}
	raw2, hash2, err := GenerateRefreshToken()
	if err != nil {
		t.Fatalf("GenerateRefreshToken failed: %v", err)
	}
	if raw1 == raw2 || bytes.Equal(hash1, hash2) {
		t.Fatal("expected distinct refresh tokens")
	}
	if len(hash1) != 32 || !bytes.Equal(hash1, HashRefreshToken(raw1)) {
		t.Fatal("refresh token hash mismatch")
	}
}
