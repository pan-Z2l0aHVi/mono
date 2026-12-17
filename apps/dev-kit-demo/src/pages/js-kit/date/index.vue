<script setup lang="ts">
import { useHead } from '@unhead/vue'

import ExampleDoc from '@/components/example-doc/index.vue'

definePage({
  meta: {
    doc: 'js-kit/date',
    nav: { section: 'js-kit', order: 30, label: 'date' },
    search: { keywords: '日期 时间戳 相对时间 formatRelativeTime' }
  }
})

useHead({ title: () => 'date · js-kit' })
</script>

<template>
  <ExampleDoc component="js-kit/date" />
</template>
