import fs from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vite-plus/test'

const RUNTIME_ENTRY = path.resolve(import.meta.dirname, '../runtime.ts')

/**
 * `./runtime` 是浏览器子路径：从它出发的模块图不得触及任何 `node:` 内建（也不得触及只该活在
 * Node 侧的 `./node-hash`、`./emit`、`./vite`），也不得引入全量 `shiki` / Oniguruma WASM 入口。
 * 生成路径的 Node 与全量 shiki 依赖全部收在 `./generate` 与 `./highlight` 一侧；这条测试钉住边界，
 * 谁往 runtime 图里引回 Node 模块或全量 shiki 就当场红。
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
      for (const candidate of [resolved, `${resolved}.ts`, `${resolved}.mts`]) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          queue.push(candidate)
          break
        }
      }
    }
  }
  return files
}

describe('runtime 模块图纯净性', () => {
  it('从 ./runtime 出发（含入口自身）的模块图不触及 node: 内建', () => {
    const entry = fs.existsSync(RUNTIME_ENTRY) ? RUNTIME_ENTRY : RUNTIME_ENTRY.replace(/\.ts$/, '.mts')
    expect(fs.existsSync(entry), 'runtime 入口存在').toBe(true)

    const files = collectGraph(entry)
    expect(files.length).toBeGreaterThan(1)

    const offenders = files.filter(file => {
      const source = fs.readFileSync(file, 'utf8')
      return /["']node:[^"']+["']/.test(source)
    })
    expect(offenders, `runtime 模块图触及 node: 内建的文件：${offenders.join(', ')}`).toEqual([])
  })

  it('从 ./runtime 出发的模块图不引入全量 shiki 入口或 WASM 引擎', () => {
    const entry = fs.existsSync(RUNTIME_ENTRY) ? RUNTIME_ENTRY : RUNTIME_ENTRY.replace(/\.ts$/, '.mts')
    const files = collectGraph(entry)

    const offenders = files.filter(file => {
      const source = fs.readFileSync(file, 'utf8')
      return (
        /(?:from|import)\s*["']shiki["']/.test(source) ||
        /(?:from|import)\s*["']shiki\/(?:wasm|engine\/oniguruma)["']/.test(source) ||
        /(?:from|import)\s*["']\.\/highlight["']/.test(source)
      )
    })
    expect(offenders, `runtime 模块图触及全量 shiki 或 WASM 引擎的文件：${offenders.join(', ')}`).toEqual([])
  })
})
