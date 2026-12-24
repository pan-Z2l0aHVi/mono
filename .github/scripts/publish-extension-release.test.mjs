import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { createGhExtensionAdapter, publishExtensionRelease } from './publish-extension-release.mjs'

const SHA = 'a'.repeat(40)
const OTHER_SHA = 'b'.repeat(40)

async function withTempMissingChangelog(fn) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'publish-ext-release-test-'))
  try {
    await fn(path.join(tmpDir, 'CHANGELOG.md'))
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
}

// 1. Creates annotated tag and release with assets (explicit missing changelogPath)
await withTempMissingChangelog(async missingChangelogPath => {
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
    changelogPath: missingChangelogPath,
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
})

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

// 4. Retries resolveTag with exponential backoff after pushing tag (API propagation delay)
await withTempMissingChangelog(async missingChangelogPath => {
  const sleeps = []
  let postPushAttempts = 0
  let tagCreated = false
  const adapter = {
    async resolveTag() {
      if (!tagCreated) return null
      postPushAttempts += 1
      return postPushAttempts >= 3 ? { sha: SHA, annotated: true } : null
    },
    async createAnnotatedTag() {
      tagCreated = true
    },
    async getRelease() {
      return null
    },
    async createRelease() {}
  }

  const res = await publishExtensionRelease({
    repository: 'pan-Z2l0aHVi/mono',
    manifestId: 'builtin.document-editor',
    dirName: 'text-editor',
    version: '0.2.0',
    mergeSha: SHA,
    changelogPath: missingChangelogPath,
    adapter,
    resolveTagMaxAttempts: 4,
    resolveTagDelayMs: 100,
    sleep: async ms => {
      sleeps.push(ms)
    }
  })

  assert.deepEqual(res, { tag: 'ext/builtin.document-editor/v0.2.0', createdRelease: true })
  assert.equal(postPushAttempts, 3)
  assert.deepEqual(sleeps, [100, 200])
})

// 5. Fails after exhausting resolveTag retries
{
  const sleeps = []
  const adapter = {
    async resolveTag() {
      return null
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
        adapter,
        resolveTagMaxAttempts: 3,
        resolveTagDelayMs: 50,
        sleep: async ms => {
          sleeps.push(ms)
        }
      }),
    /does not point to/
  )
  assert.deepEqual(sleeps, [50, 100])
}

// 6. createGhExtensionAdapter pushes annotated tags with --no-verify to bypass local pre-push hooks in CI
{
  const commands = []
  const adapter = createGhExtensionAdapter({
    repository: 'pan-Z2l0aHVi/mono',
    manifestId: 'builtin.document-editor',
    version: '0.2.0',
    mergeSha: SHA,
    spawn(command, args) {
      commands.push([command, args])
      return { status: 0, stdout: '', stderr: '' }
    }
  })

  adapter.createAnnotatedTag('ext/builtin.document-editor/v0.2.0')
  assert.equal(commands.length, 2)
  assert.deepEqual(commands[1], [
    'git',
    [
      'push',
      '--no-verify',
      'origin',
      'refs/tags/ext/builtin.document-editor/v0.2.0:refs/tags/ext/builtin.document-editor/v0.2.0'
    ]
  ])
}

console.log('.github/scripts/publish-extension-release.test.mjs: all assertions passed')
