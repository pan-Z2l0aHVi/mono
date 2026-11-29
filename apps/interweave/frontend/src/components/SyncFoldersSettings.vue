<script setup lang="ts">
import {
  toast,
  type WebUiCheckbox,
  type WebUiDialog,
  type WebUiEvent,
  type WebUiInput,
  type WebUiSwitch
} from '@greypan/web-ui'
import { lucideFolder, lucideListFilter, lucideMinus, lucidePlus, lucideX } from '@greypan/web-ui/icons'
import { computed, onMounted, onScopeDispose, ref, watch } from 'vue'

import HelpTooltip from '@/components/HelpTooltip.vue'
import { metadataLabelClass } from '@/components/library/presentation'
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

// Pre-add confirmation state (when prescan total_files > 20)
const pendingPrescan = ref<SyncPrescanResultDTO | null>(null)
const excludedSubdirPaths = ref<Set<string>>(new Set())
const preAddGlobText = ref('')

// Exclusions dialog state
const exclusionsFolderId = ref<string | null>(null)
const newGlobPattern = ref('')

// Remove folder dialog state
const removingFolderId = ref<string | null>(null)
const removeUneditedChecked = ref(false)

const selectedFolder = computed(() => folders.value.find(folder => folder.id === selectedFolderId.value) ?? null)
const exclusionsFolder = computed(() => folders.value.find(folder => folder.id === exclusionsFolderId.value) ?? null)
const removingFolder = computed(() => folders.value.find(folder => folder.id === removingFolderId.value) ?? null)

// 弹层退场期间保留上一份数据，避免关闭动画进行时内容瞬间卸空导致弹窗高度跳变。
const renderedPendingPrescan = useLingering(pendingPrescan)
const renderedExclusionsFolder = useLingering(exclusionsFolder)
const renderedRemovingFolder = useLingering(removingFolder)

watch(folders, list => {
  if (selectedFolderId.value && !list.some(folder => folder.id === selectedFolderId.value)) {
    selectedFolderId.value = null
  }
})

const manualExclusions = computed((): SyncExclusionDTO[] =>
  (renderedExclusionsFolder.value?.exclusions ?? []).filter(item => item.kind !== 'deleted_file')
)
const deletedFileExclusions = computed((): SyncExclusionDTO[] =>
  (renderedExclusionsFolder.value?.exclusions ?? []).filter(item => item.kind === 'deleted_file')
)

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
})

function selectFolder(folderId: string) {
  selectedFolderId.value = folderId
}

function handleFolderRowKeydown(index: number, event: KeyboardEvent) {
  if (event.target !== event.currentTarget) return
  const list = folders.value
  if (!list.length) return

  let nextIndex = -1
  if (event.key === 'ArrowDown') nextIndex = Math.min(index + 1, list.length - 1)
  else if (event.key === 'ArrowUp') nextIndex = Math.max(index - 1, 0)
  else if (event.key === 'Home') nextIndex = 0
  else if (event.key === 'End') nextIndex = list.length - 1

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
      excludedSubdirPaths.value = new Set()
      preAddGlobText.value = ''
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
  excludedSubdirPaths.value = next
}

function handlePreAddGlobInput(event: Event) {
  preAddGlobText.value = (event.currentTarget as WebUiInput).value ?? ''
}

function closePreAddDialog() {
  pendingPrescan.value = null
  excludedSubdirPaths.value = new Set()
  preAddGlobText.value = ''
}

function handlePreAddOpenChange(event: WebUiEvent<WebUiDialog, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  if (!event.detail.open) closePreAddDialog()
}

async function confirmAddFolder() {
  if (!pendingPrescan.value || busy.value) return
  busy.value = true
  try {
    const exclusions: SyncExclusionInputDTO[] = []
    for (const relPath of excludedSubdirPaths.value) {
      exclusions.push({ kind: SyncExclusionKind.SyncExclusionKindDir, pattern: relPath })
    }
    const globs = preAddGlobText.value
      .split(/[,，\n]/)
      .map(item => item.trim())
      .filter(Boolean)
    for (const pattern of globs) {
      exclusions.push({ kind: SyncExclusionKind.SyncExclusionKindGlob, pattern })
    }
    const created = await rt.sync.addFolder({
      root_path: pendingPrescan.value.root_path,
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

async function handleRetryFolder(folder: SyncFolderDTO) {
  if (busy.value) return
  busy.value = true
  try {
    await rt.sync.retryFolder(folder.id)
    await loadFolders()
  } catch (err) {
    notifyError(err)
  } finally {
    busy.value = false
  }
}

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
  newGlobPattern.value = ''
}

function handleExclusionsOpenChange(event: WebUiEvent<WebUiDialog, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  if (!event.detail.open) {
    exclusionsFolderId.value = null
    newGlobPattern.value = ''
  }
}

async function handleAddExcludedSubdir() {
  const folder = exclusionsFolder.value
  if (!folder || busy.value || choosingDir.value) return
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
    // 路径归属与跨平台规范化统一交由后端校验（支持 macOS symlink / NFD 与 Windows 盘符大小写）。
    const updated = await rt.sync.addExclusion(folder.id, SyncExclusionKind.SyncExclusionKindDir, chosen)
    upsertFolder(updated)
  } catch (err) {
    notifyError(err)
  } finally {
    busy.value = false
  }
}

function handleNewGlobInput(event: Event) {
  newGlobPattern.value = (event.currentTarget as WebUiInput).value ?? ''
}

async function handleAddGlobExclusion() {
  const folder = exclusionsFolder.value
  const pattern = newGlobPattern.value.trim()
  if (!folder || !pattern || busy.value) return
  busy.value = true
  try {
    const updated = await rt.sync.addExclusion(folder.id, SyncExclusionKind.SyncExclusionKindGlob, pattern)
    upsertFolder(updated)
    newGlobPattern.value = ''
  } catch (err) {
    notifyError(err)
  } finally {
    busy.value = false
  }
}

async function handleRemoveExclusion(exclusionId: string) {
  if (busy.value) return
  busy.value = true
  try {
    const updated = await rt.sync.removeExclusion(exclusionId)
    upsertFolder(updated)
  } catch (err) {
    notifyError(err)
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
  removeUneditedChecked.value = false
}

function closeRemoveDialog() {
  removingFolderId.value = null
  removeUneditedChecked.value = false
}

function handleRemoveOpenChange(event: WebUiEvent<WebUiDialog, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  if (!event.detail.open) closeRemoveDialog()
}

function handleRemoveUneditedChange(event: Event) {
  removeUneditedChecked.value = (event.currentTarget as WebUiCheckbox).checked
}

async function confirmRemoveFolder() {
  const folder = removingFolder.value
  if (!folder || busy.value) return
  busy.value = true
  try {
    await rt.sync.removeFolder(folder.id, removeUneditedChecked.value)
    folders.value = folders.value.filter(item => item.id !== folder.id)
    if (selectedFolderId.value === folder.id) selectedFolderId.value = null
    closeRemoveDialog()
  } catch (err) {
    notifyError(err)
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
  if (!folder.enabled) return '已暂停同步'
  if (folder.status === 'paused_root_missing') return '目录暂不可用'
  if (folder.status === 'paused_mass_delete') {
    return `检测到大量文件缺失（${folder.breaker_missing_count} 项）`
  }
  if (folder.status === 'degraded') return '已降级为定期同步'
  return `已同步 ${folder.synced_count} 项`
}

function statusDotClass(folder: SyncFolderDTO): string {
  const progress = progressByFolderId.value[folder.id]
  if (progress?.syncing) return 'bg-(--wui-color-accent,#0071e3)'
  if (!folder.enabled) return 'bg-(--wui-color-text-tertiary,#9c9ca6)'
  if (folder.status === 'paused_root_missing' || folder.status === 'paused_mass_delete') {
    return 'bg-(--wui-color-danger,#e43535)'
  }
  if (folder.status === 'degraded') return 'bg-(--wui-color-warning,#e69500)'
  return 'bg-(--wui-color-success,#18895e)'
}

function hasRecoverySection(folder: SyncFolderDTO): boolean {
  return (
    folder.status === 'paused_root_missing' ||
    folder.status === 'paused_mass_delete' ||
    Boolean(folder.last_error && folder.status !== 'active')
  )
}
</script>

<template>
  <div class="flex flex-1 flex-col">
    <div class="mx-3.5 mt-1 mb-1.5 flex items-center gap-1">
      <span class="text-xs text-(--wui-color-text-secondary)">自动同步文件夹</span>
      <HelpTooltip content="单向监听本地目录变化，不会修改本地文件" label="自动同步文件夹说明" />
    </div>

    <div class="rounded-[18px] bg-(--wui-color-surface,#fff)">
      <div v-if="!loading && folders.length === 0" class="px-[15px] py-6">
        <web-ui-empty
          title="尚未添加同步文件夹"
          description="点击左下角「+」选择本地目录，目录内的新增、重命名或移除将自动同步到资源库。"
          class="my-auto [--wui-empty-min-height:0] [--wui-empty-padding:0]"
        />
      </div>

      <div v-else role="listbox" aria-label="自动同步文件夹列表" class="flex flex-col">
        <div
          v-for="(folder, index) in folders"
          :key="folder.id"
          role="option"
          tabindex="0"
          data-sync-folder-row
          :data-active="selectedFolderId === folder.id ? '' : undefined"
          :aria-selected="selectedFolderId === folder.id"
          class="sync-folder-row relative box-border flex cursor-default flex-col gap-2 px-[15px] py-2.5 transition-[background-color] duration-(--wui-duration-press) first:rounded-t-[18px] last:rounded-b-[18px]"
          :class="
            selectedFolderId === folder.id
              ? 'bg-[#1b1b20]/8 dark:bg-white/12'
              : 'hover:bg-[#1b1b20]/[3.5%] dark:hover:bg-white/5'
          "
          @click="selectFolder(folder.id)"
          @focus="selectFolder(folder.id)"
          @keydown="handleFolderRowKeydown(index, $event)"
        >
          <div class="flex min-w-0 items-center justify-between gap-3">
            <div class="flex min-w-0 items-center gap-2.5">
              <web-ui-icon :icon="lucideFolder" class="shrink-0 text-(--wui-color-text-secondary)" />
              <div class="flex min-w-0 flex-col gap-0.5">
                <span class="truncate text-sm text-(--wui-color-text)">
                  {{ folderDisplayName(folder.root_path) }}
                </span>
                <div class="flex min-w-0 items-center gap-1.5 text-xs text-(--wui-color-text-secondary)">
                  <span
                    class="inline-flex shrink-0 items-center gap-1.5 tabular-nums"
                    :class="
                      folder.status === 'paused_root_missing' || folder.status === 'paused_mass_delete'
                        ? 'text-(--wui-color-danger)'
                        : ''
                    "
                  >
                    <span
                      class="inline-block size-1.5 shrink-0 rounded-full"
                      :class="statusDotClass(folder)"
                      aria-hidden="true"
                    />
                    <span>{{ statusSummary(folder) }}</span>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span :title="folder.root_path" class="min-w-0 truncate">{{ folder.root_path }}</span>
                </div>
              </div>
            </div>

            <div class="flex shrink-0 items-center gap-1.5">
              <web-ui-tooltip portal content="过滤规则">
                <web-ui-button
                  icon
                  variant="ghost"
                  :aria-label="`管理 ${folderDisplayName(folder.root_path)} 过滤规则`"
                  @click.stop="openExclusionsDialog(folder)"
                >
                  <web-ui-icon :icon="lucideListFilter" />
                </web-ui-button>
              </web-ui-tooltip>
              <web-ui-switch
                class="shrink-0"
                :checked="folder.enabled"
                :aria-label="`启用同步 ${folderDisplayName(folder.root_path)}`"
                @click.stop
                @change="handleToggleEnabled(folder, $event)"
              />
            </div>
          </div>

          <div
            v-if="hasRecoverySection(folder)"
            class="flex flex-wrap items-center justify-between gap-2 pl-[26px]"
            @click.stop
          >
            <p
              v-if="folder.last_error && folder.status !== 'active'"
              class="m-0 min-w-0 flex-1 text-xs text-(--wui-color-danger)"
            >
              {{ folder.last_error }}
            </p>
            <web-ui-button
              v-if="folder.status === 'paused_root_missing'"
              variant="secondary"
              :disabled="busy"
              @click="handleRetryFolder(folder)"
            >
              重新检测目录
            </web-ui-button>
            <web-ui-button
              v-else-if="folder.status === 'paused_mass_delete'"
              variant="danger"
              :disabled="busy"
              @click="handleConfirmMassDelete(folder)"
            >
              确认变更并继续
            </web-ui-button>
          </div>
        </div>
      </div>
    </div>

    <div class="mt-2.5 flex items-center">
      <web-ui-button-group aria-label="同步文件夹操作">
        <web-ui-tooltip portal content="移除同步文件夹">
          <web-ui-button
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

    <!-- 首次添加大目录确认弹窗（>20 个文件） -->
    <web-ui-dialog
      :open="Boolean(pendingPrescan)"
      controlled
      aria-dialog-label="确认添加同步文件夹"
      class="[--wui-dialog-desc-focus-padding:6px] [--wui-dialog-inline-padding:24px] [--wui-dialog-max-height:min(90vh,90dvh)] [--wui-dialog-width:min(90vw,440px)]"
      @open-change="handlePreAddOpenChange"
    >
      <span slot="header">确认添加同步文件夹</span>

      <div v-if="renderedPendingPrescan" class="flex flex-col gap-3.5">
        <p class="m-0 text-sm text-(--wui-color-text-secondary)">
          该目录包含较多文件，预计将同步
          <strong class="font-semibold text-(--wui-color-text) tabular-nums">{{ estimatedImportCount }}</strong>
          个文件。你可以在开始前先排除不需要的子目录或文件规则。
        </p>

        <div v-if="renderedPendingPrescan.subdirs.length > 0" class="flex flex-col gap-2">
          <span class="text-xs font-medium text-(--wui-color-text)">勾选需要同步的子目录</span>
          <div
            class="flex max-h-40 flex-col gap-1.5 overflow-y-auto rounded-(--wui-radius-menu,18px) bg-[#1b1b20]/[0.03] px-3.5 py-2.5 dark:bg-white/[0.04]"
          >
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
        </div>

        <div class="flex flex-col gap-1.5">
          <span class="text-xs font-medium text-(--wui-color-text)">排除规则（可选，逗号分隔）</span>
          <web-ui-input
            class="[--wui-input-width:100%]"
            :value="preAddGlobText"
            placeholder="例如：*.tmp, build/**"
            aria-label="添加前排除规则"
            @input="handlePreAddGlobInput"
          />
        </div>
      </div>

      <div slot="footer" class="flex gap-3">
        <web-ui-button full variant="secondary" @click="closePreAddDialog">取消</web-ui-button>
        <web-ui-button full variant="primary" :disabled="busy" @click="confirmAddFolder">开始同步</web-ui-button>
      </div>
    </web-ui-dialog>

    <!-- 过滤规则与已排除文件管理弹窗 -->
    <web-ui-dialog
      :open="Boolean(exclusionsFolder)"
      controlled
      closable
      aria-dialog-label="过滤规则"
      :aria-close-label="webUiCloseLabel()"
      class="[--wui-dialog-desc-focus-padding:6px] [--wui-dialog-inline-padding:24px] [--wui-dialog-max-height:min(90vh,90dvh)] [--wui-dialog-width:min(90vw,460px)]"
      @open-change="handleExclusionsOpenChange"
    >
      <span slot="header">过滤规则</span>

      <div v-if="renderedExclusionsFolder" class="flex flex-col gap-4 text-[12px]">
        <div class="flex flex-col gap-2.5">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[12px] font-medium text-(--wui-color-text)">排除的子目录与规则</span>
            <web-ui-button
              variant="secondary"
              class="[--wui-font-size:12px]"
              :disabled="busy"
              @click="handleAddExcludedSubdir"
            >
              添加排除子目录
            </web-ui-button>
          </div>

          <web-ui-input
            class="w-full min-w-0 [--wui-input-width:100%]"
            :value="newGlobPattern"
            placeholder="输入通配规则，如 *.tmp 或 dist/**"
            aria-label="新增通配排除规则"
            @input="handleNewGlobInput"
            @keydown.enter="handleAddGlobExclusion"
          >
            <web-ui-button
              slot="suffix"
              class="-mr-2 shrink-0 [--wui-font-size:12px]"
              variant="secondary"
              size="28"
              :disabled="busy || !newGlobPattern.trim()"
              @click="handleAddGlobExclusion"
            >
              添加规则
            </web-ui-button>
          </web-ui-input>

          <div v-if="manualExclusions.length === 0" class="text-[12px] text-(--wui-color-text-secondary)">
            暂无自定义排除规则
          </div>
          <div
            v-else
            class="flex max-h-36 flex-col divide-y divide-[#1b1b20]/6 overflow-y-auto rounded-(--wui-radius-menu,18px) bg-[#1b1b20]/[0.03] px-3.5 py-1 dark:divide-white/8 dark:bg-white/[0.04]"
          >
            <div
              v-for="item in manualExclusions"
              :key="item.id"
              class="flex items-center justify-between gap-2 py-1.5 text-[12px]"
            >
              <span class="min-w-0 truncate text-[12px] text-(--wui-color-text)">
                {{ item.kind === 'dir' ? `目录：${item.pattern}` : `规则：${item.pattern}` }}
              </span>
              <web-ui-button
                icon
                variant="ghost"
                :aria-label="`删除排除规则 ${item.pattern}`"
                :disabled="busy"
                @click="handleRemoveExclusion(item.id)"
              >
                <web-ui-icon :icon="lucideX" />
              </web-ui-button>
            </div>
          </div>
        </div>

        <div class="flex flex-col gap-2.5">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[12px] font-medium text-(--wui-color-text)">
              已在资源库中移除的文件（{{ deletedFileExclusions.length }}）
            </span>
            <web-ui-button
              v-if="deletedFileExclusions.length > 0"
              variant="ghost"
              class="[--wui-button-color:var(--wui-color-accent)] [--wui-font-size:12px]"
              :disabled="busy"
              @click="handleClearDeletedFiles"
            >
              全部恢复
            </web-ui-button>
          </div>

          <div v-if="deletedFileExclusions.length === 0" class="text-[12px] text-(--wui-color-text-secondary)">
            暂无已排除的移除文件
          </div>
          <div
            v-else
            class="flex max-h-36 flex-col divide-y divide-[#1b1b20]/6 overflow-y-auto rounded-(--wui-radius-menu,18px) bg-[#1b1b20]/[0.03] px-3.5 py-1 dark:divide-white/8 dark:bg-white/[0.04]"
          >
            <div
              v-for="item in deletedFileExclusions"
              :key="item.id"
              class="flex items-center justify-between gap-2 py-1.5 text-[12px]"
            >
              <span class="min-w-0 truncate text-[12px] text-(--wui-color-text)" :title="item.pattern">{{
                item.pattern
              }}</span>
              <web-ui-button
                variant="ghost"
                class="[--wui-button-color:var(--wui-color-accent)] [--wui-font-size:12px]"
                :disabled="busy"
                @click="handleRemoveExclusion(item.id)"
              >
                恢复同步
              </web-ui-button>
            </div>
          </div>
        </div>
      </div>
    </web-ui-dialog>

    <!-- 移除同步文件夹确认弹窗 -->
    <web-ui-dialog
      :open="Boolean(removingFolder)"
      controlled
      aria-dialog-label="移除同步文件夹"
      class="[--wui-dialog-desc-focus-padding:6px] [--wui-dialog-inline-padding:24px] [--wui-dialog-max-height:min(90vh,90dvh)] [--wui-dialog-width:min(90vw,420px)]"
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
  </div>
</template>

<style scoped>
.sync-folder-row + .sync-folder-row::before {
  content: '';

  position: absolute;
  top: 0;
  right: 15px;
  left: 15px;

  height: 1px;

  background: var(--wui-color-border, rgb(0 0 0 / 0.08));
}
</style>
