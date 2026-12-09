<script setup lang="ts">
import { useHead } from '@unhead/vue'

import ExampleDoc from '@/components/example-doc/index.vue'

definePage({
  meta: {
    doc: 'codeblock-sandbox/vite',
    nav: { section: 'codeblock-sandbox', order: 30, label: 'vite' },
    search: { keywords: 'codeblock-sandbox codeblockSandbox entries clientEntry meta' }
  }
})

useHead({ title: () => 'Vite · codeblock-sandbox' })
</script>

<template>
  <ExampleDoc component="codeblock-sandbox/vite" :preview="false" />
</template>
