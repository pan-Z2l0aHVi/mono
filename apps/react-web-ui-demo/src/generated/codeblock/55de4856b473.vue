<template>
  <div class="flex flex-wrap gap-2">
    <web-ui-button @click="start">开始上传</web-ui-button>
    <web-ui-button variant="secondary" @click="progress">进度 60%</web-ui-button>
    <web-ui-button variant="secondary" @click="finish">完成</web-ui-button>
  </div>
</template>

<script setup lang="ts">
import { toast } from '@greypan/web-ui'
import { onBeforeUnmount } from 'vue'

const UPLOAD_ID = 'demo-upload'

function start() {
  toast.info('正在上传 0%', { id: UPLOAD_ID, duration: 0 })
}

function progress() {
  toast.info('正在上传 60%', { id: UPLOAD_ID })
}

function finish() {
  toast.success('上传完成', { id: UPLOAD_ID, duration: 3000 })
}

onBeforeUnmount(() => toast.clear())
</script>
