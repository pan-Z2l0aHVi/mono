<template>
  <div class="flex flex-col items-start gap-3">
    <div class="flex flex-wrap gap-2">
      <web-ui-button @click="create">创建常驻通知</web-ui-button>
      <web-ui-button variant="secondary" @click="closeOne">关闭这一条</web-ui-button>
      <web-ui-button variant="secondary" @click="clearAll">清空全部</web-ui-button>
    </div>
    <output class="text-sm text-(--wui-color-text-secondary)">最近操作：{{ last }}</output>
  </div>
</template>

<script setup lang="ts">
import { toast } from '@greypan/web-ui'
import { onBeforeUnmount, ref } from 'vue'

const DEMO_ID = 'demo-close'
const last = ref('—')

function create() {
  const id = toast.info('已关闭自动消失', {
    id: DEMO_ID,
    duration: 0,
    message: '这条通知需要手动或代码关闭'
  })
  last.value = `已创建 (${id})`
}

function closeOne() {
  toast.close(DEMO_ID)
  last.value = `toast.close(${DEMO_ID})`
}

function clearAll() {
  toast.clear()
  last.value = 'toast.clear()'
}

onBeforeUnmount(() => toast.clear())
</script>
