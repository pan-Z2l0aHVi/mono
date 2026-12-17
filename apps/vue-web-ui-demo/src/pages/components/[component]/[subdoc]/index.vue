<script setup lang="ts">
import { findComponentSubdoc } from '@greypan/doc-demo-kit/web-ui-catalog'
import { computed } from 'vue'
import { useRoute } from 'vue-router'

import ExampleDoc from '@/components/example-doc/index.vue'
import NotFound from '@/components/not-found/index.vue'

const route = useRoute('/components/[component]/[subdoc]/')
const entry = computed(() => {
  const { component, subdoc } = route.params
  return typeof component === 'string' && typeof subdoc === 'string'
    ? findComponentSubdoc(component, subdoc)
    : undefined
})
</script>

<template>
  <ExampleDoc v-if="entry" :component="entry.doc" />
  <NotFound v-else />
</template>
