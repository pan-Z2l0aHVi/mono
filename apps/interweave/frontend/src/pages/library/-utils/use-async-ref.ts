import { onScopeDispose, shallowRef, watch, type ShallowRef } from 'vue'

export interface UseAsyncRefReturn<T> {
  /** 绑定到模板 `ref` 或由外部赋值的浅层引用。 */
  target: ShallowRef<T | null>
  /** 引用已就绪时同步执行；尚未就绪时入队等待挂载后回放，并返回取消函数。 */
  invoke: (fn: (value: T) => void) => () => void
  /** 清空所有尚未执行的排队回调。 */
  clear: () => void
}

/**
 * 为延迟就绪的引用（如异步组件实例、条件挂载的 DOM / Web Component）提供安全调用封装：
 * 就绪后走零开销同步调用，就绪前自动排队并在挂载完成（`flush: 'post'`）后按序回放。
 */
export function useAsyncRef<T>(target: ShallowRef<T | null> = shallowRef<T | null>(null)): UseAsyncRefReturn<T> {
  const queue: Array<(value: T) => void> = []

  const clear = () => {
    queue.length = 0
  }

  watch(
    target,
    value => {
      if (value == null || queue.length === 0) return
      const pending = queue.splice(0)
      for (const fn of pending) {
        fn(value)
      }
    },
    { flush: 'post' }
  )

  onScopeDispose(clear)

  const invoke = (fn: (value: T) => void) => {
    if (target.value != null) {
      fn(target.value)
      return () => {}
    }
    queue.push(fn)
    return () => {
      const idx = queue.indexOf(fn)
      if (idx !== -1) queue.splice(idx, 1)
    }
  }

  return { target, invoke, clear }
}
