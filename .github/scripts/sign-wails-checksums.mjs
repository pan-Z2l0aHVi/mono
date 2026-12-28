import { createPrivateKey, createPublicKey, sign as cryptoSign, verify as cryptoVerify } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const DEFAULT_GO_SIGNATURE_SOURCE_PATH = 'apps/interweave/backend/updater/signature.go'
export const STRICT_ED25519_SIG_BASE64_RE = /^[A-Za-z0-9+/]{85}[AQgw]==$/

const ED25519_SPKI_PREFIX_HEX = '302a300506032b6570032100'

/**
 * 校验 checksums.txt.sig 内容是否符合严格规范 Base64 契约（去除最多 1 个末尾 \n 或 \r\n 后精确 88 字符，末 4 位填充位为 0）。
 */
export function isValidCanonicalEd25519Signature(content) {
  if (typeof content !== 'string') return false
  const stripped = content.replace(/\r?\n$/, '')
  return STRICT_ED25519_SIG_BASE64_RE.test(stripped)
}

/**
 * 剥离 Go 源码中的行注释（//）与块注释（/* ... *\/），保留双引号与反引号字符串字面量，
 * 避免被注释掉的历史公钥误匹配。
 */
function stripGoComments(source) {
  let out = ''
  let i = 0
  const len = source.length
  while (i < len) {
    const ch = source[i]
    const next = source[i + 1]
    if (ch === '"' || ch === "'") {
      const quote = ch
      out += ch
      i += 1
      while (i < len) {
        const c = source[i]
        out += c
        i += 1
        if (c === '\\' && i < len) {
          out += source[i]
          i += 1
          continue
        }
        if (c === quote) break
      }
      continue
    }
    if (ch === '`') {
      out += ch
      i += 1
      while (i < len) {
        const c = source[i]
        out += c
        i += 1
        if (c === '`') break
      }
      continue
    }
    if (ch === '/' && next === '/') {
      i += 2
      while (i < len && source[i] !== '\n') i += 1
      continue
    }
    if (ch === '/' && next === '*') {
      i += 2
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) i += 1
      i += 2
      continue
    }
    out += ch
    i += 1
  }
  return out
}

/**
 * 从 apps/interweave/backend/updater/signature.go 解析 defaultUpdateSigningPublicKeysBase64 切片中的有效公钥列表。
 */
export function extractEmbeddedPublicKeysFromGoSource(goSource) {
  if (typeof goSource !== 'string' || goSource.length === 0) {
    throw new Error('Go signature source is empty')
  }
  const stripped = stripGoComments(goSource)
  const sliceMatch = stripped.match(/defaultUpdateSigningPublicKeysBase64\s*=\s*\[\]string\s*\{([\s\S]*?)\}/)
  if (!sliceMatch) {
    throw new Error('defaultUpdateSigningPublicKeysBase64 slice not found in Go signature source')
  }
  const keys = []
  const literalRe = /"([^"]*)"/g
  let match = literalRe.exec(sliceMatch[1])
  while (match !== null) {
    keys.push(match[1])
    match = literalRe.exec(sliceMatch[1])
  }
  if (keys.length === 0) {
    throw new Error('defaultUpdateSigningPublicKeysBase64 slice contains no public keys')
  }
  return keys
}

/**
 * 解析 Ed25519 私钥（支持原始 PKCS#8 PEM 或 Base64 编码后的 PKCS#8 PEM）。
 * 捕获全部解析异常并抛出不含任何私钥内容的固定错误提示。
 */
export function loadEd25519PrivateKey(rawInput) {
  if (typeof rawInput !== 'string' || rawInput.trim().length === 0) {
    throw new Error('INTERWEAVE_UPDATE_SIGNING_PRIVATE_KEY is missing or empty')
  }
  const trimmed = rawInput.trim()
  let pemText = trimmed
  if (!pemText.includes('-----BEGIN')) {
    try {
      const decoded = Buffer.from(trimmed.replace(/\s+/g, ''), 'base64').toString('utf8').trim()
      if (!decoded.includes('-----BEGIN')) {
        throw new Error('not pem')
      }
      pemText = decoded
    } catch {
      throw new Error('INTERWEAVE_UPDATE_SIGNING_PRIVATE_KEY is not a valid Ed25519 PKCS#8 private key')
    }
  }

  let privateKey
  try {
    privateKey = createPrivateKey({ key: pemText, format: 'pem' })
  } catch {
    throw new Error('INTERWEAVE_UPDATE_SIGNING_PRIVATE_KEY is not a valid Ed25519 PKCS#8 private key')
  }

  if (privateKey.asymmetricKeyType !== 'ed25519') {
    throw new Error('INTERWEAVE_UPDATE_SIGNING_PRIVATE_KEY must be an Ed25519 private key')
  }

  const publicKey = createPublicKey(privateKey)
  const spkiDer = publicKey.export({ format: 'der', type: 'spki' })
  if (spkiDer.length !== 44 || spkiDer.subarray(0, 12).toString('hex') !== ED25519_SPKI_PREFIX_HEX) {
    throw new Error('Failed to derive raw 32-byte Ed25519 public key from signing private key')
  }
  const rawPublicKeyBase64 = spkiDer.subarray(12).toString('base64')
  return { privateKey, publicKey, rawPublicKeyBase64 }
}

export async function signChecksumsFile({
  checksumsPath,
  outputPath = `${checksumsPath}.sig`,
  privateKeyInput,
  goSignatureSourcePath = DEFAULT_GO_SIGNATURE_SOURCE_PATH
}) {
  const { privateKey, publicKey, rawPublicKeyBase64 } = loadEd25519PrivateKey(privateKeyInput)

  const goSource = await readFile(goSignatureSourcePath, 'utf8')
  const embeddedKeys = extractEmbeddedPublicKeysFromGoSource(goSource)
  if (!embeddedKeys.includes(rawPublicKeyBase64)) {
    throw new Error(
      `Signing key public key (${rawPublicKeyBase64}) does not match any embedded key in ${goSignatureSourcePath}`
    )
  }

  const checksumsBytes = await readFile(checksumsPath)
  if (checksumsBytes.length === 0) {
    throw new Error('checksums.txt must not be empty')
  }

  const signature = cryptoSign(null, checksumsBytes, privateKey)
  if (!cryptoVerify(null, checksumsBytes, publicKey, signature)) {
    throw new Error('Ed25519 signature self-verification failed')
  }

  const encoded = `${signature.toString('base64')}\n`
  if (!isValidCanonicalEd25519Signature(encoded)) {
    throw new Error('Generated signature failed canonical Base64 check')
  }

  await writeFile(outputPath, encoded, 'utf8')
  return {
    outputPath,
    publicKeyBase64: rawPublicKeyBase64,
    signatureBase64: encoded.trim()
  }
}

async function main() {
  const assetsDirectory = process.env.ASSETS_DIRECTORY ?? 'release-assets/publish'
  const checksumsPath = process.env.CHECKSUMS_PATH ?? path.join(assetsDirectory, 'checksums.txt')
  const outputPath = process.env.CHECKSUMS_SIG_PATH ?? `${checksumsPath}.sig`
  const goSignatureSourcePath = process.env.GO_SIGNATURE_SOURCE_PATH ?? DEFAULT_GO_SIGNATURE_SOURCE_PATH
  const privateKeyInput = process.env.INTERWEAVE_UPDATE_SIGNING_PRIVATE_KEY

  const result = await signChecksumsFile({
    checksumsPath,
    outputPath,
    privateKeyInput,
    goSignatureSourcePath
  })
  console.log(`Signed ${checksumsPath} -> ${result.outputPath} (public key ${result.publicKeyBase64})`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  })
}
