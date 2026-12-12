<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-autocomplete aria-label="Few suggestions" placeholder="Short list (no scrollbar)">
      <web-ui-option value="typescript" label="TypeScript"></web-ui-option>
      <web-ui-option value="rust" label="Rust"></web-ui-option>
      <web-ui-option value="go" label="Go"></web-ui-option>
    </web-ui-autocomplete>
    <web-ui-autocomplete aria-label="Long language list" placeholder="Search language (scrolls past 280px)">
      <web-ui-option
        v-for="lang in languages"
        :key="lang.value"
        :value="lang.value"
        :label="lang.label"
      ></web-ui-option>
    </web-ui-autocomplete>
  </div>
</template>

<script setup lang="ts">
const languages = [
  { value: 'typescript', label: 'TypeScript' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'python', label: 'Python' },
  { value: 'rust', label: 'Rust' },
  { value: 'go', label: 'Go' },
  { value: 'java', label: 'Java' },
  { value: 'kotlin', label: 'Kotlin' },
  { value: 'swift', label: 'Swift' },
  { value: 'csharp', label: 'C#' },
  { value: 'cpp', label: 'C++' },
  { value: 'ruby', label: 'Ruby' },
  { value: 'elixir', label: 'Elixir' },
  { value: 'zig', label: 'Zig' },
  { value: 'ocaml', label: 'OCaml' }
]
</script>
