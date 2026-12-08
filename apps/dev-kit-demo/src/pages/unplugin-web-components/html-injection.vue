<script setup lang="ts">
import { useHead } from '@unhead/vue'

import ExampleDoc from '@/components/example-doc/index.vue'

definePage({
  meta: {
    doc: 'unplugin-web-components/html-injection',
    nav: { section: 'unplugin-web-components', order: 20, label: 'html-injection' },
    search: { keywords: 'unplugin-web-components HTML 注入 transformIndexHtml Vite' }
  }
})

useHead({ title: () => 'HTML 注入 · unplugin-web-components' })
</script>

<template>
  <ExampleDoc component="unplugin-web-components/html-injection" />
</template>
