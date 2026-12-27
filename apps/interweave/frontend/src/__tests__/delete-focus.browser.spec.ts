import '@/assets/global.css'
import '@greypan/web-ui'

import { toast } from '@greypan/web-ui/components/toast'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test'
import { createApp, h, nextTick, ref } from 'vue'

import { useDeferredResourceDelete } from '@/composables/use-deferred-resource-delete'
import { __resetUndoToastManagerForTest } from '@/composables/use-undo-toast'
import { useLibraryStore } from '@/stores/library'

import type { ResourceDTO } from '../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'
import {
  IngestionOrigin,
  ResourceKind
} from '../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import ResourceList from '../pages/library/-components/resource-list/index.vue'

function resourceDto(id: string): ResourceDTO {
  return {
    id,
    title: id,
    note: '',
    kind: ResourceKind.ResourceKindImage,
    size_bytes: 0,
    manual: true,
    ingestion_origin: IngestionOrigin.IngestionOriginManual,
    created_at: 1,
    updated_at: 1,
    sources: [],
    tags: []
  }
}

async function waitFor(condition: () => boolean, label: string) {
  for (let i = 0; i < 180; i++) {
    if (condition()) return
    await new Promise(resolve => requestAnimationFrame(resolve))
  }
  throw new Error(label)
}

describe('延迟删除后的焦点恢复', () => {
  beforeEach(() => {
    __resetUndoToastManagerForTest()
    toast._reset()
  })

  afterEach(() => {
    __resetUndoToastManagerForTest()
    toast._reset()
  })

  it('直接乐观隐藏并弹撤销提示后聚焦最邻近的剩余资源', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const store = useLibraryStore()
    store.setResources([resourceDto('first'), resourceDto('second')])

    const host = document.createElement('div')
    document.body.append(host)
    const list = ref<{ focusNearest(index: number): void }>()
    const { scheduleDeleteResources } = useDeferredResourceDelete({
      deleteResources: async ids => ({ deletedIds: ids, failedIds: [] })
    })

    const app = createApp({
      setup: () => () =>
        h('div', [
          h(ResourceList, {
            ref: list,
            resources: store.activeResources,
            activeResourceId: null,
            checkedIds: [],
            selectionMode: false,
            editingNameKey: null,
            editorRef: () => () => {},
            loading: false,
            runtimeAvailable: true,
            emptyDescription: '',
            resolveDefaultOpenWith: async () => '',
            resolveDefaultOpenWithIcon: () => Promise.resolve(null),
            fileManagerIconUrl: null
          })
        ])
    })
    app.use(pinia)

    try {
      app.mount(host)
      await waitFor(() => Boolean(host.querySelector('[data-resource-id="first"]')), '列表未渲染')
      const first = host.querySelector<HTMLElement>('[data-resource-id="first"]')!
      first.focus()
      const target = store.activeResources[0]!
      scheduleDeleteResources({
        resources: [target],
        onAfterHide: () => {
          void nextTick(() => list.value?.focusNearest(0))
        }
      })

      await waitFor(
        () => document.activeElement?.getAttribute('data-resource-id') === 'second',
        '乐观隐藏后焦点未到剩余资源'
      )
      expect(document.activeElement?.getAttribute('data-resource-id')).toBe('second')
    } finally {
      app.unmount()
      host.remove()
    }
  })
})
