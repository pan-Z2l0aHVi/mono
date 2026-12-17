<script setup lang="ts">
import { useHead } from '@unhead/vue'

import Changelog from '@/components/changelog/index.vue'

definePage({
  meta: {
    doc: 'browser-kit/CHANGELOG',
    search: { zh: 'browser-kit 更新日志', en: 'browser-kit Changelog', keywords: 'browser-kit release', order: 50 }
  }
})

// wuchale: 保持中文段独立求值——直接写 'browser-kit 更新日志' 会因小写英文开头被 heuristic 跳过，导致英文标题漏译。
const label = () => '更新日志'
useHead({ title: () => `browser-kit ${label()}` })
</script>

<template>
  <Changelog component="browser-kit/CHANGELOG" />
</template>
