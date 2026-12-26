// monorepo-change-impact skill 的内置查询脚本，self-contained：不 import 本仓任何脚本，
// 只依赖 Node 内置模块。workspace 图完全从宿主仓库的 pnpm-workspace.yaml 与各
// package.json 派生（内部依赖 = 依赖名命中 workspace 名集合；可发布 = manifest 未标
// private），不硬编码 scope 或目录布局。manifest 以工作区内容为准；稀疏检出的
// skip-worktree 条目从 Git 索引补读，因此消费者图不要求全树检出。标记为 host policy
// 的段落是宿主仓库的 context 与验证策略，其他 monorepo 采纳本 skill 时按自己的约定调整。
//
// Usage:
//   node skills/monorepo-change-impact/repo-query.mjs verify [--root <dir>] [--json] [--base <git-ref> | --staged | --worktree] <changed-path>...
//   node skills/monorepo-change-impact/repo-query.mjs contract [--root <dir>] [--json] <workspace-name>
//   node skills/monorepo-change-impact/repo-query.mjs contract-diff [--root <dir>] --base <git-ref> [--json]

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const GIT_MAX_BUFFER = 64 * 1024 * 1024
const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const rawArgs = process.argv.slice(2)
const compareText = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
const command = rawArgs.shift() ?? 'verify'
const options = parseOptions(rawArgs)
const root = options.root ? path.resolve(options.root) : path.resolve(scriptDir, '../..')
const contractTarget = command === 'contract' ? (options.paths.shift() ?? '') : ''

const VALID_COMMANDS = ['verify', 'contract', 'contract-diff']

if (
  !VALID_COMMANDS.includes(command) ||
  (command === 'contract' &&
    (options.paths.length > 0 || !contractTarget || options.base || options.staged || options.worktree)) ||
  (command === 'contract-diff' && (options.paths.length > 0 || !options.base || options.staged || options.worktree)) ||
  (command === 'verify' && options.paths.length === 0 && !options.base && !options.staged && !options.worktree)
) {
  console.error(
    'Usage: node skills/monorepo-change-impact/repo-query.mjs verify [--root <dir>] [--json] [--base <git-ref> | --staged | --worktree] <changed-path>...\n       node skills/monorepo-change-impact/repo-query.mjs contract [--root <dir>] [--json] <workspace-name>\n       node skills/monorepo-change-impact/repo-query.mjs contract-diff [--root <dir>] --base <git-ref> [--json]'
  )
  process.exit(1)
}

if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
  console.error(`repo-query: --root directory does not exist: ${root}`)
  process.exit(1)
}

function parseOptions(args) {
  const result = { base: '', json: false, paths: [], root: '', staged: false, worktree: false }

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index]
    if (argument === '--') {
      result.paths.push(...args.slice(index + 1))
      break
    }
    if (argument === '--json') {
      result.json = true
      continue
    }
    if (argument === '--staged') {
      result.staged = true
      continue
    }
    if (argument === '--worktree') {
      result.worktree = true
      continue
    }
    if (argument === '--root') {
      const directory = args[index + 1]
      if (!directory || directory.startsWith('--')) {
        console.error('repo-query: --root requires a directory path')
        process.exit(1)
      }
      result.root = directory
      index += 1
      continue
    }
    if (argument === '--base') {
      const base = args[index + 1]
      if (!base || base.startsWith('--')) {
        console.error('repo-query: --base requires a Git ref')
        process.exit(1)
      }
      result.base = base
      index += 1
      continue
    }
    result.paths.push(argument)
  }

  if ([result.base, result.staged, result.worktree].filter(Boolean).length > 1) {
    console.error('repo-query: --base, --staged and --worktree are mutually exclusive')
    process.exit(1)
  }

  return result
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

function normalizePath(file) {
  const absolute = path.resolve(root, file)
  return path.relative(root, absolute).split(path.sep).join('/')
}

function getGitPaths(gitArgs) {
  try {
    return execFileSync('git', gitArgs, { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    console.error(`repo-query: cannot read Git change set: ${detail}`)
    process.exit(1)
  }
}

// --- self-contained pnpm workspace loading（等价于宿主仓 packages/monorepo-kit/src/workspace/workspace.ts，
//     但用内置的正则 glob 匹配替代 glob 依赖，保持零外部依赖） ---

function readPnpmWorkspacePatterns(root) {
  const workspaceFile = path.join(root, 'pnpm-workspace.yaml')
  if (!fs.existsSync(workspaceFile)) throw new Error('missing pnpm-workspace.yaml')

  const lines = fs.readFileSync(workspaceFile, 'utf8').split(/\r?\n/)
  const start = lines.findIndex(line => /^packages:\s*(?:#.*)?$/.test(line))
  if (start < 0) throw new Error('pnpm-workspace.yaml is missing a top-level packages list')

  const patterns = []
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index]
    if (!line.trim() || /^\s*#/.test(line)) continue
    if (!/^\s/.test(line)) break

    const match = line.match(/^\s+-\s+(?<value>.+)$/)
    if (!match?.groups?.value) throw new Error(`pnpm-workspace.yaml:${index + 1} must be a packages list entry`)
    const trimmed = match.groups.value.trim()
    const quoted = trimmed.match(/^(?:"(?<double>.*)"|'(?<single>.*)')\s*(?:#.*)?$/)
    const unquoted = trimmed.match(/^(?<value>[^#\s][^#]*?)\s*(?:#.*)?$/)
    const pattern = (quoted?.groups?.double ?? quoted?.groups?.single ?? unquoted?.groups?.value ?? '').trim()
    if (!pattern) throw new Error(`pnpm-workspace.yaml:${index + 1} contains an invalid packages pattern`)
    patterns.push(pattern)
  }

  if (patterns.length === 0) throw new Error('pnpm-workspace.yaml packages list must not be empty')
  if (!patterns.some(pattern => !pattern.startsWith('!')))
    throw new Error('pnpm-workspace.yaml packages list must include a positive pattern')

  return patterns
}

function globToRegExp(pattern) {
  const source = pattern
    .split('/')
    .map(segment => {
      if (segment === '**') return '(?:(?:[^/]+/)*[^/]+)?'
      return segment.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]')
    })
    .join('/')
  return new RegExp(`^${source}$`)
}

function walkFiles(directory, emit) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue
    const filePath = path.join(directory, entry.name)
    if (entry.isDirectory()) walkFiles(filePath, emit)
    else emit(filePath)
  }
}

function matchWorkspaceDirectory(relativePath, ignored, matchers) {
  // pattern 约定的是 workspace 目录；把 manifest 路径剥掉 package.json 再按目录匹配
  const directoryPath = relativePath.replace(/\/package\.json$/, '')
  if (ignored.some(regex => regex.test(directoryPath))) return false
  return matchers.some(regex => regex.test(directoryPath))
}

function isMissingGitRepository(error) {
  const stderr = error && typeof error === 'object' && 'stderr' in error ? String(error.stderr) : ''
  return /not a git repository/i.test(stderr)
}

// 稀疏检出把 cone 外的文件标成 skip-worktree 并从工作区移除，但索引里仍有内容。
// 只从 Git 补这些隐藏条目：未暂存删除的普通条目不会因此被复活。
function listTrackedManifests(root) {
  let output
  try {
    output = execFileSync('git', ['ls-files', '-z', '-t', '--', ':(glob)**/package.json'], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: GIT_MAX_BUFFER,
      stdio: ['ignore', 'pipe', 'pipe']
    })
  } catch (error) {
    // 非 git 目录仍可用磁盘枚举；其余失败（索引损坏、输出过大等）必须暴露，
    // 否则会静默返回漏掉隐藏 workspace 的图。
    if (isMissingGitRepository(error)) return new Map()
    throw error
  }

  const manifests = new Map()
  for (const entry of output.split('\0')) {
    const separator = entry.indexOf(' ')
    if (separator < 0) continue
    const tag = entry.slice(0, separator)
    const file = entry.slice(separator + 1)
    if (!file.endsWith('/package.json') || file.split('/').includes('node_modules')) continue
    manifests.set(file, tag === 'S')
  }
  return manifests
}

function readIndexedManifest(file) {
  for (const ref of [`:${file}`, `HEAD:${file}`]) {
    let text
    try {
      text = execFileSync('git', ['show', ref], {
        cwd: root,
        encoding: 'utf8',
        maxBuffer: GIT_MAX_BUFFER,
        stdio: ['ignore', 'pipe', 'pipe']
      })
    } catch {
      // 索引里读不到时回退 HEAD；两者都失败由调用方报错
      continue
    }
    try {
      return JSON.parse(text)
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      throw new Error(`invalid manifest ${file}: ${detail}`)
    }
  }
  throw new Error(`cannot read hidden manifest ${file} from the Git index or HEAD`)
}

function listWorkspaceManifests(root) {
  const patterns = readPnpmWorkspacePatterns(root)
  const ignored = patterns.filter(pattern => pattern.startsWith('!')).map(pattern => globToRegExp(pattern.slice(1)))
  const matchers = patterns.filter(pattern => !pattern.startsWith('!')).map(globToRegExp)
  const manifests = new Map()

  walkFiles(root, filePath => {
    if (!filePath.endsWith(`${path.sep}package.json`)) return
    const relativePath = path.relative(root, filePath).split(path.sep).join('/')
    if (!matchWorkspaceDirectory(relativePath, ignored, matchers)) return
    manifests.set(relativePath, { file: filePath, manifest: readJson(filePath) })
  })

  for (const [relativePath, hidden] of listTrackedManifests(root)) {
    if (!hidden || manifests.has(relativePath)) continue
    if (!matchWorkspaceDirectory(relativePath, ignored, matchers)) continue
    manifests.set(relativePath, {
      file: path.join(root, relativePath),
      manifest: readIndexedManifest(relativePath)
    })
  }

  return [...manifests.values()].sort((left, right) => left.file.localeCompare(right.file))
}

let manifests
try {
  manifests = listWorkspaceManifests(root)
} catch (error) {
  const detail = error instanceof Error ? error.message : String(error)
  console.error(`repo-query: cannot load pnpm workspace manifests: ${detail}`)
  process.exit(1)
}

// --- workspace 图：内部依赖 = 依赖名命中 workspace 名集合，从配置推导，不硬编码 scope ---

const workspaceNames = new Set(manifests.map(({ manifest }) => manifest.name).filter(Boolean))

const workspaces = manifests
  .map(({ file, manifest }) => {
    const relativeRoot = path.relative(root, path.dirname(file)).split(path.sep).join('/')
    const sections = [
      ['dependencies', 'runtime'],
      ['devDependencies', 'development'],
      ['peerDependencies', 'peer']
    ]
    const dependencyEdges = sections.flatMap(([field, type]) =>
      Object.keys(manifest[field] ?? {})
        .filter(name => workspaceNames.has(name))
        .map(to => ({ to, type }))
    )
    return {
      name: manifest.name,
      private: manifest.private === true,
      root: relativeRoot,
      scripts: manifest.scripts ?? {},
      dependencyEdges,
      dependencies: [...new Set(dependencyEdges.map(edge => edge.to))]
    }
  })
  .filter(workspace => workspace.name)

const workspaceByName = new Map(workspaces.map(workspace => [workspace.name, workspace]))
const dependentsByDependency = new Map()
for (const workspace of workspaces) {
  for (const edge of workspace.dependencyEdges) {
    const dependents = dependentsByDependency.get(edge.to) ?? []
    dependents.push(workspace.name)
    dependentsByDependency.set(edge.to, dependents)
  }
}

// --- contract：当前 manifest 契约（可发布 = 未标 private） ---

if (command === 'contract') {
  const workspace = workspaceByName.get(contractTarget)
  if (!workspace) {
    console.error(`repo-query: unknown workspace ${contractTarget}`)
    process.exit(1)
  }
  if (workspace.private) {
    console.error(`repo-query: ${contractTarget} is not a published package`)
    process.exit(1)
  }

  const manifest = manifests.find(({ manifest }) => manifest.name === contractTarget).manifest
  const directConsumers = [...new Set(dependentsByDependency.get(contractTarget) ?? [])].sort(compareText)
  const transitiveSet = new Set()
  const consumerQueue = [...directConsumers]
  while (consumerQueue.length > 0) {
    const current = consumerQueue.shift()
    for (const dependent of dependentsByDependency.get(current) ?? []) {
      if (dependent === contractTarget || directConsumers.includes(dependent) || transitiveSet.has(dependent)) continue
      transitiveSet.add(dependent)
      consumerQueue.push(dependent)
    }
  }
  const transitiveConsumers = [...transitiveSet].sort(compareText)
  const version = typeof manifest.version === 'string' ? manifest.version : ''
  const preMajor = isPreMajorVersion(version)
  const publishedConsumers = [...directConsumers, ...transitiveConsumers]
    .filter(name => workspaceByName.get(name)?.private === false)
    .sort(compareText)
  const semverPolicy = preMajor
    ? {
        breakingBump: 'minor',
        changesetPrefix: 'BREAKING:',
        rule: '0.x 测试版禁止自动升 major 到 1.0.0（除非用户显式授权 GA），破坏性变更统一标 minor 并在 changeset 正文开头标注 BREAKING:。'
      }
    : {
        breakingBump: 'major',
        changesetPrefix: '',
        rule: '>=1.0.0 正式版破坏性变更标 major；向后兼容新增能力标 minor；修复或内部重构标 patch。'
      }
  const rootScripts = readJson(path.join(root, 'package.json')).scripts ?? {}
  const result = {
    command,
    package: {
      name: workspace.name,
      version,
      preMajor,
      root: workspace.root,
      exports: manifest.exports ?? {},
      peerDependencies: manifest.peerDependencies ?? {},
      sideEffects: manifest.sideEffects ?? false
    },
    semverPolicy,
    directConsumers,
    transitiveConsumers,
    publishedConsumers,
    readFirst: [
      'AGENTS.md',
      `${workspace.root}/AGENTS.md`,
      `${workspace.root}/README.md`,
      'docs/agents/build.md',
      'docs/agents/verification.md'
    ].filter(file => fs.existsSync(path.join(root, file))),
    verification: [
      ...(typeof rootScripts.build === 'string' ? ['pnpm run build'] : []),
      ...(typeof rootScripts['check-pack'] === 'string' ? ['pnpm run check-pack'] : []),
      ...(typeof workspace.scripts.test === 'string' ? [`pnpm --filter ${workspace.name} test`] : [])
    ]
  }

  if (options.json) console.log(JSON.stringify(result, null, 2))
  else {
    console.log(`contract report: ${result.package.name}`)
    console.log(`version: ${result.package.version || '(unset)'}${result.package.preMajor ? ' (0.x pre-GA)' : ''}`)
    console.log(`semver policy: breaking=${result.semverPolicy.breakingBump}${result.semverPolicy.changesetPrefix ? ` (${result.semverPolicy.changesetPrefix})` : ''} — ${result.semverPolicy.rule}`)
    console.log(`root: ${result.package.root}`)
    console.log(`direct consumers: ${result.directConsumers.join(', ') || '(none)'}`)
    console.log(`transitive consumers: ${result.transitiveConsumers.join(', ') || '(none)'}`)
    console.log(`published consumers: ${result.publishedConsumers.join(', ') || '(none)'}`)
    console.log(`read first: ${result.readFirst.join(', ')}`)
    console.log('exports:')
    console.log(JSON.stringify(result.package.exports, null, 2))
    console.log('peerDependencies:')
    console.log(JSON.stringify(result.package.peerDependencies, null, 2))
    console.log(`sideEffects: ${JSON.stringify(result.package.sideEffects)}`)
    console.log('verification:')
    for (const item of result.verification) console.log(`- ${item}`)
  }
  process.exit(0)
}

// --- contract-diff：manifest-level semver 候选（基线扫描全仓 manifest，按 private 过滤） ---

function stableJson(value) {
  if (Array.isArray(value)) return value.map(stableJson)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map(key => [key, stableJson(value[key])])
  )
}

function isEqual(left, right) {
  return JSON.stringify(stableJson(left)) === JSON.stringify(stableJson(right))
}

function objectKeys(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? Object.keys(value) : []
}

function isPreMajorVersion(version) {
  return /^0\./.test(version)
}

function classifyContractChange(name, previous = {}, current = {}) {
  const previousExports = objectKeys(previous.exports)
  const currentExports = objectKeys(current.exports)
  const removedExports = previousExports.filter(key => !currentExports.includes(key)).sort()
  const addedExports = currentExports.filter(key => !previousExports.includes(key)).sort()
  const changedExports = previousExports
    .filter(key => currentExports.includes(key) && !isEqual(previous.exports[key], current.exports[key]))
    .sort()
  const changedFields = ['files', 'peerDependencies', 'peerDependenciesMeta', 'sideEffects'].filter(
    field => !isEqual(previous[field], current[field])
  )

  const version = typeof current.version === 'string' ? current.version : typeof previous.version === 'string' ? previous.version : ''
  const preMajor = isPreMajorVersion(version)

  return {
    name,
    version,
    preMajor,
    added: !previous.name,
    removed: !current.name,
    removedExports,
    addedExports,
    changedExports,
    changedFields,
    semverReview: (() => {
      const deterministicBreaking = [
        ...(current.name ? [] : ['package removed']),
        ...removedExports.map(key => `export removed: ${key}`)
      ]
      const heuristicReview = [
        ...changedExports.map(key => `export target changed: ${key}`),
        ...changedFields.map(field => `public packaging field changed: ${field}`)
      ]
      return {
        deterministicBreaking,
        heuristicReview,
        breakingCandidates: [...deterministicBreaking, ...heuristicReview],
        additiveCandidates: [
          ...(previous.name ? [] : ['package added']),
          ...addedExports.map(key => `export added: ${key}`)
        ]
      }
    })()
  }
}

function readGitFile(ref, file) {
  try {
    return execFileSync('git', ['show', `${ref}:${file}`], { cwd: root, encoding: 'utf8' })
  } catch {
    return ''
  }
}

function getPublishedPackagesAt(ref) {
  const files = getGitPaths(['ls-tree', '-r', '--name-only', ref]).filter(
    file => file.endsWith('/package.json') && !file.includes('/node_modules/')
  )
  const packages = new Map()
  for (const file of files) {
    const text = readGitFile(ref, file)
    if (!text) continue
    const manifest = JSON.parse(text)
    if (manifest.name && manifest.private !== true) packages.set(manifest.name, manifest)
  }
  return packages
}

function getCurrentPublishedPackages() {
  const packages = new Map()
  for (const { manifest } of manifests) {
    if (manifest.name && manifest.private !== true) packages.set(manifest.name, manifest)
  }
  return packages
}

if (command === 'contract-diff') {
  const previous = getPublishedPackagesAt(options.base)
  const current = getCurrentPublishedPackages()
  const changes = [...new Set([...previous.keys(), ...current.keys()])]
    .sort(compareText)
    .map(name => classifyContractChange(name, previous.get(name), current.get(name)))
    .filter(
      change =>
        change.added ||
        change.removed ||
        change.removedExports.length > 0 ||
        change.addedExports.length > 0 ||
        change.changedExports.length > 0 ||
        change.changedFields.length > 0
    )
  const result = {
    command,
    base: options.base,
    changes,
    requiresSemverReview: changes.some(change => change.semverReview.breakingCandidates.length > 0),
    guidance:
      '结果只识别 manifest-level public contract 候选（无输出不代表源码级 API 无破坏性变更）；API 类型与运行时语义须结合 diff、测试与 Changeset 判定；0.x 测试版破坏性变更用 minor + BREAKING:，非经显式授权不升 major。'
  }

  if (options.json) console.log(JSON.stringify(result, null, 2))
  else {
    console.log(`contract-diff report: ${options.base}...worktree`)
    if (result.changes.length === 0) console.log('No published package manifest contract changes.')
    for (const change of result.changes) {
      const versionTag = change.version ? ` (${change.version}${change.preMajor ? ', 0.x pre-GA' : ''})` : ''
      console.log(`- ${change.name}${versionTag}`)
      for (const item of change.semverReview.breakingCandidates) console.log(`  - [semver review] ${item}`)
      for (const item of change.semverReview.additiveCandidates) console.log(`  - [additive candidate] ${item}`)
    }
    console.log(`guidance: ${result.guidance}`)
  }
  process.exit(0)
}

// --- verify：影响面与最小充分验证建议 ---

function getChangedPaths() {
  const paths = [...options.paths]
  // 删除与重命名的旧路径同样是消费者可见的变更；--no-renames 让重命名拆成 D + A，
  // 避免只报新路径而漏掉旧 import/export 的影响面。
  const diffFilter = ['--diff-filter=ACMRD', '--no-renames']
  if (options.base)
    paths.push(...getGitPaths(['diff', '--name-only', ...diffFilter, `${options.base}...HEAD`]))
  if (options.staged) paths.push(...getGitPaths(['diff', '--name-only', ...diffFilter, '--cached']))
  if (options.worktree) {
    paths.push(...getGitPaths(['diff', '--name-only', ...diffFilter, 'HEAD']))
    paths.push(...getGitPaths(['ls-files', '--others', '--exclude-standard']))
  }

  return [...new Set(paths.map(normalizePath))]
}

const normalizedPaths = getChangedPaths()
const rootScopedChange = normalizedPaths.some(
  file => !workspaces.some(workspace => file === workspace.root || file.startsWith(`${workspace.root}/`))
)

function findOwner(file) {
  return workspaces
    .filter(workspace => file === workspace.root || file.startsWith(`${workspace.root}/`))
    .sort((left, right) => right.root.length - left.root.length)[0]
}

const directWorkspaces = [
  ...new Set(
    normalizedPaths
      .map(findOwner)
      .filter(Boolean)
      .map(workspace => workspace.name)
  )
]
const affected = new Set(rootScopedChange ? workspaces.map(workspace => workspace.name) : directWorkspaces)
const queue = [...affected]
while (queue.length > 0) {
  const dependency = queue.shift()
  for (const dependent of dependentsByDependency.get(dependency) ?? []) {
    if (!affected.has(dependent)) {
      affected.add(dependent)
      queue.push(dependent)
    }
  }
}

function belongsToWorkspace(file, workspace) {
  return file === workspace.root || file.startsWith(`${workspace.root}/`)
}

function isSourceChange(file, workspace) {
  return (
    belongsToWorkspace(file, workspace) && file.startsWith(`${workspace.root}/src/`) && !file.includes('/__tests__/')
  )
}

function isPackageContractChange(file, workspace) {
  if (workspace.private) return false
  return (
    file === `${workspace.root}/package.json` ||
    file === `${workspace.root}/vite.config.ts` ||
    isSourceChange(file, workspace) ||
    file.startsWith(`${workspace.root}/scripts/`)
  )
}

function addContext(context, file) {
  if (fs.existsSync(path.join(root, file))) context.add(file)
}

function findFocusedTestDirectories(workspace, files) {
  if (typeof workspace.scripts.test !== 'string') return []

  const directories = new Set()
  for (const file of files.filter(file => belongsToWorkspace(file, workspace))) {
    const absolute = path.join(root, file)
    let current = path.dirname(absolute)
    const workspaceRoot = path.join(root, workspace.root)

    while (current.startsWith(workspaceRoot)) {
      const tests = current.endsWith('__tests__') ? current : path.join(current, '__tests__')
      if (fs.existsSync(tests) && fs.statSync(tests).isDirectory()) {
        directories.add(path.relative(path.join(root, workspace.root), tests).split(path.sep).join('/'))
        break
      }
      if (current === workspaceRoot) break
      current = path.dirname(current)
    }
  }

  return [...directories].sort(compareText)
}

const directlyChanged = directWorkspaces.map(name => workspaceByName.get(name))
const focusedTests = Object.fromEntries(
  directlyChanged.map(workspace => [workspace.name, findFocusedTestDirectories(workspace, normalizedPaths)])
)

// host policy：context 体系路径（AGENTS.md / docs/agents / .agents 等）。其他仓库按自己的
// context 布局调整本段与下面的验证目录。
// 仓自撰 skill（实体在 skills/<name>/）同时承载 agent 指令与配套工具脚本；直接从目录派生，
// 新增 skill 时无需同步任何前缀清单。skills-lock.json 登记的上游件不算仓自撰。
const skillsRoot = path.join(root, 'skills')
const lockPath = path.join(root, 'skills-lock.json')
const lockedSkills = fs.existsSync(lockPath)
  ? new Set(Object.keys(JSON.parse(fs.readFileSync(lockPath, 'utf8')).skills))
  : new Set()
const selfAuthoredSkillPaths = fs.existsSync(skillsRoot)
  ? fs
      .readdirSync(skillsRoot, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && !lockedSkills.has(entry.name))
      .filter(entry => fs.existsSync(path.join(skillsRoot, entry.name, 'SKILL.md')))
      .map(entry => `skills/${entry.name}/`)
  : []
const hasContextChange = normalizedPaths.some(
  file =>
    ['AGENTS.md', 'CLAUDE.md', 'ARCHITECTURE.md', 'package.json', 'pnpm-workspace.yaml', 'turbo.json'].includes(file) ||
    file.startsWith('.agents/') ||
    file.startsWith('.claude/') ||
    file.startsWith('docs/agents/') ||
    file.startsWith('docs/adr/') ||
    file.startsWith('scripts/checks/check-context') ||
    file.startsWith('scripts/policies/context-corpus') ||
    file.startsWith('packages/monorepo-kit/src/workspace/context-') ||
    file.startsWith('packages/monorepo-kit/src/workspace/workspace') ||
    selfAuthoredSkillPaths.some(prefix => file.startsWith(prefix))
)
const hasAgentToolChange = normalizedPaths.some(
  file =>
    file === 'pnpm-workspace.yaml' ||
    file.startsWith('scripts/checks/check-context') ||
    file.startsWith('scripts/checks/test-scripts') ||
    // 门禁实现整体在 monorepo-kit 里（ADR-0005）：改这个包的任何分区都算改 agent 工具，
    // 测试运行器、context 语料与发布契约都从那里读。
    file.startsWith('packages/monorepo-kit/') ||
    selfAuthoredSkillPaths.some(prefix => file.startsWith(prefix)) ||
    (file.startsWith('scripts/') && file.endsWith('.test.mjs'))
)
const hasContractToolChange = normalizedPaths.some(
  file => file.startsWith('scripts/checks/check-pack') || file.startsWith('packages/monorepo-kit/src/workspace/package-contract')
)
const hasPackageContractChange = normalizedPaths.some(file =>
  directlyChanged.some(workspace => isPackageContractChange(file, workspace))
)
const hasBuildArtifactChange =
  hasPackageContractChange ||
  normalizedPaths.some(
    file =>
      file === 'package.json' ||
      file === 'turbo.json' ||
      file === 'pnpm-workspace.yaml' ||
      file.startsWith('.github/workflows/') ||
      directlyChanged.some(
        workspace =>
          file === `${workspace.root}/package.json` ||
          file === `${workspace.root}/vite.config.ts` ||
          file.startsWith(`${workspace.root}/scripts/`)
      )
  )
const hasCodeChange = normalizedPaths.some(file => /\.(?:[cm]?js|[jt]sx?|vue|css|html|json)$/.test(file))
const hasUiStyleChange = normalizedPaths.some(file => /\.(?:css|vue|[jt]sx)$/.test(file))
const hasDocsStyleChange = normalizedPaths.some(
  file =>
    file.endsWith('.md') ||
    file.startsWith('packages/web-ui/') ||
    /^apps\/[^/]+-web-ui-demo\//.test(file)
)
const hasTestingRuleChange = normalizedPaths.some(
  file => /(?:^|\/)__tests__\//.test(file) || /\.spec\.[^/]+$/.test(file)
)
// host policy：浏览器运行时与生成物路径。
const hasBrowserRuntimeChange = normalizedPaths.some(
  file =>
    file.startsWith('packages/web-ui/src/components/') ||
    file.startsWith('packages/web-ui/src/shared/') ||
    file.startsWith('packages/web-ui/src/assets/') ||
    file.startsWith('apps/react-web-ui-demo/src/') ||
    file.startsWith('apps/vue-web-ui-demo/src/')
)
const hasReactRouteSourceChange = normalizedPaths.some(
  file => file.startsWith('apps/react-web-ui-demo/src/pages/') && !file.endsWith('/routeTree.gen.ts')
)
// 公开面是 main.go 的 Service 注册与 library/native 的 service 包；core/storage 等内部实现
// 不直接出现在 bindings 里，测试文件也不改变公开 API。
const hasWailsPublicApiChange = normalizedPaths.some(
  file =>
    file === 'apps/interweave/main.go' ||
    file === 'apps/interweave/extensions_bridge.go' ||
    (/^apps\/interweave\/backend\/(?:(?:library|native)\/service|extensions)\/[^/]+\.go$/.test(file) &&
      !file.endsWith('_test.go'))
)
const hasExtensionSdkChange = directlyChanged.some(workspace => workspace.name === '@greypan/interweave-extension-sdk')

function readWorkspaceFileText(relPath) {
  const absPath = path.join(root, relPath)
  if (fs.existsSync(absPath)) return fs.readFileSync(absPath, 'utf8')
  for (const ref of [`:${relPath}`, `HEAD:${relPath}`]) {
    try {
      return execFileSync('git', ['show', ref], {
        cwd: root,
        encoding: 'utf8',
        maxBuffer: GIT_MAX_BUFFER,
        stdio: ['ignore', 'pipe', 'pipe']
      })
    } catch {
      continue
    }
  }
  return null
}

function stripJsComments(source) {
  return source.replace(/(['"`])(?:\\.|(?!\1).)*?\1|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g, (match, quote) =>
    quote ? match : ''
  )
}

// 从拥有 check-generated 脚本的 demo vite.config.* 动态派生 md-to-meta 文档消费关系（不硬编码包名，兼容稀疏检出）。
function findMdToMetaConsumers() {
  const directRoots = new Set(directlyChanged.map(workspace => workspace.root))
  if (directRoots.size === 0) return []
  const consumers = []
  const viteConfigCandidates = ['vite.config.ts', 'vite.config.mts', 'vite.config.js', 'vite.config.mjs']
  for (const workspace of workspaces) {
    if (typeof workspace.scripts['check-generated'] !== 'string') continue
    let content = null
    for (const filename of viteConfigCandidates) {
      content = readWorkspaceFileText(`${workspace.root}/${filename}`)
      if (content !== null) break
    }
    if (!content) continue
    const stripped = stripJsComments(content)
    const matchedSources = new Set()
    for (const match of stripped.matchAll(/packages\/([^/'"]+)\/(?:docs\/|README[^/'"]*\.md|CHANGELOG\.md)/g)) {
      const pkgRoot = `packages/${match[1]}`
      if (directRoots.has(pkgRoot)) matchedSources.add(pkgRoot)
    }
    if (matchedSources.size > 0) {
      consumers.push({ workspace, sourceRoots: [...matchedSources].sort(compareText) })
    }
  }
  return consumers.sort((a, b) => compareText(a.workspace.name, b.workspace.name))
}

function isMdToMetaSourceFile(file, pkgRoot) {
  if (!file.startsWith(`${pkgRoot}/`)) return false
  const relative = file.slice(pkgRoot.length + 1)
  return relative.startsWith('docs/') || /^README[^/]*\.md$/.test(relative) || relative === 'CHANGELOG.md'
}

const mdToMetaConsumers = findMdToMetaConsumers()
const hasGeneratedDocSourceChange = mdToMetaConsumers.some(({ sourceRoots }) =>
  normalizedPaths.some(file => sourceRoots.some(pkgRoot => isMdToMetaSourceFile(file, pkgRoot)))
)
const rootManifestScripts = readJson(path.join(root, 'package.json')).scripts ?? {}

const context = new Set()
if (normalizedPaths.length > 0) addContext(context, 'AGENTS.md')
for (const workspace of directlyChanged) addContext(context, `${workspace.root}/AGENTS.md`)
if (hasUiStyleChange) addContext(context, '.agents/rules/ui-style.md')
if (hasDocsStyleChange) addContext(context, '.agents/rules/docs-style.md')
if (hasTestingRuleChange) addContext(context, '.agents/rules/testing.md')
if (hasContextChange) {
  addContext(context, 'docs/adr/0012-agent-context-architecture.md')
  addContext(context, 'ARCHITECTURE.md')
}
if (
  hasPackageContractChange ||
  hasBuildArtifactChange ||
  hasContractToolChange ||
  hasReactRouteSourceChange ||
  hasWailsPublicApiChange
)
  addContext(context, 'docs/agents/build.md')
if (hasPackageContractChange || hasBrowserRuntimeChange) {
  addContext(context, 'docs/agents/verification.md')
}

const verification = []
function addVerification(level, command, reason) {
  const existing = verification.find(item => item.command === command)
  if (!existing) {
    verification.push({ level, command, reason })
    return
  }
  if (existing.level !== 'required' && level === 'required') {
    existing.level = 'required'
    existing.reason = reason
  }
}

if (hasContextChange)
  addVerification('required', 'pnpm run check-context', '共享 Agent context、路由或其校验脚本发生变化。')
if (hasAgentToolChange) addVerification('required', 'pnpm run test-scripts', '影响分析或 context 校验工具发生变化。')
if (hasContractToolChange) addVerification('required', 'pnpm run test-scripts', '发布产物契约检查器发生变化。')
if (hasCodeChange)
  addVerification('required', 'pnpm run check-code', '代码或配置发生变化，需要执行 lint、类型检查和语言专属静态检查。')
if (hasReactRouteSourceChange)
  addVerification(
    'required',
    'pnpm --filter @greypan/react-web-ui-demo build',
    'TanStack Router 文件路由变更必须由 Vite plugin 更新 routeTree.gen.ts；禁止手动编辑生成路由树。'
  )
if (hasWailsPublicApiChange) {
  addVerification(
    'required',
    'pnpm exec turbo build --filter=@greypan/interweave-frontend',
    'Wails 公开 Go API 变更必须生成 frontend bindings，并验证 TypeScript 消费端。'
  )
}
if (typeof workspaceByName.get('@greypan/interweave')?.scripts?.test === 'string') {
  if (hasWailsPublicApiChange) {
    addVerification('required', 'pnpm --filter @greypan/interweave test', 'Go 后端公开服务或扩展契约变更须验证 Go 单元测试。')
  } else if (hasExtensionSdkChange) {
    addVerification(
      'recommended',
      'pnpm --filter @greypan/interweave test',
      '扩展 SDK 变更可能影响 Go 后端扩展清单校验与 Wails bindings 跨语言契约。'
    )
  }
}
if (mdToMetaConsumers.length > 0 && (hasGeneratedDocSourceChange || hasPackageContractChange)) {
  const docGateLevel = hasGeneratedDocSourceChange ? 'required' : 'recommended'
  for (const { workspace: demo } of mdToMetaConsumers) {
    addVerification(
      docGateLevel,
      `pnpm --filter ${demo.name} run check-generated`,
      `${demo.name} 通过 md-to-meta 消费受影响包的 docs/README；同步文档后须重建并校验 src/generated/**。`
    )
  }
  if (typeof rootManifestScripts['check-codeblocks'] === 'string') {
    addVerification(
      docGateLevel,
      'pnpm run check-codeblocks',
      '文档示例代码块须与最新公开 API 保持编译通过。'
    )
  }
  if (typeof rootManifestScripts['check-generated-parity'] === 'string') {
    addVerification(
      docGateLevel,
      'pnpm run check-generated-parity',
      '校验 demo 生成产物与文档源的一致性。'
    )
  }
}
for (const workspace of directlyChanged) {
  const testDirectories = focusedTests[workspace.name]
  if (testDirectories.length > 0) {
    for (const directory of testDirectories) {
      addVerification(
        'recommended',
        `pnpm --filter ${workspace.name} test ${directory}`,
        `${workspace.name} 在 ${directory} 中已有邻近聚焦测试。`
      )
    }
  } else if (typeof workspace.scripts.test === 'string') {
    addVerification(
      'recommended',
      `pnpm --filter ${workspace.name} test`,
      `${workspace.name} 是直接受影响且提供 test 命令的 workspace。`
    )
  }
  if (workspace.private && typeof workspace.scripts.build === 'string') {
    addVerification(
      'recommended',
      `pnpm --filter ${workspace.name} build`,
      `${workspace.name} 是直接受影响的集成应用或私有包。`
    )
  }
}
if (hasPackageContractChange)
  addVerification('required', 'pnpm run test', '可发布 package 的源码、入口或 manifest 发生变化。')
if (hasBuildArtifactChange || hasPackageContractChange || hasContractToolChange) {
  addVerification('required', 'pnpm run build', '构建配置、发布产物或可发布 package 契约发生变化。')
  addVerification('required', 'pnpm run check-pack', '构建后需要验证 package exports、类型入口与发布文件。')
}
if (hasBrowserRuntimeChange) {
  addVerification('required', 'pnpm run test', 'browser-mode 测试与相关 package 测试由根 Turbo test 编排。')
  addVerification(
    'required',
    'agent-browser 真实浏览器验证',
    'UI、UX 或跨框架集成表面必须在真实浏览器中验证交互、console、network 与视口。'
  )
}
if (verification.length === 0 && normalizedPaths.length > 0)
  addVerification('recommended', 'pnpm run check-code', '未识别到特定高风险契约；按局部改动执行最小充分验证。')

const requiredEvidence = []
function addEvidence(kind, location, reason) {
  if (!requiredEvidence.some(item => item.location === location)) requiredEvidence.push({ kind, location, reason })
}

for (const file of context) addEvidence('context', file, '任务路由命中的最小上下文入口。')
for (const workspace of directlyChanged) {
  addEvidence('manifest', `${workspace.root}/package.json`, '确认 workspace scripts、exports、依赖和发布边界。')
  if (workspace.scripts.test)
    addEvidence('test', `${workspace.root}/src/**/__tests__`, '优先读取受影响目录的现有测试，而不是凭文档猜行为。')
}
if (hasPackageContractChange) {
  addEvidence('contract', 'package.json exports/files/peerDependencies', '公共 package 的 manifest 是发布契约证据。')
  addEvidence('consumer', 'direct workspace consumers', '确认直接消费者是否需要适配或验证。')
}
if (hasBrowserRuntimeChange)
  addEvidence('runtime', '相关 *.browser.spec.ts + React/Vue demo', 'jsdom/build 不能证明原生浏览器和集成行为。')
if (hasReactRouteSourceChange)
  addEvidence(
    'generator',
    'apps/react-web-ui-demo/vite.config.ts -> src/routeTree.gen.ts',
    '文件路由以 src/pages/** 为 source of truth；路由树必须由 TanStack Router generator 更新。'
  )
if (hasWailsPublicApiChange)
  addEvidence(
    'generator',
    'apps/interweave/frontend/package.json build -> frontend/bindings/**',
    '公开 Go API 的 bindings 必须由 Wails generator 更新，不得手工编辑。'
  )
if (hasExtensionSdkChange && workspaceByName.has('@greypan/interweave'))
  addEvidence(
    'cross-language',
    'apps/interweave/backend/extensions/ + apps/interweave/extensions/*/manifest.json + apps/interweave/frontend/bindings/**',
    '扩展 SDK 与 Go 后端 JSON tag、扩展 manifest.json 及 Wails bindings 共享跨语言契约，字段改名或语义变更须同步核对。'
  )
if (mdToMetaConsumers.length > 0 && (hasGeneratedDocSourceChange || hasPackageContractChange)) {
  for (const { workspace: demo } of mdToMetaConsumers) {
    addEvidence(
      'generator',
      `${demo.root}/src/generated/**`,
      `文档或公开 API 同步更新 docs/*.md / README*.md 后，须经 ${demo.name} 构建重建生成产物（禁止手改）。`
    )
  }
}
if (hasContextChange)
  addEvidence(
    'context-system',
    'packages/monorepo-kit/src/workspace/context-corpus.ts + scripts/policies/context-corpus.mjs + current diff',
    'context 改动必须检查加载路径、链接、索引和重复风险。'
  )

const dependencyEdges = workspaces
  .flatMap(workspace => workspace.dependencyEdges.map(edge => ({ from: workspace.name, ...edge })))
  .filter(edge => directWorkspaces.includes(edge.from) || directWorkspaces.includes(edge.to))
  .sort((left, right) =>
    `${left.from}:${left.to}:${left.type}`.localeCompare(`${right.from}:${right.to}:${right.type}`)
  )

const result = {
  command,
  changedPaths: normalizedPaths,
  directWorkspaces,
  affectedWorkspaces: [...affected].sort(compareText),
  dependencyEdges,
  context: [...context].sort(compareText),
  requiredEvidence,
  focusedTests,
  risk: {
    context: hasContextChange,
    publicPackageContract: hasPackageContractChange,
    buildArtifact: hasBuildArtifactChange,
    browserRuntime: hasBrowserRuntimeChange
  },
  verification
}

if (options.json) {
  console.log(JSON.stringify(result, null, 2))
} else {
  console.log(`${command} report`)
  console.log(`changed: ${result.changedPaths.join(', ') || '(none)'}`)
  console.log(`direct workspaces: ${result.directWorkspaces.join(', ') || '(root only)'}`)
  console.log(`affected workspaces: ${result.affectedWorkspaces.join(', ') || '(none)'}`)
  if (result.dependencyEdges.length > 0) {
    console.log('dependency edges:')
    for (const edge of result.dependencyEdges) console.log(`- [${edge.type}] ${edge.from} -> ${edge.to}`)
  }
  console.log(
    `risk: context=${result.risk.context}, public-package-contract=${result.risk.publicPackageContract}, build-artifact=${result.risk.buildArtifact}, browser-runtime=${result.risk.browserRuntime}`
  )
  console.log(`read first: ${result.context.join(', ') || '(none)'}`)
  console.log('evidence:')
  for (const item of result.requiredEvidence) console.log(`- [${item.kind}] ${item.location} — ${item.reason}`)
  const testHints = Object.entries(result.focusedTests).flatMap(([workspace, directories]) =>
    directories.map(directory => `${workspace}:${directory}`)
  )
  if (testHints.length > 0) console.log(`focused tests: ${testHints.join(', ')}`)
  console.log('verification:')
  for (const item of result.verification) console.log(`- [${item.level}] ${item.command} — ${item.reason}`)
}
