<script setup lang="ts">
import { useHead } from '@unhead/vue'

import Changelog from '@/components/changelog/index.vue'

definePage({
  meta: {
    doc: 'deps-reload/CHANGELOG',
    search: { zh: 'deps-reload 更新日志', en: 'deps-reload Changelog', keywords: 'deps-reload release', order: 70 }
  }
})

// wuchale: 保持中文段独立求值——直接写 'deps-reload 更新日志' 会因小写英文开头被 heuristic 跳过，导致英文标题漏译。
const label = () => '更新日志'
useHead({ title: () => `deps-reload ${label()}` })
</script>

<template>
  <Changelog component="deps-reload/CHANGELOG" />
</template>
