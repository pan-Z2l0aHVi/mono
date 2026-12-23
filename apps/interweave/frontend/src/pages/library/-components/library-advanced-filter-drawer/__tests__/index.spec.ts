import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick } from 'vue'

import LibraryAdvancedFilterDrawer from '../index.vue'

function mountDrawer(props: Partial<InstanceType<typeof LibraryAdvancedFilterDrawer>['$props']> = {}) {
  const host = document.createElement('div')
  document.body.appendChild(host)

  const onUpdateOpen = vi.fn<(v: boolean) => void>()
  const onUpdateFilterSource = vi.fn<(v: string) => void>()
  const onUpdateTagMatchMode = vi.fn<(v: string) => void>()
  const onUpdateUntaggedOnly = vi.fn<(v: boolean) => void>()
  const onToggleIncludeTag = vi.fn<(tag: string) => void>()
  const onToggleExcludeTag = vi.fn<(tag: string) => void>()
  const onToggleFormat = vi.fn<(fmt: string) => void>()
  const onReset = vi.fn<() => void>()

  const app = createApp({
    render() {
      return h(LibraryAdvancedFilterDrawer, {
        open: true,
        mobile: false,
        filterSource: 'all',
        includeTags: [],
        excludeTags: [],
        tagMatchMode: 'and',
        untaggedOnly: false,
        selectedFormats: [],
        allTagNames: ['design', 'ops'],
        tagColors: {},
        availableFormats: ['pdf', 'png'],
        hasActiveFilter: false,
        'onUpdate:open': onUpdateOpen,
        'onUpdate:filterSource': onUpdateFilterSource,
        'onUpdate:tagMatchMode': onUpdateTagMatchMode,
        'onUpdate:untaggedOnly': onUpdateUntaggedOnly,
        onToggleIncludeTag,
        onToggleExcludeTag,
        onToggleFormat,
        onReset,
        ...props
      })
    }
  })

  app.mount(host)

  return {
    host,
    spies: {
      onUpdateOpen,
      onUpdateFilterSource,
      onUpdateTagMatchMode,
      onUpdateUntaggedOnly,
      onToggleIncludeTag,
      onToggleExcludeTag,
      onToggleFormat,
      onReset
    },
    close() {
      app.unmount()
      host.remove()
    }
  }
}

describe('LibraryAdvancedFilterDrawer', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('emits source, tag include/exclude, format toggle, and reset events', async () => {
    const mounted = mountDrawer({ hasActiveFilter: true })
    try {
      await nextTick()

      // Toggle source via web-ui-segmented
      const sourceSegmented = mounted.host.querySelector<HTMLElement & { value: string }>(
        'web-ui-segmented[aria-label="来源筛选"]'
      )
      expect(sourceSegmented).toBeTruthy()
      sourceSegmented!.value = 'file'
      sourceSegmented!.dispatchEvent(new CustomEvent('change', { bubbles: true }))
      expect(mounted.spies.onUpdateFilterSource).toHaveBeenCalledWith('file')

      // Click tag in default include mode
      const designTag = [...mounted.host.querySelectorAll<HTMLButtonElement>('button')].find(
        btn => btn.textContent?.trim() === 'design'
      )
      expect(designTag).toBeDefined()
      designTag!.click()
      expect(mounted.spies.onToggleIncludeTag).toHaveBeenCalledWith('design')

      // Right-click ops tag to toggle exclude
      const opsTag = [...mounted.host.querySelectorAll<HTMLButtonElement>('button')].find(
        btn => btn.textContent?.trim() === 'ops'
      )
      expect(opsTag).toBeDefined()
      opsTag!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
      expect(mounted.spies.onToggleExcludeTag).toHaveBeenCalledWith('ops')

      // Click format chip
      const pdfBtn = [...mounted.host.querySelectorAll<HTMLButtonElement>('button')].find(
        btn => btn.textContent?.trim() === '.pdf'
      )
      expect(pdfBtn).toBeDefined()
      pdfBtn!.click()
      expect(mounted.spies.onToggleFormat).toHaveBeenCalledWith('pdf')

      // Click reset button
      const resetBtn = [...mounted.host.querySelectorAll<HTMLButtonElement>('button')].find(btn =>
        btn.textContent?.includes('重置筛选')
      )
      expect(resetBtn).toBeTruthy()
      resetBtn!.click()
      expect(mounted.spies.onReset).toHaveBeenCalledTimes(1)
    } finally {
      mounted.close()
    }
  })

  it('collapses tag selection section when untaggedOnly is enabled', async () => {
    const mounted = mountDrawer({ untaggedOnly: true })
    try {
      await nextTick()
      const collapse = mounted.host.querySelector<HTMLElement & { open?: boolean }>('web-ui-collapse')
      expect(collapse).toBeTruthy()
      expect(collapse!.hasAttribute('open')).toBe(false)
      expect(mounted.host.textContent).toContain('仅未打标')
    } finally {
      mounted.close()
    }
  })
})
