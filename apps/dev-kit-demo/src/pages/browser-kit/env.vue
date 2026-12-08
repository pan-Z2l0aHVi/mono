<script setup lang="ts">
import { useHead } from '@unhead/vue'

import ExampleDoc from '@/components/example-doc/index.vue'

definePage({
  meta: {
    doc: 'browser-kit/env',
    nav: { section: 'browser-kit', order: 30, label: 'env' },
    search: { keywords: '环境检测 浏览器 设备 微信 iOS Android' }
  }
})

useHead({ title: () => '环境检测 · browser-kit' })
</script>

<template>
  <ExampleDoc component="browser-kit/env" />
</template>
