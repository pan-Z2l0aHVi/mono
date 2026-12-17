<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-button @click="open = true">Open dialog</web-ui-button>
    <web-ui-dialog :open="open" heading="Confirm action" @open-change="open = $event.detail.open">
      <p class="m-0">This cannot be undone. Continue anyway?</p>
      <web-ui-button slot="footer" full variant="secondary" @click="open = false">Cancel</web-ui-button>
      <web-ui-button slot="footer" full variant="danger" @click="open = false">Delete</web-ui-button>
    </web-ui-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const open = ref(false)
</script>
