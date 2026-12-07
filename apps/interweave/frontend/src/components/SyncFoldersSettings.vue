<script setup lang="ts">
import appScrollbarsOptions from '@greypan/app-scrollbars'
import {
  toast,
  type WebUiButton,
  type WebUiCheckbox,
  type WebUiDialog,
  type WebUiDropdown,
  type WebUiEvent,
  type WebUiSegmented,
  type WebUiSwitch
} from '@greypan/web-ui'
import {
  lucideFile,
  lucideFolder,
  lucideListFilter,
  lucideMinus,
  lucidePlus,
  octiconTrash16
} from '@greypan/web-ui/icons'
import { useForm } from '@tanstack/vue-form'
import { OverlayScrollbarsComponent } from 'overlayscrollbars-vue'
import { computed, onMounted, onScopeDispose, ref, watch } from 'vue'
import { z } from 'zod'

import FolderTileIcon from '@/components/FolderTileIcon.vue'
import HelpTooltip from '@/components/HelpTooltip.vue'
import { inferResourceKindFromPath, metadataLabelClass } from '@/components/library/presentation'
import { createPreviewLease } from '@/components/library/previewLease'
import ResourceThumbnail from '@/components/library/ResourceThumbnail.vue'
import { useLingering } from '@/composables/useLingering'
import { webUiCloseLabel } from '@/i18n'
import {
  createLibraryRuntime,
  SyncExclusionKind,
  type LibraryRuntime,
  type SyncExclusionDTO,
  type SyncExclusionInputDTO,
  type SyncFolderDTO,
  type SyncPrescanResultDTO
} from '@/services/library'
import { supportsMixedFileDirectoryPicker } from '@/services/runtime'

const SYNC_IMPORT_CONFIRM_THRESHOLD = 20

const props = defineProps<{
  runtime?: LibraryRuntime
}>()

const rt = props.runtime ?? createLibraryRuntime()
const previewLease = createPreviewLease(rt)

function joinSyncPath(rootPath: string, relPath: string): string {
  const normalizedRoot = rootPath.replace(/[\\/]+$/, '')
  const sep = normalizedRoot.includes('\\') && !normalizedRoot.includes('/') ? '\\' : '/'
  const rel = sep === '\\' ? relPath.replace(/\//g, '\\') : relPath
  return `${normalizedRoot}${sep}${rel}`
}

const folders = ref<SyncFolderDTO[]>([])
const selectedFolderId = ref<string | null>(null)
const loading = ref(false)
const busy = ref(false)
const choosingDir = ref(false)
const progressByFolderId = ref<Record<string, { syncing: boolean; done: number; total: number }>>({})

// Pre-add confirmation state (when prescan total_files > 20)
const pendingPrescan = ref<SyncPrescanResultDTO | null>(null)

const preAddSchema = z.object({
  rootPath: z.string().min(1),
  excludedSubdirs: z.array(z.string())
})

const preAddForm = useForm({
  defaultValues: {
    rootPath: '',
    excludedSubdirs: [] as string[]
  },
  validators: {
    onSubmit: preAddSchema
  },
  onSubmit: async ({ value }) => {
    if (busy.value) return
    busy.value = true
    try {
      const exclusions: SyncExclusionInputDTO[] = value.excludedSubdirs.map(relPath => ({
        kind: SyncExclusionKind.SyncExclusionKindDir,
        pattern: relPath
      }))
      const created = await rt.sync.addFolder({
        root_path: value.rootPath,
        exclusions
      })
      upsertFolder(created)
      selectedFolderId.value = created.id
      closePreAddDialog()
    } catch (err) {
      notifyError(err)
    } finally {
      busy.value = false
    }
  }
})

const preAddExcludedList = preAddForm.useSelector(state => state.values.excludedSubdirs)
const excludedSubdirPaths = computed(() => new Set(preAddExcludedList.value))

// Exclusions dialog state
type ExclusionsTab = 'manual' | 'deleted'
const exclusionsFolderId = ref<string | null>(null)
const exclusionsTab = ref<ExclusionsTab>('manual')
const exclusionPickerDropdownRef = ref<WebUiDropdown | null>(null)
const usesSeparatedPicker = computed(() => !supportsMixedFileDirectoryPicker())

// Remove folder dialog state
const removingFolderId = ref<string | null>(null)

const removeFolderSchema = z.object({
  folderId: z.string().min(1),
  removeUnedited: z.boolean()
})

const removeFolderForm = useForm({
  defaultValues: {
    folderId: '',
    removeUnedited: false
  },
  validators: {
    onSubmit: removeFolderSchema
  },
  onSubmit: async ({ value }) => {
    if (busy.value) return
    busy.value = true
    try {
      await rt.sync.removeFolder(value.folderId, value.removeUnedited)
      folders.value = folders.value.filter(item => item.id !== value.folderId)
      if (selectedFolderId.value === value.folderId) selectedFolderId.value = null
      closeRemoveDialog()
    } catch (err) {
      notifyError(err)
    } finally {
      busy.value = false
    }
  }
})

const removeUneditedChecked = removeFolderForm.useSelector(state => state.values.removeUnedited)

const selectedFolder = computed(
  () => folders.value.find(folder => folder.id === selectedFolderId.value && !isMissingRoot(folder)) ?? null
)
const exclusionsFolder = computed(() => folders.value.find(folder => folder.id === exclusionsFolderId.value) ?? null)
const removingFolder = computed(() => folders.value.find(folder => folder.id === removingFolderId.value) ?? null)

// 弹层退场期间保留上一份数据，避免关闭动画进行时内容瞬间卸空导致弹窗高度跳变。
const renderedPendingPrescan = useLingering(pendingPrescan)
const renderedExclusionsFolder = useLingering(exclusionsFolder)
const renderedRemovingFolder = useLingering(removingFolder)

watch(folders, list => {
  if (selectedFolderId.value && !list.some(folder => folder.id === selectedFolderId.value && !isMissingRoot(folder))) {
    selectedFolderId.value = null
  }
})

const manualExclusions = computed((): SyncExclusionDTO[] =>
  (renderedExclusionsFolder.value?.exclusions ?? []).filter(item => item.kind !== 'deleted_file')
)
const deletedFileExclusions = computed((): SyncExclusionDTO[] =>
  (renderedExclusionsFolder.value?.exclusions ?? []).filter(item => item.kind === 'deleted_file')
)

const removingExclusionId = ref<string | null>(null)
const removingExclusion = computed(
  () => manualExclusions.value.find(item => item.id === removingExclusionId.value) ?? null
)
const renderedRemovingExclusion = useLingering(removingExclusion)

const estimatedImportCount = computed(() => {
  if (!renderedPendingPrescan.value) return 0
  let subtracted = 0
  for (const sub of renderedPendingPrescan.value.subdirs) {
    if (excludedSubdirPaths.value.has(sub.rel_path)) {
      subtracted += sub.file_count
    }
  }
  return Math.max(0, renderedPendingPrescan.value.total_files - subtracted)
})

function folderDisplayName(rootPath: string): string {
  const normalized = rootPath.replace(/[\\/]+$/, '')
  const parts = normalized.split(/[\\/]/)
  return parts[parts.length - 1] || rootPath
}

function formatError(err: unknown): string {
  if (err instanceof Error && err.message) return err.message
  if (typeof err === 'string' && err) return err
  return '操作失败，请稍后重试'
}

function notifyError(err: unknown) {
  toast.error(formatError(err), { position: 'top-center' })
}

function upsertFolder(next: SyncFolderDTO) {
  const idx = folders.value.findIndex(item => item.id === next.id)
  if (idx === -1) {
    folders.value = [...folders.value, next]
  } else {
    const copy = [...folders.value]
    copy[idx] = next
    folders.value = copy
  }
}

async function loadFolders() {
  if (!rt.isAvailable) return
  loading.value = true
  try {
    folders.value = await rt.sync.listFolders()
  } catch (err) {
    notifyError(err)
  } finally {
    loading.value = false
  }
}

const stopSyncFolderChanged = rt.events.onSyncFolderChanged(event => {
  upsertFolder(event.folder)
  progressByFolderId.value = {
    ...progressByFolderId.value,
    [event.folder.id]: {
      syncing: event.syncing,
      done: event.progress_done,
      total: event.progress_total
    }
  }
})

onMounted(() => {
  void loadFolders()
})

onScopeDispose(() => {
  stopSyncFolderChanged()
  previewLease.dispose()
  void previewLease.clear()
})

const rootRef = ref<HTMLElement | null>(null)
const dialogTeleportTarget = ref<HTMLElement | null>(null)
const listboxRef = ref<HTMLElement | null>(null)
const removeButtonRef = ref<WebUiButton | null>(null)
let pointerTargetingRemove = false

function isTargetInside(target: EventTarget | null, container: HTMLElement | null): boolean {
  if (!container || !(target instanceof Node)) return false
  let current: Node | null = target
  while (current) {
    if (current === container) return true
    const root = current.getRootNode()
    if (root instanceof ShadowRoot) current = root.host
    else current = current.parentNode
  }
  return false
}

function getRemoveButtonHost(): WebUiButton | null {
  const el = removeButtonRef.value as unknown
  if (el instanceof HTMLElement) return el as WebUiButton
  return (el as { $el?: WebUiButton } | null)?.$el ?? null
}

function syncDisableRemoveButtonForTab() {
  const host = getRemoveButtonHost()
  if (!host) return
  host.disabled = true
  host.setAttribute('disabled', '')
  const nativeButton = host.shadowRoot?.querySelector('button')
  if (nativeButton) nativeButton.disabled = true
}

/*
 * 选中态与焦点同生共灭：焦点或点击离开同步文件夹列表即清空 selectedFolderId，避免失焦后残留选中态、
 * 且让底部「-」按钮同步进入 disabled（Tab 不会误聚焦到「-」）。
 * 唯独指针直接按在「-」按钮上时保留选中态到本次 click 完成，否则指针按下触发列表失焦会提前禁用「-」。
 */
function handleListboxFocusOut(event: FocusEvent) {
  if (pointerTargetingRemove) return
  if (event.relatedTarget && isTargetInside(event.relatedTarget, listboxRef.value)) return
  selectedFolderId.value = null
}

function handleListboxKeydown(event: KeyboardEvent) {
  if (event.key !== 'Tab' || !listboxRef.value || selectedFolderId.value === null) return
  const tabStops = [
    ...listboxRef.value.querySelectorAll<HTMLElement>('[role="option"], web-ui-button, web-ui-switch')
  ].filter(
    el =>
      !el.hasAttribute('disabled') &&
      !(el as { disabled?: boolean }).disabled &&
      !el.hasAttribute('data-disabled') &&
      el.getAttribute('aria-disabled') !== 'true'
  )
  if (tabStops.length === 0) return

  const active = document.activeElement
  let currentIdx = tabStops.indexOf(active as HTMLElement)
  if (currentIdx === -1 && active instanceof Node) {
    currentIdx = tabStops.findIndex(el => el.contains(active))
  }
  if (currentIdx === -1) return

  const leavingForward = !event.shiftKey && currentIdx === tabStops.length - 1
  const leavingBackward = event.shiftKey && currentIdx === 0
  if (leavingForward || leavingBackward) {
    selectedFolderId.value = null
    syncDisableRemoveButtonForTab()
  }
}

function handleDocumentPointerDown(event: PointerEvent) {
  const path = event.composedPath()
  const removeHost = getRemoveButtonHost()
  if (removeHost && path.includes(removeHost)) {
    pointerTargetingRemove = true
    return
  }
  pointerTargetingRemove = false
  if (!listboxRef.value || !path.includes(listboxRef.value)) {
    selectedFolderId.value = null
  }
}

function handleDocumentPointerEnd() {
  pointerTargetingRemove = false
}

onMounted(() => {
  dialogTeleportTarget.value = rootRef.value?.closest('web-ui-dialog')?.parentElement ?? null
  document.addEventListener('pointerdown', handleDocumentPointerDown, true)
  document.addEventListener('pointerup', handleDocumentPointerEnd, true)
  document.addEventListener('pointercancel', handleDocumentPointerEnd, true)
})
onScopeDispose(() => {
  document.removeEventListener('pointerdown', handleDocumentPointerDown, true)
  document.removeEventListener('pointerup', handleDocumentPointerEnd, true)
  document.removeEventListener('pointercancel', handleDocumentPointerEnd, true)
})

function selectFolder(folder: SyncFolderDTO) {
  if (isMissingRoot(folder)) {
    selectedFolderId.value = null
    return
  }
  selectedFolderId.value = folder.id
}

function handleFolderRowKeydown(index: number, event: KeyboardEvent) {
  if (event.target !== event.currentTarget) return
  const list = folders.value
  const currentFolder = list[index]
  if (!list.length || !currentFolder || isMissingRoot(currentFolder)) return

  if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault()
    openRemoveDialog(currentFolder)
    return
  }

  let nextIndex = -1
  if (event.key === 'ArrowDown') {
    nextIndex = list.findIndex((item, i) => i > index && !isMissingRoot(item))
  } else if (event.key === 'ArrowUp') {
    for (let i = index - 1; i >= 0; i--) {
      if (!isMissingRoot(list[i]!)) {
        nextIndex = i
        break
      }
    }
  } else if (event.key === 'Home') {
    nextIndex = list.findIndex(item => !isMissingRoot(item))
  } else if (event.key === 'End') {
    for (let i = list.length - 1; i >= 0; i--) {
      if (!isMissingRoot(list[i]!)) {
        nextIndex = i
        break
      }
    }
  }

  if (nextIndex >= 0 && nextIndex !== index) {
    event.preventDefault()
    const nextFolder = list[nextIndex]
    if (!nextFolder) return
    selectedFolderId.value = nextFolder.id
    const listbox = (event.currentTarget as HTMLElement).parentElement
    listbox?.querySelectorAll<HTMLElement>('[role="option"]')[nextIndex]?.focus()
  }
}

async function handleAddFolderClick() {
  if (!rt.isAvailable || busy.value || choosingDir.value) return
  choosingDir.value = true
  let chosen: string | null = null
  try {
    chosen = await rt.system.chooseDirectory()
  } finally {
    choosingDir.value = false
  }
  if (!chosen) return

  busy.value = true
  try {
    const prescan = await rt.sync.prescanFolder(chosen)
    if (prescan.total_files > SYNC_IMPORT_CONFIRM_THRESHOLD) {
      pendingPrescan.value = prescan
      preAddForm.reset({ rootPath: prescan.root_path, excludedSubdirs: [] })
      return
    }
    const created = await rt.sync.addFolder({ root_path: prescan.root_path })
    upsertFolder(created)
    selectedFolderId.value = created.id
  } catch (err) {
    notifyError(err)
  } finally {
    busy.value = false
  }
}

function togglePreAddSubdir(relPath: string, event: Event) {
  const checked = (event.currentTarget as WebUiCheckbox).checked
  const next = new Set(excludedSubdirPaths.value)
  if (checked) next.delete(relPath)
  else next.add(relPath)
  preAddForm.setFieldValue('excludedSubdirs', [...next])
}

function closePreAddDialog() {
  pendingPrescan.value = null
  preAddForm.reset({ rootPath: '', excludedSubdirs: [] })
}

function handlePreAddOpenChange(event: WebUiEvent<WebUiDialog, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  if (!event.detail.open) closePreAddDialog()
}

function confirmAddFolder() {
  if (!pendingPrescan.value || busy.value) return
  void preAddForm.handleSubmit()
}

async function handleToggleEnabled(folder: SyncFolderDTO, event: Event) {
  const switchEl = event.currentTarget as WebUiSwitch
  const enabled = switchEl.checked
  try {
    const updated = await rt.sync.setFolderEnabled(folder.id, enabled)
    upsertFolder(updated)
  } catch (err) {
    switchEl.checked = folder.enabled
    notifyError(err)
  }
}

watch(
  [exclusionsFolder, exclusionsTab, manualExclusions, deletedFileExclusions],
  ([folder, tab, manualList, deletedList]) => {
    void previewLease.clear()
    if (!folder || !rt.isAvailable || typeof rt.resources?.prepareFilePreview !== 'function') return
    const targetFolderId = folder.id
    const items = tab === 'manual' ? manualList.filter(item => item.kind === 'file') : deletedList
    for (const item of items) {
      const absPath = joinSyncPath(folder.root_path, item.pattern)
      void previewLease.prepare(
        item.id,
        absPath,
        () => exclusionsFolderId.value === targetFolderId && exclusionsTab.value === tab
      )
    }
  },
  { immediate: true }
)

async function handleConfirmMassDelete(folder: SyncFolderDTO) {
  if (busy.value) return
  busy.value = true
  try {
    await rt.sync.confirmMassDelete(folder.id, folder.breaker_generation)
    await loadFolders()
  } catch (err) {
    notifyError(err)
  } finally {
    busy.value = false
  }
}

function openExclusionsDialog(folder: SyncFolderDTO) {
  selectedFolderId.value = folder.id
  exclusionsFolderId.value = folder.id
  exclusionsTab.value = 'manual'
}

function handleExclusionsOpenChange(event: WebUiEvent<WebUiDialog, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  if (!event.detail.open) {
    exclusionsFolderId.value = null
  }
}

function isExclusionsTab(value: string): value is ExclusionsTab {
  return value === 'manual' || value === 'deleted'
}

function handleExclusionsTabChange(event: WebUiEvent<WebUiSegmented, 'change'>) {
  const next = event.currentTarget.value
  if (isExclusionsTab(next)) exclusionsTab.value = next
}

function closeExclusionPickerDropdown() {
  if (exclusionPickerDropdownRef.value) exclusionPickerDropdownRef.value.open = false
}

async function addExclusionPaths(folder: SyncFolderDTO, paths: string[]) {
  if (paths.length === 0) return
  busy.value = true
  try {
    const res = await rt.sync.addExclusionPaths(folder.id, paths)
    upsertFolder(res.folder)
    if (res.skipped_outside_count > 0) {
      toast.warning(`已跳过 ${res.skipped_outside_count} 项不在当前同步文件夹内的路径`, {
        position: 'top-center'
      })
    }
    if (res.skipped_missing_count > 0) {
      toast.warning(`已跳过 ${res.skipped_missing_count} 项不存在或无法读取的路径`, {
        position: 'top-center'
      })
    }
  } catch (err) {
    notifyError(err)
  } finally {
    busy.value = false
  }
}

async function pickExclusionsWith(picker: () => Promise<string[]>) {
  const folder = exclusionsFolder.value
  if (!folder || busy.value || choosingDir.value) return
  choosingDir.value = true
  let chosen: string[] = []
  try {
    chosen = await picker()
  } finally {
    choosingDir.value = false
  }
  await addExclusionPaths(folder, chosen)
}

function handlePickExclusionsAny() {
  const folder = exclusionsFolder.value
  if (!folder) return
  void pickExclusionsWith(() =>
    rt.sync.chooseExclusionPaths
      ? rt.sync.chooseExclusionPaths(folder.id, 'any')
      : rt.system.chooseFilePaths({
          title: '选择要排除的文件或文件夹',
          defaultDirectory: folder.root_path
        })
  )
}

function handlePickExclusionDirectories() {
  closeExclusionPickerDropdown()
  const folder = exclusionsFolder.value
  if (!folder) return
  void pickExclusionsWith(() =>
    rt.sync.chooseExclusionPaths
      ? rt.sync.chooseExclusionPaths(folder.id, 'dir')
      : rt.system.chooseDirectories({
          title: '选择要排除的文件夹',
          defaultDirectory: folder.root_path
        })
  )
}

function handlePickExclusionFiles() {
  closeExclusionPickerDropdown()
  const folder = exclusionsFolder.value
  if (!folder) return
  void pickExclusionsWith(() =>
    rt.sync.chooseExclusionPaths
      ? rt.sync.chooseExclusionPaths(folder.id, 'file')
      : rt.system.chooseFilesOnly({
          title: '选择要排除的文件',
          defaultDirectory: folder.root_path
        })
  )
}

function openRemoveExclusionDialog(item: SyncExclusionDTO) {
  removingExclusionId.value = item.id
}

function closeRemoveExclusionDialog() {
  removingExclusionId.value = null
}

function handleRemoveExclusionOpenChange(event: WebUiEvent<WebUiDialog, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  if (!event.detail.open) closeRemoveExclusionDialog()
}

async function confirmRemoveExclusion() {
  const target = removingExclusion.value
  if (!target || busy.value) return
  const ok = await handleRemoveExclusion(target.id)
  if (ok) closeRemoveExclusionDialog()
}

async function handleRemoveExclusion(exclusionId: string): Promise<boolean> {
  if (busy.value) return false
  busy.value = true
  try {
    const updated = await rt.sync.removeExclusion(exclusionId)
    upsertFolder(updated)
    return true
  } catch (err) {
    notifyError(err)
    return false
  } finally {
    busy.value = false
  }
}

async function handleClearDeletedFiles() {
  const folder = exclusionsFolder.value
  if (!folder || busy.value) return
  busy.value = true
  try {
    const updated = await rt.sync.clearDeletedFileExclusions(folder.id)
    upsertFolder(updated)
  } catch (err) {
    notifyError(err)
  } finally {
    busy.value = false
  }
}

function openRemoveDialog(folder: SyncFolderDTO) {
  removingFolderId.value = folder.id
  removeFolderForm.reset({ folderId: folder.id, removeUnedited: false })
}

function closeRemoveDialog() {
  removingFolderId.value = null
  removeFolderForm.reset({ folderId: '', removeUnedited: false })
}

function handleRemoveOpenChange(event: WebUiEvent<WebUiDialog, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  if (!event.detail.open) closeRemoveDialog()
}

function handleRemoveUneditedChange(event: Event) {
  removeFolderForm.setFieldValue('removeUnedited', (event.currentTarget as WebUiCheckbox).checked)
}

function confirmRemoveFolder() {
  if (!removingFolder.value || busy.value) return
  void removeFolderForm.handleSubmit()
}

function isMissingRoot(folder: SyncFolderDTO): boolean {
  return folder.status === 'paused_root_missing'
}

function statusSummary(folder: SyncFolderDTO): string {
  const progress = progressByFolderId.value[folder.id]
  if (progress?.syncing) {
    if (progress.total > 0) return `正在同步（${progress.done}/${progress.total}）`
    return '正在同步…'
  }
  if (isMissingRoot(folder)) return '目录不可用'
  if (!folder.enabled) return '已暂停同步'
  if (folder.status === 'paused_mass_delete') {
    return `检测到大量文件缺失（${folder.breaker_missing_count} 项）`
  }
  if (folder.status === 'degraded') return '已降级为定期同步'
  return `已同步 ${folder.synced_count} 项`
}

function statusDotClass(folder: SyncFolderDTO): string {
  const progress = progressByFolderId.value[folder.id]
  if (progress?.syncing) return 'bg-(--wui-color-accent,#0088fe)'
  if (isMissingRoot(folder) || folder.status === 'paused_mass_delete') {
    return 'bg-(--wui-color-danger,#e43535)'
  }
  if (!folder.enabled) return 'bg-(--interweave-text-tertiary)'
  if (folder.status === 'degraded') return 'bg-(--wui-color-warning,#e69500)'
  return 'bg-(--wui-color-success,#18895e)'
}

function hasRecoverySection(folder: SyncFolderDTO): boolean {
  return folder.status === 'paused_mass_delete'
}
</script>

<template>
  <div ref="rootRef" class="flex flex-1 flex-col">
    <div class="mx-3.5 mt-1 mb-1.5 flex items-center gap-1">
      <span class="text-xs text-(--wui-color-text-secondary)">自动同步文件夹</span>
      <HelpTooltip
        content="单向监听本地目录变化，不会修改本地文件；目录不可用时会自动暂停，原路径恢复后自动继续同步。"
        label="自动同步文件夹说明"
      />
    </div>

    <div
      v-if="!loading && folders.length === 0"
      class="flex flex-1 items-center justify-center rounded-[18px] bg-(--wui-color-surface,#fff) px-[15px] py-6"
    >
      <web-ui-empty
        title="尚未添加同步文件夹"
        description="点击左下角「+」选择本地目录，目录内的新增、重命名或移除将自动同步到资源库。"
        class="my-auto [--wui-empty-min-height:0] [--wui-empty-padding:0]"
      />
    </div>

    <div
      v-else
      ref="listboxRef"
      role="listbox"
      aria-label="自动同步文件夹列表"
      class="flex flex-1 flex-col gap-2"
      @focusout="handleListboxFocusOut"
      @keydown="handleListboxKeydown"
    >
      <div
        v-for="(folder, index) in folders"
        :key="folder.id"
        role="option"
        :tabindex="isMissingRoot(folder) ? undefined : 0"
        data-sync-folder-row
        :data-active="!isMissingRoot(folder) && selectedFolderId === folder.id ? '' : undefined"
        :data-disabled="isMissingRoot(folder) ? '' : undefined"
        :aria-disabled="isMissingRoot(folder) ? 'true' : undefined"
        :aria-selected="!isMissingRoot(folder) && selectedFolderId === folder.id"
        class="box-border flex cursor-default flex-col gap-1.5 rounded-[18px] bg-(--wui-color-surface,#fff) p-3 ring-2 ring-transparent transition-[box-shadow] duration-(--wui-duration-press)"
        :class="isMissingRoot(folder) ? '' : 'focus-within:ring-(--wui-color-accent)/45'"
        @click="selectFolder(folder)"
        @focusin="selectFolder(folder)"
        @keydown="handleFolderRowKeydown(index, $event)"
      >
        <div class="flex min-w-0 items-center gap-2.5" :class="isMissingRoot(folder) ? 'opacity-50' : ''">
          <FolderTileIcon :disabled="!folder.enabled || isMissingRoot(folder)" />
          <web-ui-middle-ellipsis
            class="min-w-0 flex-1 text-sm font-semibold text-(--wui-color-text)"
            :text="folderDisplayName(folder.root_path)"
            :aria-label="folderDisplayName(folder.root_path)"
            role="text"
          />
          <web-ui-tooltip portal content="过滤规则">
            <web-ui-button
              icon
              size="28"
              variant="ghost"
              :disabled="isMissingRoot(folder)"
              :aria-label="`管理 ${folderDisplayName(folder.root_path)} 过滤规则`"
              @click.stop="!isMissingRoot(folder) && openExclusionsDialog(folder)"
            >
              <web-ui-icon :icon="lucideListFilter" />
            </web-ui-button>
          </web-ui-tooltip>
          <web-ui-switch
            class="shrink-0"
            :checked="folder.enabled && !isMissingRoot(folder)"
            :disabled="isMissingRoot(folder)"
            :aria-label="`启用同步 ${folderDisplayName(folder.root_path)}`"
            @click.stop
            @change="handleToggleEnabled(folder, $event)"
          />
        </div>

        <div class="flex min-w-0 items-center justify-between gap-2">
          <span
            class="min-w-0 text-left font-mono text-xs leading-4 break-all text-(--interweave-text-tertiary)"
            :class="isMissingRoot(folder) ? 'opacity-50' : ''"
            >{{ folder.root_path }}</span
          >
          <span
            class="inline-flex shrink-0 items-center gap-1.5 text-xs leading-4 tabular-nums"
            :class="
              folder.status === 'paused_mass_delete' ? 'text-(--wui-color-danger)' : 'text-(--interweave-text-tertiary)'
            "
          >
            <span class="inline-block size-1.5 rounded-full" :class="statusDotClass(folder)" aria-hidden="true" />
            {{ statusSummary(folder) }}
          </span>
        </div>

        <div v-if="hasRecoverySection(folder)" class="flex flex-wrap items-center justify-between gap-2" @click.stop>
          <p
            v-if="folder.last_error && folder.status !== 'active'"
            class="m-0 min-w-0 flex-1 text-xs text-(--wui-color-danger)"
          >
            {{ folder.last_error }}
          </p>
          <web-ui-button variant="danger" :disabled="busy" @click="handleConfirmMassDelete(folder)">
            确认变更并继续
          </web-ui-button>
        </div>

        <div v-if="isMissingRoot(folder)" class="flex justify-end" @click.stop>
          <web-ui-button
            variant="danger"
            :disabled="busy"
            :aria-label="`移除不可用的同步文件夹 ${folderDisplayName(folder.root_path)}`"
            @click="openRemoveDialog(folder)"
          >
            移除此文件夹
          </web-ui-button>
        </div>
      </div>
    </div>

    <div class="mt-2.5 flex items-center">
      <web-ui-button-group aria-label="同步文件夹操作">
        <web-ui-tooltip portal content="移除同步文件夹">
          <web-ui-button
            ref="removeButtonRef"
            icon
            variant="ghost"
            :disabled="!selectedFolder || busy"
            aria-label="移除同步文件夹"
            @click="selectedFolder && openRemoveDialog(selectedFolder)"
          >
            <web-ui-icon :icon="lucideMinus" />
          </web-ui-button>
        </web-ui-tooltip>
        <web-ui-tooltip portal content="添加同步文件夹">
          <web-ui-button
            icon
            variant="ghost"
            :disabled="!rt.isAvailable || busy"
            aria-label="添加同步文件夹"
            @click="handleAddFolderClick"
          >
            <web-ui-icon :icon="lucidePlus" />
          </web-ui-button>
        </web-ui-tooltip>
      </web-ui-button-group>
    </div>

    <Teleport :to="dialogTeleportTarget ?? 'body'" :disabled="!dialogTeleportTarget">
      <!-- 首次添加大目录确认弹窗（>20 个文件） -->
      <web-ui-dialog
        :open="Boolean(pendingPrescan)"
        controlled
        aria-dialog-label="确认添加同步文件夹"
        class="[--wui-dialog-desc-focus-padding:6px] [--wui-dialog-max-height:min(90vh,90dvh)] [--wui-dialog-width:min(90vw,440px)]"
        @open-change="handlePreAddOpenChange"
      >
        <span slot="header">确认添加同步文件夹</span>

        <div v-if="renderedPendingPrescan" class="flex flex-col gap-3.5">
          <p v-if="renderedPendingPrescan.subdirs.length > 0" class="m-0 text-sm text-(--wui-color-text-secondary)">
            该目录包含较多文件，预计将同步
            <strong class="font-semibold text-(--wui-color-text) tabular-nums">{{ estimatedImportCount }}</strong>
            个文件。你可以在开始前先排除不需要的子目录。
          </p>
          <p v-else class="m-0 text-sm text-(--wui-color-text-secondary)">
            该目录包含较多文件，预计将同步
            <strong class="font-semibold text-(--wui-color-text) tabular-nums">{{ estimatedImportCount }}</strong>
            个文件，确认后将开始同步。
          </p>

          <div v-if="renderedPendingPrescan.subdirs.length > 0" class="flex flex-col gap-2">
            <span class="text-xs font-medium text-(--wui-color-text)">勾选需要同步的子目录</span>
            <OverlayScrollbarsComponent
              :options="appScrollbarsOptions"
              class="max-h-40 overflow-y-auto rounded-(--wui-radius-menu,18px) bg-[#1b1b20]/[0.03] px-3.5 py-2.5 [--app-scrollbar-padding-axis:12px] dark:bg-white/[0.04]"
            >
              <div class="flex flex-col gap-1.5">
                <label
                  v-for="sub in renderedPendingPrescan.subdirs"
                  :key="sub.rel_path"
                  class="flex items-center justify-between gap-2 py-0.5 text-sm"
                >
                  <web-ui-checkbox
                    :checked="!excludedSubdirPaths.has(sub.rel_path)"
                    @change="togglePreAddSubdir(sub.rel_path, $event)"
                  >
                    {{ sub.name }}
                  </web-ui-checkbox>
                  <span :class="[metadataLabelClass, 'tabular-nums']">{{ sub.file_count }} 个文件</span>
                </label>
              </div>
            </OverlayScrollbarsComponent>
          </div>
        </div>

        <div slot="footer" class="flex gap-3">
          <web-ui-button full variant="secondary" @click="closePreAddDialog">取消</web-ui-button>
          <web-ui-button full variant="primary" :disabled="busy" @click="confirmAddFolder">开始同步</web-ui-button>
        </div>
      </web-ui-dialog>

      <!-- 过滤规则管理弹窗 -->
      <web-ui-dialog
        :open="Boolean(exclusionsFolder)"
        controlled
        closable
        aria-dialog-label="过滤规则"
        :aria-close-label="webUiCloseLabel()"
        class="[--wui-dialog-width:min(90vw,480px)] [--wui-dialog-inline-padding:20px] [--wui-dialog-padding:initial] [--wui-dialog-padding-top:20px] [--wui-dialog-padding-bottom:14px] [--wui-dialog-desc-focus-padding:6px] [--wui-dialog-desc-gap:16px] [--wui-dialog-title-gap:8px] [--wui-dialog-max-height:max(0px,calc(min(90vh,520px)_-_162px_-_var(--wui-control-size,36px)))]"
        @open-change="handleExclusionsOpenChange"
      >
        <div slot="header" class="relative z-1 -mr-[38px] flex w-[calc(100%+38px)] flex-col gap-4 font-normal">
          <div class="flex min-w-0 items-baseline gap-2 pr-10">
            <h2 class="m-0 shrink-0 font-semibold text-(--wui-color-text)">过滤规则</h2>
            <web-ui-middle-ellipsis
              v-if="renderedExclusionsFolder"
              class="min-w-0 flex-1 text-xs font-normal text-(--interweave-text-tertiary)"
              :text="folderDisplayName(renderedExclusionsFolder.root_path)"
              :aria-label="folderDisplayName(renderedExclusionsFolder.root_path)"
              role="text"
            />
          </div>
          <web-ui-segmented :value="exclusionsTab" aria-label="过滤规则分区" @change="handleExclusionsTabChange">
            <web-ui-segmented-trigger value="manual">
              <span class="inline-block w-[calc((min(90vw,480px)_-_96px)/2)] text-center">排除列表</span>
            </web-ui-segmented-trigger>
            <web-ui-segmented-trigger value="deleted">
              <span class="inline-block w-[calc((min(90vw,480px)_-_96px)/2)] text-center">{{
                deletedFileExclusions.length > 0 ? `已移除（${deletedFileExclusions.length}）` : '已移除'
              }}</span>
            </web-ui-segmented-trigger>
          </web-ui-segmented>
        </div>

        <div v-if="renderedExclusionsFolder" class="flex h-(--wui-dialog-max-height) min-h-0 flex-col">
          <div v-if="exclusionsTab === 'manual'" class="flex min-h-0 flex-1 flex-col">
            <div class="mx-3.5 mb-1.5 flex shrink-0 items-center gap-1">
              <span class="text-xs text-(--wui-color-text-secondary)">已排除的文件和文件夹</span>
              <HelpTooltip
                content="选中的文件或文件夹将跳过自动同步，不会删除本地文件；未编辑的自动同步资源会从资源库中移除，已手动编辑的资源将保留。隐藏文件与临时文件默认自动忽略。"
                label="排除列表说明"
              />
            </div>

            <div
              v-if="manualExclusions.length === 0"
              class="flex min-h-0 flex-1 items-center justify-center rounded-[18px] bg-(--wui-color-surface,#fff) px-[15px] py-6"
            >
              <web-ui-empty
                title="暂无排除项"
                description="点击下方按钮，选择不需要同步的文件或文件夹。"
                class="my-auto [--wui-empty-min-height:0] [--wui-empty-padding:0]"
              />
            </div>
            <OverlayScrollbarsComponent
              v-else
              :options="appScrollbarsOptions"
              class="min-h-0 flex-1 overflow-y-auto rounded-[18px] bg-(--wui-color-surface,#fff) [--app-scrollbar-padding-axis:12px]"
            >
              <div
                v-for="item in manualExclusions"
                :key="item.id"
                class="exclusion-card-row relative box-border flex min-h-11 items-center justify-between gap-2.5 px-[15px] py-1.5"
              >
                <div class="flex min-w-0 flex-1 items-center gap-2.5">
                  <FolderTileIcon v-if="item.kind === 'dir'" />
                  <ResourceThumbnail
                    v-else-if="item.kind === 'file'"
                    class="!size-8 !rounded-[8px]"
                    :kind="previewLease.entries.value[item.id]?.kind ?? inferResourceKindFromPath(item.pattern)"
                    :source="null"
                    :media-url="previewLease.entries.value[item.id]?.mediaUrl ?? null"
                    :thumbnail-url="previewLease.entries.value[item.id]?.thumbnailUrl ?? null"
                  />
                  <span
                    v-else
                    class="grid size-8 shrink-0 place-items-center rounded-[8px] bg-[#1b1b20]/[0.05] text-(--interweave-text-tertiary) dark:bg-white/8"
                  >
                    <web-ui-icon :icon="lucideListFilter" :size="15" />
                  </span>
                  <web-ui-middle-ellipsis
                    class="min-w-0 flex-1 text-sm text-(--wui-color-text)"
                    :text="item.kind === 'glob' ? `规则：${item.pattern}` : item.pattern"
                    :aria-label="item.kind === 'glob' ? `规则：${item.pattern}` : item.pattern"
                    role="text"
                  />
                </div>
                <web-ui-button
                  icon
                  size="28"
                  variant="ghost"
                  class="[--wui-button-color:var(--wui-color-danger)]"
                  :aria-label="`移除排除项 ${item.pattern}`"
                  :disabled="busy"
                  @click="openRemoveExclusionDialog(item)"
                >
                  <web-ui-icon :icon="octiconTrash16" />
                </web-ui-button>
              </div>
            </OverlayScrollbarsComponent>
          </div>

          <div v-else class="flex min-h-0 flex-1 flex-col">
            <div class="mx-3.5 mb-1.5 flex shrink-0 items-center gap-1">
              <span class="text-xs text-(--wui-color-text-secondary)">在资源库中移除的同步文件</span>
              <HelpTooltip
                content="在资源库中移除自动同步导入的文件后，系统会记录在此，避免下次再次自动导回；点击「恢复同步」可重新纳入。"
                label="已移除文件说明"
              />
            </div>

            <div
              v-if="deletedFileExclusions.length === 0"
              class="flex min-h-0 flex-1 items-center justify-center rounded-[18px] bg-(--wui-color-surface,#fff) px-[15px] py-6"
            >
              <web-ui-empty
                title="暂无已移除文件"
                description="在资源库中移除的同步文件会记录在这里，避免再次自动导回。"
                class="my-auto [--wui-empty-min-height:0] [--wui-empty-padding:0]"
              />
            </div>
            <OverlayScrollbarsComponent
              v-else
              :options="appScrollbarsOptions"
              class="min-h-0 flex-1 overflow-y-auto rounded-[18px] bg-(--wui-color-surface,#fff) [--app-scrollbar-padding-axis:12px]"
            >
              <div
                v-for="item in deletedFileExclusions"
                :key="item.id"
                class="exclusion-card-row relative box-border flex min-h-11 items-center justify-between gap-2.5 px-[15px] py-1.5"
              >
                <div class="flex min-w-0 flex-1 items-center gap-2.5">
                  <ResourceThumbnail
                    class="!size-8 !rounded-[8px]"
                    :kind="previewLease.entries.value[item.id]?.kind ?? inferResourceKindFromPath(item.pattern)"
                    :source="null"
                    :media-url="previewLease.entries.value[item.id]?.mediaUrl ?? null"
                    :thumbnail-url="previewLease.entries.value[item.id]?.thumbnailUrl ?? null"
                  />
                  <web-ui-middle-ellipsis
                    class="min-w-0 flex-1 text-sm text-(--wui-color-text)"
                    :text="item.pattern"
                    :aria-label="item.pattern"
                    role="text"
                  />
                </div>
                <web-ui-button
                  variant="ghost"
                  size="28"
                  class="shrink-0 [--wui-button-color:var(--wui-color-accent)] [--wui-font-size:12px]"
                  :disabled="busy"
                  @click="handleRemoveExclusion(item.id)"
                >
                  恢复同步
                </web-ui-button>
              </div>
            </OverlayScrollbarsComponent>
          </div>
        </div>

        <div v-if="renderedExclusionsFolder && exclusionsTab === 'manual'" slot="footer" class="flex w-full">
          <web-ui-dropdown
            v-if="usesSeparatedPicker"
            ref="exclusionPickerDropdownRef"
            placement="top"
            match-width
            class="block w-full"
          >
            <web-ui-button slot="trigger" full variant="primary" :disabled="busy || choosingDir">
              <web-ui-icon slot="prefix" :icon="lucidePlus" />添加排除项
            </web-ui-button>
            <web-ui-dropdown-item @click="handlePickExclusionDirectories">
              <web-ui-icon slot="prefix" :icon="lucideFolder" :size="15" />
              排除文件夹
            </web-ui-dropdown-item>
            <web-ui-dropdown-item @click="handlePickExclusionFiles">
              <web-ui-icon slot="prefix" :icon="lucideFile" :size="15" />
              排除文件
            </web-ui-dropdown-item>
          </web-ui-dropdown>
          <web-ui-button v-else full variant="primary" :disabled="busy || choosingDir" @click="handlePickExclusionsAny">
            <web-ui-icon slot="prefix" :icon="lucidePlus" />添加排除项
          </web-ui-button>
        </div>
        <div v-else-if="renderedExclusionsFolder" slot="footer" class="flex w-full">
          <web-ui-button
            full
            variant="secondary"
            :disabled="busy || deletedFileExclusions.length === 0"
            @click="handleClearDeletedFiles"
          >
            全部恢复
          </web-ui-button>
        </div>
      </web-ui-dialog>

      <!-- 移除同步文件夹确认弹窗 -->
      <web-ui-dialog
        :open="Boolean(removingFolder)"
        controlled
        aria-dialog-label="移除同步文件夹"
        class="[--wui-dialog-desc-focus-padding:6px] [--wui-dialog-max-height:min(90vh,90dvh)] [--wui-dialog-width:min(90vw,420px)]"
        @open-change="handleRemoveOpenChange"
      >
        <span slot="header">移除同步文件夹</span>

        <div v-if="renderedRemovingFolder" class="flex flex-col gap-3.5">
          <p class="m-0 text-sm text-(--wui-color-text-secondary)">
            移除后将停止监听「{{
              folderDisplayName(renderedRemovingFolder.root_path)
            }}」。默认保留已同步的资源，且不会删除本地文件。
          </p>
          <web-ui-checkbox :checked="removeUneditedChecked" @change="handleRemoveUneditedChange">
            同时移除此目录自动导入且未编辑的资源
          </web-ui-checkbox>
        </div>

        <div slot="footer" class="flex gap-3">
          <web-ui-button full variant="secondary" @click="closeRemoveDialog">取消</web-ui-button>
          <web-ui-button full variant="danger" :disabled="busy" @click="confirmRemoveFolder">移除</web-ui-button>
        </div>
      </web-ui-dialog>

      <!-- 移除单条手动排除项确认弹窗 -->
      <web-ui-dialog
        :open="Boolean(removingExclusion)"
        controlled
        aria-dialog-label="确认移除排除项"
        class="[--wui-dialog-desc-focus-padding:6px] [--wui-dialog-max-height:min(90vh,90dvh)] [--wui-dialog-width:min(90vw,420px)]"
        @open-change="handleRemoveExclusionOpenChange"
      >
        <span slot="header">移除排除项</span>

        <p v-if="renderedRemovingExclusion" class="m-0 text-sm text-(--wui-color-text-secondary)">
          移除后，「{{
            renderedRemovingExclusion.kind === 'glob'
              ? `规则：${renderedRemovingExclusion.pattern}`
              : renderedRemovingExclusion.pattern
          }}」将重新参与自动同步。
        </p>

        <div slot="footer" class="flex gap-3">
          <web-ui-button full variant="secondary" @click="closeRemoveExclusionDialog">取消</web-ui-button>
          <web-ui-button full variant="danger" :disabled="busy" @click="confirmRemoveExclusion">移除</web-ui-button>
        </div>
      </web-ui-dialog>
    </Teleport>
  </div>
</template>

<style scoped>
.exclusion-card-row + .exclusion-card-row::before {
  content: '';

  position: absolute;
  top: 0;
  right: 15px;
  left: 15px;

  height: 1px;

  background: var(--interweave-divider);
}
</style>
