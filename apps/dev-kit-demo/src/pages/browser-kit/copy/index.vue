<script setup lang="ts">
import { useHead } from '@unhead/vue'

import ExampleDoc from '@/components/example-doc/index.vue'

definePage({
  meta: {
    doc: 'browser-kit/copy',
    nav: { section: 'browser-kit', order: 60, label: 'copy' },
    search: { keywords: '剪贴板 复制 copyToClipboard' }
  }
})

useHead({ title: () => 'copy · browser-kit' })
</script>

<template>
  <ExampleDoc component="browser-kit/copy" />
</template>
