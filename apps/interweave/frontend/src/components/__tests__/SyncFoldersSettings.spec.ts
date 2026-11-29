// @vitest-environment jsdom

import '@greypan/web-ui'

import type { WebUiCheckbox } from '@greypan/web-ui'
import { describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick } from 'vue'

import { SyncExclusionKind, SyncFolderStatus, type LibraryRuntime, type SyncFolderDTO } from '@/services/library'

import SyncFoldersSettings from '../SyncFoldersSettings.vue'

function makeFolder(overrides: Partial<SyncFolderDTO> = {}): SyncFolderDTO {
  return {
    id: 'folder-1',
    root_path: '/Users/demo/Docs',
    enabled: true,
    status: SyncFolderStatus.SyncFolderStatusActive,
    last_error: '',
    last_synced_at: 1000,
    created_at: 1000,
    synced_count: 5,
    exclusions: [],
    breaker_missing_count: 0,
    breaker_generation: 0,
    ...overrides
  }
}

function makeRuntime(
  overrides: {
    sync?: Partial<LibraryRuntime['sync']>
    system?: Partial<LibraryRuntime['system']>
  } = {}
): LibraryRuntime {
  return {
    isAvailable: true,
    resources: {} as LibraryRuntime['resources'],
    sources: {} as LibraryRuntime['sources'],
    media: {} as LibraryRuntime['media'],
    events: {
      onFilesDropped: () => () => {},
      onURLsDropped: () => () => {},
      onSourceAvailability: () => () => {},
      onPreviewRevoked: () => () => {},
      onResourceBatchProgress: () => () => {},
      onSyncBatchApplied: () => () => {},
      onSyncFolderChanged: () => () => {}
    },
    sync: {
      listFolders: vi.fn<LibraryRuntime['sync']['listFolders']>(async () => []),
      prescanFolder: vi.fn<LibraryRuntime['sync']['prescanFolder']>(async rawPath => ({
        root_path: rawPath,
        total_files: 3,
        subdirs: []
      })),
      addFolder: vi.fn<LibraryRuntime['sync']['addFolder']>(async input => makeFolder({ root_path: input.root_path })),
      removeFolder: vi.fn<LibraryRuntime['sync']['removeFolder']>(async () => []),
      setFolderEnabled: vi.fn<LibraryRuntime['sync']['setFolderEnabled']>(async (_id, enabled) =>
        makeFolder({ enabled })
      ),
      addExclusion: vi.fn<LibraryRuntime['sync']['addExclusion']>(async () => makeFolder()),
      removeExclusion: vi.fn<LibraryRuntime['sync']['removeExclusion']>(async () => makeFolder()),
      clearDeletedFileExclusions: vi.fn<LibraryRuntime['sync']['clearDeletedFileExclusions']>(async () => makeFolder()),
      retryFolder: vi.fn<LibraryRuntime['sync']['retryFolder']>(async () => ({
        added_ids: [],
        updated_ids: [],
        removed_ids: []
      })),
      confirmMassDelete: vi.fn<LibraryRuntime['sync']['confirmMassDelete']>(async () => ({
        added_ids: [],
        updated_ids: [],
        removed_ids: []
      })),
      ...overrides.sync
    },
    system: {
      chooseDirectory: vi.fn<LibraryRuntime['system']['chooseDirectory']>(async () => null),
      ...overrides.system
    } as LibraryRuntime['system']
  }
}

async function flushPromises() {
  await Promise.resolve()
  await nextTick()
  await Promise.resolve()
  await nextTick()
}

describe('SyncFoldersSettings', () => {
  it('大目录预扫 (>20) 弹出确认框，取消勾选子目录时零 IPC 算术扣减预计文件数', async () => {
    const prescanFolder = vi.fn<LibraryRuntime['sync']['prescanFolder']>(async () => ({
      root_path: '/Users/demo/Big',
      total_files: 35,
      subdirs: [
        { rel_path: 'archive', name: 'archive', file_count: 15 },
        { rel_path: 'notes', name: 'notes', file_count: 10 }
      ]
    }))
    const addFolder = vi.fn<LibraryRuntime['sync']['addFolder']>(async input =>
      makeFolder({ id: 'big-1', root_path: input.root_path, synced_count: 20 })
    )
    const runtime = makeRuntime({
      sync: { prescanFolder, addFolder },
      system: { chooseDirectory: vi.fn<LibraryRuntime['system']['chooseDirectory']>(async () => '/Users/demo/Big') }
    })

    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({ render: () => h(SyncFoldersSettings, { runtime }) })
    app.mount(host)
    try {
      await flushPromises()
      const addBtn = host.querySelector<HTMLElement>('web-ui-button[aria-label="添加同步文件夹"]')!
      addBtn.click()
      await flushPromises()

      // 弹出预扫确认框，初始预计 35 个文件
      expect(host.textContent).toContain('35')
      expect(addFolder).not.toHaveBeenCalled()

      // 取消勾选 archive (15 个文件) → 零额外 prescan IPC，预计数变为 20
      const checkboxes = host.querySelectorAll<WebUiCheckbox>('web-ui-checkbox')
      const archiveCheckbox = checkboxes[0]!
      archiveCheckbox.checked = false
      archiveCheckbox.dispatchEvent(new Event('change', { bubbles: true }))
      await nextTick()

      expect(prescanFolder).toHaveBeenCalledTimes(1)
      expect(host.textContent).toContain('20')

      // 点击「开始同步」提交排除规则
      const confirmBtn = [...host.querySelectorAll<HTMLElement>('web-ui-button')].find(
        btn => btn.textContent?.trim() === '开始同步'
      )!
      confirmBtn.click()
      await flushPromises()

      expect(addFolder).toHaveBeenCalledWith({
        root_path: '/Users/demo/Big',
        exclusions: [{ kind: 'dir', pattern: 'archive' }]
      })
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('区分 paused_root_missing 与 paused_mass_delete 的独立恢复按钮', async () => {
    const retryFolder = vi.fn<LibraryRuntime['sync']['retryFolder']>(async () => ({
      added_ids: [],
      updated_ids: [],
      removed_ids: []
    }))
    const confirmMassDelete = vi.fn<LibraryRuntime['sync']['confirmMassDelete']>(async () => ({
      added_ids: [],
      updated_ids: [],
      removed_ids: []
    }))
    const runtime = makeRuntime({
      sync: {
        listFolders: vi.fn<LibraryRuntime['sync']['listFolders']>(async () => [
          makeFolder({
            id: 'f-miss',
            root_path: '/Volumes/USB',
            status: SyncFolderStatus.SyncFolderStatusPausedRootMissing
          }),
          makeFolder({
            id: 'f-mass',
            root_path: '/Users/demo/Work',
            status: SyncFolderStatus.SyncFolderStatusPausedMassDelete,
            breaker_missing_count: 25,
            breaker_generation: 7
          })
        ]),
        retryFolder,
        confirmMassDelete
      }
    })

    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({ render: () => h(SyncFoldersSettings, { runtime }) })
    app.mount(host)
    try {
      await flushPromises()
      const buttons = [...host.querySelectorAll<HTMLElement>('web-ui-button')]
      const retryBtn = buttons.find(btn => btn.textContent?.trim() === '重新检测目录')
      const confirmBtn = buttons.find(btn => btn.textContent?.trim() === '确认变更并继续')
      expect(retryBtn).toBeTruthy()
      expect(confirmBtn).toBeTruthy()

      retryBtn!.click()
      await flushPromises()
      expect(retryFolder).toHaveBeenCalledWith('f-miss')

      confirmBtn!.click()
      await flushPromises()
      expect(confirmMassDelete).toHaveBeenCalledWith('f-mass', 7)
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('未选中时底部「-」禁用；选中文件夹后启用并点击弹出移除确认框', async () => {
    const removeFolder = vi.fn<LibraryRuntime['sync']['removeFolder']>(async () => [])
    const runtime = makeRuntime({
      sync: {
        listFolders: vi.fn<LibraryRuntime['sync']['listFolders']>(async () => [
          makeFolder({ id: 'f-1', root_path: '/Users/demo/Docs' }),
          makeFolder({ id: 'f-2', root_path: '/Users/demo/Photos' })
        ]),
        removeFolder
      }
    })

    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({ render: () => h(SyncFoldersSettings, { runtime }) })
    app.mount(host)
    try {
      await flushPromises()
      const removeBtn = host.querySelector<HTMLElement & { disabled?: boolean }>(
        'web-ui-button[aria-label="移除同步文件夹"]'
      )!
      expect(removeBtn).toBeTruthy()
      expect(removeBtn.hasAttribute('disabled') || removeBtn.disabled).toBe(true)

      const options = [...host.querySelectorAll<HTMLElement>('[role="option"]')]
      expect(options).toHaveLength(2)
      options[1]!.click()
      await nextTick()

      expect(options[1]!.getAttribute('aria-selected')).toBe('true')
      expect(removeBtn.hasAttribute('disabled')).toBe(false)

      removeBtn.click()
      await nextTick()

      expect(host.textContent).toContain('移除后将停止监听「Photos」')
      const confirmBtn = [...host.querySelectorAll<HTMLElement>('web-ui-button')].find(
        btn => btn.textContent?.trim() === '移除'
      )!
      confirmBtn.click()
      await flushPromises()

      expect(removeFolder).toHaveBeenCalledWith('f-2', false)
      expect(host.querySelectorAll('[role="option"]')).toHaveLength(1)
      expect(removeBtn.hasAttribute('disabled') || removeBtn.disabled).toBe(true)
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('帮助问号 tooltip 支持 hover 与 focus 触发，且过滤规则关闭动画期间保留内容防高度跳变', async () => {
    const runtime = makeRuntime({
      sync: {
        listFolders: vi.fn<LibraryRuntime['sync']['listFolders']>(async () => [
          makeFolder({
            id: 'f-1',
            root_path: '/Users/demo/Docs',
            exclusions: [
              {
                id: 'ex-1',
                folder_id: 'f-1',
                kind: SyncExclusionKind.SyncExclusionKindDeletedFile,
                pattern: 'clip.mp4',
                created_at: 1000
              }
            ]
          })
        ])
      }
    })

    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({ render: () => h(SyncFoldersSettings, { runtime }) })
    app.mount(host)
    try {
      await flushPromises()
      const helpBtn = host.querySelector<HTMLElement>('web-ui-button[aria-label="自动同步文件夹说明"]')
      expect(helpBtn?.closest('web-ui-tooltip')?.getAttribute('trigger')).toBe('hover,focus')

      const filterBtn = host.querySelector<HTMLElement>('web-ui-button[aria-label="管理 Docs 过滤规则"]')!
      filterBtn.click()
      await nextTick()

      const filterDialog = host.querySelector<HTMLElement & { open?: boolean }>(
        'web-ui-dialog[aria-dialog-label="过滤规则"]'
      )!
      expect(filterDialog.open).toBe(true)
      expect(filterDialog.textContent).toContain('clip.mp4')

      // 关闭弹窗后，退场期间仍保留渲染内容，不瞬间塌陷
      filterDialog.dispatchEvent(new CustomEvent('open-change', { detail: { open: false } }))
      await nextTick()
      expect(filterDialog.open).toBe(false)
      expect(filterDialog.textContent).toContain('clip.mp4')
    } finally {
      app.unmount()
      host.remove()
    }
  })
})
