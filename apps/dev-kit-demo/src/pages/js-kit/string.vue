<script setup lang="ts">
import { useHead } from '@unhead/vue'

import ExampleDoc from '@/components/example-doc/index.vue'

definePage({
  meta: {
    doc: 'js-kit/string',
    nav: { section: 'js-kit', order: 50, label: 'string' },
    search: { keywords: '字符串 扩展名' }
  }
})

useHead({ title: () => 'string · js-kit' })
</script>

<template>
  <ExampleDoc component="js-kit/string" />
</template>
