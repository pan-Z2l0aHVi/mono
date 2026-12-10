import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  extractStableVersionsFromLsRemote,
  parseOciIndexRevision,
  publishBackendRelease,
  shouldPublishLatest
} from './publish-backend-release.mjs'

await test('extractStableVersionsFromLsRemote strips peeled refs and prereleases', () => {
  const sample = [
    'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\trefs/tags/user-server/v0.1.0',
    'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\trefs/tags/user-server/v0.1.0^{}',
    'cccccccccccccccccccccccccccccccccccccccc\trefs/tags/user-server/v0.2.0-rc.1',
    'dddddddddddddddddddddddddddddddddddddddd\trefs/tags/user-server/v0.2.0',
    'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee\trefs/tags/analytics-server/v9.9.9'
  ].join('\n')
  assert.deepEqual(extractStableVersionsFromLsRemote(sample, 'user-server'), ['0.1.0', '0.2.0'])
  assert.deepEqual(extractStableVersionsFromLsRemote('', 'user-server'), [])
})

await test('shouldPublishLatest enforces SemVer ordering and blocks prereleases', () => {
  assert.equal(shouldPublishLatest('0.1.0', []), true)
  assert.equal(shouldPublishLatest('0.2.0', ['0.1.0']), true)
  assert.equal(shouldPublishLatest('0.1.1', ['0.1.0', '0.2.0']), false)
  assert.equal(shouldPublishLatest('0.10.0', ['0.9.0']), true)
  assert.equal(shouldPublishLatest('0.2.0', ['0.1.0', '0.2.0']), true)
  assert.equal(shouldPublishLatest('0.3.0-rc.1', ['0.2.0']), false)
  assert.equal(shouldPublishLatest('0.1.0-beta.1', []), false)
})

await test('parseOciIndexRevision reads top-level index annotation safely', () => {
  const valid = JSON.stringify({
    mediaType: 'application/vnd.oci.image.index.v1+json',
    annotations: {
      'org.opencontainers.image.revision': '43158cee43158cee43158cee43158cee43158cee'
    }
  })
  assert.equal(parseOciIndexRevision(valid), '43158cee43158cee43158cee43158cee43158cee')
  assert.equal(parseOciIndexRevision('{}'), null)
  assert.equal(parseOciIndexRevision('not json'), null)
})

await test('publishBackendRelease creates annotated tag and release, and is idempotent on re-run', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'backend-release-test-'))
  try {
    const changelogPath = path.join(dir, 'CHANGELOG.md')
    writeFileSync(changelogPath, '# @greypan/user-server\n\n## 0.1.0\n\n### Minor Changes\n\n- Initial release\n')

    const mergeSha = '43158cee43158cee43158cee43158cee43158cee'
    let tagState = null
    let releaseState = null
    const createdReleases = []

    const adapter = {
      resolveTag: async () => tagState,
      createAnnotatedTag: async () => {
        tagState = { annotated: true, sha: mergeSha }
      },
      getRelease: async () => releaseState,
      createRelease: async payload => {
        createdReleases.push(payload)
        releaseState = { draft: false, tagName: payload.tag }
      }
    }

    const first = await publishBackendRelease({
      repository: 'pan-Z2l0aHVi/mono',
      service: 'user-server',
      version: '0.1.0',
      mergeSha,
      changelogPath,
      adapter
    })
    assert.deepEqual(first, { tag: 'user-server/v0.1.0', createdRelease: true })
    assert.equal(createdReleases.length, 1)
    assert.equal(createdReleases[0].prerelease, false)
    assert.match(createdReleases[0].notes, /Initial release/)

    // Re-run on same mergeSha is idempotent
    const second = await publishBackendRelease({
      repository: 'pan-Z2l0aHVi/mono',
      service: 'user-server',
      version: '0.1.0',
      mergeSha,
      changelogPath,
      adapter
    })
    assert.deepEqual(second, { tag: 'user-server/v0.1.0', createdRelease: false })
    assert.equal(createdReleases.length, 1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

await test('publishBackendRelease rejects conflicting SHA or lightweight tag', async () => {
  const mergeSha = '43158cee43158cee43158cee43158cee43158cee'
  const otherSha = '1111111111111111111111111111111111111111'

  await assert.rejects(
    () =>
      publishBackendRelease({
        repository: 'pan-Z2l0aHVi/mono',
        service: 'analytics-server',
        version: '0.1.0',
        mergeSha,
        adapter: {
          resolveTag: async () => ({ annotated: true, sha: otherSha }),
          createAnnotatedTag: async () => {},
          getRelease: async () => null,
          createRelease: async () => {}
        }
      }),
    /points to 1111/
  )

  await assert.rejects(
    () =>
      publishBackendRelease({
        repository: 'pan-Z2l0aHVi/mono',
        service: 'analytics-server',
        version: '0.1.0',
        mergeSha,
        adapter: {
          resolveTag: async () => ({ annotated: false, sha: mergeSha }),
          createAnnotatedTag: async () => {},
          getRelease: async () => null,
          createRelease: async () => {}
        }
      }),
    /lightweight/
  )

  await assert.rejects(
    () =>
      publishBackendRelease({
        repository: 'pan-Z2l0aHVi/mono',
        service: 'analytics-server',
        version: '0.1.0',
        mergeSha,
        adapter: {
          resolveTag: async () => ({ annotated: true, sha: mergeSha }),
          createAnnotatedTag: async () => {},
          getRelease: async () => ({
            draft: false,
            tag_name: 'analytics-server/v0.1.0',
            target_commitish: otherSha
          }),
          createRelease: async () => {}
        }
      }),
    /targets 1111/
  )
})

console.log('.github/scripts/publish-backend-release.test.mjs: all assertions passed')
