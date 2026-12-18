import '@/assets/global.css'
import '@greypan/web-ui'

import type { WebUiButton, WebUiDialog } from '@greypan/web-ui'
import { fromPartial } from '@total-typescript/shoehorn'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { page, userEvent } from 'vite-plus/test/browser'
import { createApp, h, nextTick } from 'vue'

import { findByAriaDialogLabel, query } from '@/__tests__/test-utils'
import SettingsDialog from '@/app/components/app-layout/components/settings-dialog/index.vue'
import { SyncFolderStatus, type LibraryRuntime, type SyncFolderDTO } from '@/services/library'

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
    synced_count: 2,
    exclusions: [],
    breaker_missing_count: 0,
    breaker_generation: 0,
    ...overrides
  }
}

function makeRuntime(folders: SyncFolderDTO[]): LibraryRuntime {
  return {
    isAvailable: true,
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
      onSyncFolderChanged: () => () => {}
    },
    sync: {
      listFolders: vi.fn<LibraryRuntime['sync']['listFolders']>(async () => folders),
      prescanFolder: vi.fn<LibraryRuntime['sync']['prescanFolder']>(async rawPath => ({
        root_path: rawPath,
        total_files: 1,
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
      }))
    },
    system: fromPartial<LibraryRuntime['system']>({
      chooseDirectory: async () => null,
      chooseFilePaths: async () => [],
      chooseFilesOnly: async () => [],
      chooseDirectories: async () => []
    })
  }
}

const defaultViewport = { width: window.innerWidth, height: window.innerHeight }
const hosts: HTMLElement[] = []
const apps: { unmount: () => void }[] = []

afterEach(async () => {
  for (const app of apps.splice(0)) app.unmount()
  for (const host of hosts.splice(0)) host.remove()
  await page.viewport(defaultViewport.width, defaultViewport.height)
})

async function mountSyncSettings(folders: SyncFolderDTO[]) {
  const host = document.createElement('div')
  host.style.width = '440px'
  document.body.append(host)
  hosts.push(host)
  const app = createApp({ render: () => h(SyncFoldersSettings, { runtime: makeRuntime(folders) }) })
  apps.push(app)
  app.mount(host)
  await nextTick()
  const readySelector = folders.length > 0 ? '[data-sync-folder-row] web-ui-button' : 'web-ui-button'
  await vi.waitFor(() => expect(host.querySelector(readySelector)).not.toBeNull())
  return host
}

describe('SyncFoldersSettings 焦点与卡片几何（浏览器）', () => {
  it('按 Tab 从列表离开后清空选中态、「-」变为 disabled 且焦点跳过它直接落在「+」', async () => {
    await page.viewport(1280, 800)
    const host = await mountSyncSettings([makeFolder({ id: 'f-1', root_path: '/Users/demo/Docs' })])

    const row = host.querySelector<HTMLElement>('[data-sync-folder-row]')!
    const removeBtn = host.querySelector<WebUiButton>('web-ui-button[aria-label="移除同步文件夹"]')!
    const addBtn = host.querySelector<WebUiButton>('web-ui-button[aria-label="添加同步文件夹"]')!

    row.focus()
    await nextTick()
    expect(row.getAttribute('aria-selected')).toBe('true')
    expect(removeBtn.hasAttribute('disabled')).toBe(false)

    // 卡片 -> 过滤规则按钮 -> 同步开关 -> 离开列表
    await userEvent.tab()
    await userEvent.tab()
    await userEvent.tab()
    await nextTick()
    await new Promise(resolve => requestAnimationFrame(() => resolve(null)))

    expect(row.getAttribute('aria-selected')).toBe('false')
    expect(removeBtn.hasAttribute('disabled') || removeBtn.disabled).toBe(true)
    expect(document.activeElement).toBe(addBtn)
  })

  it('鼠标选中卡片后直接点击「-」可正常打开移除确认弹窗', async () => {
    await page.viewport(1280, 800)
    const host = await mountSyncSettings([makeFolder({ id: 'f-1', root_path: '/Users/demo/Docs' })])

    const row = host.querySelector<HTMLElement>('[data-sync-folder-row]')!
    const removeBtn = host.querySelector<WebUiButton>('web-ui-button[aria-label="移除同步文件夹"]')!

    await userEvent.click(row)
    await nextTick()
    expect(row.getAttribute('aria-selected')).toBe('true')

    await userEvent.click(removeBtn)
    await nextTick()
    const removeDialog = findByAriaDialogLabel<WebUiDialog>(host, 'web-ui-dialog', '移除同步文件夹')!
    expect(removeDialog.open).toBe(true)
  })

  it('卡片第一行与第二行内容到四边的视觉留白保持相等（px = py = 12px）', async () => {
    await page.viewport(1280, 800)
    const host = await mountSyncSettings([makeFolder({ id: 'f-1', root_path: '/Users/demo/Docs' })])

    const row = host.querySelector<HTMLElement>('[data-sync-folder-row]')!
    const tile = row.querySelector<HTMLElement>('span')!
    const pathPill = row.querySelector<HTMLElement>('span.font-mono')!
    const rowRect = row.getBoundingClientRect()
    const tileRect = tile.getBoundingClientRect()
    const pathRect = pathPill.getBoundingClientRect()

    const leftGap = tileRect.left - rowRect.left
    const topGap = tileRect.top - rowRect.top
    const bottomGap = rowRect.bottom - pathRect.bottom
    expect(Math.abs(topGap - leftGap)).toBeLessThan(1.5)
    expect(Math.abs(bottomGap - leftGap)).toBeLessThan(1.5)
  })

  it('过滤规则弹窗固定尺寸与设置弹窗完全一致，可完全盖住设置弹窗', async () => {
    await page.viewport(1280, 800)
    const pinia = createPinia()
    setActivePinia(pinia)

    const settingsHost = document.createElement('div')
    document.body.append(settingsHost)
    hosts.push(settingsHost)
    const settingsApp = createApp({ render: () => h(SettingsDialog, { open: true }) })
    settingsApp.use(pinia)
    apps.push(settingsApp)
    settingsApp.mount(settingsHost)

    const syncHost = await mountSyncSettings([makeFolder({ id: 'f-1', root_path: '/Users/demo/Docs' })])
    const filterBtn = syncHost.querySelector<WebUiButton>('[data-sync-folder-row] web-ui-button')!
    filterBtn.click()
    await nextTick()
    await vi.waitFor(() => expect(syncHost.querySelectorAll('web-ui-dialog')[1]?.hasAttribute('open')).toBe(true))

    const settingsCard = query(settingsHost.querySelector('web-ui-dialog')?.shadowRoot, 'dialog')
    const settingsBody = query(settingsHost.querySelector('web-ui-dialog')?.shadowRoot, '.wui-dialog-body')
    expect(getComputedStyle(settingsBody).paddingBottom).toBe('14px')
    const filterDialog = query(syncHost.querySelectorAll<WebUiDialog>('web-ui-dialog')[1]?.shadowRoot, 'dialog')
    const sRect = settingsCard.getBoundingClientRect()
    const fRect = filterDialog.getBoundingClientRect()

    expect(Math.abs(fRect.width - sRect.width)).toBeLessThan(1.5)
    expect(Math.abs(fRect.height - sRect.height)).toBeLessThan(1.5)
    expect(Math.abs(fRect.left - sRect.left)).toBeLessThan(1.5)
    expect(Math.abs(fRect.top - sRect.top)).toBeLessThan(1.5)
  })

  it('过滤规则弹窗在排除列表与已移除分区下，底部留白与左右留白保持一致', async () => {
    await page.viewport(1280, 800)
    const syncHost = await mountSyncSettings([makeFolder({ id: 'f-1', root_path: '/Users/demo/Docs' })])
    const filterBtn = syncHost.querySelector<WebUiButton>('[data-sync-folder-row] web-ui-button')!
    filterBtn.click()
    await nextTick()
    const filterDialogHost = syncHost.querySelectorAll<WebUiDialog>('web-ui-dialog')[1]!
    await vi.waitFor(() => expect(filterDialogHost.hasAttribute('open')).toBe(true))

    const assertBottomMatchesInlinePadding = () => {
      const card = query(filterDialogHost.shadowRoot, '.wui-dialog-body')
      const footerButton = filterDialogHost.querySelector<HTMLElement>('[slot="footer"] web-ui-button')!
      const cardRect = card.getBoundingClientRect()
      const btnRect = footerButton.getBoundingClientRect()
      const leftGap = btnRect.left - cardRect.left
      const rightGap = cardRect.right - btnRect.right
      const bottomGap = cardRect.bottom - btnRect.bottom
      expect(Math.abs(bottomGap - leftGap)).toBeLessThan(1.5)
      expect(Math.abs(bottomGap - rightGap)).toBeLessThan(1.5)
    }

    assertBottomMatchesInlinePadding()

    const deletedTrigger = filterDialogHost.querySelectorAll<HTMLElement>('web-ui-segmented-trigger')[1]!
    await userEvent.click(deletedTrigger)
    await nextTick()
    await vi.waitFor(() => expect(filterDialogHost.querySelector('[slot="footer"]')?.textContent).toContain('全部恢复'))
    assertBottomMatchesInlinePadding()
  })

  it('嵌套在设置弹窗内部打开过滤规则时，Teleport 逃逸 transform 包含块后仍与设置弹窗严丝合缝', async () => {
    await page.viewport(505, 550)
    const outerHost = document.createElement('div')
    document.body.append(outerHost)
    hosts.push(outerHost)
    const runtime = makeRuntime([makeFolder({ id: 'f-1', root_path: '/Users/demo/Docs' })])
    const outerApp = createApp({
      render: () =>
        h(
          'web-ui-dialog',
          {
            open: true,
            closable: true,
            class:
              '[--wui-dialog-width:min(90vw,480px)] [--wui-dialog-padding-top:20px] [--wui-dialog-padding-bottom:14px] [--wui-dialog-desc-focus-padding:6px] [--wui-dialog-desc-gap:6px] [--wui-dialog-max-height:max(0px,calc(min(90vh,520px)_-_108px))]'
          },
          [
            h('h2', { slot: 'header', class: 'm-0 font-semibold text-(--wui-color-text)' }, '设置'),
            h('div', { class: 'flex h-(--wui-dialog-max-height) min-h-0 flex-col gap-3' }, [
              h('web-ui-segmented', { class: 'shrink-0', value: 'library' }, [
                h('web-ui-segmented-trigger', { value: 'general' }, '常规'),
                h('web-ui-segmented-trigger', { value: 'appearance' }, '外观'),
                h('web-ui-segmented-trigger', { value: 'library' }, '资源库')
              ]),
              h(SyncFoldersSettings, { runtime })
            ])
          ]
        )
    })
    apps.push(outerApp)
    outerApp.mount(outerHost)
    await nextTick()
    await vi.waitFor(() => expect(outerHost.querySelector('[data-sync-folder-row] web-ui-button')).not.toBeNull())

    const outerDialogHost = outerHost.querySelector('web-ui-dialog')!
    const filterBtn = outerHost.querySelector<WebUiButton>('[data-sync-folder-row] web-ui-button')!
    filterBtn.click()
    await nextTick()
    await vi.waitFor(() =>
      expect(
        [...document.body.querySelectorAll('web-ui-dialog')].some(
          el => el !== outerDialogHost && el.hasAttribute('open')
        )
      ).toBe(true)
    )

    const allDialogs = [...document.body.querySelectorAll<WebUiDialog>('web-ui-dialog')]
    const filterDialogHost = allDialogs.find(el => el !== outerDialogHost && el.hasAttribute('open'))!
    expect(filterDialogHost.parentElement?.closest('web-ui-dialog')).toBeNull()

    const sRect = query(outerDialogHost.shadowRoot, 'dialog').getBoundingClientRect()
    const fRect = query(filterDialogHost.shadowRoot, 'dialog').getBoundingClientRect()

    expect(Math.abs(fRect.width - sRect.width)).toBeLessThan(1.5)
    expect(Math.abs(fRect.height - sRect.height)).toBeLessThan(1.5)
    expect(Math.abs(fRect.left - sRect.left)).toBeLessThan(1.5)
    expect(Math.abs(fRect.top - sRect.top)).toBeLessThan(1.5)
  })

  it('paused_root_missing 卡片无法被 focus 或 click select，键盘方向键跳过不可用卡片', async () => {
    await page.viewport(1280, 800)
    const host = await mountSyncSettings([
      makeFolder({ id: 'f-1', root_path: '/Users/demo/Docs' }),
      makeFolder({
        id: 'f-miss',
        root_path: '/Volumes/Missing',
        status: SyncFolderStatus.SyncFolderStatusPausedRootMissing
      }),
      makeFolder({ id: 'f-2', root_path: '/Users/demo/Photos' })
    ])

    const rows = [...host.querySelectorAll<HTMLElement>('[data-sync-folder-row]')]
    const first = rows[0]!
    const missing = rows[1]!
    const second = rows[2]!
    const removeBtn = host.querySelector<WebUiButton>('web-ui-button[aria-label="移除同步文件夹"]')!

    missing.focus()
    await nextTick()
    expect(document.activeElement).not.toBe(missing)

    missing.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    expect(missing.getAttribute('aria-selected')).toBe('false')
    expect(removeBtn.hasAttribute('disabled') || removeBtn.disabled).toBe(true)

    first.focus()
    await nextTick()
    expect(document.activeElement).toBe(first)
    expect(first.getAttribute('aria-selected')).toBe('true')

    await userEvent.keyboard('{ArrowDown}')
    await nextTick()
    expect(document.activeElement).toBe(second)
    expect(second.getAttribute('aria-selected')).toBe('true')
  })
})
