import { ref } from 'vue'

import { registerUndoResetHook } from '@/composables/use-undo-toast'

export const pendingRemovedExclusionIds = ref<string[]>([])

registerUndoResetHook(() => {
  pendingRemovedExclusionIds.value = []
})

export function isExclusionNotFoundError(cause: unknown): boolean {
  const text = cause instanceof Error ? cause.message : typeof cause === 'string' ? cause : ''
  return /not found|不存在|no rows/i.test(text)
}
