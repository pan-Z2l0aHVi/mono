<script setup lang="ts">
import { useHead } from '@unhead/vue'

import ExampleDoc from '@/components/example-doc/index.vue'

definePage({
  meta: {
    doc: 'browser-kit/history-nav',
    nav: { section: 'browser-kit', order: 70, label: 'history-nav' },
    search: { keywords: '历史导航 history canGoBack' }
  }
})

useHead({ title: () => '历史导航状态 · browser-kit' })
</script>

<template>
  <ExampleDoc component="browser-kit/history-nav" />
</template>
