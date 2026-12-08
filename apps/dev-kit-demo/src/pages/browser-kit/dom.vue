<script setup lang="ts">
import { useHead } from '@unhead/vue'

import ExampleDoc from '@/components/example-doc/index.vue'

definePage({
  meta: {
    doc: 'browser-kit/dom',
    nav: { section: 'browser-kit', order: 40, label: 'dom' },
    search: { keywords: 'DOM 视口 滚动位置' }
  }
})

useHead({ title: () => 'DOM 工具 · browser-kit' })
</script>

<template>
  <ExampleDoc component="browser-kit/dom" />
</template>
