<script setup lang="ts">
import { useHead } from '@unhead/vue'

import ExampleDoc from '@/components/example-doc/index.vue'

definePage({
  meta: {
    doc: 'unplugin-web-components/module-transforms',
    nav: { section: 'unplugin-web-components', order: 10, label: 'module-transforms' },
    search: { keywords: 'unplugin-web-components 模块转换 Vue React JSX TSX 自动导入' }
  }
})

useHead({ title: () => '模块转换 · unplugin-web-components' })
</script>

<template>
  <ExampleDoc component="unplugin-web-components/module-transforms" />
</template>
