import assert from 'node:assert/strict'
import { generateKeyPairSync, verify as cryptoVerify } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import {
  extractEmbeddedPublicKeysFromGoSource,
  isValidCanonicalEd25519Signature,
  loadEd25519PrivateKey,
  signChecksumsFile
} from './sign-wails-checksums.mjs'

function makeTestEd25519Pair() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const privatePem = privateKey.export({ format: 'pem', type: 'pkcs8' }).toString()
  const spkiDer = publicKey.export({ format: 'der', type: 'spki' })
  const rawPubBase64 = spkiDer.subarray(12).toString('base64')
  return { publicKey, privateKey, privatePem, rawPubBase64 }
}

const tempDir = await mkdtemp(path.join(os.tmpdir(), 'sign-wails-checksums-test-'))

try {
  // 1. Canonical Base64 check
  {
    const { privateKey } = makeTestEd25519Pair()
    const validSig = loadEd25519PrivateKey(privateKey.export({ format: 'pem', type: 'pkcs8' }).toString())
    assert.ok(validSig.rawPublicKeyBase64.length === 44)

    const sampleSig = Buffer.alloc(64, 0xab).toString('base64')
    assert.equal(isValidCanonicalEd25519Signature(sampleSig), true)
    assert.equal(isValidCanonicalEd25519Signature(`${sampleSig}\n`), true)
    assert.equal(isValidCanonicalEd25519Signature(`${sampleSig}\r\n`), true)
    assert.equal(isValidCanonicalEd25519Signature(`${sampleSig}\n\n`), false)
    assert.equal(isValidCanonicalEd25519Signature(` ${sampleSig}\n`), false)
    assert.equal(isValidCanonicalEd25519Signature(sampleSig.slice(0, -2)), false)
    // Flip bit 0 of 86th char to make padding bits non-zero
    const nonCanonical = `${sampleSig.slice(0, 85)}${String.fromCharCode(sampleSig.charCodeAt(85) + 1)}==`
    assert.equal(isValidCanonicalEd25519Signature(nonCanonical), false)
  }

  // 2. Strip Go comments so commented-out keys are ignored
  {
    const goSource = `package updater
// var defaultUpdateSigningPublicKeysBase64 = []string{"commentedOutLineKey=="}
/*
var defaultUpdateSigningPublicKeysBase64 = []string{"commentedOutBlockKey=="}
*/
var defaultUpdateSigningPublicKeysBase64 = []string{
\t// "oldCommentedKey=="
\t/* "blockCommentedKey==" */
\t"activeKeyOneAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
\t"activeKeyTwoBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=",
}
`
    assert.deepEqual(extractEmbeddedPublicKeysFromGoSource(goSource), [
      'activeKeyOneAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
      'activeKeyTwoBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB='
    ])
  }

  // 3. Sign & verify with raw PEM and Base64-encoded PEM
  {
    const pair = makeTestEd25519Pair()
    const goSourcePath = path.join(tempDir, 'signature.go')
    const checksumsPath = path.join(tempDir, 'checksums.txt')
    const sigPath = path.join(tempDir, 'checksums.txt.sig')

    await writeFile(
      goSourcePath,
      `package updater\nvar defaultUpdateSigningPublicKeysBase64 = []string{\n\t"${pair.rawPubBase64}",\n}\n`,
      'utf8'
    )
    const payload = 'a'.repeat(64) + '  interweave-0.3.1-macos-arm64.dmg\n'
    await writeFile(checksumsPath, payload, 'utf8')

    // Raw PEM
    const res1 = await signChecksumsFile({
      checksumsPath,
      outputPath: sigPath,
      privateKeyInput: pair.privatePem,
      goSignatureSourcePath: goSourcePath
    })
    const sigText1 = await readFile(sigPath, 'utf8')
    assert.equal(isValidCanonicalEd25519Signature(sigText1), true)
    assert.equal(
      cryptoVerify(null, Buffer.from(payload, 'utf8'), pair.publicKey, Buffer.from(sigText1.trim(), 'base64')),
      true
    )
    assert.equal(res1.publicKeyBase64, pair.rawPubBase64)

    // Base64-encoded PEM
    const b64Pem = Buffer.from(pair.privatePem, 'utf8').toString('base64')
    const res2 = await signChecksumsFile({
      checksumsPath,
      outputPath: sigPath,
      privateKeyInput: b64Pem,
      goSignatureSourcePath: goSourcePath
    })
    assert.equal(res2.signatureBase64, res1.signatureBase64)
  }

  // 4. Mismatched public key in signature.go -> fail closed
  {
    const pairA = makeTestEd25519Pair()
    const pairB = makeTestEd25519Pair()
    const goSourcePath = path.join(tempDir, 'mismatch-signature.go')
    const checksumsPath = path.join(tempDir, 'mismatch-checksums.txt')

    await writeFile(
      goSourcePath,
      `package updater\n// "${pairA.rawPubBase64}"\nvar defaultUpdateSigningPublicKeysBase64 = []string{\n\t"${pairB.rawPubBase64}",\n}\n`,
      'utf8'
    )
    await writeFile(checksumsPath, `${'b'.repeat(64)}  interweave-0.3.1-linux-x64.deb\n`, 'utf8')

    await assert.rejects(
      signChecksumsFile({
        checksumsPath,
        privateKeyInput: pairA.privatePem,
        goSignatureSourcePath: goSourcePath
      }),
      /does not match any embedded key/
    )
  }

  // 5. Invalid/missing private key error must not leak secret material
  {
    const fakeSecret = 'SUPER_SECRET_KEY_MATERIAL_SHOULD_NEVER_LEAK'
    assert.throws(
      () => loadEd25519PrivateKey(fakeSecret),
      err => {
        assert.match(err.message, /not a valid Ed25519 PKCS#8 private key/)
        assert.equal(err.message.includes(fakeSecret), false)
        return true
      }
    )
    assert.throws(() => loadEd25519PrivateKey(''), /missing or empty/)
  }

  // 6. Non-Ed25519 key rejected
  {
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const rsaPem = rsa.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString()
    assert.throws(() => loadEd25519PrivateKey(rsaPem), /must be an Ed25519 private key/)
  }

  console.log('.github/scripts/sign-wails-checksums.test.mjs: all assertions passed')
} finally {
  await rm(tempDir, { recursive: true, force: true })
}
