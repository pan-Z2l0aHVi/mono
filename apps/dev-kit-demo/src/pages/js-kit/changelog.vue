<script setup lang="ts">
import { useHead } from '@unhead/vue'

import Changelog from '@/components/changelog/index.vue'

definePage({
  meta: {
    doc: 'js-kit/CHANGELOG',
    search: { zh: 'js-kit 更新日志', en: 'js-kit Changelog', keywords: 'js-kit release', order: 30 }
  }
})

// wuchale: 保持中文段独立求值——直接写 'js-kit 更新日志' 会因小写英文开头被 heuristic 跳过，导致英文标题漏译。
const label = () => '更新日志'
useHead({ title: () => `js-kit ${label()}` })
</script>

<template>
  <Changelog component="js-kit/CHANGELOG" />
</template>
