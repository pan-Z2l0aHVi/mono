<script setup lang="ts">
import type { WebUiCheckbox, WebUiDialog, WebUiEvent } from '@greypan/web-ui'
import { useForm } from '@tanstack/vue-form'
import { toRef, watch } from 'vue'
import { z } from 'zod'

import { folderDisplayName } from '@/app/components/app-layout/components/settings-dialog/components/sync-folders-settings/utils'
import { useLingering } from '@/composables/use-lingering'
import type { SyncFolderDTO } from '@/services/library'

const props = defineProps<{
  folder: SyncFolderDTO | null
  busy: boolean
}>()

const emit = defineEmits<{
  close: []
  confirm: [payload: { folderId: string; removeUnedited: boolean }]
}>()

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
  onSubmit: ({ value }) => {
    if (props.busy) return
    emit('confirm', { folderId: value.folderId, removeUnedited: value.removeUnedited })
  }
})

const removeUneditedChecked = removeFolderForm.useSelector(state => state.values.removeUnedited)
const renderedRemovingFolder = useLingering(toRef(props, 'folder'))

watch(
  () => props.folder,
  next => {
    removeFolderForm.reset({ folderId: next?.id ?? '', removeUnedited: false })
  },
  { immediate: true, flush: 'sync' }
)

function handleOpenChange(event: WebUiEvent<WebUiDialog, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  if (!event.detail.open) emit('close')
}

function handleRemoveUneditedChange(event: Event) {
  removeFolderForm.setFieldValue('removeUnedited', (event.currentTarget as WebUiCheckbox).checked)
}

function confirmRemoveFolder() {
  if (!props.folder || props.busy) return
  void removeFolderForm.handleSubmit()
}
</script>

<template>
  <!-- 移除同步文件夹确认弹窗 -->
  <web-ui-dialog
    :open="Boolean(folder)"
    controlled
    .ariaDialogLabel="'移除同步文件夹'"
    class="[--wui-dialog-desc-focus-padding:6px] [--wui-dialog-max-height:min(90vh,90dvh)] [--wui-dialog-width:min(90vw,420px)]"
    @open-change="handleOpenChange"
  >
    <span slot="header">移除同步文件夹</span>

    <div v-if="renderedRemovingFolder" class="flex flex-col gap-3.5">
      <p class="m-0 min-w-0 wrap-anywhere text-sm text-(--wui-color-text-secondary)">
        移除后将停止监听「{{
          folderDisplayName(renderedRemovingFolder.root_path)
        }}」。默认保留已同步的资源，且不会删除本地文件。
      </p>
      <web-ui-checkbox :checked="removeUneditedChecked" @change="handleRemoveUneditedChange">
        同时移除此目录自动导入且未编辑的资源
      </web-ui-checkbox>
    </div>

    <div slot="footer" class="flex gap-3">
      <web-ui-button full variant="secondary" @click="emit('close')">取消</web-ui-button>
      <web-ui-button full variant="danger" :disabled="busy" @click="confirmRemoveFolder">移除</web-ui-button>
    </div>
  </web-ui-dialog>
</template>
