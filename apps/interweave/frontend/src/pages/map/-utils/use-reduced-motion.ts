import { computed, onScopeDispose, ref } from 'vue'

import { useSettingsStore } from '@/stores/settings'

/**
 * 合并应用内「减少动画」设置与系统级 `prefers-reduced-motion: reduce` 偏好。
 * 任一开启即返回 true，且在系统偏好或应用设置变更时实时响应。
 */
export function useReducedMotion() {
  const settings = useSettingsStore()
  const mq = typeof window !== 'undefined' ? window.matchMedia?.('(prefers-reduced-motion: reduce)') : undefined
  const osReduced = ref(Boolean(mq?.matches))

  if (mq) {
    const onChange = (event: MediaQueryListEvent) => {
      osReduced.value = event.matches
    }
    mq.addEventListener?.('change', onChange)
    onScopeDispose(() => {
      mq.removeEventListener?.('change', onChange)
    })
  }

  return computed(() => settings.reducedMotion || osReduced.value)
}
