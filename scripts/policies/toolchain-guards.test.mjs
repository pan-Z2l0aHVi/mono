import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { BROWSER_LIST, BROWSER_TARGET } from '@greypan/monorepo-kit/vite'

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

// 1. Clean fixture passes: pnpm run indirection, vue-tsc --noEmit, JSONC comments, array extends -> types: [],
//    browserslist/pack.target parity, and valid browser Vitest config (both baseTestConfig spread and explicit props).
await withTempRepo(
  {
    'package.json': JSON.stringify({
      name: 'root',
      scripts: { dev: 'turbo run dev --concurrency=20' }
    }),
    'apps/interweave/frontend/package.json': JSON.stringify({
      name: '@greypan/interweave-frontend',
      private: true,
      browserslist: [...BROWSER_LIST],
      scripts: {
        build: 'pnpm run build:bundle',
        'build:bundle': 'vue-tsc --build && vp build --mode production'
      }
    }),
    'apps/interweave/frontend/vite.config.ts': `
      import { baseTestConfig, testPorts } from '@greypan/monorepo-kit/vite'
      import { defineConfig } from 'vite-plus'
      export default defineConfig(() => ({
        plugins: [testPorts({ project: 'demo', testName: 'browser' })],
        test: {
          ...baseTestConfig(),
          projects: [
            { test: { name: 'jsdom' } },
            { test: { name: 'browser', browser: { enabled: true } } }
          ]
        }
      }))
    `,
    'packages/explicit-browser/package.json': JSON.stringify({
      name: '@greypan/explicit-browser',
      private: true
    }),
    'packages/explicit-browser/vite.config.ts': `
      import { defineConfig } from 'vite-plus'
      export default defineConfig({
        test: {
          attachmentsDir: '.vitest-attachments',
          env: { CI: process.env.CI ?? '' },
          browser: { enabled: true }
        }
      })
    `,
    'apps/interweave-demo/package.json': JSON.stringify({
      name: '@greypan/interweave-demo',
      private: true,
      scripts: {
        build: 'node scripts/sync.mjs && vue-tsc --noEmit && vp build --mode build'
      }
    }),
    'packages/pub-a/package.json': JSON.stringify({
      name: '@greypan/pub-a',
      browserslist: [...BROWSER_LIST]
    }),
    'packages/pub-a/vite.config.ts': `
      import { BROWSER_TARGET } from '@greypan/monorepo-kit/vite'
      import { defineConfig } from 'vite-plus'
      export default defineConfig({ pack: { target: [...BROWSER_TARGET] } })
    `,
    'packages/pub-b/package.json': JSON.stringify({
      name: '@greypan/pub-b',
      browserslist: [...BROWSER_LIST]
    }),
    'packages/pub-b/vite.config.ts': `
      import { defineConfig } from 'vite-plus'
      export default defineConfig({ pack: { target: ${JSON.stringify(BROWSER_TARGET)} } })
    `,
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

// 2. Detects turbo watch, echo/late/missing vue-tsc, ignored .vue, non-empty types, missing refs/exclude/files,
//    browserslist drift, missing pack.target, missing testName in multi-project testPorts, and overwritten attachmentsDir/env.CI.
await withTempRepo(
  {
    'package.json': JSON.stringify({
      name: 'root',
      scripts: { 'dev:bad': 'turbo  watch dev' }
    }),
    'apps/vue-web-ui-demo/package.json': JSON.stringify({
      name: '@greypan/vue-web-ui-demo',
      private: true,
      browserslist: ['Chrome >=100'],
      scripts: { build: 'vp build --mode build && vue-tsc --build' }
    }),
    'apps/dev-kit-demo/package.json': JSON.stringify({
      name: '@greypan/dev-kit-demo',
      private: true,
      scripts: { build: 'echo vue-tsc && vp build' }
    }),
    'packages/bad-pub/package.json': JSON.stringify({
      name: '@greypan/bad-pub',
      browserslist: [...BROWSER_LIST]
    }),
    'packages/bad-pub/vite.config.ts': `
      import { defineConfig } from 'vite-plus'
      export default defineConfig({ pack: { platform: 'neutral' } })
    `,
    'packages/bad-browser/package.json': JSON.stringify({
      name: '@greypan/bad-browser',
      private: true
    }),
    'packages/bad-browser/vite.config.ts': `
      import { baseTestConfig, testPorts } from '@greypan/monorepo-kit/vite'
      import { defineConfig } from 'vite-plus'
      export default defineConfig({
        plugins: [testPorts({ project: 'bad-browser' })],
        test: {
          ...baseTestConfig(),
          attachmentsDir: '.wrong-dir',
          env: { FOO: 'bar' },
          projects: [
            { test: { name: 'node' } },
            { test: { name: 'browser', browser: { enabled: true } } }
          ]
        }
      })
    `,
    'packages/bad-shorthand/package.json': JSON.stringify({
      name: '@greypan/bad-shorthand',
      private: true
    }),
    'packages/bad-shorthand/vite.config.ts': `
      import { baseTestConfig, testPorts } from '@greypan/monorepo-kit/vite'
      import { defineConfig } from 'vite-plus'
      const env = {}
      export default defineConfig({
        plugins: [testPorts({ project: 'bad-shorthand', testName: undefined })],
        test: {
          ...baseTestConfig(),
          env,
          projects: [
            { test: { name: 'node' } },
            { test: { name: 'browser', browser: { enabled: true } } }
          ]
        }
      })
    `,
    'packages/bad-ci-undef/package.json': JSON.stringify({
      name: '@greypan/bad-ci-undef',
      private: true
    }),
    'packages/bad-ci-undef/vite.config.ts': `
      import { baseTestConfig, testPorts } from '@greypan/monorepo-kit/vite'
      import { defineConfig } from 'vite-plus'
      export default defineConfig({
        plugins: [testPorts({ project: 'bad-ci-undef', testName: '' })],
        test: {
          ...baseTestConfig(),
          env: { ...baseTestConfig().env, CI: undefined },
          projects: [
            { test: { name: 'node' } },
            { test: { name: 'browser', browser: { enabled: true } } }
          ]
        }
      })
    `,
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
    assert.match(result.error, /browserslist-parity:.*vue-web-ui-demo/)
    assert.match(result.error, /pack-target-parity:.*packages\/bad-pub\/vite\.config\.ts/)
    assert.match(result.error, /vitest-browser-guard:.*bad-browser.*testName/)
    assert.match(result.error, /vitest-browser-guard:.*bad-browser.*attachmentsDir/)
    assert.match(result.error, /vitest-browser-guard:.*bad-browser.*test\.env\.CI/)
    assert.match(result.error, /vitest-browser-guard:.*bad-shorthand.*testName/)
    assert.match(result.error, /vitest-browser-guard:.*bad-shorthand.*test\.env\.CI/)
    assert.match(result.error, /vitest-browser-guard:.*bad-ci-undef.*testName/)
    assert.match(result.error, /vitest-browser-guard:.*bad-ci-undef.*test\.env\.CI/)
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

// 4. Vitest TURBO_HASH maxWorkers guard: accepts baseTestConfig(), fileParallelism: false, inline isTurbo (both
//    satisfies UserConfig and functional defineConfig), and static maxWorkers <= 2.
await withTempRepo(
  {
    'vite.config.ts': 'export default {}\n',
    'packages/via-base/package.json': JSON.stringify({
      name: '@greypan/via-base',
      scripts: { test: 'node scripts/sync.mjs && vp test run' }
    }),
    'packages/via-base/vite.config.ts': `
      import { baseTestConfig } from '@greypan/monorepo-kit/vite'
      export default { test: { ...baseTestConfig() } }
    `,
    'packages/via-serial/package.json': JSON.stringify({
      name: '@greypan/via-serial',
      scripts: { test: 'vp test run' }
    }),
    'packages/via-serial/vite.config.ts': `
      export default { test: { fileParallelism: false } }
    `,
    'packages/via-inline/package.json': JSON.stringify({
      name: '@greypan/via-inline',
      scripts: { test: 'vp test run' }
    }),
    'packages/via-inline/vite.config.ts': `
      const isTurbo = Boolean(process.env.TURBO_HASH?.trim())
      export default { test: { ...(isTurbo ? { maxWorkers: 2 } : {}) } } satisfies Record<string, unknown>
    `,
    'packages/via-fn/package.json': JSON.stringify({
      name: '@greypan/via-fn',
      scripts: { test: 'vp test run' }
    }),
    'packages/via-fn/vite.config.ts': `
      import { defineConfig } from 'vite-plus'
      const isTurbo = Boolean(process.env.TURBO_HASH?.trim())
      export default defineConfig(({ command, mode }) => ({
        test: { ...(isTurbo ? { maxWorkers: 2 } : {}) }
      }))
    `,
    'packages/via-static/package.json': JSON.stringify({
      name: '@greypan/via-static',
      scripts: { test: 'vp test run' }
    }),
    'packages/via-static/vitest.config.ts': `
      export default { test: { maxWorkers: 1 } }
    `
  },
  async root => {
    const result = await defineToolchainGuards({
      vueApps: [],
      typeFixtureApps: [],
      loadViteConfig: async () => ({ lint: { ignorePatterns: [] } })
    })
      .make({ root, env: {} })
      .run()
    assert.deepEqual(result, { ok: true })
  }
)

// 5. Vitest TURBO_HASH maxWorkers guard: rejects missing config, missing cap, post-spread override, inverted ternary,
//    negated TURBO_HASH condition, non-positive maxWorkers, and maxWorkers > 2 in either branch.
await withTempRepo(
  {
    'vite.config.ts': 'export default {}\n',
    'packages/no-cfg/package.json': JSON.stringify({
      name: '@greypan/no-cfg',
      scripts: { test: 'vp test run' }
    }),
    'packages/no-cap/package.json': JSON.stringify({
      name: '@greypan/no-cap',
      scripts: { test: 'vp test run' }
    }),
    'packages/no-cap/vite.config.ts': `
      export default { test: { reporters: ['agent'] } }
    `,
    'packages/override-base/package.json': JSON.stringify({
      name: '@greypan/override-base',
      scripts: { test: 'vp test run' }
    }),
    'packages/override-base/vite.config.ts': `
      import { baseTestConfig } from '@greypan/monorepo-kit/vite'
      export default { test: { ...baseTestConfig(), maxWorkers: 4 } }
    `,
    'packages/inverted-ternary/package.json': JSON.stringify({
      name: '@greypan/inverted-ternary',
      scripts: { test: 'vp test run' }
    }),
    'packages/inverted-ternary/vite.config.ts': `
      const isTurbo = Boolean(process.env.TURBO_HASH?.trim())
      export default { test: { ...(isTurbo ? {} : { maxWorkers: 2 }) } }
    `,
    'packages/negated-cond/package.json': JSON.stringify({
      name: '@greypan/negated-cond',
      scripts: { test: 'vp test run' }
    }),
    'packages/negated-cond/vite.config.ts': `
      const isTurbo = !process.env.TURBO_HASH?.trim()
      export default { test: { ...(isTurbo ? { maxWorkers: 2 } : {}) } }
    `,
    'packages/zero-workers/package.json': JSON.stringify({
      name: '@greypan/zero-workers',
      scripts: { test: 'vp test run' }
    }),
    'packages/zero-workers/vite.config.ts': `
      const isTurbo = Boolean(process.env.TURBO_HASH?.trim())
      export default { test: { ...(isTurbo ? { maxWorkers: 0 } : {}) } }
    `,
    'packages/bad-false-branch/package.json': JSON.stringify({
      name: '@greypan/bad-false-branch',
      scripts: { test: 'vp test run' }
    }),
    'packages/bad-false-branch/vite.config.ts': `
      const isTurbo = Boolean(process.env.TURBO_HASH?.trim())
      export default { test: { ...(isTurbo ? { maxWorkers: 2 } : { maxWorkers: 4 }) } }
    `
  },
  async root => {
    const result = await defineToolchainGuards({
      vueApps: [],
      typeFixtureApps: [],
      loadViteConfig: async () => ({ lint: { ignorePatterns: [] } })
    })
      .make({ root, env: {} })
      .run()
    assert.equal(result.ok, false)
    assert.match(result.error, /vitest-turbo-max-workers:.*no-cfg.*without a vite\/vitest config/)
    assert.match(result.error, /vitest-turbo-max-workers:.*no-cap\/vite\.config\.ts.*must cap Vitest workers/)
    assert.match(result.error, /vitest-turbo-max-workers:.*override-base\/vite\.config\.ts.*between 1 and 2/)
    assert.match(result.error, /vitest-turbo-max-workers:.*inverted-ternary\/vite\.config\.ts.*must cap Vitest workers/)
    assert.match(result.error, /vitest-turbo-max-workers:.*negated-cond\/vite\.config\.ts.*must cap Vitest workers/)
    assert.match(result.error, /vitest-turbo-max-workers:.*zero-workers\/vite\.config\.ts.*between 1 and 2/)
    assert.match(result.error, /vitest-turbo-max-workers:.*bad-false-branch\/vite\.config\.ts.*between 1 and 2/)
  }
)

// 6. Go test TURBO_HASH concurrency guard: accepts compliant wrapper + turbo.json inputs and ignores cargo test;
//    rejects direct/indirect go test, wrong wrapper path, missing turbo.json, missing wrapper input, and missing $TURBO_DEFAULT$.
await withTempRepo(
  {
    'vite.config.ts': 'export default {}\n',
    'apps/go-ok/package.json': JSON.stringify({
      name: '@greypan/go-ok',
      scripts: { test: 'node ../../scripts/lib/run-go-test.mjs -race -count=1 ./...' }
    }),
    'apps/go-ok/turbo.json': JSON.stringify({
      extends: ['//'],
      tasks: { test: { inputs: ['$TURBO_DEFAULT$', '!**/*.md', '$TURBO_ROOT$/scripts/lib/run-go-test.mjs'] } }
    }),
    'apps/rust-ok/package.json': JSON.stringify({
      name: '@greypan/rust-ok',
      scripts: { test: 'cargo test --workspace' }
    })
  },
  async root => {
    const result = await defineToolchainGuards({
      vueApps: [],
      typeFixtureApps: [],
      loadViteConfig: async () => ({ lint: { ignorePatterns: [] } })
    })
      .make({ root, env: {} })
      .run()
    assert.deepEqual(result, { ok: true })
  }
)

await withTempRepo(
  {
    'vite.config.ts': 'export default {}\n',
    'apps/go-direct/package.json': JSON.stringify({
      name: '@greypan/go-direct',
      scripts: { test: 'go test -race -count=1 ./...' }
    }),
    'apps/go-indirect/package.json': JSON.stringify({
      name: '@greypan/go-indirect',
      scripts: {
        test: 'pnpm run test:go',
        'test:go': '/usr/local/go/bin/go test ./...'
      }
    }),
    'apps/go-wrong-wrapper/package.json': JSON.stringify({
      name: '@greypan/go-wrong-wrapper',
      scripts: { test: 'node ../scripts/lib/run-go-test.mjs ./...' }
    }),
    'apps/go-no-turbo/package.json': JSON.stringify({
      name: '@greypan/go-no-turbo',
      scripts: { test: 'node ../../scripts/lib/run-go-test.mjs ./...' }
    }),
    'apps/go-missing-wrapper-input/package.json': JSON.stringify({
      name: '@greypan/go-missing-wrapper-input',
      scripts: { test: 'node ../../scripts/lib/run-go-test.mjs ./...' }
    }),
    'apps/go-missing-wrapper-input/turbo.json': JSON.stringify({
      extends: ['//'],
      tasks: { test: { inputs: ['$TURBO_DEFAULT$'] } }
    }),
    'apps/go-missing-default-input/package.json': JSON.stringify({
      name: '@greypan/go-missing-default-input',
      scripts: { test: 'node ../../scripts/lib/run-go-test.mjs ./...' }
    }),
    'apps/go-missing-default-input/turbo.json': JSON.stringify({
      extends: ['//'],
      tasks: { test: { inputs: ['$TURBO_ROOT$/scripts/lib/run-go-test.mjs'] } }
    })
  },
  async root => {
    const result = await defineToolchainGuards({
      vueApps: [],
      typeFixtureApps: [],
      loadViteConfig: async () => ({ lint: { ignorePatterns: [] } })
    })
      .make({ root, env: {} })
      .run()
    assert.equal(result.ok, false)
    assert.match(result.error, /go-test-turbo-concurrency:.*go-direct\/package\.json.*instead of calling "go test"/)
    assert.match(result.error, /go-test-turbo-concurrency:.*go-indirect\/package\.json.*instead of calling "go test"/)
    assert.match(result.error, /go-test-turbo-concurrency:.*go-wrong-wrapper\/package\.json.*must resolve to/)
    assert.match(result.error, /go-test-turbo-concurrency:.*go-no-turbo\/turbo\.json is required/)
    assert.match(result.error, /go-test-turbo-concurrency:.*go-missing-wrapper-input\/turbo\.json.*must include both/)
    assert.match(result.error, /go-test-turbo-concurrency:.*go-missing-default-input\/turbo\.json.*must include both/)
  }
)

console.log('scripts/policies/toolchain-guards.test.mjs: all assertions passed')
