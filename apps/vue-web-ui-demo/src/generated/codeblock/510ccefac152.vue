<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-input-number
      :value="12"
      class="[--wui-input-width:280px]"
      aria-label="Wide number input"
    ></web-ui-input-number>
    <web-ui-input-number
      :value="12"
      class="[--wui-input-width:120px]"
      aria-label="Narrow number input"
    ></web-ui-input-number>
  </div>
</template>
