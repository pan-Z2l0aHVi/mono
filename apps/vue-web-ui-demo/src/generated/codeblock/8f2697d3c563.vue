<template>
  <div class="flex flex-wrap items-center gap-6">
    <web-ui-progress-circle
      aria-label="Large success ring"
      class="[--wui-progress-circle-size:72px] [--wui-progress-circle-font-size:16px] [--wui-progress-circle-stroke-width:14] [--wui-progress-circle-fill-color:var(--wui-color-success)]"
      :value="84"
      show-value
    ></web-ui-progress-circle>
    <web-ui-progress-circle
      aria-label="Thin butt-cap ring"
      class="[--wui-progress-circle-size:64px] [--wui-progress-circle-stroke-width:4] [--wui-progress-circle-linecap:butt]"
      :value="56"
      show-value
    ></web-ui-progress-circle>
    <web-ui-progress-circle
      aria-label="Large warning pie"
      variant="pie"
      class="[--wui-progress-circle-size:64px] [--wui-progress-circle-fill-color:var(--wui-color-warning)]"
      :value="60"
    ></web-ui-progress-circle>
  </div>
</template>
