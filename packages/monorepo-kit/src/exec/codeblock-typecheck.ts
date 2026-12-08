import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

import { definePlugin, rust } from '@greypan/js-kit'

import { type Chain, type KitCtx, type Run, defineRunner } from '../runner/runner'
import { byCodeUnit } from '../shared/order'

import { defineExec, type ExecApi } from './exec'

const { andThen, err, ok } = rust

// 文档围栏落盘后的 `.ts` 片段是真实源码，必须能独立编译。宿主 app 的 program 通常把它们排除
// （片段没有 import/export、跨文件重名、甚至混入 Node 全局），所以这里用一条独立的 tsc 调用
// 逐个 app 检查，口径与「每个片段都是独立模块」一致：`moduleDetection: force` 防止无 import
// 的文件退化成共享 script 作用域，DOM + Node 类型覆盖浏览器 API 与 `process` 这类配置片段。
//
// tsc 的路径从 app 的 `package.json` 解析，用的是各 app 自己声明的 TypeScript；不把 tsc 作为
// 本包依赖，避免版本漂移与额外安装面。
const SNIPPET_TSC_ARGS = [
  // TypeScript 6 在命令行显式给文件时拒绝加载 cwd 的 tsconfig.json；这里的编译口径完全由本文件持有。
  '--ignoreConfig',
  '--noEmit',
  '--strict',
  '--module',
  'preserve',
  '--moduleResolution',
  'bundler',
  '--target',
  'esnext',
  '--lib',
  'esnext,dom,dom.iterable',
  '--types',
  'node',
  '--moduleDetection',
  'force',
  '--skipLibCheck',
  '--esModuleInterop',
  '--isolatedModules',
  '--verbatimModuleSyntax',
  '--resolveJsonModule',
  '--forceConsistentCasingInFileNames',
  '--noFallthroughCasesInSwitch',
  '--noImplicitOverride',
  '--noUncheckedSideEffectImports'
] as const

export interface CodeblockTypecheckOptions {
  /** 相对仓库根的 app 目录；每个 app 的生成物目录下 `codeblock/*.ts` 会被独立编译。 */
  readonly apps: readonly string[]
  /** 相对 app 的生成物根，默认 `src/generated`。 */
  readonly generatedDir?: string
  /**
   * 相对生成物根的跳过前缀。README 摘录常省略 import，或把多份互斥示例放进同一条围栏，
   * 不能作为独立模块编译；它们的书写一致性由 readme 契约检查覆盖。
   */
  readonly excludePrefixes?: readonly string[]
}

function collectSnippets(appDir: string, generatedDir: string, excludePrefixes: readonly string[]): string[] {
  const base = path.join(appDir, generatedDir)
  if (!fs.existsSync(base)) return []

  const snippets: string[] = []
  const visit = (directory: string): void => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name)
      if (entry.isDirectory()) {
        visit(absolute)
        continue
      }
      if (!entry.name.endsWith('.ts') || entry.name.endsWith('.d.ts')) continue

      const relativeToGenerated = path.relative(base, absolute).split(path.sep).join('/')
      // 只有 `codeblock/` 的直接子文件是围栏落盘产物；同目录的 meta/index 文件不在此检查面内。
      const parts = relativeToGenerated.split('/')
      if (parts.at(-2) !== 'codeblock') continue
      if (excludePrefixes.some(prefix => relativeToGenerated.startsWith(prefix))) continue

      snippets.push(path.relative(appDir, absolute).split(path.sep).join('/'))
    }
  }
  visit(base)
  return snippets.sort(byCodeUnit)
}

function resolveTsc(appDir: string): string | null {
  try {
    return createRequire(path.join(appDir, 'package.json')).resolve('typescript/bin/tsc')
  } catch {
    return null
  }
}

/**
 * 生成物 `codeblock/*.ts` 的独立编译判定，链上以 `ts: ` 起头归因。
 *
 * 每个 app 一次 tsc 调用：文件发现、跳过前缀与编译口径都由装配期选项固定，触发层只决定位置。
 * 没有片段属于失效的扫描面（改名/搬目录会让判定空转），按 `Err` 处理而不是静默通过。
 */
export const defineCodeblockTypecheck = (options: CodeblockTypecheckOptions): Chain =>
  defineRunner()
    .use(defineExec())
    .use(
      definePlugin<{ run: Run }, KitCtx & { run: Run } & ExecApi>(ctx => ({
        run: () =>
          andThen(ctx.run(), async () => {
            const generatedDir = options.generatedDir ?? 'src/generated'
            const excludePrefixes = options.excludePrefixes ?? []

            for (const app of options.apps) {
              const appDir = path.join(ctx.root, app)
              const snippets = collectSnippets(appDir, generatedDir, excludePrefixes)
              if (snippets.length === 0) return err(`ts: no generated codeblock .ts files under ${app}/${generatedDir}`)

              const tsc = resolveTsc(appDir)
              if (tsc === null) return err(`ts: cannot resolve typescript for ${app}`)

              const result = ctx.exec(process.execPath, [tsc, ...SNIPPET_TSC_ARGS, ...snippets], {
                cwd: appDir,
                stdio: 'pipe'
              })
              if (!result.ok)
                return err(`ts: generated codeblocks do not compile in ${app}\n${ctx.failureEvidence(result)}`)
            }

            return ok(undefined)
          })
      }))
    )
