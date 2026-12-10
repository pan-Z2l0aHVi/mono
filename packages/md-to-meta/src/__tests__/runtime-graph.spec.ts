import fs from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vite-plus/test'

const BROWSER_ENTRY = path.resolve(import.meta.dirname, '../browser/index.ts')
const SCROLLABLE_TABLE_ENTRY = path.resolve(import.meta.dirname, '../browser/scrollable-table.ts')
const CONTRACT_ENTRY = path.resolve(import.meta.dirname, '../contract.ts')

/**
 * 浏览器侧子路径（`./browser`、`./scrollable-table`、`./contract`）：从它们出发的模块图不得触及
 * 任何 `node:` 内建，也不得触及 Node/Vite 侧模块（`src/node/*`、`src/vite.ts`）或全量 `shiki` /
 * Oniguruma WASM 入口。生成路径的 Node 与全量 shiki 依赖全部收在 `src/node/` 与 `src/highlight/node.ts`
 * 一侧，由 `node/generate.ts` 显式注入；这条测试钉住边界。
 *
 * 只跟随包内相对导入（`./x` / `../x`），外部包（shiki/core 等）由上方显式规则约束。
 */
function collectGraph(entry: string): string[] {
  const seen = new Set<string>()
  const queue: string[] = [entry]
  const files: string[] = []
  while (queue.length > 0) {
    const file = queue.pop()!
    if (seen.has(file)) continue
    seen.add(file)
    files.push(file)
    const source = fs.readFileSync(file, 'utf8')
    for (const match of source.matchAll(/(?:from|import)\s*["'](\.\.?\/[^"']+)["']/g)) {
      const resolved = path.resolve(path.dirname(file), match[1]!)
      for (const candidate of [
        resolved,
        `${resolved}.ts`,
        `${resolved}.mts`,
        path.join(resolved, 'index.ts'),
        path.join(resolved, 'index.mts')
      ]) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          queue.push(candidate)
          break
        }
      }
    }
  }
  return files
}

describe('浏览器侧模块图纯净性', () => {
  it('从 ./browser 出发（含入口自身）的模块图不触及 node: 内建或 src/node/', () => {
    expect(fs.existsSync(BROWSER_ENTRY), 'browser 入口存在').toBe(true)

    const files = collectGraph(BROWSER_ENTRY)
    expect(files.length).toBeGreaterThan(2)

    const nodeBuiltins = files.filter(file => /["']node:[^"']+["']/.test(fs.readFileSync(file, 'utf8')))
    expect(nodeBuiltins, `browser 模块图触及 node: 内建的文件：${nodeBuiltins.join(', ')}`).toEqual([])

    const nodeDirFiles = files.filter(file => file.includes(`${path.sep}src${path.sep}node${path.sep}`))
    expect(nodeDirFiles, `browser 模块图触及 src/node/ 的文件：${nodeDirFiles.join(', ')}`).toEqual([])
  })

  it('从 ./browser 出发的模块图不引入全量 shiki 入口、WASM 引擎或 highlight/node', () => {
    const files = collectGraph(BROWSER_ENTRY)

    const offenders = files.filter(file => {
      const source = fs.readFileSync(file, 'utf8')
      return (
        /(?:from|import)\s*["']shiki["']/.test(source) ||
        /(?:from|import)\s*["']shiki\/(?:wasm|engine\/oniguruma)["']/.test(source) ||
        file.endsWith(`${path.sep}highlight${path.sep}node.ts`)
      )
    })
    expect(offenders, `browser 模块图触及全量 shiki 或 WASM 引擎的文件：${offenders.join(', ')}`).toEqual([])
  })

  it('./contract 与 ./scrollable-table 零第三方与零 node: 依赖', () => {
    for (const entry of [CONTRACT_ENTRY, SCROLLABLE_TABLE_ENTRY]) {
      const files = collectGraph(entry)
      const offenders = files.filter(file => {
        const source = fs.readFileSync(file, 'utf8')
        return /(?:from|import)\s*["'][^."']/.test(source)
      })
      expect(offenders, `${path.basename(entry)} 引入了外部或 node: 依赖`).toEqual([])
    }
  })
})
