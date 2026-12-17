<template>
  <div class="flex w-full flex-col items-start gap-4">
    <div class="flex flex-wrap gap-3">
      <web-ui-toast
        visible
        no-close-button
        type="success"
        heading="更改已保存"
        message="刚刚已同步至云端"
      ></web-ui-toast>
      <web-ui-toast
        visible
        no-close-button
        type="info"
        heading="有可用更新"
        message="2.4 版本已准备就绪"
      ></web-ui-toast>
      <web-ui-toast
        visible
        no-close-button
        type="warning"
        heading="存储空间即将用满"
        message="已使用 50 GB 配额的 92%"
      ></web-ui-toast>
      <web-ui-toast
        visible
        no-close-button
        type="error"
        heading="导出失败"
        message="请检查网络连接后重试"
      ></web-ui-toast>
    </div>
    <div class="flex flex-wrap gap-2">
      <web-ui-button variant="secondary" @click="showSuccess">弹出 success</web-ui-button>
      <web-ui-button variant="secondary" @click="showInfo">弹出 info</web-ui-button>
      <web-ui-button variant="secondary" @click="showWarning">弹出 warning</web-ui-button>
      <web-ui-button variant="secondary" @click="showError">弹出 error</web-ui-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { toast } from '@greypan/web-ui'
import { onBeforeUnmount } from 'vue'

function showSuccess() {
  toast.success('更改已保存', { message: '刚刚已同步至云端' })
}

function showInfo() {
  toast.info('有可用更新', { message: '2.4 版本已准备就绪' })
}

function showWarning() {
  toast.warning('存储空间即将用满', { message: '已使用 50 GB 配额的 92%' })
}

function showError() {
  toast.error('导出失败', { message: '请检查网络连接后重试' })
}

onBeforeUnmount(() => toast.clear())
</script>
