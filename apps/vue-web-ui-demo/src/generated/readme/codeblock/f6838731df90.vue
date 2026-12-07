<script setup lang="ts">
import '@greypan/web-ui/components/button'
import '@greypan/web-ui/components/dialog'

import type { WebUiDialog } from '@greypan/web-ui'
import { ref } from 'vue'

const open = ref(false)
const dialogRef = ref<WebUiDialog | null>(null)

function onOpenChange(event: Event) {
  open.value = (event as CustomEvent<{ open: boolean }>).detail.open
}
</script>

<template>
  <web-ui-button variant="primary" @click="open = true">打开弹窗</web-ui-button>
  <!-- Vue 3.0 到 3.1 请去掉 .prop，直接写 :open="open" 和 :noScrollLock="true" -->
  <web-ui-dialog ref="dialogRef" :open.prop="open" :noScrollLock.prop="true" @open-change="onOpenChange">
    <div slot="header">提示</div>
    <p>弹窗内容</p>
  </web-ui-dialog>
</template>
