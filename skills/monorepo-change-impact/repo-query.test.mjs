import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// 被测脚本是 monorepo-change-impact skill 的内置查询脚本（self-contained）；测试与它同住 skill
// 目录，skill 因此连测试一起自包含。执行端是根 `test-scripts` 的全仓 glob（`*.test.mjs`，
// tracked-only）：`.test.mjs` 的契约是「测脚本本身」，与所在目录无关。两条命令都从仓库根跑。
const script = 'skills/monorepo-change-impact/repo-query.mjs'
const run = (...args) => execFileSync(process.execPath, [script, ...args], { encoding: 'utf8' })
const runFailure = (...args) => execFileSync(process.execPath, [script, ...args], { encoding: 'utf8', stdio: 'pipe' })

// --- contract：当前 manifest 契约 ---

const webUiContract = JSON.parse(run('contract', '--json', '@greypan/web-ui'))
assert.equal(webUiContract.package.root, 'packages/web-ui')
assert.match(webUiContract.package.version, /^\d+\.\d+\.\d+/)
assert.equal(webUiContract.package.preMajor, false)
assert.ok(webUiContract.directConsumers.includes('@greypan/react-web-ui-demo'))
assert.ok(webUiContract.directConsumers.includes('@greypan/vue-web-ui-demo'))
assert.ok(Array.isArray(webUiContract.transitiveConsumers))
assert.ok(Object.hasOwn(webUiContract.package.exports, './components/*'))
assert.ok(webUiContract.readFirst.includes('packages/web-ui/README.md'))
assert.ok(webUiContract.verification.includes('pnpm run check-pack'))
const sdkContract = JSON.parse(run('contract', '--json', '@greypan/interweave-extension-sdk'))
assert.equal(sdkContract.package.preMajor, true)
assert.ok(sdkContract.transitiveConsumers.includes('@greypan/interweave'))
const jsKitContract = JSON.parse(run('contract', '--json', '@greypan/js-kit'))
assert.ok(jsKitContract.directConsumers.includes('@greypan/browser-kit'))
assert.ok(jsKitContract.transitiveConsumers.includes('@greypan/official-website'))
assert.throws(() => runFailure('contract', '--json', '@greypan/react-web-ui-demo'))
assert.throws(() => runFailure('contract', '--json', '@greypan/unknown-workspace'))

// --- contract-diff：manifest-level semver 候选 ---

const noContractDiff = JSON.parse(run('contract-diff', '--json', '--base', 'HEAD'))
// contract-diff 只暴露 manifest 级候选；semver 决策记录在 .changeset/。
// 待定契约变更必须携带 changeset 决策（含 breaking 候选时 bump 须为 major/minor，正文须写明理由）；
// 变更提交后 diff 归零，本段自然跳过，因此不做「diff 必为空」的临时断言。
const readChangesetDecisions = () => {
  const decisions = new Map()
  const raws = []
  const bumpRank = { patch: 1, minor: 2, major: 3 }
  const dir = path.join(process.cwd(), '.changeset')
  if (!fs.existsSync(dir)) return { decisions, raws }
  for (const file of fs.readdirSync(dir).filter(name => name.endsWith('.md'))) {
    const raw = fs.readFileSync(path.join(dir, file), 'utf8')
    raws.push(raw)
    const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(raw)
    if (!match) continue
    for (const line of match[1].split('\n')) {
      const entry = /^(['"])([^'"]+)\1:\s*(major|minor|patch)\s*$/.exec(line.trim())
      if (!entry) continue
      const [, , name, bump] = entry
      const documented = match[2].trim().length > 0
      const existing = decisions.get(name)
      // 同一 package 被多个 changeset 声明时按真实发布语义聚合：
      // 发布 bump 取最高档（major > minor > patch），不得依赖 readdirSync
      // 字母序 + Map last-wins 的巧合；documented 要求每个贡献文件都带正文。
      decisions.set(name, {
        bump: existing && bumpRank[existing.bump] >= bumpRank[bump] ? existing.bump : bump,
        documented: existing ? existing.documented && documented : documented,
        sources: existing ? [...existing.sources, file] : [file]
      })
    }
  }
  return { decisions, raws }
}
const { decisions: changesetDecisions, raws: changesetRaws } = readChangesetDecisions()
for (const change of noContractDiff.changes) {
  if (change.removed) {
    // 包整体移除无法用 changeset 命名单元格表达：包离开 workspace 后
    // changesets CLI 解析该单元格会直接崩溃，所以发布记录的替代物是
    // 任一 changeset 正文明确提及该包名。
    const referenced = changesetRaws.some(raw => raw.includes(change.name))
    assert.ok(
      referenced,
      `pending package removal for ${change.name} requires a changeset summary mentioning it (retirement record)`
    )
    continue
  }
  const decision = changesetDecisions.get(change.name)
  assert.ok(decision, `pending contract change for ${change.name} requires a changeset recording its semver decision`)
  if (change.semverReview.deterministicBreaking.length > 0) {
    const expectedBump = change.preMajor ? 'minor' : 'major'
    assert.equal(
      decision.bump,
      expectedBump,
      `${change.name} has deterministic breaking changes (${change.semverReview.deterministicBreaking.join('; ')}); aggregated changeset bump must be ${expectedBump}, got ${decision.bump} (sources: ${decision.sources.join(', ')})`
    )
  }
  assert.ok(
    decision.documented,
    `${change.name} changesets (${decision.sources.join(', ')}) must document the semver rationale (release note)`
  )
}
assert.equal(
  noContractDiff.requiresSemverReview,
  noContractDiff.changes.some(change => change.semverReview.breakingCandidates.length > 0)
)

// 锁定 removedExports 报告：仅删除 export 的包不能被 contract-diff 的变更过滤吞掉。
// 用临时 index 在 HEAD 树上给 js-kit 注入一个后续被删除的 export，write-tree 得到
// 前置 tree；新建的 blob/tree 写进临时 object 目录，真实 .git 不新增悬空对象。
const tempIndex = path.join(os.tmpdir(), `greypan-contract-diff-${process.pid}`)
const objectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'greypan-contract-diff-objects-'))
const repoObjects = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-path', 'objects'], {
  encoding: 'utf8'
}).trim()
const previousObjectDirectory = process.env.GIT_OBJECT_DIRECTORY
const previousAlternateObjects = process.env.GIT_ALTERNATE_OBJECT_DIRECTORIES
process.env.GIT_OBJECT_DIRECTORY = objectsDir
process.env.GIT_ALTERNATE_OBJECT_DIRECTORIES = [repoObjects, previousAlternateObjects].filter(Boolean).join(':')
const gitEnv = { ...process.env, GIT_INDEX_FILE: tempIndex }
try {
  execFileSync('git', ['read-tree', 'HEAD'], { env: gitEnv })
  const manifestPath = 'packages/js-kit/package.json'
  const manifest = JSON.parse(execFileSync('git', ['show', `HEAD:${manifestPath}`], { encoding: 'utf8' }))
  manifest.exports['./removed-lock-fixture'] = { types: './dist/legacy.d.ts', import: './dist/legacy.js' }
  const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], {
    input: JSON.stringify(manifest, null, 2),
    env: gitEnv,
    encoding: 'utf8'
  }).trim()
  execFileSync('git', ['update-index', '--cacheinfo', `100644,${blob},${manifestPath}`], { env: gitEnv })
  const sdkManifestPath = 'packages/interweave-extension-sdk/package.json'
  const sdkManifest = JSON.parse(execFileSync('git', ['show', `HEAD:${sdkManifestPath}`], { encoding: 'utf8' }))
  sdkManifest.exports['./removed-premajor-fixture'] = './dist/removed.js'
  const sdkBlob = execFileSync('git', ['hash-object', '-w', '--stdin'], {
    input: JSON.stringify(sdkManifest, null, 2),
    env: gitEnv,
    encoding: 'utf8'
  }).trim()
  execFileSync('git', ['update-index', '--cacheinfo', `100644,${sdkBlob},${sdkManifestPath}`], { env: gitEnv })
  const previousTree = execFileSync('git', ['write-tree'], { env: gitEnv, encoding: 'utf8' }).trim()

  const removalDiff = JSON.parse(run('contract-diff', '--json', '--base', previousTree))
  const jsKitChange = removalDiff.changes.find(change => change.name === '@greypan/js-kit')
  assert.ok(jsKitChange, 'a package whose only manifest change is export removal must appear in contract-diff changes')
  assert.equal(jsKitChange.preMajor, false)
  assert.ok(
    jsKitChange.removedExports.includes('./removed-lock-fixture'),
    'removed export must be listed in removedExports'
  )
  assert.ok(
    jsKitChange.semverReview.deterministicBreaking.includes('export removed: ./removed-lock-fixture'),
    'removed export must be reported as a deterministic breaking change'
  )
  assert.ok(
    jsKitChange.semverReview.breakingCandidates.includes('export removed: ./removed-lock-fixture'),
    'removed export must remain in breakingCandidates for backward compatibility'
  )
  const sdkChange = removalDiff.changes.find(change => change.name === '@greypan/interweave-extension-sdk')
  assert.ok(sdkChange, '0.x package export removal must appear in contract-diff changes')
  assert.equal(sdkChange.preMajor, true)
  assert.ok(sdkChange.semverReview.deterministicBreaking.includes('export removed: ./removed-premajor-fixture'))
  const removalDiffText = run('contract-diff', '--base', previousTree)
  assert.match(removalDiffText, /@greypan\/interweave-extension-sdk \(0\.\d+\.\d+, 0\.x pre-GA\)/)
  const sdkContractText = run('contract', '@greypan/interweave-extension-sdk')
  assert.match(sdkContractText, /^version: 0\.\d+\.\d+ \(0\.x pre-GA\)$/m)
  assert.match(sdkContractText, /^transitive consumers: .*@greypan\/interweave/m)
  assert.equal(removalDiff.requiresSemverReview, true)
} finally {
  if (previousObjectDirectory === undefined) delete process.env.GIT_OBJECT_DIRECTORY
  else process.env.GIT_OBJECT_DIRECTORY = previousObjectDirectory
  if (previousAlternateObjects === undefined) delete process.env.GIT_ALTERNATE_OBJECT_DIRECTORIES
  else process.env.GIT_ALTERNATE_OBJECT_DIRECTORIES = previousAlternateObjects
  fs.rmSync(tempIndex, { force: true })
  fs.rmSync(objectsDir, { recursive: true, force: true })
}

// 参数校验：未知子命令、缺少 --base、互斥 flag、contract 多余路径与多余 flag。
assert.throws(() => runFailure('impact', '--json', 'packages/web-ui/src/components/select/index.ts'))
assert.throws(() => runFailure('route', '--json', 'packages/web-ui/src/components/select/index.ts'))
assert.throws(() => runFailure('contract-diff', '--json'))
assert.throws(() => runFailure('contract-diff', '--base', 'HEAD', '--staged'))
assert.throws(() => runFailure('contract', '--json', '--base', 'HEAD', '@greypan/web-ui'))
assert.throws(() => runFailure('contract', '@greypan/web-ui', 'extra-path'))
assert.throws(() => runFailure('verify', '--root'))
assert.throws(() => runFailure('verify', '--root', '--json', 'packages/web-ui/src/index.ts'))
assert.throws(() =>
  runFailure('verify', '--root', path.join(os.tmpdir(), `missing-repo-root-${process.pid}`), 'packages/web-ui/src/index.ts')
)

// staged 副本场景：把 repo-query.mjs 复制到仓库外的临时目录执行时，--root <repoRoot>
// 必须与原地执行产出同一份结果（stage-pr-review-inputs 把脚本放到 $RUNNER_TEMP/trusted/ 下运行）。
const stagedRootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'greypan-repo-query-staged-'))
try {
  const copiedScript = path.join(stagedRootDir, 'repo-query.mjs')
  fs.copyFileSync(script, copiedScript)
  assert.throws(
    () => execFileSync(process.execPath, [copiedScript, 'contract', '--json', '@greypan/web-ui'], { stdio: 'pipe' }),
    /cannot load pnpm workspace manifests/
  )
  const stagedContract = JSON.parse(
    execFileSync(process.execPath, [copiedScript, 'contract', '--root', process.cwd(), '--json', '@greypan/web-ui'], {
      cwd: stagedRootDir,
      encoding: 'utf8'
    })
  )
  assert.deepEqual(stagedContract, webUiContract)
} finally {
  fs.rmSync(stagedRootDir, { recursive: true, force: true })
}

// 默认文本报告与 --json 暴露同一份契约：SKILL.md 要求用 contract 报告确认 exports、
// peerDependencies、sideEffects、直接消费者与最小验证，缺字段就等于报告口径不完整。
const webUiContractText = run('contract', '@greypan/web-ui')
const peerDependenciesBlock = webUiContractText.split('peerDependencies:\n')[1]?.split('sideEffects: ')[0]
assert.ok(peerDependenciesBlock, 'text contract report must print peerDependencies')
assert.deepEqual(JSON.parse(peerDependenciesBlock), webUiContract.package.peerDependencies)
const sideEffectsLine = webUiContractText.match(/^sideEffects: (.+)$/m)
assert.ok(sideEffectsLine, 'text contract report must print sideEffects')
assert.deepEqual(JSON.parse(sideEffectsLine[1]), webUiContract.package.sideEffects)

// --- verify：影响面与最小充分验证 ---

const webUiPlan = JSON.parse(run('verify', '--json', 'packages/web-ui/src/components/select/index.ts'))
assert.deepEqual(webUiPlan.directWorkspaces, ['@greypan/web-ui'])
assert.ok(webUiPlan.affectedWorkspaces.includes('@greypan/web-ui'))
assert.ok(webUiPlan.affectedWorkspaces.includes('@greypan/react-web-ui-demo'))
assert.ok(webUiPlan.affectedWorkspaces.includes('@greypan/vue-web-ui-demo'))
assert.equal(webUiPlan.risk.publicPackageContract, true)
assert.equal(webUiPlan.risk.buildArtifact, true)
assert.equal(webUiPlan.risk.browserRuntime, true)
assert.ok(
  webUiPlan.dependencyEdges.some(
    edge => edge.from === '@greypan/react-web-ui-demo' && edge.to === '@greypan/web-ui' && edge.type === 'runtime'
  )
)
assert.ok(
  webUiPlan.dependencyEdges.some(
    edge => edge.from === '@greypan/web-ui' && edge.to === '@greypan/tsconfig' && edge.type === 'development'
  )
)
assert.ok(webUiPlan.context.includes('AGENTS.md'))
assert.ok(webUiPlan.context.includes('packages/web-ui/AGENTS.md'))
assert.ok(webUiPlan.context.includes('.agents/rules/docs-style.md'))
assert.equal(webUiPlan.context.includes('.agents/rules/ui-style.md'), false)
assert.deepEqual(webUiPlan.focusedTests['@greypan/web-ui'], ['src/components/select/__tests__'])
assert.ok(
  webUiPlan.verification.some(
    item => item.command === 'pnpm --filter @greypan/web-ui test src/components/select/__tests__'
  )
)
assert.ok(webUiPlan.verification.some(item => item.command === 'pnpm run check-pack'))
assert.ok(webUiPlan.verification.some(item => item.command === 'agent-browser 真实浏览器验证'))
assert.match(run('verify', 'packages/web-ui/src/components/select/index.ts'), /evidence:/)

const contextPlan = JSON.parse(run('verify', '--json', 'docs/agents/workflow.md'))
assert.equal(contextPlan.risk.context, true)
assert.ok(contextPlan.context.includes('docs/adr/0012-agent-context-architecture.md'))
assert.ok(contextPlan.context.includes('.agents/rules/docs-style.md'))
assert.equal(contextPlan.context.includes('.agents/rules/ui-style.md'), false)
assert.ok(contextPlan.verification.some(item => item.command === 'pnpm run check-context'))

const typePlan = JSON.parse(run('verify', '--json', 'packages/web-ui/src/types/react.ts'))
assert.equal(typePlan.command, 'verify')
assert.ok(typePlan.requiredEvidence.some(item => item.kind === 'consumer'))
assert.equal(
  typePlan.requiredEvidence.some(item => item.kind === 'runtime'),
  false
)

const toolPlan = JSON.parse(run('verify', '--json', script))
assert.equal(toolPlan.context.includes('.agents/rules/ui-style.md'), false)
assert.ok(toolPlan.verification.some(item => item.command === 'pnpm run test-scripts'))

const sparsePlan = JSON.parse(run('verify', '--json', 'skills/apps-sparse-checkout/sparse-checkout.mjs'))
assert.ok(sparsePlan.context.includes('docs/adr/0012-agent-context-architecture.md'))
assert.ok(sparsePlan.verification.some(item => item.command === 'pnpm run test-scripts'))

// 仓自撰 skill 的 context 风险判定必须覆盖全部 skill 目录；test-authoring 曾因漏登记而只得到
// check-code 建议，context 与配套工具测试都不跑。
const testAuthoringPlan = JSON.parse(run('verify', '--json', 'skills/test-authoring/SKILL.md'))
assert.equal(testAuthoringPlan.risk.context, true)
assert.ok(testAuthoringPlan.context.includes('docs/adr/0012-agent-context-architecture.md'))
assert.ok(testAuthoringPlan.verification.some(item => item.command === 'pnpm run check-context'))
assert.ok(testAuthoringPlan.verification.some(item => item.command === 'pnpm run test-scripts'))

// TS/Vitest 测试与 __tests__ 目录变更须命中 .agents/rules/testing.md；脚本 *.test.mjs 与 Go *_test.go 刻意排除。
const specPlan = JSON.parse(run('verify', '--json', 'packages/web-ui/src/components/button/button.spec.ts'))
assert.ok(specPlan.context.includes('.agents/rules/testing.md'))
const fixturePlan = JSON.parse(run('verify', '--json', 'apps/vue-web-ui-demo/src/__tests__/type-fixtures/event-typing.vue'))
assert.ok(fixturePlan.context.includes('.agents/rules/testing.md'))
const scriptTestPlan = JSON.parse(run('verify', '--json', 'skills/monorepo-change-impact/repo-query.test.mjs'))
assert.equal(scriptTestPlan.context.includes('.agents/rules/testing.md'), false)
const goTestPlan = JSON.parse(run('verify', '--json', 'apps/interweave/backend/library/service/library_test.go'))
assert.equal(goTestPlan.context.includes('.agents/rules/testing.md'), false)

// 修改测试运行器本身必须触发 test-scripts；否则改坏「哪些测试会被跑」不会有任何自检。
for (const runnerPath of ['scripts/checks/test-scripts.mjs', 'packages/monorepo-kit/src/exec/script-tests.ts']) {
  const runnerPlan = JSON.parse(run('verify', '--json', runnerPath))
  assert.ok(
    runnerPlan.verification.some(item => item.command === 'pnpm run test-scripts'),
    `${runnerPath} must require pnpm run test-scripts`
  )
}

const workspaceConfigPlan = JSON.parse(run('verify', '--json', 'pnpm-workspace.yaml'))
assert.ok(workspaceConfigPlan.verification.some(item => item.command === 'pnpm run test-scripts'))

const workspaceManifestToolPlan = JSON.parse(
  run('verify', '--json', 'packages/monorepo-kit/src/workspace/workspace.ts')
)
assert.ok(workspaceManifestToolPlan.verification.some(item => item.command === 'pnpm run test-scripts'))

const tsconfigPlan = JSON.parse(run('verify', '--json', 'packages/tsconfig/base.json'))
assert.equal(tsconfigPlan.directWorkspaces[0], '@greypan/tsconfig')
assert.equal(
  tsconfigPlan.verification.some(item => item.command === 'pnpm --filter @greypan/tsconfig test'),
  false
)

const reactDemoPlan = JSON.parse(run('verify', '--json', 'apps/react-web-ui-demo/src/main.tsx'))
assert.ok(reactDemoPlan.context.includes('apps/react-web-ui-demo/AGENTS.md'))
assert.ok(reactDemoPlan.verification.some(item => item.command === 'pnpm --filter @greypan/react-web-ui-demo build'))
assert.ok(reactDemoPlan.verification.some(item => item.command === 'pnpm run test'))
assert.ok(reactDemoPlan.verification.some(item => item.command === 'agent-browser 真实浏览器验证'))

const reactRoutePlan = JSON.parse(run('verify', '--json', 'apps/react-web-ui-demo/src/pages/about/index.tsx'))
assert.ok(reactRoutePlan.context.includes('docs/agents/build.md'))
assert.ok(
  reactRoutePlan.requiredEvidence.some(item => item.kind === 'generator' && item.location.includes('routeTree.gen.ts'))
)
assert.ok(
  reactRoutePlan.verification.some(
    item =>
      item.level === 'required' &&
      item.command === 'pnpm --filter @greypan/react-web-ui-demo build' &&
      item.reason.includes('禁止手动编辑')
  )
)

const interweaveApiPlan = JSON.parse(run('verify', '--json', 'apps/interweave/main.go'))
assert.ok(interweaveApiPlan.context.includes('docs/agents/build.md'))
assert.ok(
  interweaveApiPlan.requiredEvidence.some(
    item => item.kind === 'generator' && item.location.includes('frontend/bindings')
  )
)
assert.ok(
  interweaveApiPlan.verification.some(
    item => item.level === 'required' && item.command === 'pnpm exec turbo build --filter=@greypan/interweave-frontend'
  )
)

const interweaveServicePlan = JSON.parse(
  run('verify', '--json', 'apps/interweave/backend/library/service/resource_service.go')
)
assert.ok(
  interweaveServicePlan.verification.some(
    item => item.level === 'required' && item.command === 'pnpm exec turbo build --filter=@greypan/interweave-frontend'
  )
)

const interweaveTestPlan = JSON.parse(
  run('verify', '--json', 'apps/interweave/backend/library/service/services_test.go')
)
assert.equal(
  interweaveTestPlan.requiredEvidence.some(item => item.kind === 'generator'),
  false,
  'Go test files do not change the public API surface'
)

// --- verify：删除与重命名的旧路径必须进入影响面 ---
const verifyTempIndex = path.join(os.tmpdir(), `greypan-verify-diff-${process.pid}`)
const previousGitIndex = process.env.GIT_INDEX_FILE
try {
  execFileSync('git', ['read-tree', 'HEAD'], {
    env: { ...process.env, GIT_INDEX_FILE: verifyTempIndex }
  })
  execFileSync('git', ['update-index', '--force-remove', 'docs/agents/verification.md'], {
    env: { ...process.env, GIT_INDEX_FILE: verifyTempIndex }
  })
  process.env.GIT_INDEX_FILE = verifyTempIndex
  const deletionPlan = JSON.parse(run('verify', '--json', '--staged'))
  assert.ok(
    deletionPlan.changedPaths.includes('docs/agents/verification.md'),
    'deleted paths must be part of the changed set'
  )
  assert.equal(deletionPlan.risk.context, true)

  // 重命名以 D + A 两条路径呈现，旧 import/export 路径也要进入影响面。
  execFileSync('git', ['read-tree', 'HEAD'], {
    env: { ...process.env, GIT_INDEX_FILE: verifyTempIndex }
  })
  // 直接复用 HEAD 中已有的 blob，避免测试向真实仓库写入悬空对象。
  const blobHash = execFileSync('git', ['rev-parse', 'HEAD:packages/js-kit/src/index.ts'], {
    encoding: 'utf8'
  }).trim()
  execFileSync('git', ['update-index', '--force-remove', 'packages/js-kit/src/index.ts'], {
    env: { ...process.env, GIT_INDEX_FILE: verifyTempIndex }
  })
  execFileSync(
    'git',
    ['update-index', '--add', '--cacheinfo', `100644,${blobHash},packages/js-kit/src/renamed.ts`],
    { env: { ...process.env, GIT_INDEX_FILE: verifyTempIndex } }
  )
  const renamePlan = JSON.parse(run('verify', '--json', '--staged'))
  assert.ok(renamePlan.changedPaths.includes('packages/js-kit/src/index.ts'))
  assert.ok(renamePlan.changedPaths.includes('packages/js-kit/src/renamed.ts'))
} finally {
  if (previousGitIndex === undefined) delete process.env.GIT_INDEX_FILE
  else process.env.GIT_INDEX_FILE = previousGitIndex
  fs.rmSync(verifyTempIndex, { force: true })
}

function findNestedManifest(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === 'node_modules') continue
    const child = path.join(directory, entry.name)
    const manifest = path.join(child, 'package.json')
    if (fs.existsSync(manifest) && child.split(path.sep).length > 2) return manifest
    const nested = findNestedManifest(child)
    if (nested) return nested
  }
}

const nestedAppManifest = findNestedManifest('apps')
assert.ok(nestedAppManifest)
const nestedApp = JSON.parse(fs.readFileSync(nestedAppManifest, 'utf8'))
const nestedAppPlan = JSON.parse(run('verify', '--json', nestedAppManifest))
assert.deepEqual(nestedAppPlan.directWorkspaces, [nestedApp.name])
assert.ok(nestedAppPlan.affectedWorkspaces.includes(nestedApp.name))

const gitPlan = JSON.parse(run('verify', '--json', '--base', 'HEAD'))
assert.deepEqual(gitPlan.changedPaths, [])

const worktreePlan = JSON.parse(run('verify', '--json', '--worktree'))
assert.ok(Array.isArray(worktreePlan.changedPaths))
assert.ok(Array.isArray(worktreePlan.verification))

// --- 稀疏 worktree：被 skip-worktree 隐藏的 manifest 仍要进入 workspace 图 ---
// 独立临时仓库里复制被测脚本，避免依赖真实仓库的包布局；隐藏一个依赖者后，
// 消费者图与影响面都不能因为它从磁盘消失而漏报。
const sparseFixture = fs.mkdtempSync(path.join(os.tmpdir(), 'greypan-repo-query-sparse-'))
try {
  // 隔离外部 Git 配置与 index/worktree 重定向变量，避免本机配置改变 fixture 行为。
  const fixtureEnv = {
    ...process.env,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_SYSTEM: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'repo-query fixture',
    GIT_AUTHOR_EMAIL: 'repo-query@example.com',
    GIT_COMMITTER_NAME: 'repo-query fixture',
    GIT_COMMITTER_EMAIL: 'repo-query@example.com'
  }
  for (const key of [
    'GIT_DIR',
    'GIT_WORK_TREE',
    'GIT_INDEX_FILE',
    'GIT_COMMON_DIR',
    'GIT_OBJECT_DIRECTORY',
    'GIT_ALTERNATE_OBJECT_DIRECTORIES'
  ])
    delete fixtureEnv[key]
  const fixtureGit = (...args) =>
    execFileSync('git', args, { cwd: sparseFixture, encoding: 'utf8', env: fixtureEnv })
  const writeJson = (relativePath, value) => {
    const file = path.join(sparseFixture, relativePath)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
  }
  const writeText = (relativePath, content) => {
    const file = path.join(sparseFixture, relativePath)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content)
  }

  writeText('pnpm-workspace.yaml', "packages:\n  - 'apps/*'\n  - 'packages/*'\n")
  writeJson('package.json', { name: 'fixture-root', private: true })
  writeJson('apps/visible/package.json', {
    name: '@fixture/visible',
    dependencies: { '@fixture/lib': 'workspace:*' }
  })
  writeJson('apps/hidden/package.json', {
    name: '@fixture/hidden',
    exports: { '.': './dist/index.js' },
    dependencies: { '@fixture/lib': 'workspace:*' }
  })
  writeJson('apps/hidden space/package.json', {
    name: '@fixture/hidden-space',
    dependencies: { '@fixture/lib': 'workspace:*' }
  })
  writeJson('apps/deleted/package.json', { name: '@fixture/deleted' })
  writeJson('packages/lib/package.json', {
    name: '@fixture/lib',
    exports: { '.': './dist/index.js' },
    sideEffects: false
  })
  writeText('apps/visible/src/index.ts', 'export const visible = true\n')
  writeText('apps/hidden/src/index.ts', 'export const hidden = true\n')
  writeText('packages/lib/src/index.ts', 'export const lib = true\n')

  fs.mkdirSync(path.join(sparseFixture, 'skills/monorepo-change-impact'), { recursive: true })
  fs.copyFileSync(script, path.join(sparseFixture, script))

  fixtureGit('init', '-b', 'main')
  fixtureGit('add', '.')
  fixtureGit('commit', '-m', 'fixture')
  fixtureGit('sparse-checkout', 'init', '--cone')
  // skills/ 放脚本副本，必须留在 cone 内；apps/hidden 被隐藏才是被测场景。
  fixtureGit('sparse-checkout', 'set', '--cone', 'apps/visible', 'apps/deleted', 'packages/lib', 'skills')

  assert.equal(
    fs.existsSync(path.join(sparseFixture, 'apps/hidden/package.json')),
    false,
    'fixture setup must hide apps/hidden from the working tree'
  )
  assert.match(
    fixtureGit('ls-files', '-t', '--', 'apps/hidden/package.json'),
    /^S /,
    'fixture setup must mark the hidden manifest as skip-worktree'
  )
  assert.match(
    fixtureGit('ls-files', '-t', '--', 'apps/hidden space/package.json'),
    /^S /,
    'fixture setup must hide a workspace whose path contains a space'
  )

  const runFixture = (...args) =>
    execFileSync(process.execPath, [path.join(sparseFixture, script), ...args], {
      cwd: sparseFixture,
      encoding: 'utf8',
      env: fixtureEnv
    })

  const sparseContract = JSON.parse(runFixture('contract', '--json', '@fixture/lib'))
  assert.ok(
    sparseContract.directConsumers.includes('@fixture/hidden'),
    'a skip-worktree hidden manifest must still contribute its dependency edges'
  )
  assert.ok(
    sparseContract.directConsumers.includes('@fixture/hidden-space'),
    'hidden manifest paths containing spaces must still be parsed'
  )
  assert.ok(sparseContract.directConsumers.includes('@fixture/visible'))

  const sparsePlan = JSON.parse(runFixture('verify', '--json', 'packages/lib/src/index.ts'))
  assert.ok(sparsePlan.affectedWorkspaces.includes('@fixture/hidden'))
  assert.ok(sparsePlan.affectedWorkspaces.includes('@fixture/visible'))

  // 隐藏 manifest 的暂存修改同样进入 contract-diff 的当前契约（从索引读取）。
  const stagedHidden = JSON.parse(fixtureGit('show', ':apps/hidden/package.json'))
  stagedHidden.exports = { '.': './dist/index.js', './extra': './dist/extra.js' }
  const stagedBlob = execFileSync('git', ['hash-object', '-w', '--stdin'], {
    cwd: sparseFixture,
    input: `${JSON.stringify(stagedHidden, null, 2)}\n`,
    encoding: 'utf8',
    env: fixtureEnv
  }).trim()
  fixtureGit('update-index', '--add', '--cacheinfo', `100644,${stagedBlob},apps/hidden/package.json`)
  fixtureGit('update-index', '--skip-worktree', 'apps/hidden/package.json')
  const sparseDiff = JSON.parse(runFixture('contract-diff', '--json', '--base', 'HEAD'))
  assert.deepEqual(
    sparseDiff.changes.find(change => change.name === '@fixture/hidden')?.addedExports,
    ['./extra']
  )

  // 可见 manifest 的未提交修改优先于索引；未跟踪的新 manifest 仍由磁盘枚举发现。
  writeJson('apps/visible/package.json', { name: '@fixture/visible', dependencies: {} })
  writeJson('packages/new/package.json', {
    name: '@fixture/new',
    dependencies: { '@fixture/lib': 'workspace:*' }
  })
  const overlayContract = JSON.parse(runFixture('contract', '--json', '@fixture/lib'))
  assert.deepEqual(overlayContract.directConsumers, [
    '@fixture/hidden',
    '@fixture/hidden-space',
    '@fixture/new'
  ])

  // 工作区里未暂存删除的已跟踪 manifest 不能被索引补读复活。
  fs.rmSync(path.join(sparseFixture, 'apps/deleted/package.json'))
  assert.throws(
    () =>
      execFileSync(
        process.execPath,
        [path.join(sparseFixture, script), 'contract', '--json', '@fixture/deleted'],
        { cwd: sparseFixture, encoding: 'utf8', stdio: 'pipe', env: fixtureEnv }
      ),
    error => /unknown workspace @fixture\/deleted/.test(String(error.stderr))
  )

  // Git 读取失败必须显式失败；不能当作「没有隐藏条目」返回漏报的图。
  const brokenIndex = path.join(sparseFixture, 'broken-index')
  fs.writeFileSync(brokenIndex, 'broken')
  assert.throws(
    () =>
      execFileSync(
        process.execPath,
        [path.join(sparseFixture, script), 'contract', '--json', '@fixture/lib'],
        {
          cwd: sparseFixture,
          encoding: 'utf8',
          stdio: 'pipe',
          env: { ...fixtureEnv, GIT_INDEX_FILE: brokenIndex }
        }
      ),
    error => /cannot load pnpm workspace manifests/.test(String(error.stderr))
  )
} finally {
  fs.rmSync(sparseFixture, { recursive: true, force: true })
}

// contract 输出确定性 semverPolicy（0.x vs >=1.0.0）与 publishedConsumers。
const sdkSemverContract = JSON.parse(run('contract', '--json', '@greypan/interweave-extension-sdk'))
assert.equal(sdkSemverContract.package.preMajor, true)
assert.equal(sdkSemverContract.semverPolicy.breakingBump, 'minor')
assert.equal(sdkSemverContract.semverPolicy.changesetPrefix, 'BREAKING:')

const webUiSemverContract = JSON.parse(run('contract', '--json', '@greypan/web-ui'))
assert.equal(webUiSemverContract.package.preMajor, false)
assert.equal(webUiSemverContract.semverPolicy.breakingBump, 'major')
assert.ok(webUiSemverContract.publishedConsumers.includes('@greypan/codeblock-sandbox'))

// md-to-meta 生成物联动：改包 docs/*.md 触发 required，改包源码触发 recommended，且不误报无关 demo。
const webUiDocPlan = JSON.parse(run('verify', '--json', 'packages/web-ui/docs/dialog.md'))
assert.ok(
  webUiDocPlan.verification.some(
    item => item.level === 'required' && item.command === 'pnpm --filter @greypan/react-web-ui-demo run check-generated'
  )
)
assert.ok(
  webUiDocPlan.verification.some(
    item => item.level === 'required' && item.command === 'pnpm --filter @greypan/vue-web-ui-demo run check-generated'
  )
)
assert.ok(
  !webUiDocPlan.verification.some(item => item.command === 'pnpm --filter @greypan/dev-kit-demo run check-generated'),
  'web-ui docs must not falsely trigger dev-kit-demo check-generated'
)
assert.ok(webUiDocPlan.verification.some(item => item.level === 'required' && item.command === 'pnpm run check-codeblocks'))
assert.ok(
  webUiDocPlan.verification.some(item => item.level === 'required' && item.command === 'pnpm run check-generated-parity')
)

const browserKitCopyPlan = JSON.parse(run('verify', '--json', 'packages/browser-kit/src/copy/index.ts'))
assert.ok(
  browserKitCopyPlan.verification.some(
    item => item.level === 'recommended' && item.command === 'pnpm --filter @greypan/dev-kit-demo run check-generated'
  )
)
assert.ok(
  browserKitCopyPlan.requiredEvidence.some(
    item => item.kind === 'generator' && item.location === 'apps/dev-kit-demo/src/generated/**'
  )
)

// Go 扩展后端与扩展 SDK 跨语言契约覆盖。
const goExtPlan = JSON.parse(run('verify', '--json', 'apps/interweave/backend/extensions/types.go'))
assert.ok(
  goExtPlan.verification.some(
    item => item.level === 'required' && item.command === 'pnpm exec turbo build --filter=@greypan/interweave-frontend'
  )
)
assert.ok(
  goExtPlan.verification.some(
    item => item.level === 'required' && item.command === 'pnpm --filter @greypan/interweave test'
  )
)

const sdkVerifyPlan = JSON.parse(run('verify', '--json', 'packages/interweave-extension-sdk/src/index.ts'))
assert.ok(
  sdkVerifyPlan.requiredEvidence.some(
    item => item.kind === 'cross-language' && item.location.includes('apps/interweave/backend/extensions/')
  )
)
assert.ok(
  sdkVerifyPlan.verification.some(
    item => item.level === 'recommended' && item.command === 'pnpm --filter @greypan/interweave test'
  )
)


// publishedConsumers 负向隔离：私有 demo 不得出现在 publishedConsumers 中。
assert.ok(
  !webUiSemverContract.publishedConsumers.includes('@greypan/react-web-ui-demo'),
  'private consumer must not appear in publishedConsumers'
)

// README.CN.md 与 CHANGELOG.md 同样触发 required check-generated；无 md-to-meta 消费者的包不误触发。
for (const docFile of ['packages/web-ui/README.CN.md', 'packages/web-ui/README.en.md', 'packages/web-ui/CHANGELOG.md']) {
  const plan = JSON.parse(run('verify', '--json', docFile))
  assert.ok(
    plan.verification.some(
      item => item.level === 'required' && item.command === 'pnpm --filter @greypan/react-web-ui-demo run check-generated'
    ),
    `${docFile} must trigger required react-web-ui-demo check-generated`
  )
}
assert.ok(
  !sdkVerifyPlan.verification.some(item => item.command.includes('check-generated')),
  'package without md-to-meta consumer must not trigger check-generated'
)

// Go extensions_bridge.go 触发 Wails 构建与 Go 测试；_test.go 负向不触发。
const goBridgePlan = JSON.parse(run('verify', '--json', 'apps/interweave/extensions_bridge.go'))
assert.ok(
  goBridgePlan.verification.some(
    item => item.level === 'required' && item.command === 'pnpm exec turbo build --filter=@greypan/interweave-frontend'
  )
)
assert.ok(
  goBridgePlan.verification.some(
    item => item.level === 'required' && item.command === 'pnpm --filter @greypan/interweave test'
  )
)

const goExtTestPlan = JSON.parse(run('verify', '--json', 'apps/interweave/backend/extensions/extensions_test.go'))
assert.ok(
  !goExtTestPlan.verification.some(item => item.command === 'pnpm exec turbo build --filter=@greypan/interweave-frontend'),
  '_test.go must not trigger Wails frontend bindings build'
)
assert.ok(
  !goExtTestPlan.verification.some(
    item => item.level === 'required' && item.command === 'pnpm --filter @greypan/interweave test'
  ),
  '_test.go must not trigger required Wails public API Go test gate'
)

// 隔离 fixture 验证：README*.md 通配写法命中、注释内路径不误报、以及稀疏检出下从 Git index/HEAD 读取 vite.config.ts。
const mdMetaFixture = fs.mkdtempSync(path.join(os.tmpdir(), 'repo-query-md-meta-'))
try {
  const mdEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: 'test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'test',
    GIT_COMMITTER_EMAIL: 'test@example.com'
  }
  const writeFixture = (rel, content) => {
    const abs = path.join(mdMetaFixture, rel)
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    fs.writeFileSync(abs, content)
  }
  writeFixture('package.json', JSON.stringify({ name: 'fixture-root', private: true, scripts: { 'check-codeblocks': 'echo ok' } }))
  writeFixture('pnpm-workspace.yaml', 'packages:\n  - packages/*\n  - apps/*\n')
  writeFixture('packages/alpha/package.json', JSON.stringify({ name: '@fixture/alpha', version: '1.0.0' }))
  writeFixture('packages/alpha/README.md', '# Alpha\n')
  writeFixture('packages/ignored/package.json', JSON.stringify({ name: '@fixture/ignored', version: '1.0.0' }))
  writeFixture('packages/ignored/docs/guide.md', '# Ignored\n')
  writeFixture(
    'apps/demo/package.json',
    JSON.stringify({
      name: '@fixture/demo',
      private: true,
      scripts: { 'check-generated': 'echo ok' },
      dependencies: { '@fixture/alpha': 'workspace:*', '@fixture/ignored': 'workspace:*' }
    })
  )
  writeFixture(
    'apps/demo/vite.config.ts',
    [
      '// comment referencing ../../packages/ignored/docs/*.md should not match',
      '/* block comment ../../packages/ignored/docs/*.md */',
      "export default { input: '../../packages/alpha/README*.md' }"
    ].join('\n')
  )
  execFileSync('git', ['init'], { cwd: mdMetaFixture, env: mdEnv, stdio: 'ignore' })
  execFileSync('git', ['add', '.'], { cwd: mdMetaFixture, env: mdEnv, stdio: 'ignore' })
  execFileSync('git', ['commit', '-m', 'init'], { cwd: mdMetaFixture, env: mdEnv, stdio: 'ignore' })

  // 删除磁盘上的 apps/demo/vite.config.ts 模拟稀疏检出
  fs.rmSync(path.join(mdMetaFixture, 'apps/demo/vite.config.ts'))

  const alphaPlan = JSON.parse(run('verify', '--root', mdMetaFixture, '--json', 'packages/alpha/README.md'))
  assert.ok(
    alphaPlan.verification.some(
      item => item.level === 'required' && item.command === 'pnpm --filter @fixture/demo run check-generated'
    ),
    'README*.md glob in sparse vite.config.ts must trigger required check-generated'
  )
  const ignoredPlan = JSON.parse(run('verify', '--root', mdMetaFixture, '--json', 'packages/ignored/docs/guide.md'))
  assert.ok(
    !ignoredPlan.verification.some(item => item.command === 'pnpm --filter @fixture/demo run check-generated'),
    'commented-out package path in vite.config.ts must not trigger check-generated'
  )
} finally {
  fs.rmSync(mdMetaFixture, { recursive: true, force: true })
}

// 同时改动 Go 扩展后端与扩展 SDK 时，interweave test 去重且保持最高级别 required。
const combinedGoSdkPlan = JSON.parse(
  run('verify', '--json', 'apps/interweave/backend/extensions/types.go', 'packages/interweave-extension-sdk/src/index.ts')
)
const interweaveTestEntries = combinedGoSdkPlan.verification.filter(
  item => item.command === 'pnpm --filter @greypan/interweave test'
)
assert.equal(interweaveTestEntries.length, 1)
assert.equal(interweaveTestEntries[0].level, 'required')

console.log('skills/monorepo-change-impact/repo-query.test.mjs: all assertions passed')
