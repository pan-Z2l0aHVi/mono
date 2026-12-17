<script setup lang="ts">
import { useHead } from '@unhead/vue'

import ExampleDoc from '@/components/example-doc/index.vue'

definePage({
  meta: {
    doc: 'browser-kit/file',
    nav: { section: 'browser-kit', order: 50, label: 'file' },
    search: { keywords: '文件下载 downloadFile Blob' }
  }
})

useHead({ title: () => '文件工具 · browser-kit' })
</script>

<template>
  <ExampleDoc component="browser-kit/file" />
</template>
