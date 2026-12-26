<script setup lang="ts">
import { ciSettingsFuture } from '@greypan/icons/ci'
import { iconParkOutlineGamePs, iconParkOutlinePuzzle } from '@greypan/icons/icon-park-outline'
import { lucideGalleryVerticalEnd, lucideGraphStar } from '@greypan/icons/lucide'
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import PressDrawIcon from '@/components/press-draw-icon/index.vue'
import { prefetchRouteIntent } from '@/router/prefetch'
import { queryClient } from '@/router/query-client'

type NavKey = 'library' | 'gallery' | 'map' | 'extensions'

defineProps<{ collapsed?: boolean; mobile?: boolean; trafficLightInset?: boolean }>()

const emit = defineEmits<{
  navigate: [key: NavKey]
  openSettings: []
}>()

const route = useRoute()
const router = useRouter()

const navItems = computed(
  () =>
    [
      { key: 'library', label: '资源库', path: '/library', icon: iconParkOutlineGamePs, noDraw: true },
      { key: 'gallery', label: '画廊', path: '/gallery', icon: lucideGalleryVerticalEnd, noDraw: false },
      { key: 'map', label: '星图', path: '/map', icon: lucideGraphStar, noDraw: false },
      { key: 'extensions', label: '扩展中心', path: '/extensions', icon: iconParkOutlinePuzzle, noDraw: false }
    ] as const
)

/*
 * 底色不参与过渡：hover / active / selected 之间直接切换。不写 transition-all 也是这个
 * 理由的延伸——ring 由 global.css 绘制，outline-color 的初始计算值是 currentcolor，
 * 全属性过渡会把它从深色文字色补间到浅蓝，Tab 过去时边缘先黑一下再变蓝。
 */
const navItemClass =
  'flex items-center gap-2 w-full min-w-9 min-h-9 px-2.5 border-0 rounded-full cursor-pointer text-left text-(--wui-color-text) [--wui-icon-color:var(--wui-color-accent)] active:bg-(--wui-color-state-layer-active) data-[active=true]:bg-(--wui-color-surface-control) data-[active=true]:hover:bg-[color-mix(in_srgb,var(--wui-color-surface-control)_95%,var(--wui-color-text))] data-[active=true]:active:bg-[color-mix(in_srgb,var(--wui-color-surface-control)_85%,var(--wui-color-text))] dark:data-[active=true]:bg-white/8 dark:data-[active=true]:hover:bg-white/11 dark:data-[active=true]:active:bg-white/15'

function selectNav(item: (typeof navItems.value)[number]) {
  emit('navigate', item.key)
  if (route.path !== item.path) void router.push(item.path)
}

// 意图预取：hover / focus / touchstart 时提前下载目标页 chunk 并预热数据，不触发顶部进度。
function prefetchNav(path: string) {
  prefetchRouteIntent(router, queryClient, path)
}
</script>

<template>
  <div
    class="relative z-20 flex h-full select-none flex-col"
    :class="[mobile ? 'p-0' : 'px-2 pt-2 pb-1.5', { 'pt-10': trafficLightInset }]"
    :data-traffic-light-inset="trafficLightInset ? 'true' : undefined"
    data-app-nav
    aria-label="应用导航"
  >
    <nav class="grid gap-1 mb-1" aria-label="主导航">
      <button
        v-for="item in navItems"
        :key="item.key"
        type="button"
        :class="[
          navItemClass,
          route.path === item.path
            ? ''
            : 'hover:bg-(--wui-color-state-layer-hover) focus-visible:bg-(--wui-color-state-layer-hover)'
        ]"
        :data-active="route.path === item.path"
        :aria-current="route.path === item.path ? 'page' : undefined"
        :aria-label="item.label"
        @click="selectNav(item)"
        @mouseenter="prefetchNav(item.path)"
        @focus="prefetchNav(item.path)"
        @touchstart.passive="prefetchNav(item.path)"
      >
        <web-ui-tooltip portal placement="right" :content="collapsed ? item.label : ''" :disabled="!collapsed">
          <PressDrawIcon :no-draw="item.noDraw">
            <web-ui-icon :icon="item.icon" :size="18" />
          </PressDrawIcon>
        </web-ui-tooltip>
        <span v-if="!collapsed" class="text-sm whitespace-nowrap overflow-hidden">{{ item.label }}</span>
      </button>
    </nav>

    <div role="separator" class="mt-auto mb-2 h-px shrink-0 bg-(--interweave-divider)" />
    <button
      type="button"
      :class="[
        navItemClass,
        'hover:bg-(--wui-color-state-layer-hover) focus-visible:bg-(--wui-color-state-layer-hover)'
      ]"
      aria-label="设置"
      @click="emit('openSettings')"
    >
      <web-ui-tooltip portal placement="right" content="设置" :disabled="!collapsed">
        <PressDrawIcon>
          <web-ui-icon :icon="ciSettingsFuture" :size="18" />
        </PressDrawIcon>
      </web-ui-tooltip>
      <span v-if="!collapsed" class="text-sm whitespace-nowrap overflow-hidden">设置</span>
    </button>
  </div>
</template>
