import { MutationObserver } from '@tanstack/query-core'
import { describe, expect, it, vi } from 'vite-plus/test'

import { AppHttpError } from '../errors'
import { createAppQueryClient, createOptimisticMutationHandlers, defineMutationOptions } from '../query'

interface Todo {
  id: string
  done: boolean
}

describe('createOptimisticMutationHandlers', () => {
  it('applies optimistic update immediately, rolls back to snapshot on error, and invalidates on settled using context.client', async () => {
    const queryClient = createAppQueryClient({ queries: { retry: false } })
    const queryKey = ['todos'] as const
    const initial: Todo[] = [{ id: '1', done: false }]
    queryClient.setQueryData(queryKey, initial)

    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')
    const cancelSpy = vi.spyOn(queryClient, 'cancelQueries')

    let rejectMutation!: (error: AppHttpError) => void
    const mutationOptions = defineMutationOptions({
      mutationFn: (_vars: { id: string; done: boolean }) =>
        new Promise<Todo>((_resolve, reject) => {
          rejectMutation = reject
        }),
      ...createOptimisticMutationHandlers<Todo[], { id: string; done: boolean }, typeof queryKey>({
        getQueryKey: () => queryKey,
        applyOptimistic: (prev, vars) =>
          (prev ?? []).map(item => (item.id === vars.id ? { ...item, done: vars.done } : item))
      })
    })

    const observer = new MutationObserver(queryClient, mutationOptions)
    const mutatePromise = observer.mutate({ id: '1', done: true }).catch(() => {})

    await vi.waitFor(() => {
      expect(queryClient.getQueryData<Todo[]>(queryKey)).toEqual([{ id: '1', done: true }])
    })
    expect(cancelSpy).toHaveBeenCalledWith({ queryKey })

    rejectMutation(
      new AppHttpError({ kind: 'http', status: 500, message: 'save failed', url: '/todos', method: 'PATCH' })
    )
    await mutatePromise

    expect(queryClient.getQueryData<Todo[]>(queryKey)).toEqual(initial)
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey })
  })

  it('works across two independent QueryClient instances without shared closure state', async () => {
    const clientA = createAppQueryClient()
    const clientB = createAppQueryClient()
    const key = ['counter'] as const
    clientA.setQueryData(key, 10)
    clientB.setQueryData(key, 100)

    const handlers = createOptimisticMutationHandlers<number, number, typeof key>({
      getQueryKey: () => key,
      applyOptimistic: (prev, delta) => (prev ?? 0) + delta,
      invalidateOnSettled: false
    })

    const obsA = new MutationObserver(clientA, {
      mutationFn: async (delta: number) => delta,
      ...handlers
    })
    const obsB = new MutationObserver(clientB, {
      mutationFn: async (delta: number) => delta,
      ...handlers
    })

    await Promise.all([obsA.mutate(5), obsB.mutate(20)])
    expect(clientA.getQueryData(key)).toBe(15)
    expect(clientB.getQueryData(key)).toBe(120)
  })
})
