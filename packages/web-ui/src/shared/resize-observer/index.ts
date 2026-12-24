/**
 * 共享 `ResizeObserver` 观察池（按 `box` 分池）。
 *
 * 同一页面里可能同时存在数百个需要监听尺寸的组件实例（表格里的 `middle-ellipsis`、
 * 列表里的 `checkbox`/`radio`、多个 `drawer`、`textarea` 等）。按 `box` 复用同一个
 * `ResizeObserver` 实例可以显著减少观察者开销，同时保持：
 * - 多订阅方共存：同一元素可被多个模块同时观察，仅当最后一个订阅方退订时才 `unobserve`；
 * - 首帧补派：对已被观察的元素追加新订阅方时，若已有 `lastEntries` 缓存，在微任务中补派首帧；
 * - 异常隔离：单个订阅方抛错不会阻断同批或同元素的其他订阅方回调。
 */

export type ResizeCallback = (entry: ResizeObserverEntry) => void

export interface ObserveResizeOptions {
  readonly box?: ResizeObserverBoxOptions
}

interface ResizePool {
  readonly observer: ResizeObserver
  readonly targets: WeakMap<Element, Set<ResizeCallback>>
  readonly lastEntries: WeakMap<Element, ResizeObserverEntry>
}

// 按 ResizeObserver 构造器隔离池子，确保单测替换全局 ResizeObserver 时不串味。
const poolsByConstructor = new WeakMap<typeof ResizeObserver, Map<ResizeObserverBoxOptions, ResizePool>>()

function invokeSafely(callback: ResizeCallback, entry: ResizeObserverEntry): void {
  try {
    callback(entry)
  } catch (error) {
    if (typeof import.meta.env !== 'undefined' && import.meta.env.DEV) {
      console.error('[web-ui] ResizeObserver callback error:', error)
    }
  }
}

function getPool(box: ResizeObserverBoxOptions): ResizePool | null {
  if (typeof ResizeObserver === 'undefined') return null

  const ctor = ResizeObserver
  let byBox = poolsByConstructor.get(ctor)
  if (!byBox) {
    byBox = new Map()
    poolsByConstructor.set(ctor, byBox)
  }

  let pool = byBox.get(box)
  if (pool) return pool

  const targets = new WeakMap<Element, Set<ResizeCallback>>()
  const lastEntries = new WeakMap<Element, ResizeObserverEntry>()
  const observer = new ctor(entries => {
    for (const entry of entries) {
      lastEntries.set(entry.target, entry)
      const callbacks = targets.get(entry.target)
      if (!callbacks) continue
      for (const callback of Array.from(callbacks)) {
        if (!callbacks.has(callback)) continue
        invokeSafely(callback, entry)
      }
    }
  })

  pool = { observer, targets, lastEntries }
  byBox.set(box, pool)
  return pool
}

/**
 * 订阅目标元素的尺寸变化，返回幂等的取消订阅函数。
 * 在无 `ResizeObserver` 环境（如 jsdom）下安全降级为 no-op。
 */
export function observeResize(target: Element, callback: ResizeCallback, options?: ObserveResizeOptions): () => void {
  const box = options?.box ?? 'content-box'
  const pool = getPool(box)
  if (!pool) return () => {}

  let callbacks = pool.targets.get(target)
  if (!callbacks) {
    callbacks = new Set([callback])
    pool.targets.set(target, callbacks)
    pool.observer.observe(target, { box })
  } else {
    callbacks.add(callback)
    const cached = pool.lastEntries.get(target)
    if (cached) {
      queueMicrotask(() => {
        if (pool.targets.get(target)?.has(callback)) {
          invokeSafely(callback, cached)
        }
      })
    }
  }

  let disposed = false
  return () => {
    if (disposed) return
    disposed = true
    const current = pool.targets.get(target)
    if (!current) return
    current.delete(callback)
    if (current.size === 0) {
      pool.targets.delete(target)
      pool.lastEntries.delete(target)
      pool.observer.unobserve(target)
    }
  }
}

/**
 * 订阅目标元素内容盒行内宽度变化（按 `contentRect.width` 去重，首值 `0` 也会派发）。
 */
export function observeInlineSize(
  target: Element,
  onChange: (width: number) => void,
  options?: ObserveResizeOptions
): () => void {
  // 初值取 -1 而非 0：0 是合法宽度（如 display: none），首次收到 0 必须能正常通知。
  let lastWidth = -1
  return observeResize(
    target,
    entry => {
      const width = entry.contentRect.width
      if (lastWidth === width) return
      lastWidth = width
      onChange(width)
    },
    options
  )
}
