import { describe, expect, it, vi } from 'vite-plus/test'
import { createApp, defineComponent, effectScope, h, nextTick, shallowRef } from 'vue'

import { useAsyncRef } from '../use-async-ref'

describe('useAsyncRef', () => {
  it('引用已就绪时 invoke 立即同步执行', () => {
    const scope = effectScope()
    const order: string[] = []
    const instance = { open: vi.fn<() => number>(() => order.push('open')) }

    scope.run(() => {
      const { target, invoke } = useAsyncRef<typeof instance>()
      target.value = instance
      invoke(el => el.open())
      order.push('after')
    })

    expect(instance.open).toHaveBeenCalledTimes(1)
    expect(order).toEqual(['open', 'after'])
    scope.stop()
  })

  it('引用未就绪时入队，赋值后按 FIFO 顺序回放且只执行一次', async () => {
    const scope = effectScope()
    const calls: string[] = []
    const instance = {
      run: (tag: string) => calls.push(tag)
    }

    let api!: ReturnType<typeof useAsyncRef<typeof instance>>
    scope.run(() => {
      api = useAsyncRef<typeof instance>()
      api.invoke(el => el.run('first'))
      api.invoke(el => el.run('second'))
    })

    expect(calls).toEqual([])

    api.target.value = instance
    await nextTick()
    expect(calls).toEqual(['first', 'second'])

    // 再次切换引用不会重放已消费的回调
    api.target.value = null
    await nextTick()
    api.target.value = instance
    await nextTick()
    expect(calls).toEqual(['first', 'second'])

    scope.stop()
  })

  it('invoke 返回的取消函数可撤销尚未执行的排队回调', async () => {
    const scope = effectScope()
    const calls: string[] = []
    const instance = { run: (tag: string) => calls.push(tag) }

    let api!: ReturnType<typeof useAsyncRef<typeof instance>>
    scope.run(() => {
      api = useAsyncRef<typeof instance>()
      const cancelFirst = api.invoke(el => el.run('first'))
      api.invoke(el => el.run('second'))
      cancelFirst()
    })

    api.target.value = instance
    await nextTick()
    expect(calls).toEqual(['second'])
    scope.stop()
  })

  it('clear 与作用域销毁会自动清空未执行的排队回调', async () => {
    const scope1 = effectScope()
    const spy1 = vi.fn<(value: { id: number }) => void>()
    let api1!: ReturnType<typeof useAsyncRef<{ id: number }>>
    scope1.run(() => {
      api1 = useAsyncRef<{ id: number }>()
      api1.invoke(spy1)
      api1.clear()
    })
    api1.target.value = { id: 1 }
    await nextTick()
    expect(spy1).not.toHaveBeenCalled()
    scope1.stop()

    const externalTarget = shallowRef<{ id: number } | null>(null)
    const scope2 = effectScope()
    const spy2 = vi.fn<(value: { id: number }) => void>()
    scope2.run(() => {
      const { invoke } = useAsyncRef(externalTarget)
      invoke(spy2)
    })
    scope2.stop()

    externalTarget.value = { id: 2 }
    await nextTick()
    expect(spy2).not.toHaveBeenCalled()
  })

  it('前一条回调抛错时不会把队列滞留到下次赋值重复触发', async () => {
    const errors: unknown[] = []
    let api!: ReturnType<typeof useAsyncRef<{ id: number }>>
    const first = vi.fn<() => void>(() => {
      throw new Error('boom')
    })

    const host = document.createElement('div')
    const app = createApp(
      defineComponent({
        setup() {
          api = useAsyncRef<{ id: number }>()
          api.invoke(first)
          return () => h('div')
        }
      })
    )
    app.config.errorHandler = err => {
      errors.push(err)
    }

    app.mount(host)
    try {
      api.target.value = { id: 1 }
      await nextTick()
      expect(errors).toHaveLength(1)
      expect(first).toHaveBeenCalledTimes(1)

      // 队列已在执行前摘空，重新赋值不再重复触发
      api.target.value = null
      await nextTick()
      api.target.value = { id: 2 }
      await nextTick()
      expect(first).toHaveBeenCalledTimes(1)
    } finally {
      app.unmount()
    }
  })
})
