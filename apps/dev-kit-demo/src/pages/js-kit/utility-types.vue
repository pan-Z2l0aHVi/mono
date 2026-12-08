<script setup lang="ts">
import { useHead } from '@unhead/vue'

import ExampleDoc from '@/components/example-doc/index.vue'

definePage({
  meta: {
    doc: 'js-kit/utility-types',
    nav: { section: 'js-kit', order: 90, label: 'utility-types' },
    search: { keywords: '工具类型 TypeScript' }
  }
})

useHead({ title: () => 'utility-types · js-kit' })
</script>

<template>
  <ExampleDoc component="js-kit/utility-types" />
</template>
