<script setup lang="ts">
import { useHead } from '@unhead/vue'

import ExampleDoc from '@/components/example-doc/index.vue'

definePage({
  meta: {
    doc: 'browser-kit/tracker',
    nav: { section: 'browser-kit', order: 20, label: 'tracker' },
    search: { keywords: '埋点 上报 离线恢复 批量上报 错误监控' }
  }
})

useHead({ title: () => '埋点上报 · browser-kit' })
</script>

<template>
  <ExampleDoc component="browser-kit/tracker" />
</template>
