import { nanoid } from 'nanoid'

export interface HistoryNavEntry {
  readonly id: string
  readonly key: string
  readonly index: number
  readonly url: string | null
  readonly sameDocument: boolean
  getState(): unknown
}

export type HistoryNavigationType = 'push' | 'replace' | 'traverse' | 'reload'

export interface HistoryNavCurrentEntryChangeEvent {
  readonly from: HistoryNavEntry | null
  readonly navigationType: HistoryNavigationType
}

export interface InternalEntry {
  id: string
  key: string
  url: string
  state?: unknown
}

export interface HistorySnapshot {
  stack: Array<Pick<InternalEntry, 'id' | 'key' | 'url' | 'state'>>
  index: number
}

export interface HistoryStackDeps {
  initialUrl: string
  initialState: unknown
  getCurrentState: () => unknown
  readSnapshot: () => HistorySnapshot | null
  writeSnapshot: (snapshot: HistorySnapshot) => void
}

/** JSON 可序列化才落盘；函数等无法序列化的 state 仅保留在内存。 */
export function jsonSafe(value: unknown): unknown {
  try {
    JSON.stringify(value)
    return value
  } catch {
    return undefined
  }
}

export function cloneState<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value
  try {
    return structuredClone(value)
  } catch {
    try {
      return JSON.parse(JSON.stringify(value))
    } catch {
      return value
    }
  }
}

export function createHistoryStack(deps: HistoryStackDeps) {
  let stack: InternalEntry[] = []
  let index = -1
  const listeners = new Set<(event: HistoryNavCurrentEntryChangeEvent) => void>()

  function createEntry(url: string, state: unknown): InternalEntry {
    return { id: nanoid(), key: nanoid(), url, state }
  }

  function toPublicEntry(entry: InternalEntry, entryIndex: number): HistoryNavEntry {
    return {
      id: entry.id,
      key: entry.key,
      index: entryIndex,
      url: entry.url,
      sameDocument: true,
      getState: () => cloneState(stack[index] === entry ? deps.getCurrentState() : entry.state)
    }
  }

  function getCurrentEntry(): HistoryNavEntry | null {
    if (index < 0 || index >= stack.length) return null
    return toPublicEntry(stack[index], index)
  }

  function persist(): void {
    const snapshot: HistorySnapshot = {
      stack: stack.map(entry => ({
        id: entry.id,
        key: entry.key,
        url: entry.url,
        state: jsonSafe(entry.state)
      })),
      index
    }
    deps.writeSnapshot(snapshot)
  }

  function emit(navigationType: HistoryNavigationType, from: HistoryNavEntry | null): void {
    const event: HistoryNavCurrentEntryChangeEvent = { from, navigationType }
    listeners.forEach(handler => handler(event))
    persist()
  }

  function hydrate(): void {
    const snapshot = deps.readSnapshot()
    if (snapshot && Array.isArray(snapshot.stack) && snapshot.stack.length > 0) {
      const entry = snapshot.stack[snapshot.index]
      if (entry && entry.url === deps.initialUrl) {
        stack = snapshot.stack.map(item => ({ ...item }))
        index = snapshot.index
        return
      }
    }
    stack = [createEntry(deps.initialUrl, deps.initialState)]
    index = 0
  }

  function push(url: string, state: unknown): void {
    const from = getCurrentEntry()
    // push 总是追加（即使 URL 相同也是一条新 entry），并截断前进分支
    stack.length = index + 1
    stack.push(createEntry(url, state))
    index = stack.length - 1
    emit('push', from)
  }

  function replace(url: string, state: unknown): void {
    const from = getCurrentEntry()
    const entry = stack[index]
    if (!entry) {
      push(url, state)
      return
    }
    entry.url = url
    entry.state = state
    emit('replace', from)
  }

  /**
   * popstate / hashchange 遍历：目标 URL 在栈中靠前→后退、靠后→前进、都不在→新条目。
   * 命中已知条目派发 'traverse'，未命中（地址栏输入等）派发 'push'，URL 未变则忽略。
   */
  function traverse(url: string, state: unknown): 'traverse' | 'push' | null {
    const from = getCurrentEntry()
    const current = stack[index]
    if (current && current.url === url) return null

    for (let i = index - 1; i >= 0; i--) {
      if (stack[i].url === url) {
        index = i
        emit('traverse', from)
        return 'traverse'
      }
    }
    for (let i = index + 1; i < stack.length; i++) {
      if (stack[i].url === url) {
        index = i
        emit('traverse', from)
        return 'traverse'
      }
    }

    push(url, state)
    return 'push'
  }

  function reset(): void {
    stack = []
    index = -1
    listeners.clear()
  }

  hydrate()

  return {
    get canGoBack(): boolean {
      return index > 0
    },
    get canGoForward(): boolean {
      return index < stack.length - 1
    },
    get currentEntry(): HistoryNavEntry | null {
      return getCurrentEntry()
    },
    entries(): HistoryNavEntry[] {
      return stack.map((entry, idx) => toPublicEntry(entry, idx))
    },
    onCurrentEntryChange(handler: (event: HistoryNavCurrentEntryChangeEvent) => void): () => void {
      listeners.add(handler)
      return () => {
        listeners.delete(handler)
      }
    },
    push,
    replace,
    traverse,
    reset
  }
}
