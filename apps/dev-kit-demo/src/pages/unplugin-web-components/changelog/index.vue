<script setup lang="ts">
import { useHead } from '@unhead/vue'

import Changelog from '@/components/changelog/index.vue'

definePage({
  meta: {
    doc: 'unplugin-web-components/CHANGELOG',
    search: {
      zh: 'unplugin-web-components 更新日志',
      en: 'unplugin-web-components Changelog',
      keywords: 'unplugin-web-components release',
      order: 90
    }
  }
})

// wuchale: 保持中文段独立求值——直接写 'unplugin-web-components 更新日志' 会因小写英文开头被 heuristic 跳过，导致英文标题漏译。
const label = () => '更新日志'
useHead({ title: () => `unplugin-web-components ${label()}` })
</script>

<template>
  <Changelog component="unplugin-web-components/CHANGELOG" />
</template>
