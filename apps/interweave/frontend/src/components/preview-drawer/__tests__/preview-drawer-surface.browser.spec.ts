import '@/assets/global.css'
import '@greypan/web-ui'

import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick, ref } from 'vue'

import { query } from '@/__tests__/test-utils'
import type { ResourceSourceView, ResourceView } from '@/stores/library'

import { ResourceKind } from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import PreviewDrawer from '../index.vue'

const PAGE_COLOR = '#eef2ff'

function resourceOf(kind: ResourceKind): ResourceView {
  const preferred: ResourceSourceView = {
    id: 'source-surface',
    type: 'file',
    location: '/tmp/surface.txt',
    available: true,
    isPreferred: true,
    orderIndex: 0,
    mediaUrl: '/resource-media/source-surface',
    thumbnailUrl: null,
    metadata: null
  }
  return {
    id: `resource-${kind}`,
    title: 'surface',
    note: '',
    createdAt: 0,
    updatedAt: 0,
    sources: [preferred],
    preferred,
    tags: [],
    tagNames: [],
    available: true,
    kind,
    sizeBytes: 128
  }
}

const cleanups: (() => void)[] = []

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
  document.documentElement.style.removeProperty('--wui-color-page')
})

async function mountDrawer(resource: ResourceView) {
  document.documentElement.style.setProperty('--wui-color-page', PAGE_COLOR)
  const host = document.createElement('div')
  document.body.append(host)
  const current = ref(resource)
  const app = createApp({
    setup() {
      return () =>
        h(PreviewDrawer, {
          open: true,
          resource: current.value,
          mobile: false,
          openExternal: async () => {}
        })
    }
  })
  app.mount(host)
  cleanups.push(() => {
    app.unmount()
    host.remove()
  })
  await nextTick()
  const drawer = host.querySelector('web-ui-drawer')!
  const dialog = query<HTMLDialogElement>(drawer.shadowRoot, 'dialog')
  await vi.waitFor(() => expect(dialog.open).toBe(true))
  await vi.waitFor(() => {
    if (!drawer.querySelector('[data-document-mode]')) throw new Error('preview stage not ready')
  })
  return {
    drawer,
    stage: drawer.querySelector<HTMLElement>('[data-document-mode]')!,
    setResource: async (next: ResourceView) => {
      current.value = next
      await nextTick()
      await nextTick()
    }
  }
}

function drawerBody(drawer: Element): HTMLElement {
  const body = drawer.shadowRoot?.querySelector<HTMLElement>('.wui-drawer-body')
  if (!body) throw new Error('drawer body missing')
  return body
}

describe('预览抽屉文档/源码背景', () => {
  it('only overrides the preview drawer surface for document and source resources', async () => {
    const { drawer, stage, setResource } = await mountDrawer(resourceOf(ResourceKind.ResourceKindDocument))
    const pageColor = 'rgb(238, 242, 255)'

    expect(getComputedStyle(drawerBody(drawer)).backgroundColor).toBe(pageColor)
    expect(getComputedStyle(stage).backgroundColor).toBe('rgba(0, 0, 0, 0)')

    await setResource(resourceOf(ResourceKind.ResourceKindJSON))
    expect(getComputedStyle(drawerBody(drawer)).backgroundColor).toBe(pageColor)

    await setResource(resourceOf(ResourceKind.ResourceKindImage))
    expect(getComputedStyle(drawerBody(drawer)).backgroundColor).not.toBe(pageColor)
  })

  it('does not leak the page background variable into slotted content or nested overlays', async () => {
    const { drawer, stage } = await mountDrawer(resourceOf(ResourceKind.ResourceKindDocument))

    expect(getComputedStyle(stage).getPropertyValue('--wui-drawer-bg').trim()).toBe('')
    expect(getComputedStyle(drawer).getPropertyValue('--wui-drawer-bg').trim()).not.toBe('')

    const nestedProbe = document.createElement('div')
    nestedProbe.style.backgroundColor = 'var(--wui-drawer-bg, rgb(1, 2, 3))'
    stage.append(nestedProbe)
    expect(getComputedStyle(nestedProbe).backgroundColor).toBe('rgb(1, 2, 3)')
    nestedProbe.remove()
  })
})
