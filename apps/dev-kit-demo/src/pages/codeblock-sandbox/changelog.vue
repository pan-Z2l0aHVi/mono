<script setup lang="ts">
import { useHead } from '@unhead/vue'

import Changelog from '@/components/changelog/index.vue'

definePage({
  meta: {
    doc: 'codeblock-sandbox/CHANGELOG',
    search: {
      zh: 'codeblock-sandbox 更新日志',
      en: 'codeblock-sandbox Changelog',
      keywords: 'codeblock-sandbox release',
      order: 90
    }
  }
})

// wuchale: 保持中文段独立求值——直接写 'codeblock-sandbox 更新日志' 会因小写英文开头被 heuristic 跳过，导致英文标题漏译。
const label = () => '更新日志'
useHead({ title: () => `codeblock-sandbox ${label()}` })
</script>

<template>
  <Changelog component="codeblock-sandbox/CHANGELOG" />
</template>
