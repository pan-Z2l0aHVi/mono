<template>
  <div class="flex flex-wrap gap-2">
    <web-ui-button @click="notify">带标题与关闭按钮</web-ui-button>
    <web-ui-button variant="secondary" @click="notifyWithoutClose">不显示关闭按钮</web-ui-button>
  </div>
</template>

<script setup lang="ts">
import { toast } from '@greypan/web-ui'
import { onBeforeUnmount } from 'vue'

function notify() {
  toast({
    heading: '已保存',
    message: '改动已写入云端',
    type: 'info',
    position: 'top-center',
    duration: 4000,
    closable: true,
    showTimestamp: true
  })
}

function notifyWithoutClose() {
  toast({
    heading: '正在后台同步',
    message: '该提示将在 6 秒后自动关闭',
    type: 'warning',
    position: 'bottom-right',
    duration: 6000,
    closable: false
  })
}

onBeforeUnmount(() => toast.clear())
</script>
