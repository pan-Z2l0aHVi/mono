<script setup lang="ts">
import { useHead } from '@unhead/vue'

import ExampleDoc from '@/components/example-doc/index.vue'

definePage({
  meta: {
    doc: 'deps-reload/vite',
    nav: { section: 'deps-reload', order: 10, label: 'vite' },
    search: { keywords: 'deps-reload Vite 插件 依赖产物 刷新 hotUpdate' }
  }
})

useHead({ title: () => 'Vite · deps-reload' })
</script>

<template>
  <ExampleDoc component="deps-reload/vite" />
</template>
