import { definePlugin } from '@greypan/js-kit'
// @vitest-environment jsdom
import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { type ClientPluginContext, defineSandboxClient, mountSandboxClient, type SandboxClientHandle } from '../client'

describe('client/core & mountSandboxClient', () => {
  const handles: SandboxClientHandle[] = []

  afterEach(() => {
    while (handles.length > 0) {
      handles.pop()?.dispose()
    }
    document.head.innerHTML = ''
    document.body.innerHTML = ''
    delete document.documentElement.dataset.theme
    vi.restoreAllMocks()
  })

  it('快照 URL 参数免疫 pushState，且延迟至 loader/execute 完成后再发送 ready（loading 期 sync 不提前回发 ready）', async () => {
    window.history.replaceState({}, '', '/__codeblock-sandbox.html?id=js-kit%2Fdemo1&theme=dark&instance=sb-99')
    const sent: Array<{ type: string; instance: string }> = []
    vi.spyOn(window, 'parent', 'get').mockReturnValue(
      fromPartial({
        postMessage: (msg: { type: string; instance: string }) => sent.push(msg)
      })
    )

    let resolveLoader!: () => void
    const loaderPromise = new Promise<void>(resolve => {
      resolveLoader = resolve
    })

    const mountPromise = mountSandboxClient({
      'js-kit/demo1': async () => {
        window.history.pushState({ step: 1 }, '', '/step-1?foo=bar')
        await loaderPromise
      }
    })

    // 加载期间：主题已应用，但尚未发送 ready
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(sent.some(m => m.type === 'codeblock-sandbox:ready')).toBe(false)

    // 加载期间收到 sync，不得提前回发 ready
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        source: window.parent,
        data: { type: 'codeblock-sandbox:sync', instance: 'sb-99' }
      })
    )
    expect(sent.some(m => m.type === 'codeblock-sandbox:ready')).toBe(false)

    // 完成 loader 后发送 ready，且后续 sync 使用快照 instance 回发 ready
    resolveLoader()
    const handle = await mountPromise
    handles.push(handle)

    expect(sent.filter(m => m.type === 'codeblock-sandbox:ready')).toHaveLength(1)
    expect(sent.at(-1)).toMatchObject({ type: 'codeblock-sandbox:ready', instance: 'sb-99' })

    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        source: window.parent,
        data: { type: 'codeblock-sandbox:sync', instance: 'sb-99' }
      })
    )
    expect(sent.filter(m => m.type === 'codeblock-sandbox:ready')).toHaveLength(2)

    handle.dispose()
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        source: window.parent,
        data: { type: 'codeblock-sandbox:sync', instance: 'sb-99' }
      })
    )
    expect(sent.filter(m => m.type === 'codeblock-sandbox:ready')).toHaveLength(2)
  })

  it('防御 manifest 原型链穿透（?id=toString 报 unknown module）', async () => {
    window.history.replaceState({}, '', '/__codeblock-sandbox.html?id=toString&theme=light&instance=sb-100')
    const sent: unknown[] = []
    vi.spyOn(window, 'parent', 'get').mockReturnValue(
      fromPartial({
        postMessage: (msg: unknown) => sent.push(msg)
      })
    )

    const handle = await mountSandboxClient({}, { renderDefaultError: false })
    handles.push(handle)

    expect(sent).toEqual([
      {
        type: 'codeblock-sandbox:error',
        instance: 'sb-100',
        message: 'Sandbox error: unknown module "toString".',
        height: 0
      }
    ])

    // error 态收到 sync 回发带 message 的 error
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        source: window.parent,
        data: { type: 'codeblock-sandbox:sync', instance: 'sb-100' }
      })
    )
    expect(sent.at(-1)).toMatchObject({
      type: 'codeblock-sandbox:error',
      instance: 'sb-100',
      message: 'Sandbox error: unknown module "toString".'
    })
  })

  it('加载期异步错误不被后续 loader resolve 覆写为 ready，且支持自定义样式与 execute 钩子', async () => {
    window.history.replaceState(
      {},
      '',
      '/__codeblock-sandbox.html?id=custom%2Fdemo&theme=light&instance=sb-101&mode=compact'
    )
    const sent: Array<{ type: string; message?: string }> = []
    vi.spyOn(window, 'parent', 'get').mockReturnValue(
      fromPartial({
        postMessage: (msg: { type: string; message?: string }) => sent.push(msg)
      })
    )

    const root = document.createElement('div')
    document.body.append(root)
    const themes: string[] = []
    let capturedMode: string | null = null

    const handle = await mountSandboxClient(
      {
        'custom/demo': async () => {
          window.dispatchEvent(new ErrorEvent('error', { error: new Error('async boom'), message: 'async boom' }))
          return {
            default: (el: HTMLElement) => {
              el.textContent = 'mounted'
            }
          }
        }
      },
      {
        injectBaseStyle: false,
        extraStyle: '.custom { color: red; }',
        mountElement: root,
        renderDefaultError: false,
        onThemeChange: theme => themes.push(theme),
        execute: (mod, ctx) => {
          capturedMode = ctx.params.get('mode')
          const fn = (mod as { default: (el: HTMLElement) => void }).default
          fn(ctx.container)
        }
      }
    )
    handles.push(handle)

    expect(document.getElementById('codeblock-sandbox-base-style')).toBeNull()
    expect(document.getElementById('codeblock-sandbox-extra-style')?.textContent).toBe('.custom { color: red; }')
    expect(capturedMode).toBe('compact')
    expect(themes).toEqual(['light'])
    expect(sent.some(m => m.type === 'codeblock-sandbox:ready')).toBe(false)
    expect(sent.at(-1)).toMatchObject({ type: 'codeblock-sandbox:error', message: 'async boom' })
  })

  it('withClientConsoleBridge 支持 console=1 自动协商、重入透传、异常隔离与引用相等还原，consoleBridge:false 强制禁用', async () => {
    const origLog = console.log
    const origSpy = vi.spyOn(console, 'log').mockImplementation(() => {})

    // 1. URL 带 console=1 自动协商激活
    window.history.replaceState({}, '', '/__codeblock-sandbox.html?id=demo&theme=light&instance=sb-102&console=1')
    const sent: Array<{ type: string; entry?: { level: string; args: string[] } }> = []
    vi.spyOn(window, 'parent', 'get').mockReturnValue(
      fromPartial({
        postMessage: (msg: { type: string; entry?: { level: string; args: string[] } }) => sent.push(msg)
      })
    )

    const handle = await mountSandboxClient({
      demo: async () => {
        // 含重入 getter 的对象：序列化时再次调用 console.log，应直接透传原始 console 而不死循环
        const reentrant = {
          get trap() {
            console.log('reentrant-inner')
            return 'ok'
          }
        }
        console.log('outer', reentrant)
      }
    })
    handles.push(handle)

    const consoleMsgs = sent.filter(m => m.type === 'codeblock-sandbox:console')
    expect(consoleMsgs).toHaveLength(1)
    expect(consoleMsgs[0]?.entry?.level).toBe('log')
    expect(consoleMsgs[0]?.entry?.args[0]).toBe('outer')
    expect(origSpy).toHaveBeenCalledWith('reentrant-inner')

    // 若第三方覆写了 console.log，dispose 时校验引用相等，不误覆盖第三方包装
    const thirdParty = () => {}
    console.log = thirdParty
    handle.dispose()
    expect(console.log).toBe(thirdParty)

    // 恢复正常引用后测试标准还原 + consoleBridge: false 强制禁用
    console.log = origSpy
    const handleDisabled = await mountSandboxClient(
      {
        demo: async () => {
          console.log('should-not-bridge')
        }
      },
      { consoleBridge: false }
    )
    handles.push(handleDisabled)
    expect(sent.filter(m => m.type === 'codeblock-sandbox:console')).toHaveLength(1)

    console.log = origLog
  })

  it('defineSandboxClient 支持自定义 definePlugin 组合与 LIFO 清理', async () => {
    window.history.replaceState({}, '', '/__codeblock-sandbox.html?id=demo&theme=light&instance=sb-103')
    vi.spyOn(window, 'parent', 'get').mockReturnValue(
      fromPartial({
        postMessage: () => {}
      })
    )

    const cleanups: string[] = []
    const withTag = definePlugin<{ tag: () => string }, ClientPluginContext>(ctx => {
      ctx.onDispose(() => cleanups.push('tag'))
      return { tag: () => `${ctx.getId()}:${ctx.getInstance()}` }
    })
    const withExtra = definePlugin<{ extra: () => string }, ClientPluginContext>(() => ({
      extra: () => 'ok'
    }))

    const client = await defineSandboxClient({ demo: async () => {} })
      .use(withTag)
      .use(withExtra)
      .start()
    handles.push(client)

    expect(client.tag()).toBe('demo:sb-103')
    expect(client.extra()).toBe('ok')
    expect('postToHost' in client).toBe(false)
    client.dispose()
    expect(cleanups).toEqual(['tag'])

    // 同时存在于 pluginContext 的核心方法（getTheme / notifyResize）禁止遮蔽，且抛错时释放已注册监听与前序插件资源
    const addSpy = vi.spyOn(window, 'addEventListener')
    const removeSpy = vi.spyOn(window, 'removeEventListener')
    const leakedCleanups: string[] = []
    const beforeFailure = definePlugin<{ ok: () => boolean }, ClientPluginContext>(ctx => {
      ctx.onDispose(() => leakedCleanups.push('cleaned'))
      return { ok: () => true }
    })
    const shadowGetTheme = definePlugin<{ getTheme: () => string }, ClientPluginContext>(() => ({
      getTheme: () => 'dark'
    }))
    await expect(
      defineSandboxClient({ demo: async () => {} })
        .use(beforeFailure)
        .use(shadowGetTheme)
        .start()
    ).rejects.toThrow(/shadow core method/)
    expect(leakedCleanups).toEqual(['cleaned'])
    expect(removeSpy.mock.calls.length).toBeGreaterThanOrEqual(addSpy.mock.calls.length)
  })

  it('自定义 mountElement 在 injectBaseStyle 启用时保留内边距标记并在 dispose 时清理', async () => {
    window.history.replaceState({}, '', '/__codeblock-sandbox.html?id=demo&theme=dark&instance=sb-104')
    vi.spyOn(window, 'parent', 'get').mockReturnValue(
      fromPartial({
        postMessage: () => {}
      })
    )

    // 情况 1：mountElement 外层无 web-ui-theme
    const customMount = document.createElement('div')
    document.body.append(customMount)

    const handle1 = await mountSandboxClient({ demo: async () => {} }, { mountElement: customMount })
    handles.push(handle1)

    const createdTheme = customMount.closest('web-ui-theme')
    expect(createdTheme?.getAttribute('appearance')).toBe('dark')
    expect(customMount.hasAttribute('data-codeblock-sandbox-root')).toBe(true)
    expect(document.getElementById('codeblock-sandbox-base-style')?.textContent).toContain(
      '[data-codeblock-sandbox-root]'
    )

    handle1.dispose()
    expect(customMount.hasAttribute('data-codeblock-sandbox-root')).toBe(false)
    expect(customMount.parentElement).toBe(document.body)
    expect(document.querySelector('web-ui-theme')).toBeNull()

    // 情况 2：mountElement 已位于外层 web-ui-theme 内
    const outerTheme = document.createElement('web-ui-theme')
    const innerMount = document.createElement('div')
    outerTheme.append(innerMount)
    document.body.append(outerTheme)

    const handle2 = await mountSandboxClient({ demo: async () => {} }, { mountElement: innerMount })
    handles.push(handle2)

    expect(outerTheme.getAttribute('appearance')).toBe('dark')
    expect(innerMount.hasAttribute('data-codeblock-sandbox-root')).toBe(true)

    handle2.dispose()
    expect(innerMount.hasAttribute('data-codeblock-sandbox-root')).toBe(false)
    expect(innerMount.parentElement).toBe(outerTheme)
  })
  it('默认引入 web-ui-theme 并在复用预置 <web-ui-theme> 时保留且在 dispose 后还原原有属性', async () => {
    window.history.replaceState({}, '', '/__codeblock-sandbox.html?id=demo&theme=dark&instance=sb-105')
    vi.spyOn(window, 'parent', 'get').mockReturnValue(
      fromPartial({
        postMessage: () => {}
      })
    )

    expect(customElements.get('web-ui-theme')).toBeDefined()

    const preTheme = document.createElement('web-ui-theme')
    preTheme.id = 'codeblock-sandbox-theme'
    preTheme.setAttribute('appearance', 'light')
    const preRoot = document.createElement('div')
    preRoot.id = 'codeblock-sandbox-root'
    preTheme.append(preRoot)
    document.body.append(preTheme)

    const handle = await mountSandboxClient({ demo: async () => {} })
    handles.push(handle)

    expect(document.querySelectorAll('web-ui-theme')).toHaveLength(1)
    expect(preTheme.getAttribute('appearance')).toBe('dark')
    expect(preTheme.hasAttribute('no-reveal')).toBe(true)

    handle.dispose()
    expect(document.getElementById('codeblock-sandbox-theme')).toBe(preTheme)
    expect(document.getElementById('codeblock-sandbox-root')).toBe(preRoot)
    expect(preTheme.getAttribute('appearance')).toBe('light')
    expect(preTheme.hasAttribute('no-reveal')).toBe(false)
  })
  it('injectBaseStyle: false 无预置容器且未开启 wrapBodyContent 时保持 container 为 document.body', async () => {
    window.history.replaceState({}, '', '/__codeblock-sandbox.html?id=demo&theme=light&instance=sb-105b')
    vi.spyOn(window, 'parent', 'get').mockReturnValue(
      fromPartial({
        postMessage: () => {}
      })
    )

    let mountedContainer: HTMLElement | null = null
    const handle = await mountSandboxClient(
      {
        demo: async () => {}
      },
      {
        injectBaseStyle: false,
        execute: (_mod, ctx) => {
          mountedContainer = ctx.container
        }
      }
    )
    handles.push(handle)

    expect(mountedContainer).toBe(document.body)
    expect(document.getElementById('codeblock-sandbox-theme')).toBeNull()
    expect(document.getElementById('codeblock-sandbox-root')).toBeNull()
    handle.dispose()
  })
  it('injectBaseStyle: false 仍同步预置 <web-ui-theme> 并将异步 body 追加归拢到根节点', async () => {
    window.history.replaceState({}, '', '/__codeblock-sandbox.html?id=demo&theme=dark&instance=sb-106')
    vi.spyOn(window, 'parent', 'get').mockReturnValue(
      fromPartial({
        postMessage: () => {}
      })
    )

    const preTheme = document.createElement('web-ui-theme')
    preTheme.id = 'codeblock-sandbox-theme'
    const preRoot = document.createElement('div')
    preRoot.id = 'codeblock-sandbox-root'
    preTheme.append(preRoot)
    document.body.append(preTheme)

    const handle = await mountSandboxClient({ demo: async () => {} }, { injectBaseStyle: false })
    handles.push(handle)

    expect(document.getElementById('codeblock-sandbox-base-style')).toBeNull()
    expect(preTheme.getAttribute('appearance')).toBe('dark')

    const lateEl = document.createElement('div')
    lateEl.textContent = 'late-node'
    document.body.append(lateEl)
    await new Promise(r => setTimeout(r, 20))
    expect(lateEl.parentElement).toBe(preRoot)

    handle.dispose()
  })
})
