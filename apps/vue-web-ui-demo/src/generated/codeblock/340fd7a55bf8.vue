<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-input variant="glass" placeholder="Glass（默认）"></web-ui-input>
    <web-ui-input variant="secondary" placeholder="Secondary 浅灰填充"></web-ui-input>
    <web-ui-input variant="ghost" placeholder="Ghost 无边框输入"></web-ui-input>
    <web-ui-input variant="secondary" aria-label="搜索" placeholder="Secondary 带 icon">
      <web-ui-icon slot="prefix" :icon="lucideSearch"></web-ui-icon>
    </web-ui-input>
  </div>
</template>

<script setup lang="ts">
import { lucideSearch } from '@greypan/web-ui/icons'
</script>
