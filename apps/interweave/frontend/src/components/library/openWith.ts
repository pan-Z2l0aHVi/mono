import { ref, watch } from 'vue'

import type { ResourceView } from '@/stores/library'

/**
 * 解析并缓存资源「打开方式」默认应用的显示名与真实图标；切资源或重开抽屉时用递增序号作废陈旧响应。
 */
export function useDefaultOpenWith(
  open: () => boolean,
  resource: () => ResourceView | null,
  resolveName?: (resource: ResourceView) => Promise<string>,
  resolveIcon?: (resource: ResourceView) => Promise<string | null>
) {
  const defaultOpenWithName = ref('')
  const defaultOpenWithIconUrl = ref<string | null>(null)
  let requestId = 0

  watch(
    () => [open(), resource()?.id] as const,
    ([isOpen]) => {
      const request = ++requestId
      const current = resource()
      if (!isOpen || !current) return
      defaultOpenWithName.value = ''
      defaultOpenWithIconUrl.value = null
      if (resolveName) {
        void resolveName(current).then(name => {
          if (request !== requestId) return
          defaultOpenWithName.value = name
        })
      }
      if (resolveIcon) {
        void resolveIcon(current).then(icon => {
          if (request !== requestId) return
          defaultOpenWithIconUrl.value = icon
        })
      }
    },
    { immediate: true }
  )

  return { defaultOpenWithName, defaultOpenWithIconUrl }
}
