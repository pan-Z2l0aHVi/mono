<template>
  <div class="flex flex-wrap items-center gap-6">
    <web-ui-progress-circle
      aria-label="Centered value"
      :value="68"
      show-value
      value-placement="center"
    ></web-ui-progress-circle>
    <web-ui-progress-circle
      aria-label="Left value"
      :value="68"
      show-value
      value-placement="left"
    ></web-ui-progress-circle>
    <web-ui-progress-circle
      aria-label="Right value"
      :value="68"
      show-value
      value-placement="right"
    ></web-ui-progress-circle>
    <web-ui-progress-circle
      aria-label="Top value"
      variant="pie"
      :value="68"
      show-value
      value-placement="top"
      class="pb-5"
    ></web-ui-progress-circle>
    <web-ui-progress-circle
      aria-label="Bottom value"
      variant="pie"
      :value="68"
      show-value
      value-placement="bottom"
      class="pt-5"
    ></web-ui-progress-circle>
  </div>
</template>
