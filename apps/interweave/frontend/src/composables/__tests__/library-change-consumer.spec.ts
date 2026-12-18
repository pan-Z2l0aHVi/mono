import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vite-plus/test'

import type { ResourceDTO } from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'
import { createLibraryChangeConsumer } from '../library-change-consumer'

describe('createLibraryChangeConsumer', () => {
  it('ignores gui-origin events to avoid redundant self-refetch', async () => {
    const fetchAll = vi.fn<() => Promise<ResourceDTO[]>>().mockResolvedValue([])
    const applyAll = vi.fn<(items: ResourceDTO[]) => void>()
    const consumer = createLibraryChangeConsumer({ fetchAll, applyAll, debounceMs: 10 })

    consumer.enqueue({ scope: 'resources', resource_ids: ['r1'], origin: 'gui' })
    await consumer.whenIdle()

    expect(fetchAll).not.toHaveBeenCalled()
    expect(applyAll).not.toHaveBeenCalled()
    consumer.dispose()
  })

  it('unions resources + tags events into a single refresh with onTagsChanged', async () => {
    const fetchAll = vi.fn<() => Promise<ResourceDTO[]>>().mockResolvedValue([fromPartial<ResourceDTO>({ id: 'r1' })])
    const applyAll = vi.fn<(items: ResourceDTO[]) => void>()
    const onTagsChanged = vi.fn<() => void>()
    const consumer = createLibraryChangeConsumer({ fetchAll, applyAll, onTagsChanged, debounceMs: 50 })

    consumer.enqueue({ scope: 'resources', resource_ids: ['r1'], origin: 'mcp' })
    consumer.enqueue({ scope: 'tags', resource_ids: ['r1', 'r2'], origin: 'mcp' })
    await consumer.whenIdle()

    expect(fetchAll).toHaveBeenCalledTimes(1)
    expect(applyAll).toHaveBeenCalledTimes(1)
    expect(onTagsChanged).toHaveBeenCalledTimes(1)
    consumer.dispose()
  })

  it('debounces rapid events and respects debounce window for events arriving mid-flight', async () => {
    vi.useFakeTimers()
    try {
      let resolveFirst!: (items: ResourceDTO[]) => void
      const fetchAll = vi
        .fn<() => Promise<ResourceDTO[]>>()
        .mockImplementationOnce(
          () =>
            new Promise<ResourceDTO[]>(resolve => {
              resolveFirst = resolve
            })
        )
        .mockResolvedValueOnce([fromPartial<ResourceDTO>({ id: 'r2' })])
      const applyAll = vi.fn<(items: ResourceDTO[]) => void>()
      const consumer = createLibraryChangeConsumer({ fetchAll, applyAll, debounceMs: 50 })

      consumer.enqueue({ scope: 'resources', resource_ids: ['r1'], origin: 'mcp' })
      await vi.advanceTimersByTimeAsync(30)
      consumer.enqueue({ scope: 'resources', resource_ids: ['r2'], origin: 'mcp' })
      await vi.advanceTimersByTimeAsync(30)
      expect(fetchAll).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(20)
      expect(fetchAll).toHaveBeenCalledTimes(1)

      // 新事件在首次拉取在途时到达，完成后不应绕过防抖窗口立刻拉取。
      consumer.enqueue({ scope: 'resources', resource_ids: ['r3'], origin: 'mcp' })
      resolveFirst([fromPartial<ResourceDTO>({ id: 'r1' })])
      await Promise.resolve()
      await Promise.resolve()
      expect(fetchAll).toHaveBeenCalledTimes(1)

      await vi.advanceTimersByTimeAsync(50)
      expect(fetchAll).toHaveBeenCalledTimes(2)
      expect(applyAll).toHaveBeenCalledTimes(2)
      consumer.dispose()
    } finally {
      vi.useRealTimers()
    }
  })

  it('forwards fetchAll errors when active and suppresses results/errors after dispose', async () => {
    let rejectInFlight!: (reason?: unknown) => void
    const fetchAll = vi
      .fn<() => Promise<ResourceDTO[]>>()
      .mockRejectedValueOnce(new Error('network blip'))
      .mockImplementationOnce(
        () =>
          new Promise<ResourceDTO[]>((_resolve, reject) => {
            rejectInFlight = reject
          })
      )
    const applyAll = vi.fn<(items: ResourceDTO[]) => void>()
    const onError = vi.fn<(err: unknown) => void>()
    const consumer = createLibraryChangeConsumer({ fetchAll, applyAll, onError, debounceMs: 10 })

    consumer.enqueue({ scope: 'resources', resource_ids: ['r1'], origin: 'mcp' })
    await consumer.whenIdle()
    expect(onError).toHaveBeenCalledTimes(1)

    // 发起第二次拉取并在途 dispose，随后拒绝 Promise 不应再次触发 onError。
    consumer.enqueue({ scope: 'resources', resource_ids: ['r2'], origin: 'mcp' })
    const idlePromise = consumer.whenIdle()
    consumer.dispose()
    rejectInFlight(new Error('late error after unmount'))
    await idlePromise
    await Promise.resolve()

    expect(onError).toHaveBeenCalledTimes(1)
    expect(applyAll).not.toHaveBeenCalled()
  })
})
