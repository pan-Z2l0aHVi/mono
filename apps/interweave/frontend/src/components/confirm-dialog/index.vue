<script setup lang="ts">
import type { WebUiDialog, WebUiEvent } from '@greypan/web-ui'

import { MonoDigits } from '@/components/mono-digits'

const props = defineProps<{
  open: boolean
  title: string
  message: string
  confirmLabel: string
  busy: boolean
  danger: boolean
  compact: boolean
  /** busy 期间替换弹窗标题（如批量导入扫描中显示「正在扫描」）。 */
  busyTitle?: string
  /**
   * 声明后，busy 期间取消按钮不再禁用，而是换成这个文案（如「终止扫描」）：
   * 长流程（批量导入）进行中允许用户主动中止，短流程仍按禁用处理。
   */
  busyCancelLabel?: string
}>()

const emit = defineEmits<{
  confirm: []
  cancel: []
  closed: []
}>()

function handleOpenChange(event: WebUiEvent<WebUiDialog, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  if (event.detail.open) return
  // busy 期间 Escape 已由 no-escape-close 拦下；这里兼做兆底：短流程取消按钮禁用，
  // 长流程只认显式点「停止」，关闭请求都不当作取消，避免误触静默作废整批入队。
  if (props.busy) return
  emit('cancel')
}
</script>

<template>
  <web-ui-dialog
    :open="open"
    controlled
    no-backdrop-close
    .noEscapeClose="busy"
    :class="compact ? '[--wui-dialog-width:320px]' : undefined"
    @open-change="handleOpenChange"
    @closed="emit('closed')"
  >
    <div slot="header" class="min-w-0 wrap-anywhere">{{ busy && busyTitle ? busyTitle : title }}</div>
    <p class="m-0 min-w-0 wrap-anywhere text-sm leading-6 text-(--wui-color-text-secondary)">
      <MonoDigits :text="message" />
    </p>
    <div slot="footer" class="flex gap-3">
      <web-ui-button full variant="secondary" :disabled="busy && !busyCancelLabel" @click="emit('cancel')">
        {{ busy && busyCancelLabel ? busyCancelLabel : '取消' }}
      </web-ui-button>
      <web-ui-button full :variant="danger ? 'danger' : 'primary'" :loading="busy" @click="emit('confirm')">
        <MonoDigits :text="confirmLabel" />
      </web-ui-button>
    </div>
  </web-ui-dialog>
</template>
