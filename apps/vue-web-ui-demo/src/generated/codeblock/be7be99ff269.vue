<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-button @click="open = true">打开对话框</web-ui-button>
    <web-ui-dialog :open="open" heading="确认操作" @open-change="open = $event.detail.open">
      <p class="m-0">此操作不可撤销，确定继续吗？</p>
      <web-ui-button slot="footer" full variant="secondary" @click="open = false">取消</web-ui-button>
      <web-ui-button slot="footer" full variant="danger" @click="open = false">删除</web-ui-button>
    </web-ui-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const open = ref(false)
</script>
