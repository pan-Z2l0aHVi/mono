<script setup lang="ts">
import { useHead } from '@unhead/vue'

import ExampleDoc from '@/components/example-doc/index.vue'

definePage({
  meta: {
    doc: 'js-kit/timer',
    nav: { section: 'js-kit', order: 60, label: 'timer' },
    search: { keywords: '定时器 防抖 debounce 轮询' }
  }
})

useHead({ title: () => 'timer · js-kit' })
</script>

<template>
  <ExampleDoc component="js-kit/timer" />
</template>
