import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { defineToolchainGuards } from './toolchain-guards.mjs'

async function withTempRepo(files, runTest) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'toolchain-guards-'))
  try {
    for (const [rel, content] of Object.entries(files)) {
      const full = path.join(root, rel)
      fs.mkdirSync(path.dirname(full), { recursive: true })
      fs.writeFileSync(full, content, 'utf8')
    }
    return await runTest(root)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
}

// 1. Clean fixture passes: pnpm run indirection, vue-tsc --noEmit, JSONC comments, array extends -> types: []
await withTempRepo(
  {
    'package.json': JSON.stringify({
      name: 'root',
      scripts: { dev: 'turbo run dev --concurrency=20' }
    }),
    'apps/interweave/frontend/package.json': JSON.stringify({
      name: '@greypan/interweave-frontend',
      scripts: {
        build: 'pnpm run build:bundle',
        'build:bundle': 'vue-tsc --build && vp build --mode production'
      }
    }),
    'apps/interweave-demo/package.json': JSON.stringify({
      name: '@greypan/interweave-demo',
      scripts: {
        build: 'node scripts/sync.mjs && vue-tsc --noEmit && vp build --mode build'
      }
    }),
    'vite.config.ts': 'export default {}\n',
    'base-dom.json': JSON.stringify({ compilerOptions: { types: [] } }),
    'base-vue.json': JSON.stringify({ extends: ['./base-dom.json'] }),
    'apps/vue-web-ui-demo/tsconfig.app.json': '{\n  // JSONC comment\n  "extends": ["../../base-vue.json"]\n}\n',
    'apps/vue-web-ui-demo/tsconfig.type-fixtures.json': '{\n  "extends": "./tsconfig.app.json",\n}\n',
    'apps/vue-web-ui-demo/tsconfig.json': JSON.stringify({
      references: [{ path: './tsconfig.type-fixtures.json' }]
    }),
    'apps/vue-web-ui-demo/tsconfig.vitest.json': JSON.stringify({
      exclude: ['src/**/__tests__/type-fixtures/**']
    })
  },
  async root => {
    const policy = defineToolchainGuards({
      vueApps: ['apps/interweave/frontend', 'apps/interweave-demo'],
      typeFixtureApps: ['apps/vue-web-ui-demo'],
      loadViteConfig: async () => ({ lint: { ignorePatterns: ['apps/*/src/generated/**', 'skills/**'] } })
    })
    const result = await policy.make({ root, env: {} }).run()
    assert.deepEqual(result, { ok: true })
  }
)

// 2. Detects turbo watch, echo/late/missing vue-tsc, ignored .vue, non-empty types, missing refs/exclude/files
await withTempRepo(
  {
    'package.json': JSON.stringify({
      name: 'root',
      scripts: { 'dev:bad': 'turbo  watch dev' }
    }),
    'apps/vue-web-ui-demo/package.json': JSON.stringify({
      name: '@greypan/vue-web-ui-demo',
      scripts: { build: 'vp build --mode build && vue-tsc --build' }
    }),
    'apps/dev-kit-demo/package.json': JSON.stringify({
      name: '@greypan/dev-kit-demo',
      scripts: { build: 'echo vue-tsc && vp build' }
    }),
    'vite.config.ts': 'export default {}\n',
    'apps/react-web-ui-demo/tsconfig.type-fixtures.json': JSON.stringify({
      compilerOptions: { types: ['node'] }
    }),
    'apps/react-web-ui-demo/tsconfig.json': JSON.stringify({ references: [] }),
    'apps/react-web-ui-demo/tsconfig.vitest.json': JSON.stringify({ exclude: [] })
  },
  async root => {
    const policy = defineToolchainGuards({
      vueApps: ['apps/vue-web-ui-demo', 'apps/dev-kit-demo', 'apps/missing-vue-app'],
      typeFixtureApps: ['apps/react-web-ui-demo'],
      loadViteConfig: async () => ({ lint: { ignorePatterns: ['**/*.vue'] } })
    })
    const result = await policy.make({ root, env: {} }).run()
    assert.equal(result.ok, false)
    assert.match(result.error, /no-turbo-watch:.*turbo watch/)
    assert.match(result.error, /vue-tsc-before-build:.*vue-web-ui-demo/)
    assert.match(result.error, /vue-tsc-before-build:.*dev-kit-demo/)
    assert.match(result.error, /vue-tsc-before-build:.*missing expected Vue app manifest.*missing-vue-app/)
    assert.match(result.error, /vue-lint-not-ignored:.*\.vue/)
    assert.match(result.error, /type-fixtures:.*must resolve to types: \[\]/)
    assert.match(result.error, /type-fixtures:.*references must include/)
    assert.match(result.error, /type-fixtures:.*must exclude type-fixtures/)
  }
)

// 3. Fails closed when vite.config.ts is missing or lint.ignorePatterns is not an array
await withTempRepo({}, async root => {
  const missingResult = await defineToolchainGuards({ vueApps: [], typeFixtureApps: [] }).make({ root, env: {} }).run()
  assert.equal(missingResult.ok, false)
  assert.match(missingResult.error, /vue-lint-not-ignored:.*missing root vite\.config\.ts/)
})

await withTempRepo({ 'vite.config.ts': 'export default {}\n' }, async root => {
  const invalidResult = await defineToolchainGuards({
    vueApps: [],
    typeFixtureApps: [],
    loadViteConfig: async () => ({ lint: {} })
  })
    .make({ root, env: {} })
    .run()
  assert.equal(invalidResult.ok, false)
  assert.match(invalidResult.error, /vue-lint-not-ignored:.*unable to resolve lint\.ignorePatterns/)
})

console.log('scripts/policies/toolchain-guards.test.mjs: all assertions passed')
