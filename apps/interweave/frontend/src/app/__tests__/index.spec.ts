// @vitest-environment jsdom

import { createPinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, nextTick, type App as VueApp } from 'vue'

import type * as I18nModule from '@/i18n'
import type * as SettingsModule from '@/services/settings'
import type { SettingsRuntime, Snapshot } from '@/services/settings'
import { PLACEHOLDER_SNAPSHOT } from '@/services/settings'
import { useSettingsStore } from '@/stores/settings'

import App from '../index.vue'

/*
 * App.vue 模板的 no-reveal 绑定守护。
 *
 * 判据落在 Vue 的属性序列化上：`suppressed || undefined` 为真时写存在、undefined 时
 * removeAttribute。若改成 `:no-reveal="suppressed"`，false 会被写成字符串 "false"，
 * Lit Boolean converter 视为存在，手动切换的外观揭示从此静默失效——组件侧 theme.spec
 * 的用例看不到模板，只有挂载整页能守住。
 *
 * 这里不断言 Lit 的取值：断言的是 Vue 落到 DOM 的 attribute 本身（hasAttribute /
 * getAttribute）。布尔语义另由 web-ui 的 theme.spec 承担。
 */

/** 可手动 flush 的 rAF：composable 把撤层与摘压制排在首帧，测试据此把两步切开。 */
function stubRaf() {
  const queue: Array<() => void> = []
  vi.stubGlobal(
    'requestAnimationFrame',
    vi.fn((callback: FrameRequestCallback) => {
      queue.push(() => callback(0))
      return queue.length
    })
  )
  return {
    flush: () => {
      for (const run of queue.splice(0)) run()
    }
  }
}

/** 放掉微任务再等 Vue 提交：快照 promise 落定 → loaded 变 true → watch 排队。 */
async function settle(): Promise<void> {
  await new Promise<void>(resolve => setImmediate(resolve))
  await nextTick()
  await nextTick()
}

function mountLayer() {
  const layer = document.createElement('div')
  layer.id = 'startup-layer'
  document.body.append(layer)
  return layer
}

function themeElement(host: HTMLElement): Element | null {
  return host.querySelector('web-ui-theme')
}

const runtimeStub = vi.hoisted(() => ({ current: undefined as unknown }))
const applyLocaleSpy = vi.hoisted(() => vi.fn<(locale: Parameters<typeof I18nModule.applyLocale>[0]) => void>())
const localeReadyControl = vi.hoisted(() => ({ set: null as ((value: boolean | null) => void) | null }))
const mounted: VueApp[] = []

vi.mock('@/i18n', async importOriginal => {
  const actual = await importOriginal<typeof I18nModule>()
  const { computed, ref } = await import('vue')
  const override = ref<boolean | null>(null)
  localeReadyControl.set = value => {
    override.value = value
  }
  return {
    ...actual,
    localeReady: computed(() => (override.value !== null ? override.value : actual.localeReady.value)),
    applyLocale: (locale: Parameters<typeof actual.applyLocale>[0]) => {
      applyLocaleSpy(locale)
      return actual.applyLocale(locale)
    }
  }
})

vi.mock('@/services/settings', async importOriginal => {
  const actual = await importOriginal<typeof SettingsModule>()
  return {
    ...actual,
    createSettingsRuntime: () => {
      if (!runtimeStub.current) throw new Error('测试必须先安装 SettingsRuntime')
      return runtimeStub.current as SettingsRuntime
    }
  }
})

// 壳的整页排版（layout / 导航 / router）不属于本用例的接线面。
vi.mock('@/app/components/app-layout/index.vue', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    default: defineComponent({ name: 'AppLayout', setup: () => () => h('div', { 'data-app-layout-stub': '' }) })
  }
})

// 整页 scrollbar 接管要真实布局，jsdom 下无意义。
vi.mock('overlayscrollbars-vue', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    useOverlayScrollbars: () => [() => {}, () => {}],
    OverlayScrollbarsComponent: defineComponent({
      inheritAttrs: false,
      props: ['options'],
      setup:
        (_, { attrs, slots }) =>
        () =>
          h('div', attrs, slots.default?.())
    })
  }
})

function mountApp(host: HTMLElement, snapshot: Snapshot) {
  runtimeStub.current = {
    isAvailable: true,
    get: async () => snapshot,
    update: async () => snapshot,
    resetSettings: async () => snapshot,
    onChanged: () => () => {},
    getMCPStatus: async () => ({
      state: 'stopped',
      listenAddr: '',
      desiredPort: snapshot.mcpPort,
      lastError: '',
      updatedAt: ''
    }),
    retryMCP: async () => {},
    onMCPStatusChanged: () => () => {}
  }
  const app = createApp(App)
  app.use(createPinia())
  mounted.push(app)
  app.mount(host)
}

beforeEach(() => {
  runtimeStub.current = undefined
  applyLocaleSpy.mockClear()
  localeReadyControl.set?.(null)
  // 主题组件 / root-sync 会读系统偏好媒体查询。
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    media: '',
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false
  }))
})

afterEach(() => {
  for (const app of mounted.splice(0)) app.unmount()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('App 模板：no-reveal 绑定', () => {
  it('启动层在时首帧带属性，快照就绪后的下一帧移除，且从不写成 "false"', async () => {
    mountLayer()
    const { flush } = stubRaf()
    const host = document.createElement('div')
    document.body.append(host)

    mountApp(host, { ...PLACEHOLDER_SNAPSHOT, appearance: 'dark' })

    const theme = themeElement(host)
    expect(theme).not.toBeNull()
    // 首帧：启动层还盖着，揭示必须被压制。属性以「存在」表达，不是字符串 "false"。
    expect(theme!.hasAttribute('no-reveal')).toBe(true)
    expect(theme!.getAttribute('no-reveal')).not.toBe('false')

    // 快照应用后、rAF 前：首次外观提交仍被压制——这正是「logo 收拢」发生的那一帧。
    await settle()
    expect(theme!.hasAttribute('no-reveal')).toBe(true)

    flush()
    await nextTick()
    await nextTick()
    expect(theme!.hasAttribute('no-reveal')).toBe(false)
  })

  it('挂载时启动层已不存在（HMR 重挂载）则不写属性', async () => {
    const { flush } = stubRaf()
    const host = document.createElement('div')
    document.body.append(host)

    mountApp(host, { ...PLACEHOLDER_SNAPSHOT, appearance: 'dark' })

    const theme = themeElement(host)
    expect(theme).not.toBeNull()
    expect(theme!.hasAttribute('no-reveal')).toBe(false)

    flush()
    await settle()
    expect(theme!.hasAttribute('no-reveal')).toBe(false)
  })

  it('冷启动读取设置失败且错误消息为空时仍触发语种加载并立即撤除启动层', async () => {
    mountLayer()
    const { flush } = stubRaf()
    const host = document.createElement('div')
    document.body.append(host)

    runtimeStub.current = {
      isAvailable: true,
      get: async () => {
        throw {}
      },
      update: async () => PLACEHOLDER_SNAPSHOT,
      resetSettings: async () => PLACEHOLDER_SNAPSHOT,
      onChanged: () => () => {},
      getMCPStatus: async () => ({
        state: 'stopped',
        listenAddr: '',
        desiredPort: PLACEHOLDER_SNAPSHOT.mcpPort,
        lastError: '',
        updatedAt: ''
      }),
      retryMCP: async () => {},
      onMCPStatusChanged: () => () => {}
    }
    const app = createApp(App)
    app.use(createPinia())
    mounted.push(app)
    app.mount(host)

    const theme = themeElement(host)
    expect(theme!.hasAttribute('no-reveal')).toBe(true)

    await settle()
    flush()
    await nextTick()
    await nextTick()
    expect(applyLocaleSpy).toHaveBeenCalledWith(PLACEHOLDER_SNAPSHOT.resolvedLocale)
    expect(theme!.hasAttribute('no-reveal')).toBe(false)
  })

  it('冷启动时 onChanged 事件先于 get() 推送快照也能触发语种加载并撤除启动层', async () => {
    mountLayer()
    const { flush } = stubRaf()
    const host = document.createElement('div')
    document.body.append(host)

    let emitChanged: ((snapshot: Snapshot) => void) | undefined
    runtimeStub.current = {
      isAvailable: true,
      get: () => new Promise<Snapshot>(() => {}),
      update: async () => PLACEHOLDER_SNAPSHOT,
      resetSettings: async () => PLACEHOLDER_SNAPSHOT,
      onChanged: (handler: (snapshot: Snapshot) => void) => {
        emitChanged = handler
        return () => {}
      },
      getMCPStatus: async () => ({
        state: 'stopped',
        listenAddr: '',
        desiredPort: PLACEHOLDER_SNAPSHOT.mcpPort,
        lastError: '',
        updatedAt: ''
      }),
      retryMCP: async () => {},
      onMCPStatusChanged: () => () => {}
    }
    const app = createApp(App)
    app.use(createPinia())
    mounted.push(app)
    app.mount(host)

    const theme = themeElement(host)
    expect(theme!.hasAttribute('no-reveal')).toBe(true)

    emitChanged?.({ ...PLACEHOLDER_SNAPSHOT, appearance: 'dark' })
    await settle()
    flush()
    await nextTick()
    await nextTick()
    expect(applyLocaleSpy).toHaveBeenCalledWith(PLACEHOLDER_SNAPSHOT.resolvedLocale)
    expect(theme!.hasAttribute('no-reveal')).toBe(false)
  })

  it('冷启动读取失败后在提交前被 takeError 消费错误，仍触发语种加载并撤除启动层', async () => {
    mountLayer()
    const { flush } = stubRaf()
    const host = document.createElement('div')
    document.body.append(host)

    let rejectGet!: (reason?: unknown) => void
    runtimeStub.current = {
      isAvailable: true,
      get: () =>
        new Promise<Snapshot>((_, reject) => {
          rejectGet = reject
        }),
      update: async () => PLACEHOLDER_SNAPSHOT,
      resetSettings: async () => PLACEHOLDER_SNAPSHOT,
      onChanged: () => () => {},
      getMCPStatus: async () => ({
        state: 'stopped',
        listenAddr: '',
        desiredPort: PLACEHOLDER_SNAPSHOT.mcpPort,
        lastError: '',
        updatedAt: ''
      }),
      retryMCP: async () => {},
      onMCPStatusChanged: () => () => {}
    }
    const pinia = createPinia()
    const app = createApp(App)
    app.use(pinia)
    mounted.push(app)
    app.mount(host)

    const theme = themeElement(host)
    expect(theme!.hasAttribute('no-reveal')).toBe(true)

    rejectGet(new Error('boom'))
    await Promise.resolve()
    const store = useSettingsStore(pinia)
    expect(store.takeError()).toBe('boom')
    expect(store.error).toBe('')
    expect(store.loadSettled).toBe(true)

    await settle()
    flush()
    await nextTick()
    await nextTick()
    expect(applyLocaleSpy).toHaveBeenCalledWith(PLACEHOLDER_SNAPSHOT.resolvedLocale)
    expect(theme!.hasAttribute('no-reveal')).toBe(false)
  })

  it('localeReady 就绪前不挂载 AppLayout，就绪后再挂载以避免首帧 i18n-404 占位符', async () => {
    localeReadyControl.set?.(false)
    const host = document.createElement('div')
    document.body.append(host)

    mountApp(host, { ...PLACEHOLDER_SNAPSHOT })
    await settle()
    expect(host.querySelector('[data-app-layout-stub]')).toBeNull()

    localeReadyControl.set?.(true)
    await settle()
    expect(host.querySelector('[data-app-layout-stub]')).not.toBeNull()
  })

  it('启动期设置加载挂起超时后兜底加载默认语种并挂载 AppLayout，避免白屏', async () => {
    vi.useFakeTimers()
    try {
      mountLayer()
      localeReadyControl.set?.(false)
      const host = document.createElement('div')
      document.body.append(host)

      runtimeStub.current = {
        isAvailable: true,
        get: () => new Promise<Snapshot>(() => {}),
        update: async () => PLACEHOLDER_SNAPSHOT,
        resetSettings: async () => PLACEHOLDER_SNAPSHOT,
        onChanged: () => () => {},
        getMCPStatus: async () => ({
          state: 'stopped',
          listenAddr: '',
          desiredPort: PLACEHOLDER_SNAPSHOT.mcpPort,
          lastError: '',
          updatedAt: ''
        }),
        retryMCP: async () => {},
        onMCPStatusChanged: () => () => {}
      }
      const app = createApp(App)
      app.use(createPinia())
      mounted.push(app)
      app.mount(host)

      expect(host.querySelector('[data-app-layout-stub]')).toBeNull()
      expect(applyLocaleSpy).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(3500)
      expect(applyLocaleSpy).toHaveBeenCalledWith(PLACEHOLDER_SNAPSHOT.resolvedLocale)
      localeReadyControl.set?.(true)
      await nextTick()
      expect(host.querySelector('[data-app-layout-stub]')).not.toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})
