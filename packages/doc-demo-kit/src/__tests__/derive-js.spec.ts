import { describe, expect, it } from 'vite-plus/test'

import { deriveJsFromTs } from '../derive-js'

describe('deriveJsFromTs', () => {
  it('忽略非 ts 围栏与带 no-derive 标记的围栏', () => {
    expect(deriveJsFromTs({ lang: 'js', code: 'const a = 1' })).toEqual([])
    expect(deriveJsFromTs({ lang: 'bash', code: 'pnpm build' })).toEqual([])
    expect(deriveJsFromTs({ lang: 'ts', meta: 'no-derive', code: 'class Service { x = 1 }' })).toEqual([])
    expect(deriveJsFromTs({ lang: 'ts', meta: 'sandbox no-derive', code: 'const x: number = 1' })).toEqual([])
  })

  it('纯类型声明与纯注释擦除后返回空数组（自动豁免）', () => {
    const pureTypes = [
      "import type { Result } from '@greypan/js-kit/rust'",
      '',
      'export interface User {',
      '  id: string',
      '}',
      '',
      'type Id = User["id"]'
    ].join('\n')
    expect(deriveJsFromTs({ lang: 'ts', code: pureTypes })).toEqual([])
  })

  it('擦除混合类型导入、泛型、断言并保留段落空行与 2 空格无分号风格', () => {
    const tsCode = [
      "import { clamp, type NumericInput } from '@greypan/js-kit'",
      "import type { Result } from '@greypan/js-kit/rust'",
      '',
      '// --- 1. 核心 API 用法 ---',
      'function compute(val: number, items: readonly string[]): number {',
      '  const first = items[0]!',
      '  return clamp(val, 0, 100) + first.length',
      '}',
      '',
      "const value = compute(120 as const, ['a'])",
      'console.log(value)'
    ].join('\n')

    const result = deriveJsFromTs({ lang: 'ts', meta: 'sandbox', code: tsCode })
    expect(result).toHaveLength(1)
    expect(result[0]?.lang).toBe('js')
    expect(result[0]?.code).toBe(
      [
        "import { clamp } from '@greypan/js-kit'",
        '',
        '// --- 1. 核心 API 用法 ---',
        'function compute(val, items) {',
        '  const first = items[0]',
        '  return clamp(val, 0, 100) + first.length',
        '}',
        '',
        "const value = compute(120, ['a'])",
        'console.log(value)'
      ].join('\n')
    )
  })

  it('ASI 危险行前保守保留分号，且不破坏多插值多行模板字符串中的空行', () => {
    const tsCode = [
      'const x = 1',
      'const y = 2',
      'const msg = `head ${x}',
      '',
      'mid ${y}',
      '',
      'tail`',
      'const a: number = 1;',
      '[1, 2].forEach(n => console.log(n, msg))'
    ].join('\n')

    const result = deriveJsFromTs({ lang: 'ts', code: tsCode })
    expect(result).toHaveLength(1)
    expect(result[0]?.code).toContain('const a = 1;')
    expect(result[0]?.code).toContain('`head ${x}\n\nmid ${y}\n\ntail`')
    expect(result[0]?.code).not.toContain('__MDM_BLANK_LINE__')
  })
})
