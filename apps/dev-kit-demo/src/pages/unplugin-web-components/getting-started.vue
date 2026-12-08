<script setup lang="ts">
import { useHead } from '@unhead/vue'

import ExampleDoc from '@/components/example-doc/index.vue'

definePage({
  meta: {
    doc: 'unplugin-web-components/README',
    search: {
      zh: 'unplugin-web-components 快速开始',
      en: 'unplugin-web-components Getting Started',
      keywords:
        'unplugin-web-components plugin vite webpack install api options tagPrefix packageName sideEffects withStyle',
      order: 80
    }
  }
})

// wuchale: 保持中文段独立求值——直接写 'unplugin-web-components 快速开始' 会因小写英文开头被 heuristic 跳过，导致英文标题漏译。
const label = () => '快速开始'
useHead({ title: () => `unplugin-web-components ${label()}` })
</script>

<template>
  <ExampleDoc component="unplugin-web-components/README" :preview="false" />
</template>
