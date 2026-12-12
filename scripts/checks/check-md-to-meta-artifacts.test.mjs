import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const repoRoot = path.resolve(import.meta.dirname, '../..')

const REQUIRED_CHECK_GENERATED_INPUTS = [
  'package.json',
  'vite.config.ts',
  'src/generated/**',
  '$TURBO_ROOT$/scripts/checks/check-md-to-meta-artifacts.mjs'
]

function toPosix(filePath) {
  return filePath.split(path.sep).join('/')
}

/**
 * 将相对 appRoot 的输入或输出路径归一为 turbo.json 的输入口径：
 * - 指向应用目录外部时转为 `$TURBO_ROOT$/<repo-relative>`；
 * - 位于应用目录内部时转为 `<app-relative>`。
 */
function toTurboInputPattern(appRoot, rawPattern) {
  const resolved = path.resolve(appRoot, rawPattern)
  const appRelative = toPosix(path.relative(appRoot, resolved))
  if (appRelative.startsWith('../') || appRelative === '..') {
    const repoRelative = toPosix(path.relative(repoRoot, resolved))
    assert.ok(
      !repoRelative.startsWith('../') && repoRelative !== '..',
      `mdToMeta path escapes repo root: ${rawPattern} -> ${repoRelative}`
    )
    return `$TURBO_ROOT$/${repoRelative}`
  }
  return appRelative
}

/**
 * 判断 turbo.json 的 `inputs` 是否覆盖了目标输入路径：
 * 支持精确匹配或 `<dir>/**` 超集覆盖（忽略 `!` 排除项）。
 */
function isCoveredByTurboInputs(turboInputs, expectedPattern) {
  for (const raw of turboInputs) {
    if (typeof raw !== 'string' || raw.startsWith('!')) continue
    if (raw === expectedPattern) return true
    if (raw.endsWith('/**')) {
      const prefix = raw.slice(0, -3)
      if (expectedPattern === prefix || expectedPattern.startsWith(`${prefix}/`)) return true
    }
  }
  return false
}

/**
 * 动态扫描 `apps/*`，发现所有声明 `check-generated` 脚本或导出 `mdToMetaOptions` 的应用。
 */
async function discoverMdToMetaApps() {
  const appsDir = path.join(repoRoot, 'apps')
  const entries = fs
    .readdirSync(appsDir, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .sort((a, b) => a.name.localeCompare(b.name))

  const discovered = []
  for (const entry of entries) {
    const appDir = `apps/${entry.name}`
    const appRoot = path.join(repoRoot, appDir)
    const pkgPath = path.join(appRoot, 'package.json')
    const viteConfigPath = path.join(appRoot, 'vite.config.ts')
    if (!fs.existsSync(pkgPath)) continue

    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
    const hasCheckGenerated = Boolean(pkg.scripts?.['check-generated'])
    const hasViteConfig = fs.existsSync(viteConfigPath)
    const viteMentionsMdToMeta = hasViteConfig && /\bmdToMetaOptions\b/.test(fs.readFileSync(viteConfigPath, 'utf8'))

    if (!hasCheckGenerated && !viteMentionsMdToMeta) continue

    assert.ok(hasCheckGenerated, `${appDir} exports mdToMetaOptions in vite.config.ts but lacks check-generated script`)
    assert.ok(hasViteConfig, `${appDir} defines check-generated script but lacks vite.config.ts`)

    const mod = await import(pathToFileURL(viteConfigPath).href)
    assert.ok(mod.mdToMetaOptions, `${appDir}/vite.config.ts must export mdToMetaOptions`)

    const optionsList = Array.isArray(mod.mdToMetaOptions) ? mod.mdToMetaOptions : [mod.mdToMetaOptions]
    assert.ok(optionsList.length > 0, `${appDir}/vite.config.ts mdToMetaOptions must be non-empty`)
    discovered.push({ appDir, appRoot, optionsList })
  }
  return discovered
}

const rootTurbo = JSON.parse(fs.readFileSync(path.join(repoRoot, 'turbo.json'), 'utf8'))
assert.equal(rootTurbo.tasks['check-generated']?.cache, true, 'root turbo.json must enable cache for check-generated')

const discoveredApps = await discoverMdToMetaApps()
assert.ok(discoveredApps.length > 0, 'expected at least one app using mdToMetaOptions / check-generated')

for (const { appDir, appRoot, optionsList } of discoveredApps) {
  const turboPath = path.join(appRoot, 'turbo.json')
  assert.ok(fs.existsSync(turboPath), `${appDir}/turbo.json must exist to declare check-generated cache inputs`)
  const turboConfig = JSON.parse(fs.readFileSync(turboPath, 'utf8'))

  const expectedDocInputs = []
  const expectedOutputs = []
  for (const opt of optionsList) {
    const rawInputs = typeof opt.input === 'string' ? [opt.input] : opt.input
    assert.ok(Array.isArray(rawInputs) && rawInputs.length > 0, `${appDir} mdToMetaOptions entry missing input`)
    for (const rawInput of rawInputs) {
      expectedDocInputs.push(toTurboInputPattern(appRoot, rawInput))
    }
    assert.ok(typeof opt.output === 'string' && opt.output.length > 0, `${appDir} mdToMetaOptions entry missing output`)
    expectedOutputs.push(toTurboInputPattern(appRoot, opt.output))
  }

  const uniqueDocInputs = [...new Set(expectedDocInputs)]
  const uniqueOutputs = [...new Set(expectedOutputs)]

  const checkGeneratedInputs = turboConfig.tasks?.['check-generated']?.inputs
  assert.ok(Array.isArray(checkGeneratedInputs), `${appDir}/turbo.json must declare tasks.check-generated.inputs`)

  for (const required of REQUIRED_CHECK_GENERATED_INPUTS) {
    assert.ok(
      checkGeneratedInputs.includes(required),
      `${appDir}/turbo.json check-generated.inputs missing required entry: ${required}`
    )
  }

  for (const outputPattern of uniqueOutputs) {
    assert.ok(
      isCoveredByTurboInputs(checkGeneratedInputs, outputPattern),
      `${appDir}/turbo.json check-generated.inputs does not cover mdToMeta output: ${outputPattern}`
    )
  }

  for (const taskName of ['check-generated', 'build', 'test']) {
    const inputs = turboConfig.tasks?.[taskName]?.inputs
    assert.ok(Array.isArray(inputs), `${appDir}/turbo.json must declare tasks.${taskName}.inputs`)
    for (const docInput of uniqueDocInputs) {
      assert.ok(
        isCoveredByTurboInputs(inputs, docInput),
        `${appDir}/turbo.json tasks.${taskName}.inputs missing mdToMeta doc input: ${docInput}`
      )
    }
  }
}

console.log('scripts/checks/check-md-to-meta-artifacts.test.mjs: all assertions passed')
