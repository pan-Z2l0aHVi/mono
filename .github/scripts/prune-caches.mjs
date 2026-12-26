// cspell:ignore gobuild gomod
// Prunes redundant GitHub Actions caches on refs/heads/main by keeping the most recently
// created entries per managed bucket (keep: 0 for obsolete buckets). Pure Node ESM with zero external dependencies.
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { createActionsRuntime, oneLine } from './lib/actions-runtime.mjs'

export const MAIN_REF = 'refs/heads/main'
export const DEFAULT_KEEP_PER_BUCKET = 2
export const DEFAULT_MIN_AGE_MS = 15 * 60 * 1000

// 已退役的缓存分桶（keep: 0）：排在 MANAGED_BUCKET_PATTERNS 之前求值，确保历史僵尸缓存被主动清零。
// - macOS/Windows pnpm store：Wails 原生构建已改为复用 Linux 产出的 frontend/dist 并设 skip-install: true，不再写入；
// - self-hosted macOS mise 缓存：setup-deps 在 self-hosted runner 上已跳过远端 Actions Cache 读写。
const OBSOLETE_BUCKET_PATTERNS = [
  {
    pattern: /^(macOS|Windows)-pnpm-/i,
    bucket: match => `obsolete:pnpm:${match[1].toLowerCase()}`,
    keep: 0
  },
  {
    pattern: /^mise-v\d+-(macos|darwin)-([a-z0-9_]+)-self-hosted-/i,
    bucket: match => `obsolete:mise:${match[1].toLowerCase()}:${match[2].toLowerCase()}:self-hosted`,
    keep: 0
  }
]

const MANAGED_BUCKET_PATTERNS = [
  ...OBSOLETE_BUCKET_PATTERNS,
  {
    pattern: /^Linux-pnpm-/i,
    bucket: () => 'pnpm:linux'
  },
  {
    pattern: /^wails-apt-([a-z0-9._-]+-[a-z0-9_]+)-[0-9a-f]{64}$/i,
    bucket: match => `wails-apt:${match[1].toLowerCase()}`
  },
  {
    pattern: /^(Linux|macOS|Windows)-cspell-/i,
    bucket: match => `cspell:${match[1].toLowerCase()}`
  },
  {
    pattern: /^(Linux|macOS|Windows)-([a-z0-9_]+)-gomod-/i,
    bucket: match => `gomod:${match[1].toLowerCase()}:${match[2].toLowerCase()}`
  },
  {
    pattern: /^(Linux|macOS|Windows)-([a-z0-9_]+)-gobuild(?:-v\d+)?-/i,
    bucket: match => `gobuild:${match[1].toLowerCase()}:${match[2].toLowerCase()}`
  },
  {
    pattern: /^(Linux|macOS|Windows)-playwright-/i,
    bucket: match => `playwright:${match[1].toLowerCase()}`
  },
  // Order matters: scoped (two 64-hex hashes) MUST be checked before full (single 64-hex hash),
  // otherwise the optional middle segment in full could greedily consume `<prefix>-<64hex>-`.
  {
    pattern: /^mise-v\d+-([a-z0-9_]+)-([a-z0-9_]+)-(?:[a-z0-9._-]+-)?[0-9a-f]{64}-[0-9a-f]{64}$/i,
    bucket: match => `mise:${match[1].toLowerCase()}:${match[2].toLowerCase()}:scoped`
  },
  {
    pattern: /^mise-v\d+-([a-z0-9_]+)-([a-z0-9_]+)-(?:[a-z0-9._-]+-)?[0-9a-f]{64}$/i,
    bucket: match => `mise:${match[1].toLowerCase()}:${match[2].toLowerCase()}:full`
  }
]

// 自托管 macOS 开启（WAILS_USE_SELF_HOSTED_MACOS=true）时的动态退役规则：
// 本机持久化磁盘直用 Go 缓存、不读写远端 Actions Cache，清零历史遗留的 macOS Go 远端缓存；
// 关闭自托管回落托管 macos-26 时自动恢复保留策略。
const SELF_HOSTED_MACOS_OBSOLETE_PATTERNS = [
  {
    pattern: /^macOS-([a-z0-9_]+)-go(mod|build)(?:-v\d+)?-/i,
    bucket: match => `obsolete:go${match[2].toLowerCase()}:macos:${match[1].toLowerCase()}`,
    keep: 0
  }
]

/**
 * 将缓存 key 映射到受管分桶规则；未识别的 key 返回 null（永不删除）。
 *
 * @param {string | null | undefined} key
 * @param {{ selfHostedMacOS?: boolean }} [options]
 * @returns {{ name: string, keep?: number } | null}
 */
function matchCacheRule(key, { selfHostedMacOS = false } = {}) {
  if (typeof key !== 'string' || !key) return null
  if (selfHostedMacOS) {
    for (const rule of SELF_HOSTED_MACOS_OBSOLETE_PATTERNS) {
      const match = key.match(rule.pattern)
      if (match) return { name: rule.bucket(match), keep: rule.keep }
    }
  }
  for (const rule of MANAGED_BUCKET_PATTERNS) {
    const match = key.match(rule.pattern)
    if (match) return { name: rule.bucket(match), keep: rule.keep }
  }
  return null
}

/**
 * 将缓存 key 映射到受管分桶键；未识别的 key 返回 null（永不删除）。
 *
 * @param {string | null | undefined} key
 * @param {{ selfHostedMacOS?: boolean }} [options]
 * @returns {string | null}
 */
export function classifyCacheKey(key, options) {
  return matchCacheRule(key, options)?.name ?? null
}

function parseTimestamp(value) {
  if (typeof value !== 'string' || !value.trim()) return null
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? ms : null
}

/**
 * 按 created_at 降序、last_accessed_at 降序、id 降序排序，确保刚预热的最新基线永远排在前面，
 * 不被旧 PR 刚访问过的过期缓存挤出保留槽位。
 *
 * @param {object} a
 * @param {object} b
 * @returns {number}
 */
export function compareCachesDesc(a, b) {
  const createdA = parseTimestamp(a?.created_at) ?? 0
  const createdB = parseTimestamp(b?.created_at) ?? 0
  if (createdB !== createdA) return createdB - createdA

  const accessA = parseTimestamp(a?.last_accessed_at) ?? createdA
  const accessB = parseTimestamp(b?.last_accessed_at) ?? createdB
  if (accessB !== accessA) return accessB - accessA

  const idA = Number(a?.id) || 0
  const idB = Number(b?.id) || 0
  return idB - idA
}

/**
 * 将 `gh api --paginate --slurp` 返回的多页对象数组展平为缓存条目数组。
 *
 * @param {string} rawJson
 * @returns {Array<Record<string, unknown>>}
 */
export function flattenPaginatedCaches(rawJson) {
  const parsed = JSON.parse(rawJson)
  if (Array.isArray(parsed)) {
    return parsed.flatMap(page => (Array.isArray(page?.actions_caches) ? page.actions_caches : []))
  }
  if (parsed && Array.isArray(parsed.actions_caches)) {
    return parsed.actions_caches
  }
  return []
}

function sumBytes(entries) {
  let total = 0
  for (const entry of entries) {
    const size = Number(entry?.size_in_bytes)
    if (Number.isFinite(size) && size > 0) total += size
  }
  return total
}

function formatMiB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`
}

/**
 * @typedef {{ id?: number | string, key?: string, ref?: string, created_at?: string, last_accessed_at?: string, size_in_bytes?: number }} CacheEntry
 */

/**
 * 根据分桶策略与 15 分钟创建保护窗口计算裁剪计划。
 *
 * @param {Array<CacheEntry>} caches
 * @param {object} [options]
 * @param {number} [options.nowMs]
 * @param {number} [options.keepPerBucket]
 * @param {number} [options.minAgeMs]
 * @param {boolean} [options.selfHostedMacOS]
 */
export function planCachePrune(
  caches,
  {
    nowMs = Date.now(),
    keepPerBucket = DEFAULT_KEEP_PER_BUCKET,
    minAgeMs = DEFAULT_MIN_AGE_MS,
    selfHostedMacOS = false
  } = {}
) {
  const nonMain = []
  const unmanaged = []
  /** @type {Map<string, { entries: Array<CacheEntry>, keep: number }>} */
  const grouped = new Map()

  for (const entry of caches) {
    if (entry?.ref !== MAIN_REF) {
      nonMain.push(entry)
      continue
    }
    const matched = matchCacheRule(entry?.key, { selfHostedMacOS })
    if (!matched) {
      unmanaged.push(entry)
      continue
    }
    const group = grouped.get(matched.name)
    if (group) {
      group.entries.push(entry)
    } else {
      grouped.set(matched.name, {
        entries: [entry],
        keep: typeof matched.keep === 'number' ? matched.keep : keepPerBucket
      })
    }
  }

  const kept = []
  const protectedRecent = []
  const toDelete = []
  const buckets = []

  const sortedBucketNames = [...grouped.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  for (const name of sortedBucketNames) {
    const group = grouped.get(name)
    const entries = [...group.entries].sort(compareCachesDesc)
    const bucketKept = entries.slice(0, group.keep)
    const overflow = entries.slice(group.keep)
    const bucketProtected = []
    const bucketDelete = []

    for (const entry of overflow) {
      const createdMs = parseTimestamp(entry?.created_at)
      if (createdMs === null || nowMs - createdMs < minAgeMs) {
        bucketProtected.push(entry)
      } else {
        bucketDelete.push(entry)
      }
    }

    kept.push(...bucketKept)
    protectedRecent.push(...bucketProtected)
    toDelete.push(...bucketDelete)
    buckets.push({
      name,
      totalCount: entries.length,
      kept: bucketKept,
      protectedRecent: bucketProtected,
      toDelete: bucketDelete,
      reclaimedBytes: sumBytes(bucketDelete)
    })
  }

  return {
    totalCount: caches.length,
    totalBytes: sumBytes(caches),
    buckets,
    kept,
    protectedRecent,
    toDelete,
    reclaimedBytes: sumBytes(toDelete),
    nonMain,
    nonMainBytes: sumBytes(nonMain),
    unmanaged,
    unmanagedBytes: sumBytes(unmanaged)
  }
}

function isNotFoundError(err) {
  if (err?.status === 404) return true
  const detail = [err?.message, err?.stderr?.toString?.(), err?.stdout?.toString?.()].filter(Boolean).join(' ')
  return /\bHTTP 404\b|\b404\b/i.test(detail)
}

function parseBoolEnv(value) {
  if (typeof value !== 'string') return false
  const normalized = value.trim().toLowerCase()
  return normalized === 'true' || normalized === '1' || normalized === 'yes'
}

function defaultExecGh(args, { env }) {
  return execFileSync('gh', args, {
    encoding: 'utf8',
    env,
    maxBuffer: 32 * 1024 * 1024
  })
}

function formatDurationLabel(ms) {
  if (ms >= 60_000 && ms % 60_000 === 0) return `${ms / 60_000}m`
  if (ms >= 1000 && ms % 1000 === 0) return `${ms / 1000}s`
  return `${ms}ms`
}

function buildSummaryMarkdown({ plan, dryRun, deleted, alreadyEvicted, failed, minAgeMs }) {
  const reclaimedBytes = dryRun ? plan.reclaimedBytes : sumBytes(deleted)
  const remainingBytes = Math.max(0, plan.totalBytes - reclaimedBytes)
  const lines = [
    `## Actions Cache Prune (${dryRun ? 'dry-run' : 'live'})`,
    '',
    `- Active caches scanned: **${plan.totalCount}** (${formatMiB(plan.totalBytes)})`,
    `- ${dryRun ? 'Planned deletions' : 'Deleted'}: **${dryRun ? plan.toDelete.length : deleted.length}** (${formatMiB(reclaimedBytes)})`,
    `- Estimated remaining: **${formatMiB(remainingBytes)}**`,
    `- Protected (<${formatDurationLabel(minAgeMs)} creation window): **${plan.protectedRecent.length}** (${formatMiB(sumBytes(plan.protectedRecent))})`,
    `- Preserved non-\`main\` caches: **${plan.nonMain.length}** (${formatMiB(plan.nonMainBytes)})`,
    `- Preserved unmanaged \`main\` caches: **${plan.unmanaged.length}** (${formatMiB(plan.unmanagedBytes)})`
  ]

  if (!dryRun) {
    lines.push(`- Already evicted (HTTP 404): **${alreadyEvicted.length}**`)
    lines.push(`- Delete warnings/errors: **${failed.length}**`)
  }

  if (plan.buckets.length > 0) {
    lines.push(
      '',
      '| Bucket | Kept | Pruned | Protected | Reclaimed |',
      '| --- | ---: | ---: | ---: | ---: |',
      ...plan.buckets.map(
        bucket =>
          `| \`${bucket.name}\` | ${bucket.kept.length} | ${bucket.toDelete.length} | ${bucket.protectedRecent.length} | ${formatMiB(bucket.reclaimedBytes)} |`
      )
    )
  }

  return lines.join('\n')
}

/**
 * 执行缓存扫描、分桶裁剪、容错删除与摘要汇报。
 *
 * @param {object} [options]
 * @param {ReturnType<typeof createActionsRuntime>} [options.runtime]
 * @param {(args: string[], opts: { env: Record<string, string | undefined> }) => string} [options.execGh]
 * @param {number} [options.nowMs]
 * @param {number} [options.keepPerBucket]
 * @param {number} [options.minAgeMs]
 * @param {boolean} [options.dryRun]
 * @param {boolean} [options.selfHostedMacOS]
 */
export function pruneCaches({
  runtime = createActionsRuntime(),
  execGh = defaultExecGh,
  nowMs = Date.now(),
  keepPerBucket = DEFAULT_KEEP_PER_BUCKET,
  minAgeMs = DEFAULT_MIN_AGE_MS,
  dryRun = parseBoolEnv(runtime.env.PRUNE_DRY_RUN),
  selfHostedMacOS = runtime.env.WAILS_USE_SELF_HOSTED_MACOS === 'true'
} = {}) {
  const { GITHUB_REPOSITORY: repo } = runtime.requireEnv(['GITHUB_REPOSITORY'])
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
    throw new Error(`Invalid GITHUB_REPOSITORY: ${repo}`)
  }

  const rawJson = execGh(['api', '--paginate', '--slurp', `repos/${repo}/actions/caches?per_page=100`], {
    env: runtime.env
  })
  const caches = flattenPaginatedCaches(rawJson)
  const plan = planCachePrune(caches, { nowMs, keepPerBucket, minAgeMs, selfHostedMacOS })

  const deleted = []
  const alreadyEvicted = []
  const failed = []

  if (dryRun) {
    for (const entry of plan.toDelete) {
      const id = String(entry.id ?? '')
      const key = String(entry.key ?? '')
      runtime.log(`[dry-run] would delete cache #${id} (${formatMiB(Number(entry.size_in_bytes) || 0)}): ${key}`)
    }
  } else {
    for (const entry of plan.toDelete) {
      const id = String(entry.id ?? '')
      const key = String(entry.key ?? '')
      try {
        execGh(['api', '-X', 'DELETE', `repos/${repo}/actions/caches/${id}`], { env: runtime.env })
        deleted.push(entry)
        runtime.log(`Deleted cache #${id} (${formatMiB(Number(entry.size_in_bytes) || 0)}): ${key}`)
      } catch (err) {
        if (isNotFoundError(err)) {
          alreadyEvicted.push(entry)
          runtime.log(`Cache #${id} already evicted (404): ${key}`)
        } else {
          const reason = oneLine(err?.stderr?.toString?.() || err?.message || String(err), 200)
          failed.push({ entry, reason })
          runtime.warn(`Failed to delete cache #${id} (${key}): ${reason}`)
          runtime.annotate('warning', 'Cache prune delete failed', `Cache #${id} (${key}): ${reason}`)
        }
      }
    }
  }

  const summary = buildSummaryMarkdown({ plan, dryRun, deleted, alreadyEvicted, failed, minAgeMs })
  runtime.appendSummary(summary)
  runtime.log(summary)
  runtime.writeOutputs({
    dry_run: String(dryRun),
    deleted_count: String(dryRun ? 0 : deleted.length),
    planned_count: String(plan.toDelete.length),
    reclaimed_bytes: String(dryRun ? plan.reclaimedBytes : sumBytes(deleted)),
    already_evicted_count: String(alreadyEvicted.length),
    failed_count: String(failed.length)
  })

  return {
    dryRun,
    plan,
    deleted,
    alreadyEvicted,
    failed,
    summary
  }
}

const isMainModule = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isMainModule) {
  const args = process.argv.slice(2)
  const dryRunFlag = args.includes('--dry-run')
  const runtime = createActionsRuntime()
  try {
    pruneCaches({
      runtime,
      dryRun: dryRunFlag || parseBoolEnv(runtime.env.PRUNE_DRY_RUN)
    })
  } catch (err) {
    runtime.error(err instanceof Error ? err.message : String(err))
    runtime.setExitCode(1)
  }
}
