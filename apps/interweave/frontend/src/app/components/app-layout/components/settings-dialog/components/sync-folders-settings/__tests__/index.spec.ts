// @vitest-environment jsdom
import '@greypan/web-ui'

import type {
  WebUiCheckbox,
  WebUiButton,
  WebUiDialog,
  WebUiMiddleEllipsis,
  WebUiSegmented,
  WebUiSwitch
} from '@greypan/web-ui'
import { toast } from '@greypan/web-ui/components/toast'
import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick } from 'vue'

import { findByAriaDialogLabel } from '@/__tests__/test-utils'
import { __resetUndoToastManagerForTest } from '@/composables/use-undo-toast'
import {
  SyncExclusionKind,
  SyncFolderStatus,
  type LibraryRuntime,
  type SyncFolderDTO,
  type SyncFolderEventDTO
} from '@/services/library'

import SyncFoldersSettings from '../index.vue'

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
): LibraryRuntime & { emitSyncFolderChanged: (event: SyncFolderEventDTO) => void } {
  let syncFolderListener: ((event: SyncFolderEventDTO) => void) | null = null
  return {
    isAvailable: true,
    emitSyncFolderChanged: event => syncFolderListener?.(event),
    resources: fromPartial<LibraryRuntime['resources']>({}),
    sources: fromPartial<LibraryRuntime['sources']>({}),
    media: fromPartial<LibraryRuntime['media']>({}),
    events: {
      onFilesDropped: () => () => {},
      onURLsDropped: () => () => {},
      onSourceAvailability: () => () => {},
      onPreviewRevoked: () => () => {},
      onResourceBatchProgress: () => () => {},
      onSyncBatchApplied: () => () => {},
      onLibraryChanged: () => () => {},
      onSyncFolderChanged: listener => {
        syncFolderListener = listener
        return () => {
          syncFolderListener = null
        }
      }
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
      chooseExclusionPaths: vi.fn<NonNullable<LibraryRuntime['sync']['chooseExclusionPaths']>>(async () => []),
      addExclusionPaths: vi.fn<LibraryRuntime['sync']['addExclusionPaths']>(async () => ({
        folder: makeFolder(),
        added_count: 0,
        skipped_outside_count: 0,
        skipped_missing_count: 0
      })),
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
    system: fromPartial<LibraryRuntime['system']>({
      chooseDirectory: vi.fn<LibraryRuntime['system']['chooseDirectory']>(async () => null),
      chooseFilePaths: vi.fn<LibraryRuntime['system']['chooseFilePaths']>(async () => []),
      chooseFilesOnly: vi.fn<LibraryRuntime['system']['chooseFilesOnly']>(async () => []),
      chooseDirectories: vi.fn<LibraryRuntime['system']['chooseDirectories']>(async () => []),
      ...overrides.system
    })
  }
}

async function flushPromises() {
  await Promise.resolve()
  await nextTick()
  await Promise.resolve()
  await nextTick()
}

function monoDigitTexts(root: ParentNode): string[] {
  return [...root.querySelectorAll<HTMLElement>('.font-mono.tabular-nums')].map(node => node.textContent?.trim() ?? '')
}

describe('SyncFoldersSettings', () => {
  afterEach(() => {
    __resetUndoToastManagerForTest()
    vi.restoreAllMocks()
  })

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
      const addBtn = host.querySelector<WebUiButton>('web-ui-button[aria-label="添加同步文件夹"]')!
      addBtn.click()
      await flushPromises()

      // 弹出预扫确认框，初始预计 35 个文件
      expect(host.textContent).toContain('35')
      expect(host.textContent?.replace(/\s+/g, ' ')).toContain('预计将同步 35 个文件')
      expect(monoDigitTexts(host)).toEqual(expect.arrayContaining(['35', '15', '10']))
      expect(host.textContent).toContain('15 个文件')
      expect(addFolder).not.toHaveBeenCalled()

      // 取消勾选 archive (15 个文件) → 零额外 prescan IPC，预计数变为 20
      const checkboxes = host.querySelectorAll<WebUiCheckbox>('web-ui-checkbox')
      const archiveCheckbox = checkboxes[0]!
      archiveCheckbox.checked = false
      archiveCheckbox.dispatchEvent(new Event('change', { bubbles: true }))
      await nextTick()

      expect(prescanFolder).toHaveBeenCalledTimes(1)
      expect(host.textContent).toContain('20')
      expect(host.textContent?.replace(/\s+/g, ' ')).toContain('预计将同步 20 个文件')
      expect(monoDigitTexts(host)).toContain('20')

      // 点击「开始同步」提交排除规则
      const confirmBtn = [...host.querySelectorAll<WebUiButton>('web-ui-button')].find(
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

  it('paused_root_missing 卡片不可 focus/select 且提示区域保持红色圆点与原色文案；paused_mass_delete 保留恢复按钮', async () => {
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
            status: SyncFolderStatus.SyncFolderStatusPausedRootMissing,
            last_error: 'stat /Volumes/USB: no such file or directory'
          }),
          makeFolder({
            id: 'f-mass',
            root_path: '/Users/demo/Work',
            status: SyncFolderStatus.SyncFolderStatusPausedMassDelete,
            breaker_missing_count: 25,
            breaker_generation: 7
          })
        ]),
        confirmMassDelete
      }
    })

    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({ render: () => h(SyncFoldersSettings, { runtime }) })
    app.mount(host)
    try {
      await flushPromises()
      const buttons = [...host.querySelectorAll<WebUiButton>('web-ui-button')]
      const retryBtn = buttons.find(btn => btn.textContent?.trim() === '重新检测目录')
      const confirmBtn = buttons.find(btn => btn.textContent?.trim() === '确认变更并继续')
      expect(retryBtn).toBeUndefined()
      expect(confirmBtn).toBeTruthy()
      expect(host.textContent).not.toContain('no such file or directory')
      expect(host.textContent).toContain('目录不可用')

      const missingOption = host.querySelectorAll<HTMLElement>('[data-sync-folder-row]')[0]!
      expect(missingOption.hasAttribute('data-disabled')).toBe(true)
      expect(missingOption.getAttribute('aria-disabled')).toBe('true')
      expect(missingOption.hasAttribute('tabindex')).toBe(false)
      const missingFilterBtn = missingOption.querySelector<WebUiButton>('web-ui-button')!
      const missingSwitch = missingOption.querySelector<WebUiSwitch>('web-ui-switch')!
      expect(missingFilterBtn.hasAttribute('disabled')).toBe(true)
      expect(missingSwitch.hasAttribute('disabled')).toBe(true)

      // 提示区域不显示禁用态：红点红色，文字保持原色（无 opacity-50）
      const statusSpan = [...missingOption.querySelectorAll<HTMLElement>('span')].find(el =>
        el.textContent?.includes('目录不可用')
      )!
      expect(statusSpan.className).toContain('text-(--wui-color-text-secondary)')
      expect(statusSpan.className).not.toContain('opacity-50')
      expect(statusSpan.parentElement?.className).not.toContain('opacity-50')
      const statusDot = statusSpan.querySelector<HTMLElement>('span')!
      expect(statusDot.className).toContain('bg-(--wui-color-danger)')

      // 目录不可用时无法 focus 与 select，底部「-」保持禁用
      missingOption.click()
      missingOption.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
      await nextTick()
      expect(missingOption.getAttribute('aria-selected')).toBe('false')
      expect(missingOption.hasAttribute('data-active')).toBe(false)
      const removeBtn = host.querySelector<WebUiButton>('web-ui-button[aria-label="移除同步文件夹"]')!
      expect(removeBtn.hasAttribute('disabled') || removeBtn.disabled).toBe(true)

      // 目录不可用的卡片仍保留行内「移除此文件夹」入口，点击后弹出移除确认框
      const inlineRemoveBtn = [...missingOption.querySelectorAll<WebUiButton>('web-ui-button')].find(
        btn => btn.textContent?.trim() === '移除此文件夹'
      )
      expect(inlineRemoveBtn).toBeTruthy()
      inlineRemoveBtn!.click()
      await flushPromises()
      expect(document.body.textContent).toContain('移除同步文件夹')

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
      const removeBtn = host.querySelector<WebUiButton>('web-ui-button[aria-label="移除同步文件夹"]')!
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
      const confirmBtn = [...host.querySelectorAll<WebUiButton>('web-ui-button')].find(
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

  it('过滤规则支持双分段切换、通过限定目录选择器添加排除项、toast 撤销移除及关闭动画期内容留存', async () => {
    const toastInfo = vi.spyOn(toast, 'info').mockImplementation((_heading, options) => options?.id ?? 'mock-toast')
    const toastClose = vi.spyOn(toast, 'close').mockImplementation(() => {})
    const chooseExclusionPaths = vi.fn<NonNullable<LibraryRuntime['sync']['chooseExclusionPaths']>>(async () => [
      '/Users/demo/Docs/sub/clip.mp4'
    ])
    const addExclusionPaths = vi.fn<LibraryRuntime['sync']['addExclusionPaths']>(async () => ({
      folder: makeFolder({
        id: 'f-1',
        root_path: '/Users/demo/Docs',
        exclusions: [
          {
            id: 'ex-1',
            folder_id: 'f-1',
            kind: SyncExclusionKind.SyncExclusionKindDeletedFile,
            pattern: 'removed.mp4',
            created_at: 1000
          },
          {
            id: 'ex-dir',
            folder_id: 'f-1',
            kind: SyncExclusionKind.SyncExclusionKindDir,
            pattern: 'raw',
            created_at: 1500
          },
          {
            id: 'ex-manual',
            folder_id: 'f-1',
            kind: SyncExclusionKind.SyncExclusionKindFile,
            pattern: 'sub/clip.mp4',
            created_at: 2000
          }
        ]
      }),
      added_count: 1,
      skipped_outside_count: 0,
      skipped_missing_count: 0
    }))
    const removeExclusion = vi.fn<LibraryRuntime['sync']['removeExclusion']>(async () =>
      makeFolder({
        id: 'f-1',
        root_path: '/Users/demo/Docs',
        exclusions: [
          {
            id: 'ex-1',
            folder_id: 'f-1',
            kind: SyncExclusionKind.SyncExclusionKindDeletedFile,
            pattern: 'removed.mp4',
            created_at: 1000
          },
          {
            id: 'ex-dir',
            folder_id: 'f-1',
            kind: SyncExclusionKind.SyncExclusionKindDir,
            pattern: 'raw',
            created_at: 1500
          }
        ]
      })
    )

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
                pattern: 'removed.mp4',
                created_at: 1000
              }
            ]
          })
        ]),
        chooseExclusionPaths,
        addExclusionPaths,
        removeExclusion
      }
    })

    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({ render: () => h(SyncFoldersSettings, { runtime }) })
    app.mount(host)
    try {
      await flushPromises()
      const filterBtn = host.querySelector<HTMLElement>('web-ui-button[aria-label="管理 Docs 过滤规则"]')!
      filterBtn.click()
      await nextTick()

      const middleEllipsisTexts = (root: Element) =>
        [...root.querySelectorAll<WebUiMiddleEllipsis>('web-ui-middle-ellipsis')].map(
          el => el.text ?? el.getAttribute('text') ?? ''
        )

      const filterDialog = findByAriaDialogLabel<WebUiDialog>(host, 'web-ui-dialog', '过滤规则')!
      expect(filterDialog.open).toBe(true)
      expect(middleEllipsisTexts(filterDialog)).toContain('Docs')
      expect(filterDialog.querySelector('web-ui-empty')?.getAttribute('title')).toBe('暂无排除项')
      const deletedTrigger = [...filterDialog.querySelectorAll<HTMLElement>('web-ui-segmented-trigger')].find(el =>
        el.textContent?.includes('已移除')
      )!
      expect(deletedTrigger.children).toHaveLength(1)
      const deletedTriggerWrap = deletedTrigger.firstElementChild
      expect(deletedTriggerWrap?.tagName).toBe('SPAN')
      expect(deletedTriggerWrap?.textContent?.trim()).toBe('已移除（1）')
      expect(deletedTriggerWrap?.querySelector('.font-mono.tabular-nums')?.textContent?.trim()).toBe('1')
      expect(deletedTrigger.textContent?.trim()).toBe('已移除（1）')
      expect(monoDigitTexts(deletedTrigger)).toEqual(['1'])

      // 默认停在「手动排除」分段：点击「添加排除项」唤起文件管理器并写入排除
      const addExclBtn = [...filterDialog.querySelectorAll<WebUiButton>('web-ui-button')].find(btn =>
        btn.textContent?.includes('添加排除项')
      )!
      addExclBtn.click()
      await flushPromises()

      expect(chooseExclusionPaths).toHaveBeenCalledWith('f-1', 'any')
      expect(addExclusionPaths).toHaveBeenCalledWith('f-1', ['/Users/demo/Docs/sub/clip.mp4'])
      expect(middleEllipsisTexts(filterDialog)).toContain('raw')
      expect(middleEllipsisTexts(filterDialog)).toContain('sub/clip.mp4')
      // 手动排除列表：文件夹与同步文件夹卡片共用 FolderTileIcon，文件复用 ResourceThumbnail
      expect(filterDialog.innerHTML).toContain('from-[#4aa8ff]')
      expect(filterDialog.innerHTML).toContain('bg-[#AF52DE]')

      // 点击垃圾桶移除按钮：不弹确认弹窗，立即隐藏并弹出撤销 toast
      const removeExclBtn = filterDialog.querySelector<HTMLElement>(
        'web-ui-button[aria-label="移除排除项 sub/clip.mp4"]'
      )!
      expect(removeExclBtn).toBeTruthy()
      removeExclBtn.click()
      await nextTick()
      expect(removeExclusion).not.toHaveBeenCalled()
      expect(findByAriaDialogLabel<WebUiDialog>(document.body, 'web-ui-dialog', '确认移除排除项')).toBeUndefined()
      expect(middleEllipsisTexts(filterDialog)).not.toContain('sub/clip.mp4')
      expect(toastInfo).toHaveBeenCalledTimes(1)
      expect(toastInfo.mock.calls[0]![0]).toBe('已移除排除项「sub/clip.mp4」')

      // 点击撤销：排除项恢复，不调用后端 removeExclusion
      const firstOptions = toastInfo.mock.calls[0]![1]
      await firstOptions?.action?.onClick()
      await nextTick()
      expect(toastClose).toHaveBeenCalledTimes(1)
      expect(middleEllipsisTexts(filterDialog)).toContain('sub/clip.mp4')
      expect(removeExclusion).not.toHaveBeenCalled()

      // 再次点击移除并等待 toast 到期（触发 onClose）：提交后端删除
      const removeExclBtnAgain = filterDialog.querySelector<HTMLElement>(
        'web-ui-button[aria-label="移除排除项 sub/clip.mp4"]'
      )!
      removeExclBtnAgain.click()
      await nextTick()
      const secondOptions = toastInfo.mock.calls[1]![1]
      secondOptions?.onClose?.('auto')
      await flushPromises()
      expect(removeExclusion).toHaveBeenCalledWith('ex-manual')

      // 切换到「已删忽略」分段，可见防回流记录并复用 ResourceThumbnail 的类型底色图标
      const segmented = filterDialog.querySelector<WebUiSegmented>('web-ui-segmented')!
      segmented.value = 'deleted'
      segmented.dispatchEvent(new CustomEvent('change', { bubbles: true }))
      await nextTick()
      expect(middleEllipsisTexts(filterDialog)).toContain('removed.mp4')
      expect(filterDialog.innerHTML).toContain('bg-[#AF52DE]')

      // 关闭弹窗后，退场期间仍保留渲染内容，不瞬间塌陷
      filterDialog.dispatchEvent(new CustomEvent('open-change', { detail: { open: false } }))
      await nextTick()
      expect(filterDialog.open).toBe(false)
      expect(middleEllipsisTexts(filterDialog)).toContain('removed.mp4')
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('先关闭过滤规则弹窗后 toast 到期仍可正常提交并更新父级状态', async () => {
    const toastInfo = vi.spyOn(toast, 'info').mockImplementation((_heading, options) => options?.id ?? 'mock-toast')
    const removeExclusion = vi.fn<LibraryRuntime['sync']['removeExclusion']>(async () =>
      makeFolder({
        id: 'f-1',
        root_path: '/Users/demo/Docs',
        exclusions: []
      })
    )
    const runtime = makeRuntime({
      sync: {
        listFolders: vi.fn<LibraryRuntime['sync']['listFolders']>(async () => [
          makeFolder({
            id: 'f-1',
            root_path: '/Users/demo/Docs',
            exclusions: [
              {
                id: 'ex-close-first',
                folder_id: 'f-1',
                kind: SyncExclusionKind.SyncExclusionKindFile,
                pattern: 'late.mp4',
                created_at: 1000
              }
            ]
          })
        ]),
        removeExclusion
      }
    })

    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({ render: () => h(SyncFoldersSettings, { runtime }) })
    app.mount(host)
    try {
      await flushPromises()
      host.querySelector<HTMLElement>('web-ui-button[aria-label="管理 Docs 过滤规则"]')!.click()
      await nextTick()
      const filterDialog = findByAriaDialogLabel<WebUiDialog>(host, 'web-ui-dialog', '过滤规则')!
      filterDialog.querySelector<HTMLElement>('web-ui-button[aria-label="移除排除项 late.mp4"]')!.click()
      await nextTick()

      // 先关闭弹窗，再触发到期 onClose
      filterDialog.dispatchEvent(new CustomEvent('open-change', { detail: { open: false } }))
      await nextTick()
      expect(filterDialog.open).toBe(false)

      toastInfo.mock.calls[0]![1]?.onClose?.('auto')
      await flushPromises()
      expect(removeExclusion).toHaveBeenCalledWith('ex-close-first')

      // 重新打开弹窗确认父级 folders 已更新（late.mp4 已彻底移除）
      host.querySelector<HTMLElement>('web-ui-button[aria-label="管理 Docs 过滤规则"]')!.click()
      await nextTick()
      expect(filterDialog.querySelector('web-ui-empty')?.getAttribute('title')).toBe('暂无排除项')
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('排除项移除提交遇到 not found 视为幂等成功，其他错误恢复显示并弹错', async () => {
    const toastInfo = vi.spyOn(toast, 'info').mockImplementation((_heading, options) => options?.id ?? 'mock-toast')
    const toastError = vi.spyOn(toast, 'error').mockImplementation(() => '')
    const removeExclusion = vi
      .fn<LibraryRuntime['sync']['removeExclusion']>()
      .mockRejectedValueOnce(new Error('exclusion not found'))
      .mockRejectedValueOnce(new Error('database is locked'))
    const runtime = makeRuntime({
      sync: {
        listFolders: vi.fn<LibraryRuntime['sync']['listFolders']>(async () => [
          makeFolder({
            id: 'f-1',
            root_path: '/Users/demo/Docs',
            exclusions: [
              {
                id: 'ex-gone',
                folder_id: 'f-1',
                kind: SyncExclusionKind.SyncExclusionKindFile,
                pattern: 'gone.mp4',
                created_at: 1000
              },
              {
                id: 'ex-locked',
                folder_id: 'f-1',
                kind: SyncExclusionKind.SyncExclusionKindFile,
                pattern: 'locked.mp4',
                created_at: 2000
              }
            ]
          })
        ]),
        removeExclusion
      }
    })

    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({ render: () => h(SyncFoldersSettings, { runtime }) })
    app.mount(host)
    try {
      await flushPromises()
      host.querySelector<HTMLElement>('web-ui-button[aria-label="管理 Docs 过滤规则"]')!.click()
      await nextTick()
      const filterDialog = findByAriaDialogLabel<WebUiDialog>(host, 'web-ui-dialog', '过滤规则')!
      const texts = () =>
        [...filterDialog.querySelectorAll<WebUiMiddleEllipsis>('web-ui-middle-ellipsis')].map(
          el => el.text ?? el.getAttribute('text') ?? ''
        )

      // 1) not found → 静默剪除，不报错
      filterDialog.querySelector<HTMLElement>('web-ui-button[aria-label="移除排除项 gone.mp4"]')!.click()
      await nextTick()
      toastInfo.mock.calls[0]![1]?.onClose?.('auto')
      await flushPromises()
      expect(toastError).not.toHaveBeenCalled()
      expect(texts()).not.toContain('gone.mp4')

      // 2) 非 not-found 错误 → 恢复可见并提示错误
      filterDialog.querySelector<HTMLElement>('web-ui-button[aria-label="移除排除项 locked.mp4"]')!.click()
      await nextTick()
      toastInfo.mock.calls[1]![1]?.onClose?.('auto')
      await flushPromises()
      expect(toastError).toHaveBeenCalledWith('database is locked', { position: 'top-center' })
      expect(texts()).toContain('locked.mp4')
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('文件夹状态摘要的进度与计数使用等宽数字且保持单文本子项', async () => {
    const runtime = makeRuntime({
      sync: {
        listFolders: vi.fn<LibraryRuntime['sync']['listFolders']>(async () => [
          makeFolder({ id: 'f-1', root_path: '/Users/demo/Docs', synced_count: 5 })
        ])
      }
    })

    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({ render: () => h(SyncFoldersSettings, { runtime }) })
    app.mount(host)
    try {
      await flushPromises()
      const findStatusWrap = (text: string) =>
        [...host.querySelectorAll<HTMLElement>('span.inline-flex.shrink-0')].find(node =>
          node.textContent?.includes(text)
        )
      const settled = findStatusWrap('已同步 5 项')
      expect(settled).toBeTruthy()
      expect(settled?.children).toHaveLength(2)
      expect(settled?.textContent?.trim()).toBe('已同步 5 项')
      expect(monoDigitTexts(settled!)).toEqual(['5'])
      expect(settled?.children[1]?.tagName).toBe('SPAN')
      expect(settled?.children[1]?.textContent?.trim()).toBe('已同步 5 项')
      expect(settled?.children[1]?.querySelector('.font-mono.tabular-nums')?.textContent?.trim()).toBe('5')

      runtime.emitSyncFolderChanged({
        folder: makeFolder({ id: 'f-1' }),
        syncing: true,
        progress_done: 1,
        progress_total: 3
      })
      await nextTick()
      const syncing = findStatusWrap('正在同步（1/3）')
      expect(syncing).toBeTruthy()
      expect(syncing?.children).toHaveLength(2)
      expect(syncing?.textContent?.replace(/\s+/g, ' ').trim()).toBe('正在同步（1/3）')
      expect(monoDigitTexts(syncing!)).toEqual(['1/3'])
      expect(syncing?.children[1]?.textContent?.trim()).toBe('正在同步（1/3）')

      runtime.emitSyncFolderChanged({
        folder: makeFolder({
          id: 'f-1',
          status: SyncFolderStatus.SyncFolderStatusPausedMassDelete,
          breaker_missing_count: 7
        }),
        syncing: false,
        progress_done: 0,
        progress_total: 0
      })
      await nextTick()
      const massDelete = findStatusWrap('检测到大量文件缺失（7 项）')
      expect(massDelete).toBeTruthy()
      expect(massDelete?.children).toHaveLength(2)
      expect(massDelete?.textContent?.replace(/\s+/g, ' ').trim()).toBe('检测到大量文件缺失（7 项）')
      expect(monoDigitTexts(massDelete!)).toEqual(['7'])
      expect(massDelete?.children[1]?.textContent?.trim()).toBe('检测到大量文件缺失（7 项）')
      expect(massDelete?.children[1]?.querySelector('.font-mono.tabular-nums')?.textContent?.trim()).toBe('7')
    } finally {
      app.unmount()
      host.remove()
    }
  })
})
