<script setup lang="ts">
import type { WebUiCheckbox, WebUiDialog, WebUiEvent } from '@greypan/web-ui'
import { ref, toRef, watch } from 'vue'

import { useLingering } from '@/composables/use-lingering'
import type { RSSFeedDTO } from '@/services/library'

const props = defineProps<{
  feed: RSSFeedDTO | null
  busy: boolean
}>()

const emit = defineEmits<{
  close: []
  confirm: [payload: { feedId: string; removeUnedited: boolean }]
}>()

const removeUnedited = ref(false)
const renderedFeed = useLingering(toRef(props, 'feed'))

watch(
  () => props.feed,
  () => {
    removeUnedited.value = false
  },
  { immediate: true, flush: 'sync' }
)

function handleOpenChange(event: WebUiEvent<WebUiDialog, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  if (!event.detail.open && !props.busy) emit('close')
}

function handleRemoveUneditedChange(event: Event) {
  removeUnedited.value = (event.currentTarget as WebUiCheckbox).checked
}

function handleConfirm() {
  if (!props.feed || props.busy) return
  emit('confirm', { feedId: props.feed.id, removeUnedited: removeUnedited.value })
}
</script>

<template>
  <web-ui-dialog
    :open="Boolean(feed)"
    controlled
    .noEscapeClose="busy"
    .ariaDialogLabel="'取消 RSS 订阅'"
    data-rss-remove-dialog
    class="[--wui-dialog-desc-focus-padding:6px] [--wui-dialog-max-height:min(90vh,90dvh)] [--wui-dialog-width:min(90vw,420px)]"
    @open-change="handleOpenChange"
  >
    <span slot="header">取消 RSS 订阅</span>

    <div v-if="renderedFeed" class="flex flex-col gap-3.5">
      <p class="m-0 min-w-0 wrap-anywhere text-sm text-(--wui-color-text-secondary)">
        取消订阅「{{ renderedFeed.title || renderedFeed.feed_url }}」后将停止自动拉取，并解除标签「#{{
          renderedFeed.tag_name
        }}」的只读保护。默认保留所有已入库资源。
      </p>
      <web-ui-checkbox :checked="removeUnedited" data-rss-remove-unedited-checkbox @change="handleRemoveUneditedChange">
        同时移除此订阅自动入库且未编辑的独占资源
      </web-ui-checkbox>
    </div>

    <div slot="footer" class="flex gap-3">
      <web-ui-button full variant="secondary" :disabled="busy" @click="emit('close')">取消</web-ui-button>
      <web-ui-button full variant="danger" :disabled="busy" data-rss-confirm-remove-btn @click="handleConfirm">
        取消订阅
      </web-ui-button>
    </div>
  </web-ui-dialog>
</template>
