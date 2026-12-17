<template>
  <web-ui-popover trigger="hover" placement="top-start">
    <web-ui-button slot="trigger" variant="ghost">
      <web-ui-avatar slot="prefix" name="Lin Chen" :size="22"></web-ui-avatar>
      林晨
    </web-ui-button>
    <div class="flex w-64 flex-col gap-3 p-1 text-sm">
      <div class="flex items-center gap-3">
        <web-ui-avatar name="Lin Chen" :size="40"></web-ui-avatar>
        <div class="flex flex-col">
          <span class="font-semibold text-(--wui-color-text)">林晨</span>
          <span class="text-xs text-(--wui-color-text-secondary)">@linchen · 设计系统</span>
        </div>
      </div>
      <p class="m-0 text-(--wui-color-text-secondary)">专注于高质感交互原语与跨框架 Web Components 体验打磨。</p>
    </div>
  </web-ui-popover>
</template>
