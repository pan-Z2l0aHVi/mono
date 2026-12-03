<script setup lang="ts">
import { findComponentRoute, isComponentGroupActive, isNavActive, type NavItem } from '@greypan/doc-demo-kit'
import type { WebUiCollapse, WebUiEvent } from '@greypan/web-ui'
import { lucideChevronRight } from '@greypan/web-ui/icons'
import { computed } from 'vue'

import SidebarNavLink from './sidebar-nav-link.vue'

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

const arrowClass = computed(() => [
  'transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none',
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
  <div v-else class="grid gap-1 min-w-0" :data-nav-group="item.path">
    <div class="flex items-center gap-1 min-w-0">
      <SidebarNavLink
        :to="item.path"
        :label="item.label"
        :active="isNavActive(pathname, item.path)"
        :collapsed="false"
        :item-class="itemClass"
        extra-class="min-w-0 flex-1"
        @navigate="emit('navigate')"
      />
      <button
        type="button"
        class="flex size-8 shrink-0 items-center justify-center rounded-full border-0 bg-transparent text-(--wui-color-text-secondary) hover:bg-[#1b1b30]/6 dark:hover:bg-white/10 cursor-pointer"
        :aria-expanded="expanded"
        :aria-label="expanded ? `收起 ${item.label} 子菜单` : `展开 ${item.label} 子菜单`"
        @click="emit('toggle', item.path, !expanded)"
      >
        <web-ui-icon :icon="lucideChevronRight" :size="15" :class="arrowClass"></web-ui-icon>
      </button>
    </div>
    <web-ui-collapse class="w-full min-w-0" :open="expanded" @open-change="onOpenChange">
      <div slot="content" class="w-full min-w-0">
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
