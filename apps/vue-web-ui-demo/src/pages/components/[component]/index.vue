<script setup lang="ts">
import { findComponentRoute } from '@greypan/doc-demo-kit/web-ui-catalog'
import { computed } from 'vue'
import { useRoute } from 'vue-router'

import ExampleDoc from '@/components/example-doc/index.vue'
import NotFound from '@/components/not-found/index.vue'

const route = useRoute('/components/[component]/')
const entry = computed(() =>
  typeof route.params.component === 'string' ? findComponentRoute(route.params.component) : undefined
)
</script>

<template>
  <ExampleDoc v-if="entry" :component="entry.slug" />
  <NotFound v-else />
</template>
