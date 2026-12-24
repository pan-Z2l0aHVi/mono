import { spawnSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { createGitHubApi, run } from './lib/github.mjs'
import { buildReleaseNotes } from './lib/release-notes.mjs'

const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?$/
const MANIFEST_ID_RE = /^[a-z0-9][a-z0-9._-]*$/

export function parseSemver(version) {
  const match = SEMVER_RE.exec(version ?? '')
  if (!match) return null
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ?? null
  }
}

function validateReleaseIdentity({ repository, manifestId, version, mergeSha }) {
  if (!/^[^/]+\/[^/]+$/.test(repository ?? '')) throw new Error('repository must be owner/repository')
  if (!MANIFEST_ID_RE.test(manifestId ?? '')) throw new Error(`invalid manifestId: ${manifestId}`)
  if (!parseSemver(version)) throw new Error('version must be a semantic version without build metadata')
  if (!/^[a-f\d]{40}$/i.test(mergeSha ?? '')) throw new Error('mergeSha must be a 40-character commit SHA')
}

export function createGhExtensionAdapter({
  repository,
  manifestId,
  version,
  mergeSha,
  spawn = spawnSync,
  cwd = process.cwd(),
  env = process.env
}) {
  const gh = args => run('gh', args, { spawn, cwd, env })
  const github = createGitHubApi({ repository, spawn, cwd, env })
  const { resolveTag, getRelease } = github

  const createAnnotatedTag = tag => {
    const message = `ext/${manifestId} v${version}`
    run(
      'git',
      [
        '-c',
        'user.name=github-actions[bot]',
        '-c',
        'user.email=41898282+github-actions[bot]@users.noreply.github.com',
        'tag',
        '-a',
        tag,
        '-m',
        message,
        mergeSha
      ],
      { spawn, cwd, env }
    )
    run('git', ['push', '--no-verify', 'origin', `refs/tags/${tag}:refs/tags/${tag}`], { spawn, cwd, env })
  }

  const createRelease = ({ tag, title, notes, prerelease, assets = [] }) => {
    const noteArgs = typeof notes === 'string' && notes.trim().length > 0 ? ['--notes', notes] : ['--generate-notes']
    const args = [
      'release',
      'create',
      tag,
      ...assets,
      '--repo',
      repository,
      '--target',
      mergeSha,
      '--verify-tag',
      '--title',
      title,
      ...noteArgs
    ]
    if (prerelease) args.push('--prerelease')
    gh(args)
  }

  return { getRelease, resolveTag, createAnnotatedTag, createRelease }
}

async function readChangelogIfPresent(changelogPath) {
  try {
    return await readFile(changelogPath, 'utf8')
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return null
    throw error
  }
}

const DEFAULT_RESOLVE_TAG_ATTEMPTS = 5
const DEFAULT_RESOLVE_TAG_DELAY_MS = 1000

const defaultSleep = ms => new Promise(resolve => setTimeout(resolve, ms))

async function resolveTagAfterPush(adapter, tag, { maxAttempts, baseDelayMs, sleep }) {
  const attempts = Math.max(1, maxAttempts)
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const state = await adapter.resolveTag(tag)
    if (state) return state
    if (attempt < attempts && baseDelayMs > 0) {
      await sleep(baseDelayMs * 2 ** (attempt - 1))
    }
  }
  return null
}

export async function publishExtensionRelease({
  repository,
  manifestId,
  dirName,
  version,
  mergeSha,
  assets = [],
  changelogPath,
  adapter,
  resolveTagMaxAttempts = DEFAULT_RESOLVE_TAG_ATTEMPTS,
  resolveTagDelayMs = DEFAULT_RESOLVE_TAG_DELAY_MS,
  sleep = defaultSleep
}) {
  validateReleaseIdentity({ repository, manifestId, version, mergeSha })
  const tag = `ext/${manifestId}/v${version}`
  const defaultChangelog = dirName ? `apps/interweave/extensions/${dirName}/CHANGELOG.md` : ''
  const resolvedChangelogPath = changelogPath ?? defaultChangelog

  let tagState = await adapter.resolveTag(tag)
  if (tagState) {
    if (tagState.sha !== mergeSha) {
      throw new Error(`GitHub tag ${tag} points to ${tagState.sha}, expected ${mergeSha}`)
    }
    if (!tagState.annotated) {
      throw new Error(`GitHub tag ${tag} is lightweight; an annotated tag is required`)
    }
  } else {
    await adapter.createAnnotatedTag(tag, mergeSha)
    tagState = await resolveTagAfterPush(adapter, tag, {
      maxAttempts: resolveTagMaxAttempts,
      baseDelayMs: resolveTagDelayMs,
      sleep
    })
    if (!tagState || !tagState.annotated || tagState.sha !== mergeSha) {
      throw new Error(`annotated tag ${tag} does not point to ${mergeSha}`)
    }
  }

  const existingRelease = await adapter.getRelease(tag)
  if (existingRelease) {
    if (existingRelease.draft !== false) {
      throw new Error(`GitHub release ${tag} exists as a draft; refusing to overwrite`)
    }
    if (existingRelease.tag_name && existingRelease.tag_name !== tag) {
      throw new Error(`GitHub release tag ${existingRelease.tag_name} does not match expected ${tag}`)
    }
    if (
      typeof existingRelease.target_commitish === 'string' &&
      /^[a-f\d]{40}$/i.test(existingRelease.target_commitish) &&
      existingRelease.target_commitish.toLowerCase() !== mergeSha.toLowerCase()
    ) {
      throw new Error(`GitHub release ${tag} targets ${existingRelease.target_commitish}, expected ${mergeSha}`)
    }
    return { tag, createdRelease: false }
  }

  const changelogContent = resolvedChangelogPath ? await readChangelogIfPresent(resolvedChangelogPath) : null
  const notes =
    changelogContent !== null
      ? buildReleaseNotes({
          repository,
          version,
          mergeSha,
          changelogContent,
          changelogPath:
            resolvedChangelogPath && path.isAbsolute(resolvedChangelogPath) ? defaultChangelog : resolvedChangelogPath
        })
      : undefined

  const parsed = parseSemver(version)
  await adapter.createRelease({
    tag,
    title: `ext/${manifestId} v${version}`,
    notes,
    prerelease: Boolean(parsed?.prerelease),
    assets
  })

  return { tag, createdRelease: true }
}

async function main() {
  const args = process.argv.slice(2)
  const assets = []
  let repository = process.env.GITHUB_REPOSITORY ?? ''
  let manifestId = process.env.MANIFEST_ID ?? ''
  let dirName = process.env.EXTENSION_DIR ?? ''
  let version = process.env.EXTENSION_VERSION ?? ''
  let mergeSha = process.env.MERGE_SHA ?? ''

  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--repo' && args[i + 1]) {
      repository = args[i + 1]
      i += 1
    } else if (args[i] === '--manifest-id' && args[i + 1]) {
      manifestId = args[i + 1]
      i += 1
    } else if (args[i] === '--dir' && args[i + 1]) {
      dirName = args[i + 1]
      i += 1
    } else if (args[i] === '--version' && args[i + 1]) {
      version = args[i + 1]
      i += 1
    } else if (args[i] === '--sha' && args[i + 1]) {
      mergeSha = args[i + 1]
      i += 1
    } else if (args[i] === '--asset' && args[i + 1]) {
      assets.push(args[i + 1])
      i += 1
    }
  }

  const adapter = createGhExtensionAdapter({ repository, manifestId, version, mergeSha })
  const result = await publishExtensionRelease({
    repository,
    manifestId,
    dirName,
    version,
    mergeSha,
    assets,
    adapter
  })
  console.log(`[publish-extension-release] ${result.tag} createdRelease=${result.createdRelease}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(error instanceof Error ? error.message : String(error))
    process.exit(1)
  })
}
