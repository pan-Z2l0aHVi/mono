<script setup lang="ts">
import ExampleDoc from '@/components/example-doc/index.vue'

defineProps<{
  component: string
}>()
</script>

<template>
  <div>
    <div class="mdm-markdown">
      <h1 class="mdm-heading">更新日志</h1>
    </div>
    <ExampleDoc :component="component" :preview="false" />
  </div>
</template>
