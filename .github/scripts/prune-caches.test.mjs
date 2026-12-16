// cspell:ignore gobuild gomod
import assert from 'node:assert/strict'

import { createMemoryActionsRuntime } from './lib/actions-runtime.mjs'
import {
  MAIN_REF,
  classifyCacheKey,
  compareCachesDesc,
  flattenPaginatedCaches,
  planCachePrune,
  pruneCaches
} from './prune-caches.mjs'

const HEX64_A = 'a'.repeat(64)
const HEX64_B = 'b'.repeat(64)
const HEX64_C = 'c'.repeat(64)
const NOW = Date.parse('2026-12-16T12:00:00Z')

// 1. classifyCacheKey: all managed buckets, case-insensitivity, underscore arch, gobuild-v2, mise scoped vs full
{
  assert.equal(classifyCacheKey(`Linux-pnpm-${HEX64_A}`), 'pnpm:linux')
  assert.equal(classifyCacheKey(`macOS-pnpm-${HEX64_A}`), 'pnpm:macos')
  assert.equal(classifyCacheKey(`windows-pnpm-${HEX64_A}`), 'pnpm:windows')

  assert.equal(classifyCacheKey(`wails-apt-ubuntu-24.04-amd64-${HEX64_A}`), 'wails-apt:ubuntu-24.04-amd64')
  assert.equal(classifyCacheKey(`wails-apt-ubuntu-24.04-arm64_v8-${HEX64_A}`), 'wails-apt:ubuntu-24.04-arm64_v8')

  assert.equal(classifyCacheKey(`Linux-cspell-${HEX64_A}-12345`), 'cspell:linux')
  assert.equal(classifyCacheKey(`Linux-X64-gomod-go1.26.4-${HEX64_A}`), 'gomod:linux:x64')
  assert.equal(classifyCacheKey(`macOS-ARM64-gomod-go1.26.4-${HEX64_A}`), 'gomod:macos:arm64')
  assert.equal(classifyCacheKey(`Linux-arm64_v8-gomod-go1.26.4-${HEX64_A}`), 'gomod:linux:arm64_v8')

  // Legacy gobuild- and new gobuild-v2- share the same bucket so old keys are naturally pruned.
  assert.equal(classifyCacheKey(`Linux-X64-gobuild-go1.26.4-${HEX64_A}-${HEX64_B}-w2970`), 'gobuild:linux:x64')
  assert.equal(classifyCacheKey(`Linux-X64-gobuild-v2-go1.26.4-${HEX64_A}-${HEX64_B}-w2971`), 'gobuild:linux:x64')
  assert.equal(classifyCacheKey(`macOS-ARM64-gobuild-v2-go1.26.4-${HEX64_A}-${HEX64_B}-w2971`), 'gobuild:macos:arm64')

  assert.equal(classifyCacheKey('Linux-playwright-1.58.0'), 'playwright:linux')

  // mise: scoped (two 64-hex hashes) vs full (one 64-hex hash), dynamic runner/image segments excluded from bucket key
  assert.equal(classifyCacheKey(`mise-v1-linux-x64-ubuntu26-${HEX64_A}-${HEX64_B}`), 'mise:linux:x64:scoped')
  assert.equal(classifyCacheKey(`mise-v1-linux-x64-${HEX64_A}-${HEX64_B}`), 'mise:linux:x64:scoped')
  assert.equal(classifyCacheKey(`mise-v2-linux-x64-ubuntu28-${HEX64_C}`), 'mise:linux:x64:full')
  assert.equal(classifyCacheKey(`mise-v1-darwin-arm64-${HEX64_A}`), 'mise:darwin:arm64:full')
  assert.equal(classifyCacheKey(`mise-v1-windows-x86_64-${HEX64_A}-${HEX64_B}`), 'mise:windows:x86_64:scoped')

  // Unknown keys must never be classified as managed
  assert.equal(classifyCacheKey('custom-unrelated-cache-123'), null)
  assert.equal(classifyCacheKey(''), null)
  assert.equal(classifyCacheKey(null), null)
}

// 2. flattenPaginatedCaches handles --slurp multi-page (>100 items) payloads
{
  const page1 = { actions_caches: Array.from({ length: 100 }, (_, i) => ({ id: i + 1 })) }
  const page2 = { actions_caches: Array.from({ length: 23 }, (_, i) => ({ id: i + 101 })) }
  const flattened = flattenPaginatedCaches(JSON.stringify([page1, page2]))
  assert.equal(flattened.length, 123)
  assert.equal(flattened[0].id, 1)
  assert.equal(flattened[122].id, 123)
}

// 3. compareCachesDesc prioritizes last_accessed_at, then created_at, then id
{
  const olderCreatedButHot = {
    id: 10,
    created_at: '2026-12-10T00:00:00Z',
    last_accessed_at: '2026-12-16T11:50:00Z'
  }
  const newerCreatedButCold = {
    id: 20,
    created_at: '2026-12-16T10:00:00Z',
    last_accessed_at: '2026-12-16T10:00:00Z'
  }
  const tieSameAccessHigherId = {
    id: 30,
    created_at: '2026-12-16T10:00:00Z',
    last_accessed_at: '2026-12-16T10:00:00Z'
  }
  const sorted = [newerCreatedButCold, tieSameAccessHigherId, olderCreatedButHot].sort(compareCachesDesc)
  assert.deepEqual(
    sorted.map(c => c.id),
    [10, 30, 20]
  )
}

// 4. planCachePrune: keeps 2 per bucket, respects 15-minute creation protection window, preserves non-main & unmanaged
{
  const caches = [
    // pnpm:linux bucket (4 entries: 2 kept, 1 protected <15m, 1 deleted)
    {
      id: 1,
      ref: MAIN_REF,
      key: `Linux-pnpm-${HEX64_A}`,
      created_at: '2026-12-15T00:00:00Z',
      last_accessed_at: '2026-12-16T11:55:00Z',
      size_in_bytes: 300 * 1024 * 1024
    },
    {
      id: 2,
      ref: MAIN_REF,
      key: `Linux-pnpm-${HEX64_B}`,
      created_at: '2026-12-15T01:00:00Z',
      last_accessed_at: '2026-12-16T11:40:00Z',
      size_in_bytes: 300 * 1024 * 1024
    },
    {
      // Created 5 minutes ago -> protected even if ranked 3rd
      id: 3,
      ref: MAIN_REF,
      key: `Linux-pnpm-${HEX64_C}`,
      created_at: '2026-12-16T11:55:00Z',
      last_accessed_at: '2026-12-16T11:30:00Z',
      size_in_bytes: 300 * 1024 * 1024
    },
    {
      // Old entry -> delete
      id: 4,
      ref: MAIN_REF,
      key: 'Linux-pnpm-old',
      created_at: '2026-12-14T00:00:00Z',
      last_accessed_at: '2026-12-14T00:00:00Z',
      size_in_bytes: 250 * 1024 * 1024
    },
    // Non-main ref -> never delete
    {
      id: 5,
      ref: 'refs/pull/99/merge',
      key: `Linux-pnpm-${HEX64_A}`,
      created_at: '2026-12-10T00:00:00Z',
      last_accessed_at: '2026-12-10T00:00:00Z',
      size_in_bytes: 200 * 1024 * 1024
    },
    // Unmanaged key on main -> never delete
    {
      id: 6,
      ref: MAIN_REF,
      key: 'some-unknown-tool-cache-v1',
      created_at: '2026-12-10T00:00:00Z',
      last_accessed_at: '2026-12-10T00:00:00Z',
      size_in_bytes: 10 * 1024 * 1024
    }
  ]

  const plan = planCachePrune(caches, { nowMs: NOW })
  assert.deepEqual(
    plan.kept.map(c => c.id),
    [1, 2]
  )
  assert.deepEqual(
    plan.protectedRecent.map(c => c.id),
    [3]
  )
  assert.deepEqual(
    plan.toDelete.map(c => c.id),
    [4]
  )
  assert.deepEqual(
    plan.nonMain.map(c => c.id),
    [5]
  )
  assert.deepEqual(
    plan.unmanaged.map(c => c.id),
    [6]
  )
}

// 5. pruneCaches: 404 tolerance, non-404 warning without aborting, dry-run mode, summary reporting
{
  const fixtures = [
    {
      id: 101,
      ref: MAIN_REF,
      key: `Linux-X64-gobuild-v2-go1.26.4-${HEX64_A}`,
      created_at: '2026-12-16T08:00:00Z',
      last_accessed_at: '2026-12-16T11:50:00Z',
      size_in_bytes: 100 * 1024 * 1024
    },
    {
      id: 102,
      ref: MAIN_REF,
      key: `Linux-X64-gobuild-v2-go1.26.4-${HEX64_B}`,
      created_at: '2026-12-16T07:00:00Z',
      last_accessed_at: '2026-12-16T11:40:00Z',
      size_in_bytes: 100 * 1024 * 1024
    },
    {
      id: 103,
      ref: MAIN_REF,
      key: `Linux-X64-gobuild-go1.26.4-${HEX64_A}`,
      created_at: '2026-12-15T00:00:00Z',
      last_accessed_at: '2026-12-15T00:00:00Z',
      size_in_bytes: 80 * 1024 * 1024
    },
    {
      id: 104,
      ref: MAIN_REF,
      key: `Linux-X64-gobuild-go1.26.4-${HEX64_B}`,
      created_at: '2026-12-14T00:00:00Z',
      last_accessed_at: '2026-12-14T00:00:00Z',
      size_in_bytes: 80 * 1024 * 1024
    },
    {
      id: 105,
      ref: MAIN_REF,
      key: `Linux-X64-gobuild-go1.26.4-${HEX64_C}`,
      created_at: '2026-12-13T00:00:00Z',
      last_accessed_at: '2026-12-13T00:00:00Z',
      size_in_bytes: 80 * 1024 * 1024
    }
  ]

  // 5a. Dry-run makes zero DELETE calls
  const dryRuntime = createMemoryActionsRuntime({ env: { GITHUB_REPOSITORY: 'pan-Z2l0aHVi/mono' } })
  const dryCalls = []
  const dryResult = pruneCaches({
    runtime: dryRuntime,
    nowMs: NOW,
    dryRun: true,
    execGh: args => {
      dryCalls.push(args)
      return JSON.stringify([{ actions_caches: fixtures }])
    }
  })
  assert.equal(dryCalls.length, 1)
  assert.equal(dryResult.plan.toDelete.length, 3)
  assert.equal(dryResult.deleted.length, 0)
  assert.equal(dryRuntime.outputs.dry_run, 'true')
  assert.equal(dryRuntime.outputs.deleted_count, '0')
  assert.equal(dryRuntime.outputs.planned_count, '3')
  assert.match(dryRuntime.summaries[0], /dry-run/)

  // 5b. Live run: 103 succeeds, 104 returns 404 (tolerated), 105 returns 500 (warned, does not throw)
  const liveRuntime = createMemoryActionsRuntime({ env: { GITHUB_REPOSITORY: 'pan-Z2l0aHVi/mono' } })
  const deletedEndpoints = []
  const liveResult = pruneCaches({
    runtime: liveRuntime,
    nowMs: NOW,
    dryRun: false,
    execGh: args => {
      if (args[1] === '--paginate') {
        return JSON.stringify([{ actions_caches: fixtures }])
      }
      deletedEndpoints.push(args[3])
      if (args[3].endsWith('/104')) {
        const err = new Error('gh: Not Found (HTTP 404)')
        throw err
      }
      if (args[3].endsWith('/105')) {
        const err = new Error('gh: Internal Server Error (HTTP 500)')
        throw err
      }
      return ''
    }
  })
  assert.deepEqual(deletedEndpoints, [
    'repos/pan-Z2l0aHVi/mono/actions/caches/103',
    'repos/pan-Z2l0aHVi/mono/actions/caches/104',
    'repos/pan-Z2l0aHVi/mono/actions/caches/105'
  ])
  assert.equal(liveResult.deleted.length, 1)
  assert.equal(liveResult.alreadyEvicted.length, 1)
  assert.equal(liveResult.failed.length, 1)
  assert.equal(liveRuntime.annotations.length, 1)
  assert.equal(liveRuntime.annotations[0].level, 'warning')
  assert.equal(liveRuntime.outputs.deleted_count, '1')
  assert.equal(liveRuntime.outputs.already_evicted_count, '1')
  assert.equal(liveRuntime.outputs.failed_count, '1')
}

// 6. pruneCaches respects PRUNE_DRY_RUN environment variable when dryRun option is omitted
{
  const envFixture = [
    {
      id: 201,
      ref: MAIN_REF,
      key: `Linux-pnpm-${HEX64_A}`,
      created_at: '2026-12-16T08:00:00Z',
      last_accessed_at: '2026-12-16T11:50:00Z',
      size_in_bytes: 100 * 1024 * 1024
    },
    {
      id: 202,
      ref: MAIN_REF,
      key: `Linux-pnpm-${HEX64_B}`,
      created_at: '2026-12-16T07:00:00Z',
      last_accessed_at: '2026-12-16T11:40:00Z',
      size_in_bytes: 100 * 1024 * 1024
    },
    {
      id: 203,
      ref: MAIN_REF,
      key: `Linux-pnpm-${HEX64_C}`,
      created_at: '2026-12-15T00:00:00Z',
      last_accessed_at: '2026-12-15T00:00:00Z',
      size_in_bytes: 100 * 1024 * 1024
    }
  ]

  const envDryRuntime = createMemoryActionsRuntime({
    env: { GITHUB_REPOSITORY: 'pan-Z2l0aHVi/mono', PRUNE_DRY_RUN: 'true' }
  })
  const envDryCalls = []
  const envDryResult = pruneCaches({
    runtime: envDryRuntime,
    nowMs: NOW,
    execGh: args => {
      envDryCalls.push(args)
      return JSON.stringify([{ actions_caches: envFixture }])
    }
  })
  assert.equal(envDryResult.dryRun, true)
  assert.equal(envDryCalls.length, 1)
  assert.equal(envDryResult.deleted.length, 0)
  assert.equal(envDryRuntime.outputs.dry_run, 'true')

  const envLiveRuntime = createMemoryActionsRuntime({
    env: { GITHUB_REPOSITORY: 'pan-Z2l0aHVi/mono', PRUNE_DRY_RUN: 'false' }
  })
  const envLiveCalls = []
  const envLiveResult = pruneCaches({
    runtime: envLiveRuntime,
    nowMs: NOW,
    execGh: args => {
      envLiveCalls.push(args)
      if (args[1] === '--paginate') return JSON.stringify([{ actions_caches: envFixture }])
      return ''
    }
  })
  assert.equal(envLiveResult.dryRun, false)
  assert.equal(envLiveCalls.length, 2)
  assert.equal(envLiveCalls[1][3], 'repos/pan-Z2l0aHVi/mono/actions/caches/203')
  assert.equal(envLiveResult.deleted.length, 1)
  assert.equal(envLiveRuntime.outputs.dry_run, 'false')
}

console.log('.github/scripts/prune-caches.test.mjs: all assertions passed')
