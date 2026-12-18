<script setup lang="ts">
import { useHead } from '@unhead/vue'

import ExampleDoc from '@/components/example-doc/index.vue'

definePage({
  meta: {
    doc: 'js-kit/shortcut',
    nav: { section: 'js-kit', order: 80, label: 'shortcut' },
    search: { keywords: '安全调用 safeCall' }
  }
})

useHead({ title: () => 'shortcut · js-kit' })
</script>

<template>
  <ExampleDoc component="js-kit/shortcut" />
</template>
