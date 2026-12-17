<script setup lang="ts">
import { useHead } from '@unhead/vue'

import ExampleDoc from '@/components/example-doc/index.vue'

definePage({
  meta: {
    doc: 'js-kit/number',
    nav: { section: 'js-kit', order: 40, label: 'number' },
    search: { keywords: '数字 clamp 文件大小 formatFileSize' }
  }
})

useHead({ title: () => 'number · js-kit' })
</script>

<template>
  <ExampleDoc component="js-kit/number" />
</template>
