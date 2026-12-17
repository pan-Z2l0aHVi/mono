<template>
  <div class="flex w-full max-w-md flex-col gap-3">
    <web-ui-collapse :open="outer" @open-change="onOuterChange">
      <button
        type="button"
        class="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
      >
        <span>Outer collapse</span>
        <web-ui-icon
          :icon="lucideChevronDown"
          :size="16"
          class="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
        ></web-ui-icon>
      </button>
      <div slot="content">
        <div class="p-3">
          <p class="m-0 mb-2 text-sm">Outer content, with another one nested inside.</p>
          <web-ui-collapse :open="inner" @open-change="inner = $event.detail.open">
            <button
              type="button"
              class="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
            >
              <span>Inner collapse</span>
              <web-ui-icon
                :icon="lucideChevronDown"
                :size="16"
                class="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
              ></web-ui-icon>
            </button>
            <div slot="content">
              <div class="p-3 text-sm">
                Expanding the inner one makes the outer one taller; each level holds its own open.
              </div>
            </div>
          </web-ui-collapse>
        </div>
      </div>
    </web-ui-collapse>

    <output class="text-sm text-(--wui-color-text-secondary)">outer {{ outer }} · inner {{ inner }}</output>
  </div>
</template>

<script setup lang="ts">
import type { WebUiCollapse, WebUiEvent } from '@greypan/web-ui'
import { lucideChevronDown } from '@greypan/web-ui/icons'
import { ref } from 'vue'

const outer = ref(false)
const inner = ref(false)

function onOuterChange(event: WebUiEvent<WebUiCollapse, 'open-change'>) {
  // The inner open-change bubbles through the outer host: only accept the one dispatched to this element.
  if (event.target === event.currentTarget) outer.value = event.detail.open
}
</script>
