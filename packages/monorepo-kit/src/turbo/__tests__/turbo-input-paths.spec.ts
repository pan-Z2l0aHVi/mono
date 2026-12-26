import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterAll, describe, it } from 'vite-plus/test'

import { defineTurboInputPaths } from '../turbo-input-paths'

const turboInputPaths = defineTurboInputPaths()

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'greypan-turbo-input-paths-'))
let counter = 0

// 判定对 Git 索引做，fixture 必须是真仓库：staged 的文件就是 tracked，`git add` 不需要提交身份。
function git(root: string, ...args: string[]): void {
  execFileSync('git', args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] })
}

// 一个最小 pnpm workspace：根 turbo.json 加一个包。`deep` 让包落在 apps/nested/deep，
// 用来验证配置集合是从清单派生的，不是只扫容器目录的直接子目录。
function fixture(deep = false): string {
  const root = path.join(tempRoot, `fixture-${counter++}`)
  const packageDir = deep ? 'apps/nested/deep' : 'apps/demo'
  fs.mkdirSync(path.join(root, packageDir), { recursive: true })
  fs.writeFileSync(path.join(root, 'pnpm-workspace.yaml'), `packages:\n  - 'apps/**'\n`)
  fs.writeFileSync(path.join(root, `${packageDir}/package.json`), JSON.stringify({ name: 'demo', private: true }))
  git(root, 'init', '--quiet')
  return root
}

function write(root: string, file: string, contents: unknown): void {
  const absolute = path.join(root, file)
  fs.mkdirSync(path.dirname(absolute), { recursive: true })
  fs.writeFileSync(absolute, `${JSON.stringify(contents, null, 2)}\n`)
}

function touch(root: string, file: string): void {
  const absolute = path.join(root, file)
  fs.mkdirSync(path.dirname(absolute), { recursive: true })
  fs.writeFileSync(absolute, 'export const value = 1\n')
}

// 根配置给空 tasks，包配置给待判的 inputs 清单，让条目计数只由这一处决定。
function packageInputs(root: string, inputs: string[], deep = false): string {
  const packageDir = deep ? 'apps/nested/deep' : 'apps/demo'
  write(root, 'turbo.json', { tasks: {} })
  write(root, `${packageDir}/turbo.json`, { extends: ['//'], tasks: { test: { inputs } } })
  return root
}

function stage(root: string): void {
  git(root, 'add', '--all')
}

// 把已 staged 的文件从磁盘删掉但留在 index 里：稀疏检出对守卫呈现的就是这个状态。
function hide(root: string, file: string): void {
  fs.rmSync(path.join(root, file))
}

function run(root: string) {
  return turboInputPaths.make({ root, env: { ...process.env } }).run()
}

async function failure(root: string): Promise<string> {
  const result = await run(root)
  if (result.ok) assert.fail('expected turbo-input-paths to fail')
  return result.error
}

describe('turbo-input-paths', () => {
  it('passes when $TURBO_ROOT$ literal and glob inputs match tracked files', async () => {
    const resolved = fixture()
    touch(resolved, 'packages/kit/index.ts')
    packageInputs(resolved, [
      '$TURBO_DEFAULT$',
      '$TURBO_ROOT$/packages/kit/index.ts',
      '$TURBO_ROOT$/packages/kit/**/*.ts',
      '!$TURBO_ROOT$/packages/kit/**/*_test.go'
    ])
    stage(resolved)
    assert.ok((await run(resolved)).ok)
  })

  it('passes when root globalDependencies reference tracked files', async () => {
    const loose = fixture()
    touch(loose, 'mise.toml')
    write(loose, 'turbo.json', { globalDependencies: ['$TURBO_ROOT$/mise.toml'] })
    stage(loose)
    assert.ok((await run(loose)).ok)
  })

  it('passes when package inputs contain only $TURBO_DEFAULT$ and exclusions', async () => {
    const none = packageInputs(fixture(), ['$TURBO_DEFAULT$', '!**/*.md'])
    stage(none)
    assert.ok((await run(none)).ok)
  })

  it('fails when no turbo.json exists in workspace', async () => {
    const bare = path.join(tempRoot, 'bare')
    fs.mkdirSync(bare, { recursive: true })
    fs.writeFileSync(path.join(bare, 'pnpm-workspace.yaml'), `packages:\n  - 'apps/**'\n`)
    git(bare, 'init', '--quiet')
    assert.match(await failure(bare), /^turbo: no turbo\.json found/)
  })

  it('fails when a $TURBO_ROOT$ literal input matches no tracked file', async () => {
    const literalMiss = packageInputs(fixture(), ['$TURBO_ROOT$/packages/kit/index.ts'])
    stage(literalMiss)
    assert.match(
      await failure(literalMiss),
      /^turbo: these turbo inputs match no tracked file[\s\S]*apps\/demo\/turbo\.json tasks\.test\.inputs\[0\]: \$TURBO_ROOT\$\/packages\/kit\/index\.ts/
    )
  })

  it('fails when a $TURBO_ROOT$ glob input matches no tracked file', async () => {
    const globMiss = packageInputs(fixture(), ['$TURBO_ROOT$/packages/kit/**/*.go'])
    stage(globMiss)
    assert.match(
      await failure(globMiss),
      /^turbo: these turbo inputs match no tracked file[\s\S]*packages\/kit\/\*\*\/\*\.go/
    )
  })

  it('fails when $TURBO_ROOT$ has an empty target path', async () => {
    const emptyTarget = packageInputs(fixture(), ['$TURBO_ROOT$'])
    stage(emptyTarget)
    assert.match(await failure(emptyTarget), /inputs\[0\]: \$TURBO_ROOT\$\n/)
  })

  it('fails for missing inputs inside deeply nested workspace packages', async () => {
    const nestedMiss = packageInputs(fixture(true), ['$TURBO_ROOT$/apps/nested/deep/missing.css'], true)
    stage(nestedMiss)
    assert.match(await failure(nestedMiss), /apps\/nested\/deep\/turbo\.json tasks\.test\.inputs/)
  })

  it('passes when package inputs contain only negative $TURBO_ROOT$ exclusions', async () => {
    const exclusionOnly = packageInputs(fixture(), ['!$TURBO_ROOT$/packages/kit/**/*.go'])
    stage(exclusionOnly)
    assert.ok((await run(exclusionOnly)).ok)
  })

  it('passes for valid root //# task repo-relative inputs', async () => {
    const validRootTask = fixture()
    touch(validRootTask, 'scripts/checks/parity.mjs')
    touch(validRootTask, 'packages/doc-demo-kit/src/web-ui-catalog/index.ts')
    write(validRootTask, 'turbo.json', {
      tasks: {
        build: {
          inputs: ['$TURBO_DEFAULT$', 'src/**']
        },
        '//#check-generated-parity': {
          inputs: [
            '$TURBO_DEFAULT$',
            './scripts/checks/**',
            'packages/doc-demo-kit/src/web-ui-catalog/index.ts',
            '!scripts/checks/ignored.mjs',
            '$TURBO_ROOT$/packages/doc-demo-kit/src/web-ui-catalog/index.ts'
          ]
        }
      }
    })
    stage(validRootTask)
    assert.ok((await run(validRootTask)).ok)
  })

  it('fails when a root //# task literal input matches no tracked file', async () => {
    const missingLiteral = fixture()
    touch(missingLiteral, 'scripts/checks/parity.mjs')
    write(missingLiteral, 'turbo.json', {
      tasks: {
        '//#check-generated-parity': {
          inputs: ['scripts/checks/**', 'packages/doc-demo-kit/src/nav.ts']
        }
      }
    })
    stage(missingLiteral)
    assert.match(
      await failure(missingLiteral),
      /^turbo: these turbo inputs match no tracked file[\s\S]*turbo\.json tasks\.\/\/#check-generated-parity\.inputs\[1\]: packages\/doc-demo-kit\/src\/nav\.ts/
    )
  })

  it('fails when a root //# task glob input matches no tracked file', async () => {
    const missingGlob = fixture()
    write(missingGlob, 'turbo.json', {
      tasks: {
        '//#check-generated-parity': {
          inputs: ['scripts/nonexistent/**']
        }
      }
    })
    stage(missingGlob)
    assert.match(
      await failure(missingGlob),
      /turbo\.json tasks\.\/\/#check-generated-parity\.inputs\[0\]: scripts\/nonexistent\/\*\*/
    )
  })

  it('fails when a root //# task input is empty', async () => {
    const emptyRootInput = fixture()
    write(emptyRootInput, 'turbo.json', {
      tasks: {
        '//#check-generated-parity': {
          inputs: ['']
        }
      }
    })
    stage(emptyRootInput)
    assert.match(await failure(emptyRootInput), /turbo\.json tasks\.\/\/#check-generated-parity\.inputs\[0\]: \n/)
  })

  it('counts staged exact path missing from disk (sparse checkout)', async () => {
    const exact = packageInputs(fixture(), ['$TURBO_ROOT$/packages/kit/index.ts'])
    touch(exact, 'packages/kit/index.ts')
    stage(exact)
    hide(exact, 'packages/kit/index.ts')
    assert.ok((await run(exact)).ok)
  })

  it('counts staged glob entries missing from disk (sparse checkout)', async () => {
    const globbed = packageInputs(fixture(), ['$TURBO_ROOT$/packages/kit/**'])
    touch(globbed, 'packages/kit/nested/deep.ts')
    stage(globbed)
    fs.rmSync(path.join(globbed, 'packages/kit'), { recursive: true })
    assert.ok((await run(globbed)).ok)
  })

  it('rejects untracked files that exist on disk but are not staged', async () => {
    const untracked = packageInputs(fixture(), ['$TURBO_ROOT$/packages/kit/index.ts'])
    touch(untracked, 'packages/kit/index.ts')
    assert.match(await failure(untracked), /inputs\[0\]: \$TURBO_ROOT\$\/packages\/kit\/index\.ts/)
  })

  it('keeps single-star glob scoped to one path segment', async () => {
    const singleStar = packageInputs(fixture(), ['$TURBO_ROOT$/packages/kit/*.ts'])
    touch(singleStar, 'packages/kit/nested/deep.ts')
    stage(singleStar)
    assert.match(await failure(singleStar), /inputs\[0\]: \$TURBO_ROOT\$\/packages\/kit\/\*\.ts/)
  })

  it('allows double-star glob to match zero segments', async () => {
    const doubleStar = packageInputs(fixture(), ['$TURBO_ROOT$/packages/**/index.ts'])
    touch(doubleStar, 'packages/kit/index.ts')
    stage(doubleStar)
    assert.ok((await run(doubleStar)).ok)
  })

  it('matches single-character ? and character classes within a segment', async () => {
    const singleChar = packageInputs(fixture(), ['$TURBO_ROOT$/packages/kit/a?.ts'])
    touch(singleChar, 'packages/kit/a1.ts')
    stage(singleChar)
    assert.ok((await run(singleChar)).ok)

    const charClass = packageInputs(fixture(), ['$TURBO_ROOT$/packages/kit/a[0-9].ts'])
    touch(charClass, 'packages/kit/a7.ts')
    stage(charClass)
    assert.ok((await run(charClass)).ok)
  })

  it('matches dotfiles with ** glob (dot: true)', async () => {
    const dotfile = packageInputs(fixture(), ['$TURBO_ROOT$/packages/kit/**'])
    touch(dotfile, 'packages/kit/.hidden.ts')
    stage(dotfile)
    assert.ok((await run(dotfile)).ok)
  })

  it('scans configs of packages hidden from disk', async () => {
    // 整个包 staged 后从磁盘消失（稀疏 cone 外）：它的 turbo.json 从 index 补读，跨界输入仍在射程内。
    const root = fixture()
    touch(root, 'packages/kit/index.ts')
    packageInputs(root, ['$TURBO_ROOT$/packages/kit/index.ts', '$TURBO_ROOT$/packages/kit/missing.css'])
    stage(root)
    fs.rmSync(path.join(root, 'apps/demo'), { recursive: true })
    assert.match(
      await failure(root),
      /apps\/demo\/turbo\.json tasks\.test\.inputs\[1\]: \$TURBO_ROOT\$\/packages\/kit\/missing\.css/
    )
  })
})

afterAll(() => {
  fs.rmSync(tempRoot, { recursive: true, force: true })
})
