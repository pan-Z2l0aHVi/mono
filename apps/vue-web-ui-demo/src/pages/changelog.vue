<script setup lang="ts">
import changelogMeta from '@/generated/CHANGELOG.meta'

import MetaComp from '../components/meta/index.vue'

definePage({
  meta: { title: 'Changelog' }
})
</script>

<template>
  <section class="mdm-markdown flex flex-col gap-4 [&>*]:my-0">
    <h1 class="mdm-heading">更新日志</h1>
    <MetaComp :nodes="changelogMeta" :preview="false" />
  </section>
</template>
