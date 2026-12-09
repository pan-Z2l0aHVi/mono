import { describe, expect, it } from 'vite-plus/test'

import {
  buildSandboxSrc,
  clampSandboxHeight,
  hasSandboxFlag,
  isGuestMessage,
  isHostMessage,
  normalizeSandboxHtmlFile,
  parseSandboxParams,
  resolveSandboxId,
  serializeConsoleArgs
} from '../core'

describe('core/meta & url', () => {
  it('识别默认与自定义 sandbox 标记并派生沙箱 ID', () => {
    expect(hasSandboxFlag('ts sandbox')).toBe(true)
    expect(hasSandboxFlag('sandbox-other')).toBe(false)
    expect(hasSandboxFlag('ts live', 'live')).toBe(true)
    expect(hasSandboxFlag('ts [live]', '[live]')).toBe(true)
    expect(hasSandboxFlag('sandbox', '   ')).toBe(false)

    expect(resolveSandboxId('js-kit', './codeblock/abc.ts')).toBe('js-kit/abc')
    expect(resolveSandboxId('', './codeblock/abc.ts')).toBe('abc')
    expect(resolveSandboxId('js-kit', undefined)).toBeUndefined()
  })

  it('规范化 html 路径并保护保留查询参数不被覆盖', () => {
    expect(normalizeSandboxHtmlFile(undefined)).toBe('__codeblock-sandbox.html')
    expect(normalizeSandboxHtmlFile('/nested/frame.html')).toBe('nested/frame.html')

    const src = buildSandboxSrc({
      baseUrl: '/docs',
      sandboxHtmlFile: '/nested/frame.html',
      sandboxId: 'js-kit/demo',
      theme: 'dark',
      instance: 'sb-1',
      reservedParams: { console: '1' },
      extraParams: {
        locale: 'zh-CN',
        id: 'evil',
        theme: 'light',
        instance: 'evil',
        console: '0'
      }
    })

    expect(src).toBe('/docs/nested/frame.html?locale=zh-CN&id=js-kit%2Fdemo&theme=dark&instance=sb-1&console=1')

    const parsed = parseSandboxParams(src.slice(src.indexOf('?')))
    expect(parsed.id).toBe('js-kit/demo')
    expect(parsed.theme).toBe('dark')
    expect(parsed.instance).toBe('sb-1')
    expect(parsed.consoleEnabled).toBe(true)
    expect(parsed.params.get('locale')).toBe('zh-CN')
  })
})

describe('core/height', () => {
  it('保留非有限数与 min>max 守卫并钳制高度', () => {
    expect(clampSandboxHeight(10)).toBe(48)
    expect(clampSandboxHeight(5000)).toBe(2400)
    expect(clampSandboxHeight(Number.NaN)).toBe(48)
    expect(clampSandboxHeight(Number.POSITIVE_INFINITY, 60, 1000)).toBe(60)
    expect(clampSandboxHeight(120, 200, 100)).toBe(200)
    expect(clampSandboxHeight(150.2, 48, 2400)).toBe(151)
  })
})

describe('core/protocol', () => {
  it('严格校验 Host 与 Guest 消息并防御原型链污染', () => {
    expect(isHostMessage({ type: 'codeblock-sandbox:sync', instance: 'sb-1' })).toBe(true)
    expect(isHostMessage({ type: 'codeblock-sandbox:theme', instance: 'sb-1', theme: 'dark' })).toBe(true)
    expect(isHostMessage({ type: 'codeblock-sandbox:theme', instance: 'sb-1', theme: 'blue' })).toBe(false)

    expect(isGuestMessage({ type: 'codeblock-sandbox:ready', instance: 'sb-1', height: 120 })).toBe(true)
    expect(isGuestMessage({ type: 'codeblock-sandbox:ready', instance: 'sb-1', height: Number.NaN })).toBe(false)
    expect(
      isGuestMessage({
        type: 'codeblock-sandbox:console',
        instance: 'sb-1',
        entry: { level: 'warn', args: ['hello'], timestamp: 123 }
      })
    ).toBe(true)
    expect(
      isGuestMessage({
        type: 'codeblock-sandbox:console',
        instance: 'sb-1',
        entry: { level: 'toString', args: ['hello'], timestamp: 123 }
      })
    ).toBe(false)
    expect(
      isGuestMessage({
        type: 'codeblock-sandbox:console',
        instance: 'sb-1',
        entry: { level: 'log', args: [123], timestamp: 123 }
      })
    ).toBe(false)
  })
})

describe('core/console', () => {
  it('安全序列化特殊值、真环、共享引用、无原型对象与异常 Proxy，并按字符预算短路', () => {
    const shared = { ok: 1 }
    const circular: Record<string, unknown> = { name: 'root' }
    circular.self = circular

    const nullProto = Object.create(null) as Record<string, unknown>
    nullProto.a = 'x'

    const throwingProxy = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error('trap')
        }
      }
    )

    const result = serializeConsoleArgs([
      undefined,
      Symbol('tag'),
      42n,
      new Error('boom'),
      { p: shared, q: shared },
      circular,
      nullProto,
      throwingProxy
    ])

    expect(result[0]).toBe('undefined')
    expect(result[1]).toBe('Symbol(tag)')
    expect(result[2]).toBe('42n')
    expect(result[3]).toContain('Error: boom')
    expect(result[4]).toBe('{ p: { ok: 1 }, q: { ok: 1 } }')
    expect(result[5]).toContain('[Circular]')
    expect(result[6]).toBe('{ a: "x" }')
    expect(result[7]).toBe('[Unserializable]')

    // 字符预算与参数数量上限截断
    const huge = 'x'.repeat(2000)
    const truncated = serializeConsoleArgs([huge], { maxStringLength: 50 })
    expect(truncated[0]!.length).toBeLessThanOrEqual(51)
    expect(truncated[0]!.endsWith('…')).toBe(true)
  })
})
