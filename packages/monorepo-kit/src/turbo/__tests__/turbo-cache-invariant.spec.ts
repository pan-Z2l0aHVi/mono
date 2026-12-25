import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterAll, it } from 'vite-plus/test'

import { defineCatch } from '../../runner/catch'
import { defineRunner } from '../../runner/runner'
import { defineTurboCacheInvariant } from '../turbo-cache-invariant'

const turboCacheInvariant = defineTurboCacheInvariant()

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'greypan-turbo-invariant-'))
let fixture = 0

function config() {
  const root = path.join(tempRoot, `fixture-${fixture++}`)
  fs.mkdirSync(root, { recursive: true })
  return root
}

// 链尾带 defineCatch：turbo.json 缺失或不是合法 JSON 由 ctx.config 抛出，属于装配故障，
// 走 `throw: ` 而不是某个域名前缀。
function kit(root: string) {
  return defineRunner()
    .use(turboCacheInvariant)
    .use(defineCatch())
    .make({ root, env: { ...process.env } })
}

async function writeTurbo(root: string, turbo: unknown) {
  fs.writeFileSync(path.join(root, 'turbo.json'), JSON.stringify(turbo, null, 2) + '\n')
  return kit(root).run()
}

async function failure(turbo: unknown): Promise<string> {
  const result = await writeTurbo(config(), turbo)
  if (result.ok) assert.fail('expected turbo-cache-invariant to fail')
  return result.error
}

async function failureAt(root: string): Promise<string> {
  const result = await kit(root).run()
  if (result.ok) assert.fail('expected turbo-cache-invariant to fail')
  return result.error
}

async function fails(turbo: unknown, pattern: RegExp): Promise<void> {
  assert.match(await failure(turbo), pattern)
}

function setupWorkspace(pkgTurbo?: { dir: string; turbo: unknown }): string {
  const root = config()
  const validRoot = {
    tasks: {
      test: { dependsOn: ['^build'], inputs: ['$TURBO_DEFAULT$', '!**/*.md'] },
      build: { env: ['CI'], outputs: ['dist/**', 'bin/**'] }
    }
  }
  fs.writeFileSync(path.join(root, 'turbo.json'), JSON.stringify(validRoot, null, 2) + '\n')
  fs.writeFileSync(path.join(root, 'pnpm-workspace.yaml'), 'packages:\n  - "apps/*"\n  - "packages/*"\n')
  if (pkgTurbo) {
    const pkgDir = path.join(root, pkgTurbo.dir)
    fs.mkdirSync(pkgDir, { recursive: true })
    fs.writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify({ name: `@test/${path.basename(pkgDir)}` }))
    fs.writeFileSync(path.join(pkgDir, 'turbo.json'), JSON.stringify(pkgTurbo.turbo, null, 2) + '\n')
  }
  return root
}

it('turbo-cache-invariant (root)', async () => {
  const valid = {
    tasks: {
      test: { dependsOn: ['^build'], inputs: ['$TURBO_DEFAULT$', '!**/*.md'] },
      build: { outputs: ['dist/**', 'bin/**', '!bin/**'] }
    }
  }
  assert.ok((await writeTurbo(config(), valid)).ok)

  await fails({ tasks: { test: {}, build: { outputs: ['dist/**'] } } }, /^turbo: tasks\.test\.dependsOn is missing/)
  await fails(
    { tasks: { test: { dependsOn: ['build'] }, build: { outputs: ['dist/**'] } } },
    /^turbo: tasks\.test\.dependsOn must include "\^build"/
  )
  await fails({ tasks: { test: { dependsOn: ['^build'] }, build: {} } }, /^turbo: tasks\.build\.outputs is missing/)
  await fails(
    { tasks: { test: { dependsOn: ['^build'] }, build: { outputs: ['bin/**'] } } },
    /^turbo: tasks\.build\.outputs must include "dist\/\*\*"/
  )
  await fails(
    { tasks: { test: { dependsOn: ['^build'] }, build: { outputs: ['dist/**', '!dist/**'] } } },
    /^turbo: tasks\.build\.outputs: negative pattern "!dist\/\*\*" may exclude dist/
  )
  await fails(
    { tasks: { test: { dependsOn: ['^build'], inputs: ['dist/**'] }, build: { outputs: ['dist/**'] } } },
    /^turbo: tasks\.test\.inputs: positive pattern "dist\/\*\*" may include dist/
  )
  await fails(
    {
      tasks: {
        test: { dependsOn: ['^build'], inputs: ['$TURBO_DEFAULT$', '*/dist/**'] },
        build: { outputs: ['dist/**'] }
      }
    },
    /may include dist/
  )
  await fails(
    {
      tasks: {
        test: { dependsOn: ['^build'] },
        build: { outputs: ['{dist,bin}/**'] }
      }
    },
    /^turbo: tasks\.build\.outputs: unsupported pattern item/
  )

  // 配置读不出来时抛出，由链尾的 defineCatch 收敛成 `throw: `。
  const missing = config()
  assert.match(await failureAt(missing), /^throw: turbo\.json not found in /)

  const malformed = config()
  fs.writeFileSync(path.join(malformed, 'turbo.json'), '{ nope\n')
  assert.match(await failureAt(malformed), /^throw: cannot parse /)
})

it('turbo-cache-invariant (package-level overrides)', async () => {
  // 合法：build.env 首位使用 $TURBO_EXTENDS$，dependsOn 含带冒号和跨包 # 任务名，test.inputs 显式排除散文 .md
  const okRoot = setupWorkspace({
    dir: 'packages/web-ui',
    turbo: {
      extends: ['//'],
      tasks: {
        build: {
          dependsOn: ['^build', 'generate:bindings', '@greypan/interweave-demo#build'],
          env: ['$TURBO_EXTENDS$', 'GITHUB_BASE_PATH']
        },
        test: { inputs: ['$TURBO_DEFAULT$', '!README.md', '!CHANGELOG.md'] }
      }
    }
  })
  assert.ok((await kit(okRoot).run()).ok)

  // 非法：build.env 丢弃 CI 且不含 $TURBO_EXTENDS$
  const droppedCI = setupWorkspace({
    dir: 'apps/demo',
    turbo: {
      extends: ['//'],
      tasks: { build: { env: ['GITHUB_BASE_PATH'] } }
    }
  })
  assert.match(await failureAt(droppedCI), /apps\/demo\/turbo\.json tasks\.build\.env overrides root env/)

  // 非法：$TURBO_EXTENDS$ 不在数组首位或重复出现
  const misplacedExtends = setupWorkspace({
    dir: 'apps/demo',
    turbo: {
      extends: ['//'],
      tasks: { build: { env: ['GITHUB_BASE_PATH', '$TURBO_EXTENDS$'] } }
    }
  })
  assert.match(await failureAt(misplacedExtends), /"\$TURBO_EXTENDS\$" must only appear as the first element/)

  const duplicateExtends = setupWorkspace({
    dir: 'apps/demo',
    turbo: {
      extends: ['//'],
      tasks: { build: { env: ['$TURBO_EXTENDS$', 'GITHUB_BASE_PATH', '$TURBO_EXTENDS$'] } }
    }
  })
  assert.match(await failureAt(duplicateExtends), /"\$TURBO_EXTENDS\$" must only appear as the first element/)

  // 非法：test.dependsOn 丢弃 ^build
  const droppedBuildDep = setupWorkspace({
    dir: 'apps/demo',
    turbo: {
      extends: ['//'],
      tasks: { test: { dependsOn: ['build'] } }
    }
  })
  assert.match(
    await failureAt(droppedBuildDep),
    /tasks\.test\.dependsOn must start with "\$TURBO_EXTENDS\$" or include "\^build"/
  )

  // 非法：包级 test.inputs 正向匹配 dist/**
  const pkgDistInput = setupWorkspace({
    dir: 'packages/foo',
    turbo: {
      extends: ['//'],
      tasks: { test: { inputs: ['$TURBO_EXTENDS$', 'dist/**'] } }
    }
  })
  assert.match(
    await failureAt(pkgDistInput),
    /packages\/foo\/turbo\.json tasks\.test\.inputs: positive pattern "dist\/\*\*"/
  )

  // 非法：test.inputs 退化为裸 ["$TURBO_DEFAULT$"] 或仅排除无关非 .md 文件
  const bareDefault = setupWorkspace({
    dir: 'packages/foo',
    turbo: {
      extends: ['//'],
      tasks: { test: { inputs: ['$TURBO_DEFAULT$'] } }
    }
  })
  assert.match(await failureAt(bareDefault), /tasks\.test\.inputs overrides root inputs without/)

  const nonMdBypass = setupWorkspace({
    dir: 'packages/foo',
    turbo: {
      extends: ['//'],
      tasks: { test: { inputs: ['$TURBO_DEFAULT$', '!unrelated.txt'] } }
    }
  })
  assert.match(await failureAt(nonMdBypass), /tasks\.test\.inputs overrides root inputs without/)
})

afterAll(() => {
  fs.rmSync(tempRoot, { recursive: true, force: true })
})
