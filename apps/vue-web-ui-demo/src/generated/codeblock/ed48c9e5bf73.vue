<template>
  <div class="flex w-full flex-col items-start gap-4">
    <div class="flex flex-wrap gap-3">
      <web-ui-toast
        visible
        no-close-button
        type="success"
        heading="Changes saved"
        message="Synced to the cloud just now"
      ></web-ui-toast>
      <web-ui-toast
        visible
        no-close-button
        type="info"
        heading="Update ready"
        message="Version 2.4 is ready to install"
      ></web-ui-toast>
      <web-ui-toast
        visible
        no-close-button
        type="warning"
        heading="Storage almost full"
        message="92% of your 50 GB quota is in use"
      ></web-ui-toast>
      <web-ui-toast
        visible
        no-close-button
        type="error"
        heading="Export failed"
        message="Check your connection and try again"
      ></web-ui-toast>
    </div>
    <div class="flex flex-wrap gap-2">
      <web-ui-button variant="secondary" @click="showSuccess">Trigger success</web-ui-button>
      <web-ui-button variant="secondary" @click="showInfo">Trigger info</web-ui-button>
      <web-ui-button variant="secondary" @click="showWarning">Trigger warning</web-ui-button>
      <web-ui-button variant="secondary" @click="showError">Trigger error</web-ui-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { toast } from '@greypan/web-ui'
import { onBeforeUnmount } from 'vue'

function showSuccess() {
  toast.success('Changes saved', { message: 'Synced to the cloud just now' })
}

function showInfo() {
  toast.info('Update ready', { message: 'Version 2.4 is ready to install' })
}

function showWarning() {
  toast.warning('Storage almost full', { message: '92% of your 50 GB quota is in use' })
}

function showError() {
  toast.error('Export failed', { message: 'Check your connection and try again' })
}

onBeforeUnmount(() => toast.clear())
</script>
