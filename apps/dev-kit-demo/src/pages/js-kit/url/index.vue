<script setup lang="ts">
import { useHead } from '@unhead/vue'

import ExampleDoc from '@/components/example-doc/index.vue'

definePage({
  meta: {
    doc: 'js-kit/url',
    nav: { section: 'js-kit', order: 20, label: 'url' },
    search: { keywords: 'URL 解析 构建 query hash' }
  }
})

useHead({ title: () => 'url · js-kit' })
</script>

<template>
  <ExampleDoc component="js-kit/url" />
</template>
