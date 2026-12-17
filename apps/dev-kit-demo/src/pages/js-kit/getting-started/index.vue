<script setup lang="ts">
import { useHead } from '@unhead/vue'

import ExampleDoc from '@/components/example-doc/index.vue'

definePage({
  meta: {
    doc: 'js-kit/README',
    search: { zh: 'js-kit 快速开始', en: 'js-kit Getting Started', keywords: 'js-kit install', order: 20 }
  }
})

// wuchale: 保持中文段独立求值——直接写 'js-kit 快速开始' 会因小写英文开头被 heuristic 跳过，导致英文标题漏译。
const label = () => '快速开始'
useHead({ title: () => `js-kit ${label()}` })
</script>

<template>
  <ExampleDoc component="js-kit/README" :preview="false" />
</template>
