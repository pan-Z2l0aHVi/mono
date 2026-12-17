<script setup lang="ts">
import { useHead } from '@unhead/vue'

import ExampleDoc from '@/components/example-doc/index.vue'

definePage({
  meta: {
    doc: 'codeblock-sandbox/README',
    search: {
      zh: 'codeblock-sandbox 快速开始',
      en: 'codeblock-sandbox Getting Started',
      keywords: 'codeblock-sandbox iframe sandbox host client vite definePlugin js-kit',
      order: 80
    }
  }
})

// wuchale: 保持中文段独立求值——直接写 'codeblock-sandbox 快速开始' 会因小写英文开头被 heuristic 跳过，导致英文标题漏译。
const label = () => '快速开始'
useHead({ title: () => `codeblock-sandbox ${label()}` })
</script>

<template>
  <ExampleDoc component="codeblock-sandbox/README" :preview="false" />
</template>
