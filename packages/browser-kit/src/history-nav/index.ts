import { defineSession } from '@/storage'

import {
  createHistoryStack,
  type HistoryNavCurrentEntryChangeEvent,
  type HistoryNavEntry,
  type HistoryNavigationType,
  type HistorySnapshot
} from './stack'

export type { HistoryNavCurrentEntryChangeEvent, HistoryNavEntry, HistoryNavigationType }

export interface HistoryNavOptions {
  /** sessionStorage 键名前缀，避免多应用/多实例共存互踩。默认 'history-nav'。 */
  namespace?: string
}

export interface HistoryNav {
  readonly canGoBack: boolean
  readonly canGoForward: boolean
  readonly currentEntry: HistoryNavEntry | null
  entries(): HistoryNavEntry[]
  onCurrentEntryChange(handler: (event: HistoryNavCurrentEntryChangeEvent) => void): () => void
  dispose(): void
}

const DEFAULT_NAMESPACE = 'history-nav'
const SNAPSHOT_KEY = 'history-nav-snapshot'

function resolveUrl(url: string | URL | null | undefined): string {
  return url == null ? window.location.href : new URL(String(url), window.location.href).href
}

function restoreHistoryMethod(
  history: History,
  method: 'pushState' | 'replaceState',
  installed: History['pushState'],
  prevDescriptor: PropertyDescriptor | undefined
): void {
  // 仅当当前属性仍是本实例安装的包装函数时才还原；若已被下游第三方库覆盖，严禁覆写
  if (history[method] !== installed) return
  if (prevDescriptor) {
    Object.defineProperty(history, method, prevDescriptor)
  } else {
    delete (history as unknown as Record<string, unknown>)[method]
  }
}

let instance: HistoryNav | null = null
let activeNamespace: string | null = null

const noopNav: HistoryNav = {
  canGoBack: false,
  canGoForward: false,
  currentEntry: null,
  entries: () => [],
  onCurrentEntryChange: () => () => {},
  dispose: () => {}
}

function createBrowserHistoryNav(namespace: string): HistoryNav {
  const storage = defineSession(namespace)
  const history = window.history
  const controller = new AbortController()
  let disposed = false

  const stack = createHistoryStack({
    initialUrl: window.location.href,
    initialState: history.state,
    getCurrentState: () => history.state,
    readSnapshot: () => storage.get<HistorySnapshot>(SNAPSHOT_KEY),
    writeSnapshot: snapshot => {
      storage.set(SNAPSHOT_KEY, snapshot)
    }
  })

  const prevPushDesc = Object.getOwnPropertyDescriptor(history, 'pushState')
  const prevReplaceDesc = Object.getOwnPropertyDescriptor(history, 'replaceState')
  // oxlint-disable-next-line typescript/unbound-method -- 保存原始方法引用以便 apply(this, args) 与 dispose() 还原
  const prevPush = history.pushState
  // oxlint-disable-next-line typescript/unbound-method -- 保存原始方法引用以便 apply(this, args) 与 dispose() 还原
  const prevReplace = history.replaceState

  // 必须使用普通 function 表达式以正确透传 this（避免严格模式下箭头函数 Illegal invocation）
  const installedPush: History['pushState'] = function (this: History, data, unused, url) {
    const result = prevPush.apply(this ?? history, [data, unused, url])
    if (!disposed) {
      stack.push(resolveUrl(url), history.state)
    }
    return result
  }

  const installedReplace: History['replaceState'] = function (this: History, data, unused, url) {
    const result = prevReplace.apply(this ?? history, [data, unused, url])
    if (!disposed) {
      stack.replace(resolveUrl(url), history.state)
    }
    return result
  }

  history.pushState = installedPush
  history.replaceState = installedReplace

  const onHistoryEvent = () => {
    if (disposed) return
    stack.traverse(window.location.href, history.state)
  }

  window.addEventListener('popstate', onHistoryEvent, { signal: controller.signal })
  window.addEventListener('hashchange', onHistoryEvent, { signal: controller.signal })

  const nav: HistoryNav = {
    get canGoBack(): boolean {
      return stack.canGoBack
    },
    get canGoForward(): boolean {
      return stack.canGoForward
    },
    get currentEntry(): HistoryNavEntry | null {
      return stack.currentEntry
    },
    entries(): HistoryNavEntry[] {
      return stack.entries()
    },
    onCurrentEntryChange(handler) {
      return stack.onCurrentEntryChange(handler)
    },
    dispose(): void {
      if (disposed) return
      disposed = true
      controller.abort()
      restoreHistoryMethod(history, 'pushState', installedPush, prevPushDesc)
      restoreHistoryMethod(history, 'replaceState', installedReplace, prevReplaceDesc)
      stack.reset()
      if (instance === nav) {
        instance = null
        activeNamespace = null
      }
    }
  }

  return nav
}

/**
 * 创建 history-nav 单例。幂等：存活期内首次调用安装 patch 与初始栈，后续调用返回
 * 同一实例；调用 `dispose()` 后允许干净重建。无 window（SSR / Node）时返回 no-op 实例。
 */
export function defineHistoryNav(options: HistoryNavOptions = {}): HistoryNav {
  if (typeof window === 'undefined' || typeof window.history === 'undefined') {
    return noopNav
  }
  if (instance) {
    if (options.namespace !== undefined && activeNamespace !== null && options.namespace !== activeNamespace) {
      console.warn(
        `[history-nav] Singleton already initialized with namespace "${activeNamespace}"; ignoring "${options.namespace}".`
      )
    }
    return instance
  }

  const namespace = options.namespace ?? DEFAULT_NAMESPACE
  activeNamespace = namespace
  instance = createBrowserHistoryNav(namespace)
  return instance
}
