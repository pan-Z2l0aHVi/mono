import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { defineHistoryNav, type HistoryNav } from '..'
import { cloneState, createHistoryStack, type HistorySnapshot, jsonSafe } from '../stack'

const NS = 'history-nav-test'

function waitPopstate() {
  return new Promise<void>(resolve => {
    window.addEventListener('popstate', () => resolve(), { once: true })
  })
}

function waitHashchange() {
  return new Promise<void>(resolve => {
    window.addEventListener('hashchange', () => resolve(), { once: true })
  })
}

describe('history-nav 测试', () => {
  let nav: HistoryNav

  beforeEach(() => {
    nav?.dispose()
    window.history.replaceState(null, '', window.location.pathname + window.location.search)
    sessionStorage.clear()
    nav = defineHistoryNav({ namespace: NS })
  })

  afterEach(() => {
    nav?.dispose()
    vi.restoreAllMocks()
  })

  it('初始栈只有一个当前条目且双向都不可走', () => {
    expect(nav.canGoBack).toBe(false)
    expect(nav.canGoForward).toBe(false)
    expect(nav.entries()).toHaveLength(1)
    expect(nav.currentEntry?.url).toBe(window.location.href)
    expect(nav.currentEntry?.index).toBe(0)
  })

  it('push 后可后退，back 到栈底后 canGoBack 归零、canGoForward 置起', async () => {
    window.history.pushState({}, '', '#/a')
    expect(nav.canGoBack).toBe(true)
    expect(nav.canGoForward).toBe(false)
    expect(nav.currentEntry?.url).toContain('#/a')

    window.history.pushState({}, '', '#/b')
    expect(nav.entries()).toHaveLength(3)

    const back1 = waitPopstate()
    window.history.back()
    await back1
    expect(nav.currentEntry?.url).toContain('#/a')
    expect(nav.canGoBack).toBe(true)
    expect(nav.canGoForward).toBe(true)

    const back2 = waitPopstate()
    window.history.back()
    await back2
    expect(nav.currentEntry?.url).toBe(window.location.href)
    expect(nav.canGoBack).toBe(false)
    expect(nav.canGoForward).toBe(true)
  })

  it('forward 回到前进方向', async () => {
    window.history.pushState({}, '', '#/f1')

    const back = waitPopstate()
    window.history.back()
    await back
    expect(nav.canGoForward).toBe(true)

    const forward = waitPopstate()
    window.history.forward()
    await forward
    expect(nav.currentEntry?.url).toContain('#/f1')
    expect(nav.canGoForward).toBe(false)
  })

  it('重复 push 同一 URL 仍产生独立 entry', () => {
    window.history.pushState({}, '', '#/dup')
    window.history.pushState({}, '', '#/dup')
    const entries = nav.entries()

    expect(entries).toHaveLength(3)
    expect(entries[1].url).toBe(entries[2].url)
    expect(nav.canGoBack).toBe(true)
  })

  it('replaceState 不新增条目，state 被替换', () => {
    window.history.pushState({ v: 1 }, '', '#/r1')
    const before = nav.currentEntry

    window.history.replaceState({ v: 2 }, '', '#/r2')

    expect(nav.entries()).toHaveLength(2)
    expect(nav.currentEntry?.url).toContain('#/r2')
    expect(nav.currentEntry?.getState()).toEqual({ v: 2 })
    expect(nav.currentEntry?.id).toBe(before?.id)
  })

  it('currententrychange 携带来源与导航类型', async () => {
    const events: Array<{ type: string; fromUrl: string | null }> = []
    nav.onCurrentEntryChange(e => {
      events.push({ type: e.navigationType, fromUrl: e.from?.url ?? null })
    })

    window.history.pushState({}, '', '#/e1')
    expect(events[0]).toEqual({ type: 'push', fromUrl: nav.entries()[0].url })

    window.history.replaceState({}, '', '#/e2')
    expect(events[1].type).toBe('replace')
    expect(events[1].fromUrl).toContain('#/e1')

    const popped = waitPopstate()
    window.history.back()
    await popped
    expect(events[2].type).toBe('traverse')
    expect(events[2].fromUrl).toContain('#/e2')
  })

  it('地址栏直接改 hash 同样被识别为新条目', async () => {
    const popped = waitPopstate()
    window.location.hash = '#/typed'
    await popped

    expect(nav.entries()).toHaveLength(2)
    expect(nav.currentEntry?.url).toContain('#/typed')
    expect(nav.canGoBack).toBe(true)
  })

  it('一次 fragment 导航只派发一条 currententrychange', async () => {
    const changes: string[] = []
    nav.onCurrentEntryChange(e => changes.push(e.navigationType))

    const first = waitHashchange()
    window.location.hash = '#/h1'
    await first
    expect(nav.currentEntry?.url).toContain('#/h1')

    const second = waitHashchange()
    window.location.hash = '#/h2'
    await second

    expect(nav.entries()).toHaveLength(3)
    expect(changes).toEqual(['push', 'push'])
  })

  it('dispose 后重新实例化从 sessionStorage 恢复整条栈', () => {
    window.history.pushState({}, '', '#/p1')
    window.history.pushState({}, '', '#/p2')

    nav.dispose()
    const nav2 = defineHistoryNav({ namespace: NS })

    expect(nav2.entries()).toHaveLength(3)
    expect(nav2.currentEntry?.url).toContain('#/p2')
    expect(nav2.canGoBack).toBe(true)
    expect(nav2.canGoForward).toBe(false)
    nav2.dispose()
  })

  it('dispose 还原原生 history 方法，且支持恢复安装前的第三方自有 patch', () => {
    nav.dispose()
    const protoPush = window.history.pushState
    const priorPatch = vi.fn<History['pushState']>(function (this: History, ...args: Parameters<History['pushState']>) {
      return protoPush.apply(this, args)
    })
    window.history.pushState = priorPatch as History['pushState']

    try {
      nav = defineHistoryNav({ namespace: NS })
      expect(window.history.pushState).not.toBe(priorPatch)

      nav.dispose()
      // 必须还原到安装前的第三方 patch，而不是 delete 回原型方法
      expect(window.history.pushState).toBe(priorPatch)
    } finally {
      delete (window.history as unknown as Record<string, unknown>).pushState
    }
  })

  it('链式 monkey-patch：下游第三方在 history-nav 之后 patch 时，dispose 不覆盖下游且退化为纯透传', () => {
    const downstreamCalls: string[] = []
    const navWrappedPush = window.history.pushState
    const downstreamPush: History['pushState'] = function (this: History, data, unused, url) {
      downstreamCalls.push(String(url ?? ''))
      return navWrappedPush.apply(this, [data, unused, url])
    }
    window.history.pushState = downstreamPush

    try {
      const listener = vi.fn<() => void>()
      nav.onCurrentEntryChange(listener)

      nav.dispose()
      // 严禁覆写下游 patch
      expect(window.history.pushState).toBe(downstreamPush)

      // 再次调用 pushState：下游仍正常工作、不会抛 Illegal invocation，已销毁实例不再记录
      window.history.pushState({}, '', '#/after-dispose')
      expect(downstreamCalls).toEqual(['#/after-dispose'])
      expect(listener).not.toHaveBeenCalled()
    } finally {
      delete (window.history as unknown as Record<string, unknown>).pushState
    }
  })

  it('单例：无参调用静默返回同一实例，显式传入不同 namespace 时告警并返回同一实例', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    expect(defineHistoryNav()).toBe(nav)
    expect(warnSpy).not.toHaveBeenCalled()

    expect(defineHistoryNav({ namespace: NS })).toBe(nav)
    expect(warnSpy).not.toHaveBeenCalled()

    expect(defineHistoryNav({ namespace: 'other' })).toBe(nav)
    expect(warnSpy).toHaveBeenCalledTimes(1)
  })

  describe('createHistoryStack 纯状态机边界', () => {
    it('hydrate 在快照 URL 不匹配时回退为单条目初始栈', () => {
      const persisted: HistorySnapshot[] = []
      const stack = createHistoryStack({
        initialUrl: 'https://example.com/current',
        initialState: { fresh: true },
        getCurrentState: () => ({ fresh: true }),
        readSnapshot: () => ({
          stack: [{ id: '1', key: 'k1', url: 'https://example.com/stale', state: null }],
          index: 0
        }),
        writeSnapshot: s => persisted.push(s)
      })

      expect(stack.entries()).toHaveLength(1)
      expect(stack.currentEntry?.url).toBe('https://example.com/current')
      expect(persisted).toHaveLength(0)
    })

    it('空栈 replace 退化为 push，jsonSafe 过滤不可序列化值，cloneState 双失败返回原引用', () => {
      let currentState: unknown = null
      const snapshots: HistorySnapshot[] = []
      const stack = createHistoryStack({
        initialUrl: 'https://example.com/',
        initialState: null,
        getCurrentState: () => currentState,
        readSnapshot: () => null,
        writeSnapshot: s => snapshots.push(s)
      })

      stack.reset()
      const circular: Record<string, unknown> = {}
      circular.self = circular
      currentState = circular

      stack.replace('https://example.com/recovered', circular)
      expect(stack.entries()).toHaveLength(1)
      expect(stack.currentEntry?.url).toBe('https://example.com/recovered')
      expect(snapshots[snapshots.length - 1]?.stack[0].state).toBeUndefined()
      expect(jsonSafe(circular)).toBeUndefined()
      const nonCloneable = { fn: () => {}, big: 1n }
      expect(cloneState(nonCloneable)).toBe(nonCloneable)
    })

    it('traverse 对相同 URL 返回 null，对未知 URL 截断前进分支并追加', () => {
      const stack = createHistoryStack({
        initialUrl: 'https://example.com/1',
        initialState: null,
        getCurrentState: () => null,
        readSnapshot: () => null,
        writeSnapshot: () => {}
      })

      stack.push('https://example.com/2', null)
      stack.push('https://example.com/3', null)
      expect(stack.traverse('https://example.com/3', null)).toBeNull()
      expect(stack.traverse('https://example.com/1', null)).toBe('traverse')
      expect(stack.canGoForward).toBe(true)

      expect(stack.traverse('https://example.com/external', null)).toBe('push')
      expect(stack.entries().map(e => e.url)).toEqual(['https://example.com/1', 'https://example.com/external'])
      expect(stack.canGoForward).toBe(false)
    })
  })
})
