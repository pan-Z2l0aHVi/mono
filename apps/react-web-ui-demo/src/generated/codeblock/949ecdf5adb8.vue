<template>
  <web-ui-popover trigger="hover" placement="top-start">
    <web-ui-button slot="trigger" variant="ghost">
      <web-ui-avatar slot="prefix" name="Lin Chen" :size="22"></web-ui-avatar>
      Lin Chen
    </web-ui-button>
    <div class="flex w-64 flex-col gap-3 p-1 text-sm">
      <div class="flex items-center gap-3">
        <web-ui-avatar name="Lin Chen" :size="40"></web-ui-avatar>
        <div class="flex flex-col">
          <span class="font-semibold text-(--wui-color-text)">Lin Chen</span>
          <span class="text-xs text-(--wui-color-text-secondary)">@linchen · Design Systems</span>
        </div>
      </div>
      <p class="m-0 text-(--wui-color-text-secondary)">
        Crafting tactile interaction primitives and cross-framework web components.
      </p>
    </div>
  </web-ui-popover>
</template>
