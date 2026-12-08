<script setup lang="ts">
import { useHead } from '@unhead/vue'

import ExampleDoc from '@/components/example-doc/index.vue'

definePage({
  meta: {
    doc: 'browser-kit/README',
    search: {
      zh: 'browser-kit 快速开始',
      en: 'browser-kit Getting Started',
      keywords: 'browser-kit install',
      order: 40
    }
  }
})

// wuchale: 保持中文段独立求值——直接写 'browser-kit 快速开始' 会因小写英文开头被 heuristic 跳过，导致英文标题漏译。
const label = () => '快速开始'
useHead({ title: () => `browser-kit ${label()}` })
</script>

<template>
  <ExampleDoc component="browser-kit/README" :preview="false" />
</template>
