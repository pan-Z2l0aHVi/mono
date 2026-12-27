<script setup lang="ts">
import { useHead } from '@unhead/vue'

import ExampleDoc from '@/components/example-doc/index.vue'

definePage({
  meta: {
    doc: 'browser-kit/section-hash',
    nav: { section: 'browser-kit', order: 80, label: 'section-hash' },
    search: {
      keywords:
        'section-hash scroll spy hash sync anchor recovery createSectionHashController resolveActiveSectionId decodeHashId encodeHashFragment'
    }
  }
})

useHead({ title: () => '章节锚点同步 · browser-kit' })
</script>

<template>
  <ExampleDoc component="browser-kit/section-hash" />
</template>
