// @vitest-environment jsdom

import * as browserKit from '@greypan/browser-kit'
import type { WebUiButton, WebUiDialog, WebUiMiddleEllipsis } from '@greypan/web-ui'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick, ref } from 'vue'

import type { LibraryDuplicatePrompt } from '@/utils/library/add-queue'

import { ResourceLocationMatchDTO } from '../../../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'
import DuplicateConfirmDialog from '../index.vue'

function prompt(overrides: Partial<LibraryDuplicatePrompt> = {}): LibraryDuplicatePrompt {
  return {
    kind: 'file',
    location: '/tmp/photo.png',
    matches: [
      new ResourceLocationMatchDTO({
        resource_id: 'resource-1',
        title: '既有图片',
        location: '/library/photo.png'
      })
    ],
    ...overrides
  }
}

function mountDialog(
  listeners: {
    onAccept?: () => void
    onCancel?: () => void
    onLocate?: (id: string) => void
    canLocate?: boolean
  } = {},
  value: LibraryDuplicatePrompt = prompt()
) {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({
    render: () => h(DuplicateConfirmDialog, { open: true, prompt: value, ...listeners })
  })
  app.mount(host)
  return {
    host,
    close: () => {
      app.unmount()
      host.remove()
    }
  }
}

function footerButton(host: HTMLElement, label: string) {
  const element = [...host.querySelectorAll<WebUiButton>('web-ui-button')].find(
    candidate => candidate.textContent?.trim() === label
  )
  if (!element) throw new Error(`button ${label} not found`)
  return element
}

afterEach(() => vi.restoreAllMocks())
describe('DuplicateConfirmDialog', () => {
  it('收到 open-change(false) 时按取消裁决', async () => {
    const onCancel = vi.fn<() => void>()
    const onAccept = vi.fn<() => void>()
    const mounted = mountDialog({ onAccept, onCancel })
    try {
      await nextTick()
      const dialog = mounted.host.querySelector<WebUiDialog>('web-ui-dialog')!
      dialog.dispatchEvent(new CustomEvent('open-change', { detail: { open: false } }))
      await nextTick()

      expect(onCancel).toHaveBeenCalledOnce()
      expect(onAccept).not.toHaveBeenCalled()
    } finally {
      mounted.close()
    }
  })

  it('列出已有资源的标题与位置', async () => {
    const mounted = mountDialog()
    try {
      await nextTick()
      const titleEl = mounted.host.querySelector<WebUiMiddleEllipsis>('web-ui-middle-ellipsis')
      expect(titleEl?.text ?? titleEl?.getAttribute('text')).toBe('既有图片')
      const text = mounted.host.textContent ?? ''
      expect(text).toContain('/library/photo.png')
      expect(mounted.host.querySelectorAll('li')).toHaveLength(1)
    } finally {
      mounted.close()
    }
  })

  it('全局唯一模式下仅提供「知道了」主按钮并触发 cancel 裁决', async () => {
    const onCancel = vi.fn<() => void>()
    const mounted = mountDialog({ onCancel })
    try {
      await nextTick()
      expect(mounted.host.textContent).toContain('已自动跳过重复导入')
      const buttons = [...mounted.host.querySelectorAll<WebUiButton>('[slot="footer"] web-ui-button')]
      expect(buttons.map(button => button.textContent?.trim())).toEqual(['知道了'])
      expect(buttons[0]?.getAttribute('variant')).toBe('primary')

      footerButton(mounted.host, '知道了').click()
      expect(onCancel).toHaveBeenCalledOnce()
    } finally {
      mounted.close()
    }
  })

  it('点击重复项左侧复制按钮仅当前条显示已复制状态，不联动同路径其他条目', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: false }))
    )
    const copySpy = vi.spyOn(browserKit, 'copyToClipboard').mockResolvedValue(undefined)
    const mounted = mountDialog(
      {},
      prompt({
        matches: [
          new ResourceLocationMatchDTO({
            resource_id: 'resource-1',
            title: '较早的记录',
            location: '/library/photo.png'
          }),
          new ResourceLocationMatchDTO({
            resource_id: 'resource-2',
            title: '较晚的记录',
            location: '/library/photo.png'
          })
        ]
      })
    )
    try {
      await nextTick()
      const copyButtons = mounted.host.querySelectorAll<HTMLElement>(
        'web-ui-button[aria-label="复制 /library/photo.png"]'
      )
      expect(copyButtons).toHaveLength(2)
      copyButtons[0]!.click()
      await nextTick()

      expect(copySpy).toHaveBeenCalledExactlyOnceWith('/library/photo.png')
      expect(copyButtons[0]!.getAttribute('aria-label')).toBe('已复制 /library/photo.png')
      expect(copyButtons[1]!.getAttribute('aria-label')).toBe('复制 /library/photo.png')
    } finally {
      copySpy.mockRestore()
      vi.unstubAllGlobals()
      mounted.close()
    }
  })

  it('导入链接重复时标题显示「资源库中已有这个链接」', async () => {
    const mounted = mountDialog(
      {},
      prompt({
        kind: 'url',
        location: 'https://example.com',
        matches: [
          new ResourceLocationMatchDTO({
            resource_id: 'resource-1',
            title: '示例网页',
            location: 'https://example.com'
          })
        ]
      })
    )
    try {
      await nextTick()
      expect(mounted.host.textContent).toContain('资源库中已有这个链接')
      expect(mounted.host.textContent).not.toContain('资源库中已有这个文件')
    } finally {
      mounted.close()
    }
  })

  it('关闭时 prompt 置空仍保留已渲染列表，避免退场动画期间高度跳变', async () => {
    const open = ref(true)
    const currentPrompt = ref<LibraryDuplicatePrompt | null>(prompt())
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({
      setup: () => () =>
        h(DuplicateConfirmDialog, {
          open: open.value,
          prompt: currentPrompt.value,
          onAccept: () => {},
          onCancel: () => {}
        })
    })
    app.mount(host)
    try {
      await nextTick()
      expect(host.querySelectorAll('li')).toHaveLength(1)
      open.value = false
      currentPrompt.value = null
      await nextTick()

      expect(host.querySelectorAll('li')).toHaveLength(1)
      expect(host.textContent).toContain('/library/photo.png')
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('同一位置命中多个资源时逐条列出', async () => {
    const mounted = mountDialog(
      {},
      prompt({
        matches: [
          new ResourceLocationMatchDTO({
            resource_id: 'resource-1',
            title: '较早的记录',
            location: '/library/photo.png'
          }),
          new ResourceLocationMatchDTO({
            resource_id: 'resource-2',
            title: '较晚的记录',
            location: '/library/photo.png'
          })
        ]
      })
    )
    try {
      await nextTick()
      expect(mounted.host.querySelectorAll('li')).toHaveLength(2)
      const titles = [...mounted.host.querySelectorAll('li web-ui-middle-ellipsis')].map(node =>
        node.getAttribute('aria-label')
      )
      expect(titles).toEqual(['较早的记录', '较晚的记录'])
      const tooltips = [...mounted.host.querySelectorAll('li web-ui-tooltip')]
      expect(tooltips).toHaveLength(2)
      expect(tooltips.every(tooltip => tooltip.hasAttribute('portal'))).toBe(true)
    } finally {
      mounted.close()
    }
  })

  it('批量重复模式展示所有跳过项且不提供复选框与强制导入按钮', async () => {
    const onCancel = vi.fn<() => void>()
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({
      render: () =>
        h(DuplicateConfirmDialog, {
          open: true,
          prompts: [
            prompt({ location: '/tmp/a.png' }),
            prompt({
              location: '/tmp/b.png',
              matches: [
                new ResourceLocationMatchDTO({
                  resource_id: 'resource-2',
                  title: '既有图片 B',
                  location: '/library/b.png'
                })
              ]
            })
          ],
          onCancel
        })
    })
    app.mount(host)
    try {
      await nextTick()
      expect(host.querySelectorAll('web-ui-checkbox')).toHaveLength(0)
      expect(host.querySelectorAll('li')).toHaveLength(2)
      expect(host.textContent).toContain('/tmp/a.png')
      expect(host.textContent).toContain('/tmp/b.png')
      const header = host.querySelector<HTMLElement>('[slot="header"]')
      expect(header?.textContent).toContain('资源库中已有 2 个重复项')
      expect(header?.childElementCount).toBe(1)

      footerButton(host, '知道了').click()
      expect(onCancel).toHaveBeenCalledOnce()
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('单条重复且 canLocate 为 true 时展示「定位已有资源」，点击发出目标资源 ID', async () => {
    const onLocate = vi.fn<(resourceId: string) => void>()
    const mounted = mountDialog({ canLocate: true, onLocate })
    try {
      await nextTick()
      footerButton(mounted.host, '定位已有资源').click()
      expect(onLocate).toHaveBeenCalledWith('resource-1')
    } finally {
      mounted.close()
    }
  })
})
