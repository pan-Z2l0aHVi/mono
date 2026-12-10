import { spawnSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

import { createGitHubApi, run } from './lib/github.mjs'
import { buildReleaseNotes } from './lib/release-notes.mjs'

const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?$/
const SERVICE_RE = /^[a-z0-9-]+-server$/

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

export function compareStableSemver(a, b) {
  const pa = parseSemver(a)
  const pb = parseSemver(b)
  if (!pa || !pb || pa.prerelease || pb.prerelease) {
    throw new Error(`expected stable semver values, got "${a}" and "${b}"`)
  }
  if (pa.major !== pb.major) return pa.major - pb.major
  if (pa.minor !== pb.minor) return pa.minor - pb.minor
  return pa.patch - pb.patch
}

export function extractStableVersionsFromLsRemote(output, service) {
  if (!SERVICE_RE.test(service ?? '')) throw new Error(`invalid service name: ${service}`)
  const prefix = `refs/tags/${service}/v`
  const versions = []
  for (const rawLine of (output ?? '').split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const parts = line.split(/\s+/)
    if (parts.length < 2) continue
    const ref = parts[1]
    if (!ref.startsWith(prefix) || ref.endsWith('^{}')) continue
    const version = ref.slice(prefix.length)
    const parsed = parseSemver(version)
    if (parsed && !parsed.prerelease) {
      versions.push(version)
    }
  }
  return versions
}

export function shouldPublishLatest(version, existingStableVersions) {
  const parsed = parseSemver(version)
  if (!parsed) throw new Error(`invalid semantic version: ${version}`)
  if (parsed.prerelease) return false
  if (!existingStableVersions || existingStableVersions.length === 0) return true
  let highest = existingStableVersions[0]
  for (let i = 1; i < existingStableVersions.length; i++) {
    if (compareStableSemver(existingStableVersions[i], highest) > 0) {
      highest = existingStableVersions[i]
    }
  }
  return compareStableSemver(version, highest) >= 0
}

export function parseOciIndexRevision(rawJson) {
  if (typeof rawJson !== 'string' || !rawJson.trim()) return null
  try {
    const parsed = JSON.parse(rawJson)
    const revision = parsed?.annotations?.['org.opencontainers.image.revision']
    return typeof revision === 'string' && revision.trim().length > 0 ? revision.trim() : null
  } catch {
    return null
  }
}

function validateReleaseIdentity({ repository, service, version, mergeSha }) {
  if (!/^[^/]+\/[^/]+$/.test(repository ?? '')) throw new Error('repository must be owner/repository')
  if (!SERVICE_RE.test(service ?? '')) throw new Error(`invalid service name: ${service}`)
  if (!parseSemver(version)) throw new Error('version must be a semantic version without build metadata')
  if (!/^[a-f\d]{40}$/i.test(mergeSha ?? '')) throw new Error('mergeSha must be a 40-character commit SHA')
}

export function createGhBackendAdapter({
  repository,
  service,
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
    const message = `${service} v${version}`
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
    run('git', ['push', 'origin', `refs/tags/${tag}:refs/tags/${tag}`], { spawn, cwd, env })
  }

  const createRelease = ({ tag, title, notes, prerelease }) => {
    const noteArgs = typeof notes === 'string' && notes.trim().length > 0 ? ['--notes', notes] : ['--generate-notes']
    const args = [
      'release',
      'create',
      tag,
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

export async function publishBackendRelease({ repository, service, version, mergeSha, changelogPath, adapter }) {
  validateReleaseIdentity({ repository, service, version, mergeSha })
  const tag = `${service}/v${version}`
  const defaultChangelog = `apps/${service}/CHANGELOG.md`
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
    tagState = await adapter.resolveTag(tag)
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

  const changelogContent = await readChangelogIfPresent(resolvedChangelogPath)
  const notes = buildReleaseNotes({
    repository,
    version,
    mergeSha,
    changelogContent,
    changelogPath: path.isAbsolute(resolvedChangelogPath) ? defaultChangelog : resolvedChangelogPath
  })

  const parsed = parseSemver(version)
  await adapter.createRelease({
    tag,
    title: `${service} v${version}`,
    notes,
    prerelease: Boolean(parsed.prerelease)
  })

  const publishedRelease = await adapter.getRelease(tag)
  if (!publishedRelease || publishedRelease.draft !== false) {
    throw new Error(`GitHub release ${tag} did not publish at ${mergeSha}`)
  }
  return { tag, createdRelease: true }
}

async function main() {
  const command = process.argv[2]
  if (command === 'latest-check') {
    const service = process.argv[3]
    const version = process.argv[4]
    if (!service || !version)
      throw new Error('usage: node publish-backend-release.mjs latest-check <service> <version>')
    const lsRemoteOut = run('git', ['ls-remote', '--tags', 'origin', `refs/tags/${service}/v*`])
    const stableVersions = extractStableVersionsFromLsRemote(lsRemoteOut, service)
    console.log(shouldPublishLatest(version, stableVersions) ? 'true' : 'false')
    return
  }

  if (command === 'parse-revision') {
    const raw = await readFile(0, 'utf8')
    const rev = parseOciIndexRevision(raw)
    if (rev) console.log(rev)
    return
  }

  if (command === 'publish') {
    const repository = process.env.GITHUB_REPOSITORY
    const service = process.env.SERVICE
    const version = process.env.VERSION
    const mergeSha = process.env.MERGE_SHA
    const changelogPath = process.env.CHANGELOG_PATH
    if (!repository || !service || !version || !mergeSha) {
      throw new Error('GITHUB_REPOSITORY, SERVICE, VERSION, and MERGE_SHA are required')
    }
    const adapter = createGhBackendAdapter({ repository, service, version, mergeSha })
    const result = await publishBackendRelease({ repository, service, version, mergeSha, changelogPath, adapter })
    console.log(
      result.createdRelease
        ? `Published ${result.tag} at ${mergeSha}`
        : `Verified existing release ${result.tag} at ${mergeSha}`
    )
    return
  }

  throw new Error('usage: node publish-backend-release.mjs <latest-check|parse-revision|publish>')
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(error => {
    console.error(error.message)
    process.exitCode = 1
  })
}
