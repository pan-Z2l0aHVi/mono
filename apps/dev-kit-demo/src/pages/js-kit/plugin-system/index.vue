<script setup lang="ts">
import { useHead } from '@unhead/vue'

import ExampleDoc from '@/components/example-doc/index.vue'

definePage({
  meta: {
    doc: 'js-kit/plugin-system',
    nav: { section: 'js-kit', order: 10, label: 'plugin-system' },
    search: { keywords: '插件系统 批量队列 批量调度 队列 AckQueue' }
  }
})

useHead({ title: () => '插件系统 · js-kit' })
</script>

<template>
  <ExampleDoc component="js-kit/plugin-system" />
</template>
