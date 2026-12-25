<script setup lang="ts">
import appScrollbarsOptions from '@greypan/app-scrollbars'
import { lucideFile, lucideFolder, lucideListFilter, lucidePlus, octiconTrash16 } from '@greypan/icons'
import type { WebUiDialog, WebUiDropdown, WebUiEvent, WebUiSegmented } from '@greypan/web-ui'
import { toast } from '@greypan/web-ui/components/toast'
import { OverlayScrollbarsComponent } from 'overlayscrollbars-vue'
import { computed, onScopeDispose, ref, toRef, watch } from 'vue'

import {
  folderDisplayName,
  joinSyncPath,
  notifySyncError
} from '@/app/components/app-layout/components/settings-dialog/components/sync-folders-settings/utils'
import FolderTileIcon from '@/components/folder-tile-icon/index.vue'
import HelpTooltip from '@/components/help-tooltip/index.vue'
import ResourceThumbnail from '@/components/resource-thumbnail/index.vue'
import { useLingering } from '@/composables/use-lingering'
import { webUiCloseLabel } from '@/i18n'
import type { LibraryRuntime, SyncExclusionDTO, SyncFolderDTO } from '@/services/library'
import { supportsMixedFileDirectoryPicker } from '@/services/runtime'
import { inferResourceKindFromPath } from '@/utils/library/presentation'
import { createPreviewLease } from '@/utils/library/preview-lease'

type ExclusionsTab = 'manual' | 'deleted'

const props = defineProps<{
  folder: SyncFolderDTO | null
  runtime: LibraryRuntime
  busy: boolean
}>()

const emit = defineEmits<{
  close: []
  'folder-updated': [folder: SyncFolderDTO]
  'update:busy': [busy: boolean]
}>()

const previewLease = createPreviewLease(props.runtime)
const exclusionsTab = ref<ExclusionsTab>('manual')
const choosingDir = ref(false)
const exclusionPickerDropdownRef = ref<WebUiDropdown | null>(null)
const usesSeparatedPicker = computed(() => !supportsMixedFileDirectoryPicker())

const renderedExclusionsFolder = useLingering(toRef(props, 'folder'))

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

watch(
  () => props.folder?.id,
  (nextId, prevId) => {
    if (nextId && nextId !== prevId) {
      exclusionsTab.value = 'manual'
    }
    if (!nextId) {
      removingExclusionId.value = null
    }
  }
)

watch(
  [() => props.folder, exclusionsTab, manualExclusions, deletedFileExclusions],
  ([folder, tab, manualList, deletedList]) => {
    void previewLease.clear()
    if (!folder || !props.runtime.isAvailable || typeof props.runtime.resources?.prepareFilePreview !== 'function') {
      return
    }
    const targetFolderId = folder.id
    const items = tab === 'manual' ? manualList.filter(item => item.kind === 'file') : deletedList
    for (const item of items) {
      const absPath = joinSyncPath(folder.root_path, item.pattern)
      void previewLease.prepare(
        item.id,
        absPath,
        () => props.folder?.id === targetFolderId && exclusionsTab.value === tab
      )
    }
  },
  { immediate: true }
)

onScopeDispose(() => {
  previewLease.dispose()
  void previewLease.clear()
})

function handleExclusionsOpenChange(event: WebUiEvent<WebUiDialog, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  if (!event.detail.open) {
    emit('close')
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
  emit('update:busy', true)
  try {
    const res = await props.runtime.sync.addExclusionPaths(folder.id, paths)
    emit('folder-updated', res.folder)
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
    notifySyncError(err)
  } finally {
    emit('update:busy', false)
  }
}

async function pickExclusionsWith(picker: () => Promise<string[]>) {
  const folder = props.folder
  if (!folder || props.busy || choosingDir.value) return
  choosingDir.value = true
  let chosen: string[] = []
  try {
    chosen = await picker()
  } finally {
    choosingDir.value = false
  }
  await addExclusionPaths(folder, chosen)
}

type ExclusionPickMode = 'any' | 'dir' | 'file'

function pickExclusions(mode: ExclusionPickMode, closeDropdown = false) {
  if (closeDropdown) closeExclusionPickerDropdown()
  const folder = props.folder
  if (!folder) return
  void pickExclusionsWith(() => {
    if (props.runtime.sync.chooseExclusionPaths) {
      return props.runtime.sync.chooseExclusionPaths(folder.id, mode)
    }
    const defaultDirectory = folder.root_path
    if (mode === 'any') {
      return props.runtime.system.chooseFilePaths({
        title: '选择要排除的文件或文件夹',
        defaultDirectory
      })
    }
    if (mode === 'dir') {
      return props.runtime.system.chooseDirectories({
        title: '选择要排除的文件夹',
        defaultDirectory
      })
    }
    return props.runtime.system.chooseFilesOnly({
      title: '选择要排除的文件',
      defaultDirectory
    })
  })
}

function handlePickExclusionsAny() {
  pickExclusions('any')
}

function handlePickExclusionDirectories() {
  pickExclusions('dir', true)
}

function handlePickExclusionFiles() {
  pickExclusions('file', true)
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
  if (!target || props.busy) return
  const ok = await handleRemoveExclusion(target.id)
  if (ok) closeRemoveExclusionDialog()
}

async function handleRemoveExclusion(exclusionId: string): Promise<boolean> {
  if (props.busy) return false
  emit('update:busy', true)
  try {
    const updated = await props.runtime.sync.removeExclusion(exclusionId)
    emit('folder-updated', updated)
    return true
  } catch (err) {
    notifySyncError(err)
    return false
  } finally {
    emit('update:busy', false)
  }
}

async function handleClearDeletedFiles() {
  const folder = props.folder
  if (!folder || props.busy) return
  emit('update:busy', true)
  try {
    const updated = await props.runtime.sync.clearDeletedFileExclusions(folder.id)
    emit('folder-updated', updated)
  } catch (err) {
    notifySyncError(err)
  } finally {
    emit('update:busy', false)
  }
}
</script>

<template>
  <!-- 过滤规则管理弹窗 -->
  <web-ui-dialog
    :open="Boolean(folder)"
    controlled
    closable
    .ariaDialogLabel="'过滤规则'"
    .ariaCloseLabel="webUiCloseLabel()"
    class="[--wui-dialog-width:min(90vw,480px)] [--wui-dialog-padding-top:20px] [--wui-dialog-padding-bottom:20px] [--wui-dialog-desc-focus-padding:6px] [--wui-dialog-desc-gap:16px] [--wui-dialog-title-gap:8px] [--wui-dialog-max-height:max(0px,calc(min(90vh,520px)_-_116px_-_var(--wui-control-size,36px)))]"
    @open-change="handleExclusionsOpenChange"
  >
    <div slot="header" class="flex min-w-0 items-baseline gap-2 font-normal">
      <h2 class="m-0 shrink-0 font-semibold text-(--wui-color-text)">过滤规则</h2>
      <web-ui-middle-ellipsis
        v-if="renderedExclusionsFolder"
        class="min-w-0 flex-1 text-xs font-normal text-(--wui-color-text-secondary)"
        :text="folderDisplayName(renderedExclusionsFolder.root_path)"
        :aria-label="folderDisplayName(renderedExclusionsFolder.root_path)"
        role="text"
      />
    </div>

    <div v-if="renderedExclusionsFolder" class="flex h-(--wui-dialog-max-height) min-h-0 flex-col gap-3">
      <web-ui-segmented
        class="shrink-0"
        :value="exclusionsTab"
        aria-label="过滤规则分区"
        @change="handleExclusionsTabChange"
      >
        <web-ui-segmented-trigger value="manual">
          <span class="inline-block w-[calc((min(90vw,480px)_-_96px)/2)] text-center">排除列表</span>
        </web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="deleted">
          <span class="inline-block w-[calc((min(90vw,480px)_-_96px)/2)] text-center">{{
            deletedFileExclusions.length > 0 ? `已移除（${deletedFileExclusions.length}）` : '已移除'
          }}</span>
        </web-ui-segmented-trigger>
      </web-ui-segmented>
      <div v-if="exclusionsTab === 'manual'" class="flex min-h-0 flex-1 flex-col">
        <div class="mx-3.5 mb-1.5 flex shrink-0 items-center">
          <HelpTooltip
            content="选中的文件或文件夹将跳过自动同步，不会删除本地文件；未编辑的自动同步资源会从资源库中移除，已手动编辑的资源将保留。隐藏文件与临时文件默认自动忽略。"
            label="排除列表说明"
          >
            <span class="text-xs text-(--wui-color-text-secondary)">已排除的文件和文件夹</span>
          </HelpTooltip>
        </div>

        <div
          v-if="manualExclusions.length === 0"
          class="flex min-h-0 flex-1 items-center justify-center rounded-[18px] bg-(--wui-color-surface) px-4 py-6"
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
          class="min-h-0 flex-1 overflow-y-auto rounded-[18px] bg-(--wui-color-surface) [--app-scrollbar-padding-axis:12px]"
        >
          <div
            v-for="item in manualExclusions"
            :key="item.id"
            class="relative box-border flex min-h-11 items-center justify-between gap-2.5 px-4 py-1.5 not-first:before:content-[''] not-first:before:absolute not-first:before:top-0 not-first:before:inset-x-4 not-first:before:h-px not-first:before:bg-(--interweave-divider)"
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
                class="grid size-8 shrink-0 place-items-center rounded-[8px] bg-[#1b1b20]/[0.05] text-(--wui-color-text-secondary) dark:bg-white/8"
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
        <div class="mx-3.5 mb-1.5 flex shrink-0 items-center">
          <HelpTooltip
            content="在资源库中移除自动同步导入的文件后，系统会记录在此，避免下次再次自动导回；点击「恢复同步」可重新纳入。"
            label="已移除文件说明"
          >
            <span class="text-xs text-(--wui-color-text-secondary)">在资源库中移除的同步文件</span>
          </HelpTooltip>
        </div>

        <div
          v-if="deletedFileExclusions.length === 0"
          class="flex min-h-0 flex-1 items-center justify-center rounded-[18px] bg-(--wui-color-surface) px-4 py-6"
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
          class="min-h-0 flex-1 overflow-y-auto rounded-[18px] bg-(--wui-color-surface) [--app-scrollbar-padding-axis:12px]"
        >
          <div
            v-for="item in deletedFileExclusions"
            :key="item.id"
            class="relative box-border flex min-h-11 items-center justify-between gap-2.5 px-4 py-1.5 not-first:before:content-[''] not-first:before:absolute not-first:before:top-0 not-first:before:inset-x-4 not-first:before:h-px not-first:before:bg-(--interweave-divider)"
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

  <slot name="before-confirm" />

  <!-- 移除单条手动排除项确认弹窗 -->
  <web-ui-dialog
    :open="Boolean(removingExclusion)"
    controlled
    .ariaDialogLabel="'确认移除排除项'"
    class="[--wui-dialog-desc-focus-padding:6px] [--wui-dialog-max-height:min(90vh,90dvh)] [--wui-dialog-width:min(90vw,420px)]"
    @open-change="handleRemoveExclusionOpenChange"
  >
    <span slot="header">移除排除项</span>

    <p v-if="renderedRemovingExclusion" class="m-0 min-w-0 wrap-anywhere text-sm text-(--wui-color-text-secondary)">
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
</template>
