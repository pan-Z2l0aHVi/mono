import '@/assets/global.css'
import '@greypan/web-ui'

import type { WebUiDialog, WebUiRadio, WebUiSegmented } from '@greypan/web-ui'
import { fromPartial } from '@total-typescript/shoehorn'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { page, userEvent } from 'vite-plus/test/browser'
import { createApp, h, nextTick, ref } from 'vue'

import { query } from '@/__tests__/test-utils'
import ReplaceResourceDialog from '@/app/components/app-layout/components/replace-resource-dialog/index.vue'
import SyncFoldersExclusionsDialog from '@/app/components/app-layout/components/settings-dialog/components/sync-folders-settings/components/sync-folders-exclusions-dialog/index.vue'
import SettingsDialog from '@/app/components/app-layout/components/settings-dialog/index.vue'
import RestoreDialog from '@/components/restore-dialog/index.vue'
import type {
  McpSettingsLibrarySubPage as LibrarySubPage,
  McpSettingsTab as SettingsTab
} from '@/composables/use-mcp-ui-filter-sync'
import type { LibraryRuntime, SourceLocationConflictDTO, SyncFolderDTO } from '@/services/library'
import type { ResourceSourceView, ResourceView } from '@/stores/library'
import { useSettingsStore } from '@/stores/settings'
import type { PreviewLease } from '@/utils/library/preview-lease'
import { createRestoreSession } from '@/utils/library/restore-session'

import {
  ResourceKind,
  SourceType,
  SyncExclusionKind,
  SyncFolderStatus
} from '../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'

const hosts: HTMLElement[] = []
const apps: { unmount: () => void }[] = []

afterEach(() => {
  for (const app of apps.splice(0)) app.unmount()
  for (const host of hosts.splice(0)) host.remove()
})

function mountInBody(render: () => ReturnType<typeof h>) {
  setActivePinia(createPinia())
  const host = document.createElement('div')
  document.body.append(host)
  hosts.push(host)
  const app = createApp({ render })
  apps.push(app)
  app.mount(host)
  return host
}

async function waitForSettledOpen(dialogHost: WebUiDialog) {
  await dialogHost.updateComplete
  const body = query<HTMLElement>(dialogHost.shadowRoot, '.wui-dialog-body')
  await vi.waitFor(() => {
    expect(dialogHost.open).toBe(true)
    expect(body.getAnimations().length).toBe(0)
    expect(Math.abs(body.getBoundingClientRect().width - body.offsetWidth)).toBeLessThanOrEqual(0.5)
  })
  return {
    nativeDialog: query<HTMLDialogElement>(dialogHost.shadowRoot, 'dialog'),
    body
  }
}

async function waitForClosed(dialogHost: WebUiDialog) {
  const closed = new Promise<void>(resolve => {
    dialogHost.addEventListener('closed', () => resolve(), { once: true })
  })
  await closed
}

describe('Dialog 退场保活（防关闭瞬间跳变）', () => {
  it('SettingsDialog 从资源库子页关闭时，退场期间保留「返回上级」标题与子页内容，重开后才复位', async () => {
    await page.viewport(1280, 720)
    const open = ref(true)
    const tab = ref<SettingsTab>('general')
    const librarySubPage = ref<LibrarySubPage>('root')
    const host = mountInBody(() =>
      h(SettingsDialog, {
        open: open.value,
        tab: tab.value,
        librarySubPage: librarySubPage.value,
        'onUpdate:tab': (next: SettingsTab) => {
          tab.value = next
        },
        'onUpdate:librarySubPage': (next: LibrarySubPage) => {
          librarySubPage.value = next
        }
      })
    )
    await nextTick()

    const settings = useSettingsStore()
    settings.snapshot = { ...settings.snapshot, mcpEnabled: true }
    const dialogHost = query<WebUiDialog>(host, 'web-ui-dialog[data-settings-dialog]')
    const { nativeDialog } = await waitForSettledOpen(dialogHost)

    const segmented = query<WebUiSegmented>(host, 'web-ui-segmented[aria-label="设置分区"]')
    const libraryTab = [...segmented.querySelectorAll<WebUiRadio>('web-ui-segmented-trigger')].find(
      item => item.value === 'library'
    )
    if (!libraryTab) throw new Error('library tab trigger not found')
    await userEvent.click(libraryTab)
    await vi.waitFor(() => expect(host.querySelector('[data-settings-library-entry="sync"]')).not.toBeNull())

    const syncEntry = query<HTMLButtonElement>(host, '[data-settings-library-entry="sync"]')
    syncEntry.click()
    await nextTick()
    expect(host.querySelector('[data-settings-library-back]')).not.toBeNull()
    expect(host.querySelector('[data-settings-library-subpage]')).not.toBeNull()

    const closedPromise = waitForClosed(dialogHost)
    open.value = false
    await nextTick()
    await dialogHost.updateComplete

    // 退场期间必须继续保留子页头部与正文，不能瞬跳回「设置」根节点。
    expect(nativeDialog.classList.contains('is-closing')).toBe(true)
    expect(host.querySelector('[data-settings-library-back]')).not.toBeNull()
    expect(host.querySelector('[data-settings-library-subpage]')).not.toBeNull()
    expect(host.querySelector('[data-settings-library-root]')).toBeNull()

    await closedPromise

    // 宿主手动重开时复位到「常规」根节点（与 AppLayout.openSettingsManually 一致）。
    tab.value = 'general'
    librarySubPage.value = 'root'
    open.value = true
    await nextTick()
    await waitForSettledOpen(dialogHost)
    expect(host.querySelector('[data-settings-library-back]')).toBeNull()
    expect(host.querySelector('[data-settings-library-subpage]')).toBeNull()
  })

  it('RestoreDialog 的 conflictPrompt 弹窗关闭时，退场期间保留冲突列表与高度', async () => {
    await page.viewport(1280, 720)
    const session = createRestoreSession(
      fromPartial({
        allUnavailableFiles: () => []
      }),
      fromPartial({
        chooseDirectory: async () => null,
        timers: {
          setTimeout: (fn: () => void, ms: number) => window.setTimeout(fn, ms),
          clearTimeout: (id: number) => window.clearTimeout(id)
        }
      })
    )
    session.open.value = true
    session.conflictPrompt.value = {
      item: {
        id: 'r-1',
        resourceId: 'r-1',
        sourceId: 'src-1',
        resourceTitle: '缺失文档',
        kind: 'file',
        resourceKind: ResourceKind.ResourceKindFile,
        location: '/tmp/missing.pdf',
        replacementLocation: '/tmp/occupied.pdf'
      },
      replacementLocation: '/tmp/occupied.pdf',
      conflicts: [
        {
          source_id: 'src-2',
          resource_id: 'r-2',
          resource_title: '占用资源 A',
          location: '/tmp/occupied.pdf'
        },
        {
          source_id: 'src-3',
          resource_id: 'r-3',
          resource_title: '占用资源 B',
          location: '/tmp/occupied-b.pdf'
        }
      ]
    }

    const host = mountInBody(() => h(RestoreDialog, { open: true, mobile: false, session }))
    await nextTick()

    const dialogs = [...host.querySelectorAll<WebUiDialog>('web-ui-dialog')]
    const conflictDialog = dialogs.find(item => item.textContent?.includes('目标位置已被其他资源占用'))
    if (!conflictDialog) throw new Error('conflict dialog not found')

    const { nativeDialog, body } = await waitForSettledOpen(conflictDialog)
    const openHeight = body.offsetHeight
    expect(conflictDialog.textContent).toContain('占用资源 A')
    expect(conflictDialog.textContent).toContain('占用资源 B')

    const closedPromise = waitForClosed(conflictDialog)
    session.conflictPrompt.value = null
    await nextTick()
    await conflictDialog.updateComplete

    expect(nativeDialog.classList.contains('is-closing')).toBe(true)
    expect(conflictDialog.textContent).toContain('占用资源 A')
    expect(conflictDialog.textContent).toContain('占用资源 B')
    expect(Math.abs(body.offsetHeight - openHeight)).toBeLessThanOrEqual(1)

    await closedPromise
  })

  it('ReplaceResourceDialog 关闭且宿主同步清空 conflicts 时，退场期间保留冲突块与按钮文案且延后清理 previewLease', async () => {
    await page.viewport(1280, 720)
    const open = ref(true)
    const conflicts = ref<SourceLocationConflictDTO[]>([
      {
        source_id: 'src-conflict',
        resource_id: 'r-conflict',
        resource_title: '冲突的目标资源',
        location: '/tmp/next.png'
      }
    ])
    const clearSpy = vi.fn<() => Promise<void>>(async () => {})
    const previewLease = fromPartial<PreviewLease>({
      entries: ref({}),
      prepare: vi.fn<PreviewLease['prepare']>(async () => null),
      revoke: vi.fn<PreviewLease['revoke']>(async () => {}),
      clear: clearSpy,
      dispose: vi.fn<() => void>()
    })

    const host = mountInBody(() =>
      h(ReplaceResourceDialog, {
        open: open.value,
        resource: fromPartial<ResourceView>({ id: 'r1', title: '当前资源', tags: [] }),
        source: fromPartial<ResourceSourceView>({ id: 's1', type: 'file', location: '/tmp/old.png' }),
        busy: false,
        conflicts: conflicts.value,
        initialTargetType: SourceType.SourceTypeFile,
        initialLocation: '/tmp/next.png',
        chooseFilePath: async () => null,
        previewLease
      })
    )
    await nextTick()

    const dialogHost = query<WebUiDialog>(host, 'web-ui-dialog')
    const { nativeDialog, body } = await waitForSettledOpen(dialogHost)
    const openHeight = body.offsetHeight
    expect(host.textContent).toContain('冲突的目标资源')
    expect(host.textContent).toContain('仍要替换并接管')
    expect(host.textContent).toContain('返回修改')
    clearSpy.mockClear()

    const closedPromise = waitForClosed(dialogHost)
    open.value = false
    conflicts.value = []
    await nextTick()
    await dialogHost.updateComplete

    expect(nativeDialog.classList.contains('is-closing')).toBe(true)
    expect(host.textContent).toContain('冲突的目标资源')
    expect(host.textContent).toContain('仍要替换并接管')
    expect(host.textContent).toContain('返回修改')
    expect(Math.abs(body.offsetHeight - openHeight)).toBeLessThanOrEqual(1)
    expect(clearSpy).not.toHaveBeenCalled()

    await closedPromise
    expect(clearSpy).toHaveBeenCalledTimes(1)
  })

  it('SyncFoldersExclusionsDialog 关闭时延后到 closed 才释放预览租约', async () => {
    await page.viewport(1280, 720)
    const folder = ref<SyncFolderDTO | null>(
      fromPartial<SyncFolderDTO>({
        id: 'f-1',
        root_path: '/tmp/sync-root',
        status: SyncFolderStatus.SyncFolderStatusActive,
        created_at: 0,
        exclusions: [
          {
            id: 'ex-1',
            folder_id: 'f-1',
            kind: SyncExclusionKind.SyncExclusionKindFile,
            pattern: 'cover.png',
            created_at: 0
          }
        ]
      })
    )
    const releasePreviewsSpy = vi.fn<NonNullable<LibraryRuntime['resources']['releaseFilePreviews']>>(async () => {})
    let markPreviewPrepared: () => void = () => {}
    const previewPrepared = new Promise<void>(resolve => {
      markPreviewPrepared = resolve
    })
    const preparePreviewSpy = vi.fn<NonNullable<LibraryRuntime['resources']['prepareFilePreview']>>(async () => {
      markPreviewPrepared()
      return {
        token: 'tok-1',
        kind: ResourceKind.ResourceKindImage,
        media_url:
          'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        thumbnail_url:
          'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
      }
    })
    const runtime = fromPartial<LibraryRuntime>({
      isAvailable: true,
      events: {
        onPreviewRevoked: () => () => {}
      },
      resources: {
        prepareFilePreview: preparePreviewSpy,
        releaseFilePreviews: releasePreviewsSpy
      }
    })

    const host = mountInBody(() =>
      h(SyncFoldersExclusionsDialog, {
        folder: folder.value,
        runtime,
        busy: false
      })
    )
    await nextTick()

    const dialogHost = query<WebUiDialog>(host, 'web-ui-dialog')
    const { nativeDialog } = await waitForSettledOpen(dialogHost)
    await previewPrepared
    // 等 previewLease.prepare 完成入账到 entries，避免微任务未落盘时 clear() 读到空表。
    await vi.waitFor(() => {
      const img = host.querySelector('img')
      expect(img).not.toBeNull()
    })
    releasePreviewsSpy.mockClear()

    const closedPromise = waitForClosed(dialogHost)
    folder.value = null
    await nextTick()
    await dialogHost.updateComplete

    expect(nativeDialog.classList.contains('is-closing')).toBe(true)
    expect(releasePreviewsSpy).not.toHaveBeenCalled()

    await closedPromise
    await vi.waitFor(() => expect(releasePreviewsSpy).toHaveBeenCalledWith(['tok-1']))
  })
})
