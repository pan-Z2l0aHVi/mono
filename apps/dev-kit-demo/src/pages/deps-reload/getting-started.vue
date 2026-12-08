<script setup lang="ts">
import { useHead } from '@unhead/vue'

import ExampleDoc from '@/components/example-doc/index.vue'

definePage({
  meta: {
    doc: 'deps-reload/README',
    search: {
      zh: 'deps-reload 快速开始',
      en: 'deps-reload Getting Started',
      keywords: 'deps-reload plugin vite webpack install api options Dep outputDir extensions',
      order: 60
    }
  }
})

// wuchale: 保持中文段独立求值——直接写 'deps-reload 快速开始' 会因小写英文开头被 heuristic 跳过，导致英文标题漏译。
const label = () => '快速开始'
useHead({ title: () => `deps-reload ${label()}` })
</script>

<template>
  <ExampleDoc component="deps-reload/README" :preview="false" />
</template>
