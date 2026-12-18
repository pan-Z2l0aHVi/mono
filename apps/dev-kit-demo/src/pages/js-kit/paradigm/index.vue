<script setup lang="ts">
import { useHead } from '@unhead/vue'

import ExampleDoc from '@/components/example-doc/index.vue'

definePage({
  meta: {
    doc: 'js-kit/paradigm',
    nav: { section: 'js-kit', order: 70, label: 'paradigm' },
    search: { keywords: '范式 Result ok err rust' }
  }
})

useHead({ title: () => 'paradigm · js-kit' })
</script>

<template>
  <ExampleDoc component="js-kit/paradigm" />
</template>
