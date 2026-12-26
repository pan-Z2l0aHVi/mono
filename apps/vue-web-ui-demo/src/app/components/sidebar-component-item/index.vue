<script setup lang="ts">
import { isComponentGroupActive, isNavActive, type NavItem } from '@greypan/doc-demo-kit'
import { findComponentRoute } from '@greypan/doc-demo-kit/web-ui-catalog'
import { lucideChevronRight } from '@greypan/icons/lucide'
import type { WebUiCollapse, WebUiEvent } from '@greypan/web-ui'
import { computed } from 'vue'

import { DEMO_FOCUS_RING_INSET_CLASS } from '@/app/focus-ring'

import AppRouterLink from '../app-router-link/index.vue'
import SidebarNavLink from '../sidebar-nav-link/index.vue'

const props = defineProps<{
  item: NavItem
  pathname: string
  collapsed: boolean
  expanded: boolean
  itemClass: string
}>()

const emit = defineEmits<{
  toggle: [path: string, open: boolean]
  navigate: []
}>()

const subdocs = computed(() => findComponentRoute(props.item.path)?.subdocs ?? [])
const isLinkActive = computed(() => isNavActive(props.pathname, props.item.path))
const isRowActive = computed(
  () => isLinkActive.value || (!props.expanded && isComponentGroupActive(props.pathname, props.item.path))
)

const rowClass = computed(
  () =>
    `${props.itemClass} w-full min-w-0 justify-between pr-1.5` +
    (isRowActive.value ? '' : ' hover:bg-(--wui-color-state-layer-hover)')
)

const arrowClass = computed(() => [
  'shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none',
  props.expanded ? 'rotate-90' : ''
])

function onOpenChange(event: WebUiEvent<WebUiCollapse, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  emit('toggle', props.item.path, event.detail.open)
}
</script>

<template>
  <SidebarNavLink
    v-if="subdocs.length === 0 || collapsed"
    :to="item.path"
    :label="item.label"
    :active="collapsed ? isComponentGroupActive(pathname, item.path) : isNavActive(pathname, item.path)"
    :collapsed="collapsed"
    :item-class="itemClass"
    @navigate="emit('navigate')"
  />
  <div v-else class="min-w-0" :data-nav-group="item.path">
    <div :class="rowClass" :data-active="isRowActive">
      <AppRouterLink
        :to="item.path"
        :class="[
          DEMO_FOCUS_RING_INSET_CLASS,
          'flex min-w-0 flex-1 items-center min-h-9 text-left text-(--wui-color-text)'
        ]"
        :aria-current="isLinkActive ? 'page' : undefined"
        :aria-label="item.label"
        @click="emit('navigate')"
      >
        <span class="min-w-0 flex-1 truncate text-sm">{{ item.label }}</span>
      </AppRouterLink>
      <button
        type="button"
        :class="[
          DEMO_FOCUS_RING_INSET_CLASS,
          'flex size-7 shrink-0 items-center justify-center rounded-full border-0 bg-transparent text-(--wui-color-text-secondary) hover:bg-(--wui-color-state-layer-active)'
        ]"
        :aria-expanded="expanded"
        :aria-label="expanded ? `收起 ${item.label} 子菜单` : `展开 ${item.label} 子菜单`"
        @click="emit('toggle', item.path, !expanded)"
      >
        <web-ui-icon :icon="lucideChevronRight" :size="15" :class="arrowClass"></web-ui-icon>
      </button>
    </div>
    <web-ui-collapse class="w-full min-w-0" :open="expanded" @open-change="onOpenChange">
      <div slot="content" class="w-full min-w-0 pt-1">
        <div class="grid min-w-0 grid-cols-1 gap-1 pl-3">
          <SidebarNavLink
            v-for="sub in subdocs"
            :key="sub.path"
            :to="sub.path"
            :label="sub.title"
            :active="isNavActive(pathname, sub.path)"
            :collapsed="false"
            :item-class="itemClass"
            @navigate="emit('navigate')"
          />
        </div>
      </div>
    </web-ui-collapse>
  </div>
</template>
