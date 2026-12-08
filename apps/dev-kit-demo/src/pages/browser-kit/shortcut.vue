<script setup lang="ts">
import { useHead } from '@unhead/vue'

import ExampleDoc from '@/components/example-doc/index.vue'

definePage({
  meta: {
    doc: 'browser-kit/shortcut',
    nav: { section: 'browser-kit', order: 80, label: 'shortcut' },
    search: { keywords: '事件监听 on off window document' }
  }
})

useHead({ title: () => '事件简写 · browser-kit' })
</script>

<template>
  <ExampleDoc component="browser-kit/shortcut" />
</template>
