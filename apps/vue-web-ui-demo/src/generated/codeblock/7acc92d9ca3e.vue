<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-autocomplete aria-label="Disabled example" value="Vue" disabled placeholder="Disabled">
      <web-ui-option v-for="name in frameworks" :key="name" :value="name" :label="name"></web-ui-option>
    </web-ui-autocomplete>
    <web-ui-autocomplete aria-label="Readonly example" value="Vue" readonly placeholder="Readonly">
      <web-ui-option v-for="name in frameworks" :key="name" :value="name" :label="name"></web-ui-option>
    </web-ui-autocomplete>
  </div>
</template>

<script setup lang="ts">
const frameworks = ['Vue', 'React', 'Svelte', 'Angular']
</script>
