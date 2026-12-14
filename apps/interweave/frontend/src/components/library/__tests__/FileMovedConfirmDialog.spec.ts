// @vitest-environment jsdom

import type { WebUiButton, WebUiDialog } from '@greypan/web-ui'
import { describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick, ref } from 'vue'

import type { FileMovedEventDTO } from '@/services/library/types'

import FileMovedConfirmDialog from '../FileMovedConfirmDialog.vue'

function movedEvent(overrides: Partial<FileMovedEventDTO> = {}): FileMovedEventDTO {
  return {
    source_id: 'src-1',
    resource_id: 'res-1',
    resource_title: '设计稿',
    old_location: '/docs/design.png',
    new_location: '/archive/design.png',
    ...overrides
  }
}

function mountDialog(
  items: FileMovedEventDTO[],
  listeners: { onConfirm?: (ids: string[]) => void; onCancel?: () => void } = {}
) {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({
    render: () => h(FileMovedConfirmDialog, { open: true, items, ...listeners })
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
  const element = [...host.querySelectorAll<WebUiButton>('[slot="footer"] web-ui-button')].find(
    candidate => candidate.textContent?.trim() === label
  )
  if (!element) throw new Error(`button ${label} not found`)
  return element
}

describe('FileMovedConfirmDialog', () => {
  it('单条移动展示原路径与新路径，确认返回对应 source_id，取消触发 cancel', async () => {
    const onConfirm = vi.fn<(ids: string[]) => void>()
    const onCancel = vi.fn<() => void>()
    const mounted = mountDialog([movedEvent()], { onConfirm, onCancel })
    try {
      await nextTick()
      expect(mounted.host.textContent).toContain('原文件已移动')
      expect(mounted.host.textContent).toContain('设计稿')
      expect(mounted.host.textContent).toContain('/docs/design.png')
      expect(mounted.host.textContent).toContain('/archive/design.png')

      footerButton(mounted.host, '更新路径').click()
      footerButton(mounted.host, '取消').click()

      await vi.waitFor(() => expect(onConfirm).toHaveBeenCalledExactlyOnceWith(['src-1']))
      expect(onCancel).toHaveBeenCalledOnce()
    } finally {
      mounted.close()
    }
  })

  it('批量移动默认全选，取消勾选某项后仅提交仍勾选的 source_id', async () => {
    const onConfirm = vi.fn<(ids: string[]) => void>()
    const mounted = mountDialog(
      [
        movedEvent({
          source_id: 'src-1',
          resource_title: '曲目 A',
          old_location: '/a.mp3',
          new_location: '/new/a.mp3'
        }),
        movedEvent({ source_id: 'src-2', resource_title: '曲目 B', old_location: '/b.mp3', new_location: '/new/b.mp3' })
      ],
      { onConfirm }
    )
    try {
      await nextTick()
      const checkboxes = [...mounted.host.querySelectorAll<HTMLInputElement>('web-ui-checkbox')]
      expect(checkboxes).toHaveLength(2)
      expect(checkboxes.every(cb => cb.checked || cb.hasAttribute('checked'))).toBe(true)

      // 取消勾选第二项
      checkboxes[1]!.checked = false
      checkboxes[1]!.dispatchEvent(new Event('change'))
      await nextTick()

      const confirmBtn = footerButton(mounted.host, '更新路径 (1)')
      confirmBtn.click()
      await vi.waitFor(() => expect(onConfirm).toHaveBeenCalledExactlyOnceWith(['src-1']))
    } finally {
      mounted.close()
    }
  })

  it('收到 open-change(false) 时触发 cancel，且关闭后保留列表避免退场高度跳变', async () => {
    const open = ref(true)
    const items = ref<FileMovedEventDTO[]>([movedEvent()])
    const onCancel = vi.fn<() => void>()
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({
      setup: () => () =>
        h(FileMovedConfirmDialog, {
          open: open.value,
          items: items.value,
          onCancel
        })
    })
    app.mount(host)
    try {
      await nextTick()
      const dialog = host.querySelector<WebUiDialog>('web-ui-dialog')!
      dialog.dispatchEvent(new CustomEvent('open-change', { detail: { open: false } }))
      await nextTick()
      expect(onCancel).toHaveBeenCalledOnce()

      open.value = false
      items.value = []
      await nextTick()
      expect(host.textContent).toContain('/archive/design.png')
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('busy 期间禁止 Escape 关闭，空闲时恢复', async () => {
    const busy = ref(true)
    const onCancel = vi.fn<() => void>()
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({
      setup: () => () =>
        h(FileMovedConfirmDialog, {
          open: true,
          items: [movedEvent()],
          busy: busy.value,
          onCancel
        })
    })
    app.mount(host)
    try {
      await nextTick()
      const dialog = host.querySelector<WebUiDialog>('web-ui-dialog')!
      expect(dialog.noEscapeClose).toBe(true)
      dialog.dispatchEvent(new CustomEvent('open-change', { detail: { open: false } }))
      await nextTick()
      expect(onCancel).not.toHaveBeenCalled()

      busy.value = false
      await nextTick()
      expect(dialog.noEscapeClose).toBe(false)
    } finally {
      app.unmount()
      host.remove()
    }
  })
})
