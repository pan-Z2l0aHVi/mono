import { definePlugin } from '@greypan/js-kit'
// @vitest-environment jsdom
import { fromAny, fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import {
  createSandboxHost,
  defineSandboxHost,
  type HostPluginContext,
  withAutoHeight,
  withHostConsoleBridge
} from '../index'

function createFakeFrame() {
  const posted: Array<{ message: unknown; origin: string }> = []
  const listeners = new Map<string, Set<EventListener>>()
  const fakeWindow = fromPartial<Window>({
    postMessage: (message: unknown, origin: string) => {
      posted.push({ message, origin })
    }
  })

  const frame = {
    contentWindow: fakeWindow,
    style: { height: '' },
    addEventListener(type: string, listener: EventListener) {
      let set = listeners.get(type)
      if (!set) {
        set = new Set()
        listeners.set(type, set)
      }
      set.add(listener)
    },
    removeEventListener(type: string, listener: EventListener) {
      listeners.get(type)?.delete(listener)
    },
    dispatchLoad() {
      for (const listener of listeners.get('load') ?? []) {
        listener(new Event('load'))
      }
    },
    listenerCount(type: string) {
      return listeners.get(type)?.size ?? 0
    }
  }

  return {
    frame: fromAny<HTMLIFrameElement, unknown>(frame),
    raw: frame,
    window: fakeWindow,
    posted
  }
}

describe('host/core & attach', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('attach 持久监听 load、立即发送 sync、首帧同步高度、令牌校验防误杀新帧并在 dispose 后幂等', () => {
    const host = createSandboxHost({
      baseUrl: '/docs/',
      sandboxId: 'js-kit/abc123',
      initialTheme: 'light',
      defaultHeight: 80,
      minHeight: 32,
      maxHeight: 1000,
      sandboxHtmlFile: '/nested/sandbox.html',
      params: { locale: 'en', id: 'evil', console: '0' }
    })

    const initial = host.getSnapshot()
    expect(initial.reloadKey).toBe(0)
    expect(initial.height).toBe(80)
    expect(initial.status).toBe('loading')
    expect(initial.src).toMatch(/^\/docs\/nested\/sandbox\.html\?locale=en&id=js-kit%2Fabc123&theme=light&instance=sb-/)

    const initialInstance = new URL(initial.src, 'https://example.com').searchParams.get('instance')!
    const f1 = createFakeFrame()
    const detach1 = host.attach(f1.frame)

    // 挂载瞬间：withAutoHeight 立即同步高度，且立即发出 sync 握手并挂载持久 load 监听
    expect(f1.raw.style.height).toBe('80px')
    expect(f1.raw.listenerCount('load')).toBe(1)
    expect(f1.posted).toEqual([
      {
        message: { type: 'codeblock-sandbox:sync', instance: initialInstance },
        origin: window.location.origin
      }
    ])

    // 持久 load 监听（不使用 once）：多次 load 均能触发 sync 兜底
    f1.raw.dispatchLoad()
    f1.raw.dispatchLoad()
    expect(f1.posted).toHaveLength(3)

    // 加载期切换主题：立即发送到已挂载 frame
    host.setTheme('dark')
    expect(f1.posted.at(-1)).toEqual({
      message: { type: 'codeblock-sandbox:theme', instance: initialInstance, theme: 'dark' },
      origin: window.location.origin
    })

    // 伪造 origin 或错误 instance 必须被忽略
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: 'https://evil.example',
        source: f1.window,
        data: { type: 'codeblock-sandbox:ready', instance: initialInstance, height: 300 }
      })
    )
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        source: f1.window,
        data: { type: 'codeblock-sandbox:ready', instance: 'wrong', height: 300 }
      })
    )
    expect(host.getSnapshot().status).toBe('loading')

    // 合法 ready 握手：更新高度、同步 DOM 并补发当前主题兜底
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        source: f1.window,
        data: { type: 'codeblock-sandbox:ready', instance: initialInstance, height: 210.2 }
      })
    )
    expect(host.getSnapshot().status).toBe('ready')
    expect(host.getSnapshot().height).toBe(211)
    expect(f1.raw.style.height).toBe('211px')
    expect(f1.posted.at(-1)).toEqual({
      message: { type: 'codeblock-sandbox:theme', instance: initialInstance, theme: 'dark' },
      origin: window.location.origin
    })

    // 换帧 f2 时自动解绑 f1，旧 detach1 调用不得误杀 f2
    const f2 = createFakeFrame()
    const detach2 = host.attach(f2.frame)
    expect(f1.raw.listenerCount('load')).toBe(0)
    expect(f2.raw.listenerCount('load')).toBe(1)
    expect(f2.raw.style.height).toBe('211px')

    detach1()
    expect(f2.raw.listenerCount('load')).toBe(1)

    // dispose 先清理 f2，之后 detach2 与二次 attach 均严格幂等无副作用
    host.dispose()
    expect(f2.raw.listenerCount('load')).toBe(0)
    detach2()
    const f3 = createFakeFrame()
    const detach3 = host.attach(f3.frame)
    expect(f3.raw.listenerCount('load')).toBe(0)
    detach3()
  })

  it('defineSandboxHost 支持强类型插件扩展、禁止遮蔽核心方法与重名冲突，且不泄漏内部原语', () => {
    const withPing = definePlugin<{ ping: () => string }, HostPluginContext>(ctx => ({
      ping: () => `pong:${ctx.getInstance()}`
    }))

    // 多插件链式组合（前序插件导出扩展方法后挂载后序插件）不得误报冲突
    const host = defineSandboxHost({ sandboxId: 'demo' })
      .use(withHostConsoleBridge())
      .use(withAutoHeight())
      .use(withPing)
      .make()
    expect(host.ping()).toMatch(/^pong:sb-/)
    expect(host.getLogs()).toEqual([])
    expect('patchSnapshot' in host).toBe(false)
    expect('postToFrame' in host).toBe(false)
    expect('onDispose' in host).toBe(false)

    const shadowReload = definePlugin<{ reload: () => void }, HostPluginContext>(() => ({
      reload: () => {}
    }))
    expect(() => defineSandboxHost({ sandboxId: 'demo' }).use(shadowReload).make()).toThrow(/shadow core method/)

    // 同时存在于 pluginContext 的核心方法（getSnapshot / subscribe）同样禁止遮蔽
    const shadowSnapshot = definePlugin<{ getSnapshot: () => unknown }, HostPluginContext>(() => ({
      getSnapshot: () => ({})
    }))
    expect(() => defineSandboxHost({ sandboxId: 'demo' }).use(shadowSnapshot).make()).toThrow(/shadow core method/)

    const dup1 = definePlugin<{ ping: () => string }, HostPluginContext>(() => ({ ping: () => 'a' }))
    const dup2 = definePlugin<{ ping: () => string }, HostPluginContext>(() => ({ ping: () => 'b' }))
    expect(() => defineSandboxHost({ sandboxId: 'demo' }).use(dup1).use(dup2).make()).toThrow(/conflicts/)

    host.dispose()
  })

  it('onDispose LIFO 逆序执行且单条抛错不阻断后续清理', () => {
    const order: string[] = []
    const withCleanup = (label: string, shouldThrow = false) =>
      definePlugin<Record<never, never>, HostPluginContext>(ctx => {
        ctx.onDispose(() => {
          order.push(label)
          if (shouldThrow) throw new Error('cleanup boom')
        })
        return {}
      })

    const host = defineSandboxHost({ sandboxId: 'demo' })
      .use(withCleanup('first'))
      .use(withCleanup('second', true))
      .use(withCleanup('third'))
      .make()

    expect(() => host.dispose()).not.toThrow()
    expect(order).toEqual(['third', 'second', 'first'])
  })
})

describe('host/plugins (withLoadTimeout & withHostConsoleBridge)', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('withLoadTimeout 在 attach 后计时、超时锁定当前 instance、reload 后重置，且忽略非法 ms 与终态重复 attach', () => {
    vi.useFakeTimers()

    // 非法 ms（0 / NaN）不启用超时
    const noTimeoutHost = createSandboxHost({ sandboxId: 'demo', loadTimeout: Number.NaN })
    const f0 = createFakeFrame()
    noTimeoutHost.attach(f0.frame)
    vi.advanceTimersByTime(10_000)
    expect(noTimeoutHost.getSnapshot().status).toBe('loading')
    noTimeoutHost.dispose()

    const host = createSandboxHost({
      sandboxId: 'demo',
      loadTimeout: { ms: 500, message: 'Timed out' }
    })

    // 未 attach 不计时
    vi.advanceTimersByTime(1000)
    expect(host.getSnapshot().status).toBe('loading')

    const f1 = createFakeFrame()
    host.attach(f1.frame)
    const inst1 = new URL(host.getSnapshot().src, 'https://example.com').searchParams.get('instance')!

    vi.advanceTimersByTime(500)
    expect(host.getSnapshot().status).toBe('error')
    expect(host.getSnapshot().errorMessage).toBe('Timed out')

    // 超时锁定：晚到的 ready / resize / error 均被忽略
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        source: f1.window,
        data: { type: 'codeblock-sandbox:ready', instance: inst1, height: 300 }
      })
    )
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        source: f1.window,
        data: { type: 'codeblock-sandbox:error', instance: inst1, message: 'late error' }
      })
    )
    expect(host.getSnapshot().status).toBe('error')
    expect(host.getSnapshot().errorMessage).toBe('Timed out')

    // reload 生成新 instance 并重启计时
    host.reload()
    const inst2 = new URL(host.getSnapshot().src, 'https://example.com').searchParams.get('instance')!
    expect(host.getSnapshot().status).toBe('loading')

    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        source: f1.window,
        data: { type: 'codeblock-sandbox:ready', instance: inst2, height: 180 }
      })
    )
    expect(host.getSnapshot().status).toBe('ready')

    // ready 态重复 attach 不重启计时器
    host.attach(f1.frame)
    vi.advanceTimersByTime(1000)
    expect(host.getSnapshot().status).toBe('ready')

    host.dispose()
  })

  it('withHostConsoleBridge 首帧注入 console=1、独立日志通道不触发 snapshot 订阅、支持上限截断与 reload 清空', () => {
    const received: string[] = []
    const host = createSandboxHost({
      sandboxId: 'demo',
      consoleBridge: {
        maxEntries: 2,
        onConsole: entry => received.push(`${entry.level}:${entry.args.join(' ')}`)
      }
    })

    expect(new URL(host.getSnapshot().src, 'https://example.com').searchParams.get('console')).toBe('1')

    const frame = createFakeFrame()
    host.attach(frame.frame)
    const inst = new URL(host.getSnapshot().src, 'https://example.com').searchParams.get('instance')!

    const snapshotChanges = vi.fn<() => void>()
    const logChanges = vi.fn<() => void>()
    host.subscribe(snapshotChanges)
    host.subscribeLogs(logChanges)

    for (const [idx, msg] of ['one', 'two', 'three'].entries()) {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: window.location.origin,
          source: frame.window,
          data: {
            type: 'codeblock-sandbox:console',
            instance: inst,
            entry: { level: 'log', args: [msg], timestamp: idx + 1 }
          }
        })
      )
    }

    expect(snapshotChanges).not.toHaveBeenCalled()
    expect(logChanges).toHaveBeenCalledTimes(3)
    expect(received).toEqual(['log:one', 'log:two', 'log:three'])
    expect(host.getLogs().map(item => item.args[0])).toEqual(['two', 'three'])

    host.reload()
    expect(host.getLogs()).toEqual([])
    expect(logChanges).toHaveBeenCalledTimes(4)

    host.dispose()
  })

  it('插件组合抛错时释放已注册的全局 message 监听与前序插件资源', () => {
    const addSpy = vi.spyOn(window, 'addEventListener')
    const removeSpy = vi.spyOn(window, 'removeEventListener')
    const cleanups: string[] = []

    const beforeFailure = definePlugin<{ ok: () => boolean }, HostPluginContext>(ctx => {
      ctx.onDispose(() => cleanups.push('cleaned'))
      return { ok: () => true }
    })
    const shadowSubscribe = definePlugin<{ subscribe: () => () => void }, HostPluginContext>(() => ({
      subscribe: () => () => {}
    }))

    expect(() => defineSandboxHost({ sandboxId: 'demo' }).use(beforeFailure).use(shadowSubscribe).make()).toThrow(
      /shadow core method/
    )

    expect(cleanups).toEqual(['cleaned'])
    expect(removeSpy.mock.calls.filter(([type]) => type === 'message').length).toBe(
      addSpy.mock.calls.filter(([type]) => type === 'message').length
    )
    addSpy.mockRestore()
    removeSpy.mockRestore()
  })
})
