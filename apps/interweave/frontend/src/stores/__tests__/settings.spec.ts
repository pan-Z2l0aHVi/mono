import { fromPartial } from '@total-typescript/shoehorn'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import {
  isSnapshot,
  type MCPStatus,
  type SettingsResetSection,
  type SettingsRuntime,
  type Snapshot
} from '@/services/settings'
import { getThumbnailVersion, resetThumbnailState } from '@/utils/library/thumbnail-state'

import { onAccentFor, useSettingsStore } from '../settings'

function snapshot(overrides: Partial<Snapshot> = {}): Snapshot {
  return fromPartial<Snapshot>({
    appearance: 'system',
    accent: '#0088fe',
    reducedMotion: false,
    videoThumbnailRandomFrame: false,
    minimizeToTrayOnClose: false,
    autoLaunch: false,
    autoCheckUpdates: false,
    zoom: 100,
    mcpEnabled: false,
    mcpPort: 38416,
    warnings: [],
    presets: [
      { value: '#0088fe', label: '蓝', onAccent: '#ffffff' },
      { value: '#ffbe00', label: '黄', onAccent: '#000000' }
    ],
    appearances: ['light', 'dark', 'system'],
    zoomPresets: [
      { value: 90, label: '高效' },
      { value: 100, label: '标准' },
      { value: 110, label: '舒适' },
      { value: 120, label: '关怀' }
    ],
    ...overrides
  })
}

function mcpStatus(overrides: Partial<MCPStatus> = {}): MCPStatus {
  return {
    state: 'stopped',
    listenAddr: '',
    desiredPort: 38416,
    lastError: '',
    updatedAt: '',
    ...overrides
  }
}

/** 只实现 store 真正用到的方法，用来观察转发而不是启动 Wails runtime。 */
function fakeRuntime(initial: Snapshot, initialMCPStatus: MCPStatus = mcpStatus()) {
  const updates: unknown[] = []
  const resetSectionCalls: SettingsResetSection[][] = []
  let current = initial
  let currentMCPStatus = initialMCPStatus
  const listeners = new Set<(next: Snapshot) => void>()
  const mcpListeners = new Set<(next: MCPStatus) => void>()
  const retryMCP = vi.fn<() => Promise<void>>(async () => {})
  const runtime: SettingsRuntime = {
    isAvailable: true,
    get: async () => current,
    update: async patch => {
      updates.push(patch)
      current = fromPartial<Snapshot>({ ...current, ...patch })
      for (const listener of listeners) listener(current)
      return current
    },
    resetSettings: async (sections = []) => {
      resetSectionCalls.push(sections)
      const resetAll = sections.length === 0
      let next = { ...current }
      if (resetAll || sections.includes('general')) {
        next = {
          ...next,
          locale: 'system',
          resolvedLocale: 'zh-CN',
          minimizeToTrayOnClose: false,
          autoLaunch: false,
          autoCheckUpdates: false,
          mcpEnabled: false,
          mcpPort: 38416
        }
      }
      if (resetAll || sections.includes('appearance')) {
        next = {
          ...next,
          appearance: 'system',
          accent: '#0088fe',
          reducedMotion: false,
          videoThumbnailRandomFrame: false,
          zoom: 100,
          uiFontSize: 14,
          codeFontSize: 12
        }
      }
      current = fromPartial<Snapshot>(next)
      for (const listener of listeners) listener(current)
      return current
    },
    onChanged: listener => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    getMCPStatus: async () => currentMCPStatus,
    retryMCP,
    onMCPStatusChanged: listener => {
      mcpListeners.add(listener)
      return () => mcpListeners.delete(listener)
    }
  }
  const emitMCPStatus = (next: MCPStatus) => {
    currentMCPStatus = next
    for (const listener of mcpListeners) listener(next)
  }
  return { runtime, updates, resetSectionCalls, retryMCP, emitMCPStatus }
}

describe('settings store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetThumbnailState()
  })

  it('从运行时拉取快照并标记已加载', async () => {
    const { runtime } = fakeRuntime(
      snapshot({ appearance: 'dark', accent: '#ffbe00', mcpEnabled: true, mcpPort: 38420 })
    )
    const store = useSettingsStore()

    expect(store.loaded).toBe(false)
    await store.load(runtime)

    expect(store.loaded).toBe(true)
    expect(store.appearance).toBe('dark')
    expect(store.accent).toBe('#ffbe00')
    expect(store.mcpEnabled).toBe(true)
    expect(store.mcpPort).toBe(38420)
  })

  it('把组件的方法调用转发成 patch', async () => {
    const { runtime, updates } = fakeRuntime(snapshot())
    const store = useSettingsStore()

    await store.setAppearance('dark', runtime)
    await store.setAccent('#ffbe00', runtime)
    await store.setReducedMotion(true, runtime)
    await store.setVideoThumbnailRandomFrame(true, runtime)
    await store.setMinimizeToTrayOnClose(true, runtime)
    await store.setZoom(110, runtime)
    await store.setMCPEnabled(true, runtime)
    await store.setMCPPort(39000, runtime)

    expect(updates).toEqual([
      { appearance: 'dark' },
      { accent: '#ffbe00' },
      { reducedMotion: true },
      { videoThumbnailRandomFrame: true },
      { minimizeToTrayOnClose: true },
      { zoom: 110 },
      { mcpEnabled: true },
      { mcpPort: 39000 }
    ])
  })

  it('仅在已加载后切换 videoThumbnailRandomFrame 时刷新视频缩略图版本', async () => {
    const { runtime } = fakeRuntime(snapshot({ videoThumbnailRandomFrame: false }))
    const store = useSettingsStore()

    await store.load(runtime)
    expect(getThumbnailVersion('vid-1', true)).toBe(0)

    await store.setVideoThumbnailRandomFrame(true, runtime)
    expect(store.videoThumbnailRandomFrame).toBe(true)
    expect(getThumbnailVersion('vid-1', true)).toBe(1)
    expect(getThumbnailVersion('img-1', false)).toBe(0)

    await store.setAppearance('dark', runtime)
    expect(getThumbnailVersion('vid-1', true)).toBe(1)
  })

  it('拉取并同步 MCP 运行态，支持触发重试', async () => {
    const running = mcpStatus({ state: 'running', listenAddr: '127.0.0.1:38416', desiredPort: 38416 })
    const { runtime, retryMCP } = fakeRuntime(snapshot(), running)
    const store = useSettingsStore()

    await store.loadMCPStatus(runtime)
    expect(store.mcpStatus).toEqual(running)

    const failed = mcpStatus({ state: 'error', desiredPort: 38416, lastError: '端口已被占用' })
    store.applyMCPStatus(failed)
    expect(store.mcpStatus).toEqual(failed)

    await store.retryMCP(runtime)
    expect(retryMCP).toHaveBeenCalledTimes(1)
    expect(store.error).toBe('')
  })

  it('重试 MCP 失败时记录错误原因', async () => {
    const { runtime, retryMCP } = fakeRuntime(snapshot())
    retryMCP.mockRejectedValueOnce(new Error('服务已关闭'))
    const store = useSettingsStore()

    await store.retryMCP(runtime)
    expect(store.error).toBe('服务已关闭')
  })

  it('连续快速切换 setMCPEnabled 时按序串行提交且以最后一次结果为准', async () => {
    const order: boolean[] = []
    let releaseFirst!: () => void
    const firstGate = new Promise<void>(resolve => {
      releaseFirst = resolve
    })
    const runtime = fakeRuntime(snapshot({ mcpEnabled: false })).runtime
    runtime.update = async patch => {
      const nextEnabled = Boolean(patch.mcpEnabled)
      order.push(nextEnabled)
      if (order.length === 1) await firstGate
      return snapshot({ mcpEnabled: nextEnabled })
    }

    const store = useSettingsStore()
    const p1 = store.setMCPEnabled(true, runtime)
    const p2 = store.setMCPEnabled(false, runtime)
    const p3 = store.setMCPEnabled(true, runtime)

    // 第一个请求未落地前，后续请求不得并发发出。
    await Promise.resolve()
    expect(order).toEqual([true])

    releaseFirst()
    await Promise.all([p1, p2, p3])

    expect(order).toEqual([true, false, true])
    expect(store.mcpEnabled).toBe(true)
  })

  it('事件推送的快照整体覆盖本地缓存', () => {
    const store = useSettingsStore()

    store.applySnapshot(snapshot({ reducedMotion: true, minimizeToTrayOnClose: true }))

    expect(store.reducedMotion).toBe(true)
    expect(store.minimizeToTrayOnClose).toBe(true)
    expect(store.loaded).toBe(true)
  })

  // 启动期警告只该弹一次：取走后本地必须清空，否则每次重渲染都会再弹。
  it('一次性警告取走后不再重复返回', () => {
    const store = useSettingsStore()
    store.applySnapshot(snapshot({ warnings: ['设置文件损坏'] }))

    expect(store.takeWarnings()).toEqual(['设置文件损坏'])
    expect(store.takeWarnings()).toEqual([])
  })

  // 同一失败只提示一次：壳取走原因后清空，下一次失败会重新写入。
  it('错误取走后不再重复返回', () => {
    const store = useSettingsStore()
    store.error = '保存设置失败'

    expect(store.takeError()).toBe('保存设置失败')
    expect(store.takeError()).toBe('')
    expect(store.error).toBe('')
  })

  // 写入失败不能让界面显示一个磁盘上并不存在的值：store 记下原因并回读运行时。
  it('写入失败时记录原因并回读', async () => {
    let failNext = true
    const runtime: SettingsRuntime = {
      isAvailable: true,
      get: async () => snapshot({ appearance: 'system' }),
      update: async () => {
        if (failNext) {
          failNext = false
          throw new Error('磁盘只读')
        }
        return snapshot({ appearance: 'dark' })
      },
      resetSettings: async () => snapshot(),
      onChanged: () => () => {},
      getMCPStatus: async () => mcpStatus(),
      retryMCP: async () => {},
      onMCPStatusChanged: () => () => {}
    }
    const store = useSettingsStore()

    await store.setAppearance('dark', runtime)

    expect(store.error).toBe('磁盘只读')
    expect(store.appearance).toBe('system')
  })

  it('resetSettings 恢复常规分区并保留外观分区', async () => {
    const { runtime, resetSectionCalls } = fakeRuntime(
      snapshot({
        locale: 'en',
        appearance: 'dark',
        accent: '#ffbe00',
        reducedMotion: true,
        videoThumbnailRandomFrame: true,
        minimizeToTrayOnClose: true,
        autoLaunch: true,
        autoCheckUpdates: true,
        zoom: 120,
        uiFontSize: 18,
        codeFontSize: 16,
        mcpEnabled: true,
        mcpPort: 39000
      })
    )
    const store = useSettingsStore()
    await store.load(runtime)

    await store.resetSettings(['general'], runtime)

    expect(resetSectionCalls).toEqual([['general']])
    expect(store.locale).toBe('system')
    expect(store.minimizeToTrayOnClose).toBe(false)
    expect(store.autoLaunch).toBe(false)
    expect(store.autoCheckUpdates).toBe(false)
    expect(store.mcpEnabled).toBe(false)
    expect(store.mcpPort).toBe(38416)
    expect(store.appearance).toBe('dark')
    expect(store.accent).toBe('#ffbe00')
    expect(store.reducedMotion).toBe(true)
    expect(store.videoThumbnailRandomFrame).toBe(true)
    expect(store.zoom).toBe(120)
    expect(store.uiFontSize).toBe(18)
    expect(store.codeFontSize).toBe(16)
  })

  it('resetSettings 恢复外观分区并保留常规分区', async () => {
    const { runtime, resetSectionCalls } = fakeRuntime(
      snapshot({
        locale: 'en',
        appearance: 'dark',
        accent: '#ffbe00',
        reducedMotion: true,
        videoThumbnailRandomFrame: true,
        minimizeToTrayOnClose: true,
        autoLaunch: true,
        autoCheckUpdates: true,
        zoom: 120,
        uiFontSize: 18,
        codeFontSize: 16,
        mcpEnabled: true,
        mcpPort: 39000
      })
    )
    const store = useSettingsStore()
    await store.load(runtime)

    await store.resetSettings(['appearance'], runtime)

    expect(resetSectionCalls).toEqual([['appearance']])
    expect(store.appearance).toBe('system')
    expect(store.accent).toBe('#0088fe')
    expect(store.reducedMotion).toBe(false)
    expect(store.videoThumbnailRandomFrame).toBe(false)
    expect(store.zoom).toBe(100)
    expect(store.uiFontSize).toBe(14)
    expect(store.codeFontSize).toBe(12)
    expect(store.locale).toBe('en')
    expect(store.minimizeToTrayOnClose).toBe(true)
    expect(store.autoLaunch).toBe(true)
    expect(store.autoCheckUpdates).toBe(true)
    expect(store.mcpEnabled).toBe(true)
    expect(store.mcpPort).toBe(39000)
  })

  it('resetSettings 支持多分区与空数组恢复全部设置', async () => {
    const { runtime, resetSectionCalls } = fakeRuntime(
      snapshot({ locale: 'en', appearance: 'dark', accent: '#ffbe00', mcpPort: 39000, zoom: 120 })
    )
    const store = useSettingsStore()
    await store.load(runtime)

    await store.resetSettings(['general', 'appearance', 'general'], runtime)
    expect(resetSectionCalls).toEqual([['general', 'appearance', 'general']])
    expect(store.locale).toBe('system')
    expect(store.appearance).toBe('system')
    expect(store.mcpPort).toBe(38416)
    expect(store.zoom).toBe(100)

    await store.patch({ locale: 'en', appearance: 'dark', accent: '#ffbe00', mcpPort: 39002, zoom: 120 }, runtime)
    await store.resetSettings([], runtime)
    expect(resetSectionCalls.at(-1)).toEqual([])
    expect(store.locale).toBe('system')
    expect(store.appearance).toBe('system')
    expect(store.mcpPort).toBe(38416)
    expect(store.zoom).toBe(100)
  })

  it('resetSettings 排在未完成的 patch 之后执行并回写最终快照', async () => {
    const order: string[] = []
    let releaseFirst!: () => void
    const firstGate = new Promise<void>(resolve => {
      releaseFirst = resolve
    })
    const { runtime } = fakeRuntime(snapshot({ appearance: 'dark' }))
    runtime.update = async patch => {
      order.push(`update:${patch.appearance ?? ''}`)
      await firstGate
      return snapshot({ appearance: patch.appearance ?? 'system' })
    }
    runtime.resetSettings = async (sections = []) => {
      order.push(`reset:${sections.join(',')}`)
      return snapshot({ appearance: 'system' })
    }
    const store = useSettingsStore()

    const p1 = store.setAppearance('dark', runtime)
    const p2 = store.resetSettings(['appearance'], runtime)
    await Promise.resolve()
    expect(order).toEqual(['update:dark'])

    releaseFirst()
    await Promise.all([p1, p2])

    expect(order).toEqual(['update:dark', 'reset:appearance'])
    expect(store.appearance).toBe('system')
  })

  it('resetSettings 后紧跟 patch 时较早的 reset 响应不会覆盖新快照', async () => {
    const order: string[] = []
    let releaseFirst!: () => void
    const firstGate = new Promise<void>(resolve => {
      releaseFirst = resolve
    })
    const { runtime } = fakeRuntime(snapshot({ appearance: 'dark' }))
    runtime.resetSettings = async (sections = []) => {
      order.push(`reset:${sections.join(',')}`)
      await firstGate
      return snapshot({ appearance: 'system' })
    }
    runtime.update = async patch => {
      order.push(`update:${patch.appearance ?? ''}`)
      return snapshot({ appearance: patch.appearance ?? 'system' })
    }
    const store = useSettingsStore()

    const p1 = store.resetSettings(['appearance'], runtime)
    const p2 = store.setAppearance('dark', runtime)
    await Promise.resolve()
    expect(order).toEqual(['reset:appearance'])

    releaseFirst()
    await Promise.all([p1, p2])

    expect(order).toEqual(['reset:appearance', 'update:dark'])
    expect(store.appearance).toBe('dark')
  })

  it('resetSettings 失败时记录原因并回读', async () => {
    let resetCalls = 0
    const runtime: SettingsRuntime = {
      isAvailable: true,
      get: async () => snapshot({ appearance: 'system', accent: '#0088fe' }),
      update: async () => snapshot(),
      resetSettings: async () => {
        resetCalls++
        throw new Error('磁盘只读')
      },
      onChanged: () => () => {},
      getMCPStatus: async () => mcpStatus(),
      retryMCP: async () => {},
      onMCPStatusChanged: () => () => {}
    }
    const store = useSettingsStore()
    store.applySnapshot(snapshot({ appearance: 'dark', accent: '#ffbe00' }))

    await store.resetSettings(['appearance'], runtime)

    expect(resetCalls).toBe(1)
    expect(store.error).toBe('磁盘只读')
    expect(store.appearance).toBe('system')
    expect(store.accent).toBe('#0088fe')
  })

  it('读取失败保留默认快照并记录原因', async () => {
    const runtime: SettingsRuntime = {
      isAvailable: true,
      get: async () => {
        throw new Error('读取失败')
      },
      update: async () => snapshot(),
      resetSettings: async () => snapshot(),
      onChanged: () => () => {},
      getMCPStatus: async () => mcpStatus(),
      retryMCP: async () => {},
      onMCPStatusChanged: () => () => {}
    }
    const store = useSettingsStore()

    await store.load(runtime)

    expect(store.error).toBe('读取失败')
    expect(store.appearance).toBe('system')
    expect(store.loaded).toBe(false)
    expect(store.loadSettled).toBe(true)
  })

  it('冷启动拉取失败且异常消息为空时仍置 loadSettled 与非空 error', async () => {
    const { runtime } = fakeRuntime(snapshot())
    runtime.get = async () => {
      throw {}
    }
    const store = useSettingsStore()

    expect(store.loadSettled).toBe(false)
    await store.load(runtime)

    expect(store.loaded).toBe(false)
    expect(store.loadSettled).toBe(true)
    expect(store.error.length).toBeGreaterThan(0)
  })

  it('applySnapshot 先于 load 到达时也会同步置 loadSettled', () => {
    const store = useSettingsStore()
    expect(store.loadSettled).toBe(false)
    store.applySnapshot(snapshot({ appearance: 'dark' }))
    expect(store.loaded).toBe(true)
    expect(store.loadSettled).toBe(true)
  })

  it('takeError() 提前消费加载错误后 loadSettled 仍保持 true', async () => {
    const { runtime } = fakeRuntime(snapshot())
    runtime.get = async () => {
      throw new Error('config read failed')
    }
    const store = useSettingsStore()

    await store.load(runtime)
    expect(store.loadSettled).toBe(true)
    expect(store.takeError()).toContain('config read failed')
    expect(store.error).toBe('')
    expect(store.loadSettled).toBe(true)
  })
})

describe('accent foreground', () => {
  it('按 Go 下发的 presets 查表', () => {
    expect(onAccentFor('#0088fe', snapshot().presets)).toBe('#ffffff')
    expect(onAccentFor('#ffbe00', snapshot().presets)).toBe('#000000')
  })

  // 快照还没到、或色板里没有这个值时回白色：与 Apple prominent-action 的默认一致。
  it('未知值回落到白色', () => {
    expect(onAccentFor('#123456', [])).toBe('#ffffff')
    expect(onAccentFor('#123456', snapshot().presets)).toBe('#ffffff')
  })
})

describe('snapshot guard', () => {
  it('接受形状完整的快照', () => {
    expect(isSnapshot(snapshot())).toBe(true)
  })

  it('拒绝畸形载荷', () => {
    expect(isSnapshot(null)).toBe(false)
    expect(isSnapshot([])).toBe(false)
    expect(isSnapshot({ appearance: 'dark' })).toBe(false)
    expect(isSnapshot({ ...snapshot(), presets: 'nope' })).toBe(false)
    expect(isSnapshot({ ...snapshot(), minimizeToTrayOnClose: 'yes' })).toBe(false)
    expect(isSnapshot({ ...snapshot(), autoLaunch: 'yes' })).toBe(false)
    expect(isSnapshot({ ...snapshot(), autoCheckUpdates: 'yes' })).toBe(false)
    expect(isSnapshot({ ...snapshot(), zoom: '110' })).toBe(false)
    expect(isSnapshot({ ...snapshot(), zoomPresets: 'nope' })).toBe(false)
  })
})
