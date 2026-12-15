<template>
  <div class="flex flex-col gap-3">
    <div
      class="h-[420px] overflow-auto rounded-lg border border-(--wui-color-border) [--wui-layout-viewport-height:420px]"
    >
      <web-ui-layout
        header-glow
        sidebar-collapsible
        sidebar-resizable
        sidebar-min-width="160px"
        sidebar-max-width="320px"
        :sidebarOverlay="overlay"
        :sidebarCollapsed="collapsed"
        :sidebarWidth="width"
        :sidebarOpen="open"
        @sidebar-collapsed-change="collapsed = $event.detail.collapsed"
        @sidebar-width-change="width = $event.detail.width"
        @sidebar-open-change="open = $event.detail.open"
      >
        <div slot="header" class="flex items-center justify-between px-4 py-2 text-sm font-medium">
          <span>Header (auto-offset)</span>
          <span class="text-xs text-(--wui-color-text-secondary)">{{ overlay ? 'sidebar-overlay' : 'standard' }}</span>
        </div>
        <nav slot="sidebar" class="flex h-full min-h-0 flex-col gap-1 overflow-y-auto p-2">
          <span class="truncate rounded-md p-2 text-sm">Canvas</span>
          <span class="truncate rounded-md p-2 text-sm">Layers</span>
          <span class="truncate rounded-md p-2 text-sm">Nodes</span>
        </nav>
        <div
          class="flex min-h-[380px] items-center justify-center p-6"
          :style="{
            paddingLeft: 'calc(var(--wui-layout-sidebar-inset, 0px) + 24px)',
            backgroundImage:
              'radial-gradient(circle at 20% 25%, color-mix(in srgb, var(--wui-color-accent) 22%, transparent), transparent 55%), radial-gradient(color-mix(in srgb, var(--wui-color-border) 80%, transparent) 1px, transparent 1px)',
            backgroundSize: '100% 100%, 20px 20px'
          }"
        >
          <div
            class="max-w-xs rounded-xl border border-(--wui-color-border) bg-(--wui-color-surface)/90 p-4 text-center shadow-sm backdrop-blur-md"
          >
            <p class="m-0 text-sm font-medium">Full-bleed canvas</p>
            <p class="mt-1 mb-0 text-xs text-(--wui-color-text-secondary)">
              The background extends behind the floating sidebar, while this card centers in the unobstructed area via
              <code>--wui-layout-sidebar-inset</code>.
            </p>
          </div>
        </div>
      </web-ui-layout>
    </div>
    <div class="flex flex-wrap items-center gap-3 text-sm text-(--wui-color-text-secondary)">
      <web-ui-button @click="overlay = !overlay">
        {{ overlay ? 'Disable sidebar-overlay' : 'Enable sidebar-overlay' }}
      </web-ui-button>
      <span>sidebar-overlay: {{ overlay ? 'true' : 'false' }} · width: {{ collapsed ? '60px' : width }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const overlay = ref(true)
const collapsed = ref(false)
const width = ref('220px')
const open = ref(false)
</script>
