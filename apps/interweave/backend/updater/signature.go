package updater

import (
	"crypto/ed25519"
	"encoding/base64"
	"errors"
	"fmt"
)

const (
	// ed25519SigBase64Len 是 64 字节原始 Ed25519 签名的标准 Base64 精确长度。
	ed25519SigBase64Len = 88
)

// ErrSignatureInvalid 表示 checksums.txt.sig 格式非法、密钥不可用或 Ed25519 验签失败。
var ErrSignatureInvalid = errors.New("更新包数字签名校验失败，文件可能已被篡改，已中止安装")

// defaultUpdateSigningPublicKeysBase64 存储受信任的 Ed25519 更新签名公钥（32 字节原始公钥的标准 Base64）。
// 支持保留多个公钥以实现平滑密钥轮换：先发布同时包含旧公钥与新公钥的过渡版本，再切换 CI 私钥。
// CI 发布脚本 .github/scripts/sign-wails-checksums.mjs 会直接解析本切片字面量校验私钥一致性。
var defaultUpdateSigningPublicKeysBase64 = []string{
	// cspell:disable-next-line
	"lIfgXCkkZ2uKSQjg7VN4TjyvggPar/xMW9XzaoOY6lI=",
}

// DefaultUpdateSigningPublicKeys 解析并返回内置受信任的 Ed25519 公钥列表。
func DefaultUpdateSigningPublicKeys() ([]ed25519.PublicKey, error) {
	keys := make([]ed25519.PublicKey, 0, len(defaultUpdateSigningPublicKeysBase64))
	for _, raw := range defaultUpdateSigningPublicKeysBase64 {
		decoded, err := base64.StdEncoding.Strict().DecodeString(raw)
		if err != nil {
			return nil, fmt.Errorf("invalid embedded update signing public key: %w", err)
		}
		if len(decoded) != ed25519.PublicKeySize {
			return nil, fmt.Errorf("invalid embedded update signing public key length: got %d, want %d", len(decoded), ed25519.PublicKeySize)
		}
		keys = append(keys, ed25519.PublicKey(decoded))
	}
	if len(keys) == 0 {
		return nil, errors.New("no embedded update signing public keys configured")
	}
	return keys, nil
}

// parseChecksumsSignature 严格校验并解码 checksums.txt.sig（精确 88 字符规范 Base64，末尾最多 1 个 \n 或 \r\n）。
func parseChecksumsSignature(sigBytes []byte) ([]byte, error) {
	trimmed := sigBytes
	if len(trimmed) >= 2 && trimmed[len(trimmed)-2] == '\r' && trimmed[len(trimmed)-1] == '\n' {
		trimmed = trimmed[:len(trimmed)-2]
	} else if len(trimmed) >= 1 && trimmed[len(trimmed)-1] == '\n' {
		trimmed = trimmed[:len(trimmed)-1]
	}
	if len(trimmed) != ed25519SigBase64Len {
		return nil, fmt.Errorf("signature base64 length mismatch: got %d, want %d", len(trimmed), ed25519SigBase64Len)
	}
	decoded, err := base64.StdEncoding.Strict().DecodeString(string(trimmed))
	if err != nil {
		return nil, fmt.Errorf("signature base64 decode failed: %w", err)
	}
	if len(decoded) != ed25519.SignatureSize {
		return nil, fmt.Errorf("signature length mismatch: got %d, want %d", len(decoded), ed25519.SignatureSize)
	}
	return decoded, nil
}

// VerifyChecksumsSignature 使用受信任公钥列表校验 checksums.txt 原始字节的 Ed25519 独立签名。
// 任意受信任公钥验签通过即返回 nil；全部失败或格式非法一律 Fail-Closed 返回 ErrSignatureInvalid。
func VerifyChecksumsSignature(pubKeys []ed25519.PublicKey, checksumsBytes, sigBytes []byte) error {
	if len(pubKeys) == 0 {
		return fmt.Errorf("%w: no trusted public keys", ErrSignatureInvalid)
	}
	sig, err := parseChecksumsSignature(sigBytes)
	if err != nil {
		return fmt.Errorf("%w: %v", ErrSignatureInvalid, err)
	}
	for _, pub := range pubKeys {
		if len(pub) != ed25519.PublicKeySize {
			continue
		}
		if ed25519.Verify(pub, checksumsBytes, sig) {
			return nil
		}
	}
	return ErrSignatureInvalid
}
