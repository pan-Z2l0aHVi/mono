<script setup lang="ts">
import { lucideListFilter, lucideMinus, lucidePlus } from '@greypan/icons/lucide'
import type { WebUiButton, WebUiSwitch } from '@greypan/web-ui'
import { computed, onMounted, onScopeDispose, ref, watch } from 'vue'

import SyncFoldersExclusionsDialog from '@/app/components/app-layout/components/settings-dialog/components/sync-folders-settings/components/sync-folders-exclusions-dialog/index.vue'
import SyncFoldersPreAddDialog from '@/app/components/app-layout/components/settings-dialog/components/sync-folders-settings/components/sync-folders-pre-add-dialog/index.vue'
import SyncFoldersRemoveDialog from '@/app/components/app-layout/components/settings-dialog/components/sync-folders-settings/components/sync-folders-remove-dialog/index.vue'
import {
  folderDisplayName,
  isMissingRoot,
  notifySyncError
} from '@/app/components/app-layout/components/settings-dialog/components/sync-folders-settings/utils'
import FolderTileIcon from '@/components/folder-tile-icon/index.vue'
import HelpTooltip from '@/components/help-tooltip/index.vue'
import {
  createLibraryRuntime,
  SyncExclusionKind,
  type LibraryRuntime,
  type SyncExclusionInputDTO,
  type SyncFolderDTO,
  type SyncPrescanResultDTO
} from '@/services/library'

const SYNC_IMPORT_CONFIRM_THRESHOLD = 20

const props = defineProps<{
  runtime?: LibraryRuntime
}>()

const rt = props.runtime ?? createLibraryRuntime()

const folders = ref<SyncFolderDTO[]>([])
const selectedFolderId = ref<string | null>(null)
const loading = ref(false)
const busy = ref(false)
const choosingDir = ref(false)
const progressByFolderId = ref<Record<string, { syncing: boolean; done: number; total: number }>>({})

const pendingPrescan = ref<SyncPrescanResultDTO | null>(null)
const exclusionsFolderId = ref<string | null>(null)
const removingFolderId = ref<string | null>(null)

const selectedFolder = computed(
  () => folders.value.find(folder => folder.id === selectedFolderId.value && !isMissingRoot(folder)) ?? null
)
const exclusionsFolder = computed(() => folders.value.find(folder => folder.id === exclusionsFolderId.value) ?? null)
const removingFolder = computed(() => folders.value.find(folder => folder.id === removingFolderId.value) ?? null)

watch(folders, list => {
  if (selectedFolderId.value && !list.some(folder => folder.id === selectedFolderId.value && !isMissingRoot(folder))) {
    selectedFolderId.value = null
  }
})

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

function pruneFolderExclusion(folderId: string, exclusionId: string) {
  const idx = folders.value.findIndex(item => item.id === folderId)
  if (idx === -1) return
  const current = folders.value[idx]!
  const nextExclusions = current.exclusions.filter(item => item.id !== exclusionId)
  if (nextExclusions.length === current.exclusions.length) return
  const copy = [...folders.value]
  copy[idx] = { ...current, exclusions: nextExclusions }
  folders.value = copy
}

async function loadFolders() {
  if (!rt.isAvailable) return
  loading.value = true
  try {
    folders.value = await rt.sync.listFolders()
  } catch (err) {
    notifySyncError(err)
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
      return
    }
    const created = await rt.sync.addFolder({ root_path: prescan.root_path })
    upsertFolder(created)
    selectedFolderId.value = created.id
  } catch (err) {
    notifySyncError(err)
  } finally {
    busy.value = false
  }
}

async function handlePreAddConfirm(payload: { rootPath: string; excludedSubdirs: string[] }) {
  if (busy.value) return
  busy.value = true
  try {
    const exclusions: SyncExclusionInputDTO[] = payload.excludedSubdirs.map(relPath => ({
      kind: SyncExclusionKind.SyncExclusionKindDir,
      pattern: relPath
    }))
    const created = await rt.sync.addFolder({
      root_path: payload.rootPath,
      exclusions
    })
    upsertFolder(created)
    selectedFolderId.value = created.id
    pendingPrescan.value = null
  } catch (err) {
    notifySyncError(err)
  } finally {
    busy.value = false
  }
}

async function handleToggleEnabled(folder: SyncFolderDTO, event: Event) {
  const switchEl = event.currentTarget as WebUiSwitch
  const enabled = switchEl.checked
  try {
    const updated = await rt.sync.setFolderEnabled(folder.id, enabled)
    upsertFolder(updated)
  } catch (err) {
    switchEl.checked = folder.enabled
    notifySyncError(err)
  }
}

async function handleConfirmMassDelete(folder: SyncFolderDTO) {
  if (busy.value) return
  busy.value = true
  try {
    await rt.sync.confirmMassDelete(folder.id, folder.breaker_generation)
    await loadFolders()
  } catch (err) {
    notifySyncError(err)
  } finally {
    busy.value = false
  }
}

function openExclusionsDialog(folder: SyncFolderDTO) {
  selectedFolderId.value = folder.id
  exclusionsFolderId.value = folder.id
}

function openRemoveDialog(folder: SyncFolderDTO) {
  removingFolderId.value = folder.id
}

async function handleRemoveConfirm(payload: { folderId: string; removeUnedited: boolean }) {
  if (busy.value) return
  busy.value = true
  try {
    await rt.sync.removeFolder(payload.folderId, payload.removeUnedited)
    folders.value = folders.value.filter(item => item.id !== payload.folderId)
    if (selectedFolderId.value === payload.folderId) selectedFolderId.value = null
    removingFolderId.value = null
  } catch (err) {
    notifySyncError(err)
  } finally {
    busy.value = false
  }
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
  if (progress?.syncing) return 'bg-(--wui-color-accent)'
  if (isMissingRoot(folder) || folder.status === 'paused_mass_delete') {
    return 'bg-(--wui-color-danger)'
  }
  if (!folder.enabled) return 'bg-(--wui-color-text-tertiary)'
  if (folder.status === 'degraded') return 'bg-(--wui-color-warning)'
  return 'bg-(--wui-color-success)'
}

function hasRecoverySection(folder: SyncFolderDTO): boolean {
  return folder.status === 'paused_mass_delete'
}
</script>

<template>
  <div ref="rootRef" class="flex flex-1 flex-col">
    <div class="mx-3.5 mt-1 mb-1.5 flex items-center">
      <HelpTooltip
        content="单向监听本地目录变化，不会修改本地文件；目录不可用时会自动暂停，原路径恢复后自动继续同步。"
        label="自动同步文件夹说明"
      >
        <span class="text-xs text-(--wui-color-text-secondary)">自动同步文件夹</span>
      </HelpTooltip>
    </div>

    <div
      v-if="!loading && folders.length === 0"
      class="flex flex-1 items-center justify-center rounded-[18px] bg-(--wui-color-surface) px-4 py-6"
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
        class="box-border flex cursor-default flex-col gap-1.5 rounded-[18px] bg-(--wui-color-surface) p-3 ring-2 ring-transparent transition-[box-shadow] duration-(--wui-duration-press)"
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
            class="min-w-0 text-left font-mono text-xs leading-4 break-all text-(--wui-color-text-secondary)"
            :class="isMissingRoot(folder) ? 'opacity-50' : ''"
            >{{ folder.root_path }}</span
          >
          <span
            class="inline-flex shrink-0 items-center gap-1.5 text-xs leading-4 tabular-nums"
            :class="
              folder.status === 'paused_mass_delete' ? 'text-(--wui-color-danger)' : 'text-(--wui-color-text-secondary)'
            "
          >
            <span class="inline-block size-1.5 rounded-full" :class="statusDotClass(folder)" aria-hidden="true" />
            {{ statusSummary(folder) }}
          </span>
        </div>

        <div v-if="hasRecoverySection(folder)" class="flex flex-wrap items-center justify-between gap-2" @click.stop>
          <p
            v-if="folder.last_error && folder.status !== 'active'"
            class="m-0 min-w-0 flex-1 wrap-anywhere text-xs text-(--wui-color-danger)"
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
      <SyncFoldersPreAddDialog
        :prescan="pendingPrescan"
        :busy="busy"
        @close="pendingPrescan = null"
        @confirm="handlePreAddConfirm"
      />
      <SyncFoldersExclusionsDialog
        :folder="exclusionsFolder"
        :runtime="rt"
        :busy="busy"
        :on-folder-updated="upsertFolder"
        :on-exclusion-pruned="pruneFolderExclusion"
        @close="exclusionsFolderId = null"
        @folder-updated="upsertFolder"
        @update:busy="busy = $event"
      >
        <template #before-confirm>
          <SyncFoldersRemoveDialog
            :folder="removingFolder"
            :busy="busy"
            @close="removingFolderId = null"
            @confirm="handleRemoveConfirm"
          />
        </template>
      </SyncFoldersExclusionsDialog>
    </Teleport>
  </div>
</template>
