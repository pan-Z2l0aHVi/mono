import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { defineWorkspaceHygiene } from './workspace-hygiene.mjs'

async function withTempRepo(files, runTest) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'workspace-hygiene-'))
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

// 1. Clean fixture passes (root .npmrc & shared @types allowed, framework-specific @types/react in sub-package allowed,
//    peer in dev, vendored skills ignored, comments/strings do not trigger false positives)
await withTempRepo(
  {
    '.npmrc': 'registry=https://registry.npmmirror.com\n',
    'package.json': JSON.stringify({
      name: 'root',
      private: true,
      devDependencies: {
        '@types/jsdom': 'catalog:',
        '@types/node': 'catalog:'
      }
    }),
    'packages/foo/package.json': JSON.stringify({
      name: '@greypan/foo',
      peerDependencies: { lit: '^3.0.0', vite: '>=5.0.0' },
      devDependencies: { '@types/react': 'catalog:', lit: '^3.0.0', vite: '^6.0.0' }
    }),
    'packages/pi-rex-orchestrator/package.json': JSON.stringify({
      name: '@greypan/pi-rex-orchestrator',
      private: true,
      devDependencies: { 'vite-plus': 'catalog:' }
    }),
    'packages/pi-rex-orchestrator/src/index.ts': [
      "import fs from 'node:fs'",
      "import { ok } from './util.ts'",
      'export const msg = \'loaded from "external-like" // not a comment\'',
      'export { fs, ok }'
    ].join('\n'),
    'packages/pi-rex-orchestrator/src/__tests__/index.spec.ts':
      "import { expect } from 'vite-plus/test'\nexport { expect }\n",
    'skills/third-party/.npmrc': 'shamefully-hoist=true\n',
    '.agents/skills-vendored/ext/package.json': JSON.stringify({
      name: 'vendored-skill',
      peerDependencies: { react: '^19.0.0' },
      devDependencies: { '@types/node': 'catalog:' }
    })
  },
  async root => {
    const result = await defineWorkspaceHygiene().make({ root, env: {} }).run()
    assert.deepEqual(result, { ok: true })
  }
)

// 2. Detects package-level .npmrc, missing peer, missing root manifest/shared types, duplicate sub-package @types,
//    and pi-rex deps/imports/require/import.meta.env
await withTempRepo(
  {
    'apps/demo/.npmrc': 'shamefully-hoist=true\n',
    'packages/bar/package.json': JSON.stringify({
      name: '@greypan/bar',
      dependencies: { '@types/jsdom': 'catalog:' },
      peerDependencies: { vue: '^3.5.0', toString: '^1.0.0' },
      devDependencies: { '@types/node': 'catalog:' }
    }),
    'packages/pi-rex-orchestrator/package.json': JSON.stringify({
      name: '@greypan/pi-rex-orchestrator',
      private: true,
      dependencies: { lodash: '1.0.0' },
      optionalDependencies: { chalk: '5.0.0' }
    }),
    'packages/pi-rex-orchestrator/src/bad.ts':
      "import foo from 'some-pkg'\nconst cjs = require('cjs-pkg')\nconst env = import.meta.env.MODE\nexport { foo, cjs, env }\n",
    'packages/pi-rex-orchestrator/scripts/run.mjs': "import('external-mod')\n"
  },
  async root => {
    const result = await defineWorkspaceHygiene().make({ root, env: {} }).run()
    assert.equal(result.ok, false)
    assert.match(result.error, /no-package-npmrc:.*apps\/demo\/\.npmrc/)
    assert.match(result.error, /peer-in-dev-deps:.*packages\/bar\/package\.json.*"vue"/)
    assert.match(result.error, /peer-in-dev-deps:.*packages\/bar\/package\.json.*"toString"/)
    assert.match(result.error, /root-shared-types:.*missing root package\.json/)
    assert.match(result.error, /root-shared-types:.*packages\/bar\/package\.json.*"@types\/jsdom".*dependencies/)
    assert.match(result.error, /root-shared-types:.*packages\/bar\/package\.json.*"@types\/node".*devDependencies/)
    assert.match(result.error, /zero-runtime-deps:.*dependencies: \[lodash\]/)
    assert.match(result.error, /zero-runtime-deps:.*optionalDependencies: \[chalk\]/)
    assert.match(result.error, /zero-runtime-deps:.*import\.meta\.env/)
    assert.match(result.error, /zero-runtime-deps:.*"some-pkg"/)
    assert.match(result.error, /zero-runtime-deps:.*"cjs-pkg"/)
    assert.match(result.error, /zero-runtime-deps:.*"external-mod"/)
  }
)

// 3. Detects root package.json missing shared @types from devDependencies, and honors rootSharedTypes: [] opt-out
await withTempRepo(
  {
    'package.json': JSON.stringify({
      name: 'root',
      private: true,
      devDependencies: { '@types/node': 'catalog:' }
    }),
    'packages/baz/package.json': JSON.stringify({
      name: '@greypan/baz',
      optionalDependencies: { '@types/node': 'catalog:' },
      peerDependencies: { '@types/jsdom': 'catalog:' },
      devDependencies: { '@types/jsdom': 'catalog:' }
    }),
    'packages/pi-rex-orchestrator/package.json': JSON.stringify({
      name: '@greypan/pi-rex-orchestrator',
      private: true
    })
  },
  async root => {
    const result = await defineWorkspaceHygiene().make({ root, env: {} }).run()
    assert.equal(result.ok, false)
    assert.match(result.error, /root-shared-types:.*root package\.json devDependencies must declare "@types\/jsdom"/)
    assert.match(result.error, /root-shared-types:.*packages\/baz\/package\.json.*"@types\/node".*optionalDependencies/)
    assert.match(result.error, /root-shared-types:.*packages\/baz\/package\.json.*"@types\/jsdom".*peerDependencies/)

    const disabled = await defineWorkspaceHygiene({ rootSharedTypes: [] }).make({ root, env: {} }).run()
    assert.deepEqual(disabled, { ok: true })
  }
)

console.log('scripts/policies/workspace-hygiene.test.mjs: all assertions passed')
