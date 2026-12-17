<script setup lang="ts">
import { useHead } from '@unhead/vue'

import ExampleDoc from '@/components/example-doc/index.vue'

definePage({
  meta: {
    doc: 'codeblock-sandbox/client',
    nav: { section: 'codeblock-sandbox', order: 20, label: 'client' },
    search: { keywords: 'codeblock-sandbox mountSandboxClient defineSandboxClient withClientConsoleBridge' }
  }
})

useHead({ title: () => 'Client · codeblock-sandbox' })
</script>

<template>
  <ExampleDoc component="codeblock-sandbox/client" :preview="false" />
</template>
