<script setup lang="ts">
import appScrollbarsOptions from '@greypan/app-scrollbars'
import type { WebUiCheckbox, WebUiDialog, WebUiEvent } from '@greypan/web-ui'
import { useForm } from '@tanstack/vue-form'
import { OverlayScrollbarsComponent } from 'overlayscrollbars-vue'
import { computed, toRef, watch } from 'vue'
import { z } from 'zod'

import { MonoDigits } from '@/components/mono-digits'
import { useLingering } from '@/composables/use-lingering'
import type { SyncPrescanResultDTO } from '@/services/library'
import { metadataLabelClass } from '@/utils/library/presentation'

const props = defineProps<{
  prescan: SyncPrescanResultDTO | null
  busy: boolean
}>()

const emit = defineEmits<{
  close: []
  confirm: [payload: { rootPath: string; excludedSubdirs: string[] }]
}>()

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
  onSubmit: ({ value }) => {
    if (props.busy) return
    emit('confirm', { rootPath: value.rootPath, excludedSubdirs: value.excludedSubdirs })
  }
})

const preAddExcludedList = preAddForm.useSelector(state => state.values.excludedSubdirs)
const excludedSubdirPaths = computed(() => new Set(preAddExcludedList.value))
const renderedPendingPrescan = useLingering(toRef(props, 'prescan'))

watch(
  () => props.prescan,
  next => {
    preAddForm.reset({ rootPath: next?.root_path ?? '', excludedSubdirs: [] })
  },
  { immediate: true, flush: 'sync' }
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

function subdirFileCountLabel(count: number): string {
  return `${count} 个文件`
}

function togglePreAddSubdir(relPath: string, event: Event) {
  const checked = (event.currentTarget as WebUiCheckbox).checked
  const next = new Set(excludedSubdirPaths.value)
  if (checked) next.delete(relPath)
  else next.add(relPath)
  preAddForm.setFieldValue('excludedSubdirs', [...next])
}

function handleOpenChange(event: WebUiEvent<WebUiDialog, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  if (!event.detail.open) emit('close')
}

function confirmAddFolder() {
  if (!props.prescan || props.busy) return
  void preAddForm.handleSubmit()
}
</script>

<template>
  <!-- 首次添加大目录确认弹窗（>20 个文件） -->
  <web-ui-dialog
    :open="Boolean(prescan)"
    controlled
    .ariaDialogLabel="'确认添加同步文件夹'"
    class="[--wui-dialog-desc-focus-padding:6px] [--wui-dialog-max-height:min(90vh,90dvh)] [--wui-dialog-width:min(90vw,440px)]"
    @open-change="handleOpenChange"
  >
    <span slot="header">确认添加同步文件夹</span>

    <div v-if="renderedPendingPrescan" class="flex flex-col gap-3.5">
      <p v-if="renderedPendingPrescan.subdirs.length > 0" class="m-0 text-sm text-(--wui-color-text-secondary)">
        该目录包含较多文件，预计将同步
        <strong class="font-semibold font-mono text-(--wui-color-text) tabular-nums">{{ estimatedImportCount }}</strong>
        个文件。你可以在开始前先排除不需要的子目录。
      </p>
      <p v-else class="m-0 text-sm text-(--wui-color-text-secondary)">
        该目录包含较多文件，预计将同步
        <strong class="font-semibold font-mono text-(--wui-color-text) tabular-nums">{{ estimatedImportCount }}</strong>
        个文件，确认后将开始同步。
      </p>

      <div v-if="renderedPendingPrescan.subdirs.length > 0" class="flex flex-col gap-2">
        <span class="text-xs font-medium text-(--wui-color-text)">勾选需要同步的子目录</span>
        <OverlayScrollbarsComponent
          :options="appScrollbarsOptions"
          class="max-h-40 overflow-y-auto rounded-(--wui-radius-menu,22px) bg-[#1b1b20]/[0.03] px-3.5 py-2.5 [--app-scrollbar-padding-axis:12px] dark:bg-white/[0.04]"
        >
          <div class="flex flex-col gap-1.5">
            <label
              v-for="sub in renderedPendingPrescan.subdirs"
              :key="sub.rel_path"
              class="flex min-w-0 items-center justify-between gap-2 py-0.5 text-sm"
            >
              <web-ui-checkbox
                class="min-w-0 flex-1"
                :checked="!excludedSubdirPaths.has(sub.rel_path)"
                @change="togglePreAddSubdir(sub.rel_path, $event)"
              >
                <span class="block min-w-0 truncate" :title="sub.name">{{ sub.name }}</span>
              </web-ui-checkbox>
              <span :class="metadataLabelClass"><MonoDigits :text="subdirFileCountLabel(sub.file_count)" /></span>
            </label>
          </div>
        </OverlayScrollbarsComponent>
      </div>
    </div>

    <div slot="footer" class="flex gap-3">
      <web-ui-button full variant="secondary" @click="emit('close')">取消</web-ui-button>
      <web-ui-button full variant="primary" :disabled="busy" @click="confirmAddFolder">开始同步</web-ui-button>
    </div>
  </web-ui-dialog>
</template>
