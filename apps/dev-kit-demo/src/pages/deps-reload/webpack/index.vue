<script setup lang="ts">
import { useHead } from '@unhead/vue'

import ExampleDoc from '@/components/example-doc/index.vue'

definePage({
  meta: {
    doc: 'deps-reload/webpack',
    nav: { section: 'deps-reload', order: 20, label: 'webpack' },
    search: { keywords: 'deps-reload Webpack 插件 contextDependencies liveReload' }
  }
})

useHead({ title: () => 'Webpack · deps-reload' })
</script>

<template>
  <ExampleDoc component="deps-reload/webpack" />
</template>
