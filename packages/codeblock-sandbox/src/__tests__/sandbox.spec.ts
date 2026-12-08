// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { mountSandboxClient } from '../client'
import { createSandboxController, hasSandboxFlag, resolveSandboxId } from '../index'

describe('hasSandboxFlag / resolveSandboxId', () => {
  it('精确识别独立 sandbox 标记并忽略无关前缀', () => {
    expect(hasSandboxFlag('sandbox')).toBe(true)
    expect(hasSandboxFlag('sandbox no-derive')).toBe(true)
    expect(hasSandboxFlag('ts sandbox')).toBe(true)
    expect(hasSandboxFlag('sandbox-other')).toBe(false)
    expect(hasSandboxFlag(undefined)).toBe(false)
  })

  it('从命名空间与相对路径派生唯一沙箱 ID', () => {
    expect(resolveSandboxId('js-kit', './codeblock/abc123.ts')).toBe('js-kit/abc123')
    expect(resolveSandboxId('', './codeblock/abc123.ts')).toBe('abc123')
    expect(resolveSandboxId('browser-kit', undefined)).toBeUndefined()
  })
})

describe('createSandboxController', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('构造初始 URL、校验消息源、处理双向握手与高度钳制，reload 重建新实例', () => {
    const controller = createSandboxController({
      baseUrl: '/docs/',
      sandboxId: 'js-kit/abc123',
      initialTheme: 'light',
      defaultHeight: 80
    })

    const initial = controller.getSnapshot()
    expect(initial.reloadKey).toBe(0)
    expect(initial.height).toBe(80)
    expect(initial.status).toBe('loading')
    expect(initial.src).toMatch(/^\/docs\/__codeblock-sandbox\.html\?id=js-kit%2Fabc123&theme=light&instance=sb-/)

    const initialInstance = new URL(initial.src, 'https://example.com').searchParams.get('instance')!
    const posted: Array<{ message: unknown; origin: string }> = []
    const fakeWindow = {
      postMessage: (message: unknown, origin: string) => {
        posted.push({ message, origin })
      }
    } as unknown as Window
    const fakeFrame = { contentWindow: fakeWindow } as unknown as HTMLIFrameElement

    controller.bindFrame(fakeFrame)
    expect(posted).toEqual([
      {
        message: { type: 'mdm-sandbox:sync', instance: initialInstance },
        origin: window.location.origin
      }
    ])

    // 伪造的 origin 或错误的 source / instance 必须被忽略
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: 'https://evil.example',
        source: fakeWindow,
        data: { type: 'mdm-sandbox:ready', instance: initialInstance, height: 300 }
      })
    )
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        source: fakeWindow,
        data: { type: 'mdm-sandbox:ready', instance: 'wrong-instance', height: 300 }
      })
    )
    expect(controller.getSnapshot().status).toBe('loading')

    // 合法 ready 握手：更新状态与高度，并立即回发当前主题
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        source: fakeWindow,
        data: { type: 'mdm-sandbox:ready', instance: initialInstance, height: 210.2 }
      })
    )
    expect(controller.getSnapshot().status).toBe('ready')
    expect(controller.getSnapshot().height).toBe(211)
    expect(posted.at(-1)).toEqual({
      message: { type: 'mdm-sandbox:theme', instance: initialInstance, theme: 'light' },
      origin: window.location.origin
    })

    // 主题切换同步
    controller.setTheme('dark')
    expect(posted.at(-1)).toEqual({
      message: { type: 'mdm-sandbox:theme', instance: initialInstance, theme: 'dark' },
      origin: window.location.origin
    })

    // 高度钳制
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        source: fakeWindow,
        data: { type: 'mdm-sandbox:resize', instance: initialInstance, height: 5000 }
      })
    )
    expect(controller.getSnapshot().height).toBe(2400)

    // reload 递增 reloadKey、换新 instance 且携带最新 theme
    controller.reload()
    const reloaded = controller.getSnapshot()
    expect(reloaded.reloadKey).toBe(1)
    expect(reloaded.status).toBe('loading')
    const reloadedParams = new URL(reloaded.src, 'https://example.com').searchParams
    expect(reloadedParams.get('theme')).toBe('dark')
    expect(reloadedParams.get('instance')).not.toBe(initialInstance)

    controller.dispose()
  })
})

describe('mountSandboxClient', () => {
  afterEach(() => {
    document.head.innerHTML = ''
    document.body.innerHTML = ''
    delete document.documentElement.dataset.theme
    vi.restoreAllMocks()
  })

  it('在启动时快照 URL 参数，pushState 改写 query 后仍使用原 instance', async () => {
    window.history.replaceState({}, '', '/__codeblock-sandbox.html?id=js-kit%2Fdemo1&theme=dark&instance=sb-99')
    const sent: unknown[] = []
    vi.spyOn(window, 'parent', 'get').mockReturnValue({
      postMessage: (msg: unknown) => sent.push(msg)
    } as unknown as Window)

    let executed = false
    await mountSandboxClient({
      'js-kit/demo1': async () => {
        executed = true
        window.history.pushState({ step: 1 }, '', '/step-1?foo=bar')
      }
    })

    expect(executed).toBe(true)
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(sent[0]).toMatchObject({ type: 'mdm-sandbox:ready', instance: 'sb-99' })

    // 即使 location.search 已被 pushState 清空，收到 sync 仍用原 instance 回报
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        source: window.parent,
        data: { type: 'mdm-sandbox:sync', instance: 'sb-99' }
      })
    )
    expect(sent.at(-1)).toMatchObject({ type: 'mdm-sandbox:ready', instance: 'sb-99' })
  })
})
