import assert from 'node:assert/strict'

import { publishExtensionRelease } from './publish-extension-release.mjs'

const SHA = 'a'.repeat(40)
const OTHER_SHA = 'b'.repeat(40)

// 1. Creates annotated tag and release with assets
{
  const calls = []
  let tagCreated = false
  const adapter = {
    async resolveTag(tag) {
      calls.push(['resolveTag', tag])
      return tagCreated ? { sha: SHA, annotated: true } : null
    },
    async createAnnotatedTag(tag, sha) {
      calls.push(['createAnnotatedTag', tag, sha])
      tagCreated = true
    },
    async getRelease(tag) {
      calls.push(['getRelease', tag])
      return null
    },
    async createRelease(payload) {
      calls.push(['createRelease', payload])
    }
  }

  const res = await publishExtensionRelease({
    repository: 'pan-Z2l0aHVi/mono',
    manifestId: 'builtin.document-editor',
    dirName: 'text-editor',
    version: '0.2.0',
    mergeSha: SHA,
    assets: ['release/builtin.document-editor-v0.2.0.zip'],
    adapter
  })

  assert.deepEqual(res, { tag: 'ext/builtin.document-editor/v0.2.0', createdRelease: true })
  const releaseCall = calls.find(c => c[0] === 'createRelease')
  assert.ok(releaseCall)
  assert.equal(releaseCall[1].tag, 'ext/builtin.document-editor/v0.2.0')
  assert.equal(releaseCall[1].title, 'ext/builtin.document-editor v0.2.0')
  assert.deepEqual(releaseCall[1].assets, ['release/builtin.document-editor-v0.2.0.zip'])
  assert.equal(releaseCall[1].prerelease, false)
  // Missing CHANGELOG.md must leave notes undefined so gh release create uses --generate-notes
  assert.equal(releaseCall[1].notes, undefined)
}

// 2. Idempotent when tag and published release already match SHA
{
  const adapter = {
    async resolveTag() {
      return { sha: SHA, annotated: true }
    },
    async createAnnotatedTag() {
      throw new Error('should not create tag')
    },
    async getRelease(tag) {
      return { draft: false, tag_name: tag, target_commitish: SHA }
    },
    async createRelease() {
      throw new Error('should not create release')
    }
  }

  const res = await publishExtensionRelease({
    repository: 'pan-Z2l0aHVi/mono',
    manifestId: 'builtin.document-editor',
    dirName: 'text-editor',
    version: '0.2.0',
    mergeSha: SHA,
    adapter
  })

  assert.deepEqual(res, { tag: 'ext/builtin.document-editor/v0.2.0', createdRelease: false })
}

// 3. Rejects mismatched existing tag SHA
{
  const adapter = {
    async resolveTag() {
      return { sha: OTHER_SHA, annotated: true }
    },
    async createAnnotatedTag() {},
    async getRelease() {
      return null
    },
    async createRelease() {}
  }

  await assert.rejects(
    () =>
      publishExtensionRelease({
        repository: 'pan-Z2l0aHVi/mono',
        manifestId: 'builtin.document-editor',
        dirName: 'text-editor',
        version: '0.2.0',
        mergeSha: SHA,
        adapter
      }),
    /points to/
  )
}

console.log('.github/scripts/publish-extension-release.test.mjs: all assertions passed')
