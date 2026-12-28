package updater

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"strings"
	"testing"
)

func TestDefaultUpdateSigningPublicKeysValid(t *testing.T) {
	keys, err := DefaultUpdateSigningPublicKeys()
	if err != nil {
		t.Fatalf("DefaultUpdateSigningPublicKeys() unexpected error: %v", err)
	}
	if len(keys) == 0 {
		t.Fatal("expected at least one embedded update signing public key")
	}
	for i, k := range keys {
		if len(k) != ed25519.PublicKeySize {
			t.Fatalf("key[%d] length = %d, want %d", i, len(k), ed25519.PublicKeySize)
		}
	}
}

func TestVerifyChecksumsSignature(t *testing.T) {
	pub1, priv1, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("generate key 1: %v", err)
	}
	pub2, _, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("generate key 2: %v", err)
	}

	payload := []byte("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  interweave-1.0.0-macos-arm64.dmg\n")
	rawSig := ed25519.Sign(priv1, payload)
	sigB64 := base64.StdEncoding.EncodeToString(rawSig)
	if len(sigB64) != 88 {
		t.Fatalf("unexpected signature base64 length: %d", len(sigB64))
	}

	t.Run("valid signature without trailing newline", func(t *testing.T) {
		if err := VerifyChecksumsSignature([]ed25519.PublicKey{pub1}, payload, []byte(sigB64)); err != nil {
			t.Fatalf("expected valid signature, got: %v", err)
		}
	})

	t.Run("valid signature with LF", func(t *testing.T) {
		if err := VerifyChecksumsSignature([]ed25519.PublicKey{pub1}, payload, []byte(sigB64+"\n")); err != nil {
			t.Fatalf("expected valid signature with LF, got: %v", err)
		}
	})

	t.Run("valid signature with CRLF", func(t *testing.T) {
		if err := VerifyChecksumsSignature([]ed25519.PublicKey{pub1}, payload, []byte(sigB64+"\r\n")); err != nil {
			t.Fatalf("expected valid signature with CRLF, got: %v", err)
		}
	})

	t.Run("valid signature matching second key in rotation list", func(t *testing.T) {
		if err := VerifyChecksumsSignature([]ed25519.PublicKey{pub2, pub1}, payload, []byte(sigB64+"\n")); err != nil {
			t.Fatalf("expected second key in list to verify, got: %v", err)
		}
	})

	t.Run("tampered checksums payload fails closed", func(t *testing.T) {
		tampered := []byte("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb  interweave-1.0.0-macos-arm64.dmg\n")
		err := VerifyChecksumsSignature([]ed25519.PublicKey{pub1}, tampered, []byte(sigB64+"\n"))
		if !errors.Is(err, ErrSignatureInvalid) {
			t.Fatalf("expected ErrSignatureInvalid, got: %v", err)
		}
	})

	t.Run("wrong public key fails closed", func(t *testing.T) {
		err := VerifyChecksumsSignature([]ed25519.PublicKey{pub2}, payload, []byte(sigB64+"\n"))
		if !errors.Is(err, ErrSignatureInvalid) {
			t.Fatalf("expected ErrSignatureInvalid, got: %v", err)
		}
	})

	t.Run("empty public key list fails closed", func(t *testing.T) {
		err := VerifyChecksumsSignature(nil, payload, []byte(sigB64+"\n"))
		if !errors.Is(err, ErrSignatureInvalid) {
			t.Fatalf("expected ErrSignatureInvalid, got: %v", err)
		}
	})

	t.Run("non-canonical trailing double newline rejected", func(t *testing.T) {
		err := VerifyChecksumsSignature([]ed25519.PublicKey{pub1}, payload, []byte(sigB64+"\n\n"))
		if !errors.Is(err, ErrSignatureInvalid) {
			t.Fatalf("expected ErrSignatureInvalid for double newline, got: %v", err)
		}
	})

	t.Run("leading or trailing spaces rejected", func(t *testing.T) {
		for _, bad := range []string{" " + sigB64 + "\n", sigB64 + " \n", strings.ReplaceAll(sigB64, "==", "")} {
			err := VerifyChecksumsSignature([]ed25519.PublicKey{pub1}, payload, []byte(bad))
			if !errors.Is(err, ErrSignatureInvalid) {
				t.Fatalf("expected ErrSignatureInvalid for %q, got: %v", bad, err)
			}
		}
	})

	t.Run("non-zero canonical base64 padding bits rejected", func(t *testing.T) {
		// Flip bit 0 of the 86th character (index 85) so the last 4 padding bits become non-zero.
		chars := []byte(sigB64)
		// 'A' (0) -> 'B' (1), 'Q' (16) -> 'R' (17), 'g' (32) -> 'h' (33), 'w' (48) -> 'x' (49)
		chars[85]++
		err := VerifyChecksumsSignature([]ed25519.PublicKey{pub1}, payload, append(chars, '\n'))
		if !errors.Is(err, ErrSignatureInvalid) {
			t.Fatalf("expected ErrSignatureInvalid for non-zero base64 padding bits, got: %v", err)
		}
	})
}
