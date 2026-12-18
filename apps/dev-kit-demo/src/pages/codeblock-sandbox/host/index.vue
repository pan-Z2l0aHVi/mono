<script setup lang="ts">
import { useHead } from '@unhead/vue'

import ExampleDoc from '@/components/example-doc/index.vue'

definePage({
  meta: {
    doc: 'codeblock-sandbox/host',
    nav: { section: 'codeblock-sandbox', order: 10, label: 'host' },
    search: { keywords: 'codeblock-sandbox createSandboxHost defineSandboxHost attach withLoadTimeout' }
  }
})

useHead({ title: () => 'Host SDK · codeblock-sandbox' })
</script>

<template>
  <ExampleDoc component="codeblock-sandbox/host" :preview="false" />
</template>
