<script setup lang="ts">
import { useHead } from '@unhead/vue'

import ExampleDoc from '@/components/example-doc/index.vue'

definePage({
  meta: {
    doc: 'browser-kit/storage',
    nav: { section: 'browser-kit', order: 10, label: 'storage' },
    search: { keywords: '存储 localStorage sessionStorage TTL watch' }
  }
})

useHead({ title: () => '存储 · browser-kit' })
</script>

<template>
  <ExampleDoc component="browser-kit/storage" />
</template>
