import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const repoRoot = path.resolve(import.meta.dirname, '../..')

const DEMO_APPS = ['apps/react-web-ui-demo', 'apps/vue-web-ui-demo', 'apps/dev-kit-demo']

const REQUIRED_CHECK_GENERATED_INPUTS = [
  'package.json',
  'vite.config.ts',
  'src/generated/**',
  '$TURBO_ROOT$/scripts/checks/check-md-to-meta-artifacts.mjs'
]

/**
 * 从 demo 的 vite.config.ts 提取 `mdToMetaOptions` 中指向 `../../packages/...` 的 markdown 输入路径，
 * 并映射为 turbo.json 中对应的 `$TURBO_ROOT$/packages/...` 输入模式。
 */
function extractExpectedDocInputs(viteConfigText) {
  const blockMatch = viteConfigText.match(/export const mdToMetaOptions\b[\s\S]*?\n\]/)
  assert.ok(blockMatch, 'vite.config.ts must export mdToMetaOptions')
  const rawPaths = [...blockMatch[0].matchAll(/'(\.\.\/\.\.\/packages\/[^']+\.md)'/g)].map(match => match[1])
  assert.ok(rawPaths.length > 0, 'mdToMetaOptions must declare at least one ../../packages/*.md input')

  return [...new Set(rawPaths)].map(raw => {
    const normalized = raw.replace(/^\.\.\/\.\.\//, '$TURBO_ROOT$/')
    // docs/*.md 在 turbo.json 里以 docs/** 覆盖（超集）
    return normalized.replace(/\/docs\/\*\.md$/, '/docs/**')
  })
}

const rootTurbo = JSON.parse(fs.readFileSync(path.join(repoRoot, 'turbo.json'), 'utf8'))
assert.equal(rootTurbo.tasks['check-generated']?.cache, true, 'root turbo.json must enable cache for check-generated')

for (const demoDir of DEMO_APPS) {
  const viteConfigPath = path.join(repoRoot, demoDir, 'vite.config.ts')
  const turboPath = path.join(repoRoot, demoDir, 'turbo.json')
  const viteConfigText = fs.readFileSync(viteConfigPath, 'utf8')
  const turboConfig = JSON.parse(fs.readFileSync(turboPath, 'utf8'))

  const expectedDocs = extractExpectedDocInputs(viteConfigText)
  const checkGeneratedInputs = turboConfig.tasks?.['check-generated']?.inputs
  assert.ok(Array.isArray(checkGeneratedInputs), `${demoDir}/turbo.json must declare tasks.check-generated.inputs`)

  for (const required of REQUIRED_CHECK_GENERATED_INPUTS) {
    assert.ok(
      checkGeneratedInputs.includes(required),
      `${demoDir}/turbo.json check-generated.inputs missing required entry: ${required}`
    )
  }

  for (const taskName of ['check-generated', 'build', 'test']) {
    const inputs = turboConfig.tasks?.[taskName]?.inputs
    assert.ok(Array.isArray(inputs), `${demoDir}/turbo.json must declare tasks.${taskName}.inputs`)
    for (const docInput of expectedDocs) {
      assert.ok(
        inputs.includes(docInput),
        `${demoDir}/turbo.json tasks.${taskName}.inputs missing mdToMeta doc input: ${docInput}`
      )
    }
  }
}

console.log('scripts/checks/check-md-to-meta-artifacts.test.mjs: all assertions passed')
