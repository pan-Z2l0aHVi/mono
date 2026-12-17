<template>
  <div class="flex flex-wrap gap-2">
    <web-ui-button @click="start">Start upload</web-ui-button>
    <web-ui-button variant="secondary" @click="progress">Progress 60%</web-ui-button>
    <web-ui-button variant="secondary" @click="finish">Finish</web-ui-button>
  </div>
</template>

<script setup lang="ts">
import { toast } from '@greypan/web-ui'
import { onBeforeUnmount } from 'vue'

const UPLOAD_ID = 'demo-upload'

function start() {
  toast.info('Uploading 0%', { id: UPLOAD_ID, duration: 0 })
}

function progress() {
  toast.info('Uploading 60%', { id: UPLOAD_ID })
}

function finish() {
  toast.success('Upload complete', { id: UPLOAD_ID, duration: 3000 })
}

onBeforeUnmount(() => toast.clear())
</script>
