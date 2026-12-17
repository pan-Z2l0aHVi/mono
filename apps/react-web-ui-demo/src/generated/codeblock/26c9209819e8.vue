<template>
  <div class="flex flex-wrap gap-2">
    <web-ui-button @click="notify">With heading and close button</web-ui-button>
    <web-ui-button variant="secondary" @click="notifyWithoutClose">Without close button</web-ui-button>
  </div>
</template>

<script setup lang="ts">
import { toast } from '@greypan/web-ui'
import { onBeforeUnmount } from 'vue'

function notify() {
  toast({
    heading: 'Saved',
    message: 'Changes written to the cloud',
    type: 'info',
    position: 'top-center',
    duration: 4000,
    closable: true,
    showTimestamp: true
  })
}

function notifyWithoutClose() {
  toast({
    heading: 'Syncing in background',
    message: 'This notice closes automatically after 6 seconds',
    type: 'warning',
    position: 'bottom-right',
    duration: 6000,
    closable: false
  })
}

onBeforeUnmount(() => toast.clear())
</script>
