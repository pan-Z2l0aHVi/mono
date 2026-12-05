<script setup lang="ts">
import appScrollbarsOptions from '@greypan/app-scrollbars'
import type { WebUiDrawer, WebUiEvent } from '@greypan/web-ui'
import { lucideShapes } from '@greypan/web-ui/icons'
import { OverlayScrollbarsComponent } from 'overlayscrollbars-vue'
import { Virtualizer } from 'virtua/vue'
import { computed } from 'vue'

import { hasActiveTextSelection, primarySource, tagClass } from '@/components/library/presentation'
import { resourceDialogScrollbarFocusClass } from '@/components/library/resourceDialogStyles'
import ResourceRow from '@/components/library/ResourceRow.vue'
import type { MapDrawerMode } from '@/components/map/mapSession'
import { MonoDigits } from '@/components/mono-digits'
import { useOverlayScrollbarsViewport } from '@/composables/useOverlayScrollbarsViewport'
import type { TagNodeDTO } from '@/services/library'
import type { ResourceView } from '@/stores/library'

export type { MapDrawerMode }

const props = defineProps<{
  open: boolean
  mode: MapDrawerMode | null
  mobile: boolean
  loading: boolean
  loadingMore: boolean
  resources: ResourceView[]
  total: number
  hasMore: boolean
  cooccurringTags: readonly TagNodeDTO[]
  activeResourceId: string | null
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  loadMore: []
  selectResource: [resource: ResourceView]
  contextmenuResource: [resource: ResourceView, event: MouseEvent]
  thumbnailPreview: [resource: ResourceView]
  switchTag: [tagId: string]
  openInLibrary: [tagName: string]
}>()

const placement = computed(() => (props.mobile ? 'bottom' : 'right'))
const {
  viewport: listScrollRef,
  onInitialized: handleListScrollbarsInitialized,
  onDestroyed: handleListScrollbarsDestroyed
} = useOverlayScrollbarsViewport()
const resourceSectionTitle = computed(() => {
  if (props.mode?.kind === 'bridge') return '共同资源'
  if (props.mode?.kind === 'unconnected') return '未标记资源'
  return '关联资源'
})
const noopEditorRef = () => {}

function handleRowSelect(resource: ResourceView) {
  if (hasActiveTextSelection()) return
  emit('selectResource', resource)
}

function handleOpenChange(event: WebUiEvent<WebUiDrawer, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  emit('update:open', event.detail.open)
}
</script>

<template>
  <web-ui-drawer
    page-shift
    :open="open"
    controlled
    fullable
    :draggable="true"
    :placement="placement"
    class="[--wui-drawer-width:420px] [--wui-drawer-content-padding-top:0px] mobile:[--wui-drawer-height:85vh] mobile:[--wui-drawer-inset:0px]"
    data-testid="map-resource-drawer"
    @open-change="handleOpenChange"
  >
    <div slot="header" class="flex w-full min-w-0 items-center justify-between gap-2">
      <template v-if="mode?.kind === 'tag'">
        <span class="min-w-0 truncate text-base font-semibold text-(--wui-color-text)">
          {{ mode.tagName }}
        </span>
        <web-ui-tooltip content="在资源库中查看">
          <web-ui-button
            icon
            variant="glass"
            aria-label="在资源库中查看"
            data-testid="map-drawer-open-library"
            @click="emit('openInLibrary', mode.tagName)"
          >
            <web-ui-icon :icon="lucideShapes" />
          </web-ui-button>
        </web-ui-tooltip>
      </template>

      <template v-else-if="mode?.kind === 'bridge'">
        <span class="min-w-0 truncate text-base font-semibold text-(--wui-color-text)">
          {{ mode.tagAName }} × {{ mode.tagBName }}
        </span>
      </template>

      <template v-else-if="mode?.kind === 'unconnected'">
        <span class="min-w-0 truncate text-base font-semibold text-(--wui-color-text)">未标记资源</span>
      </template>
    </div>

    <div
      class="map-drawer-body flex h-full flex-col overflow-hidden text-left font-[system-ui,sans-serif] text-[length:var(--wui-font-size,14px)] leading-[1.4] text-(--wui-color-text,#1c1c1e)"
    >
      <!-- 关联标签 iOS 卡片 -->
      <template v-if="mode?.kind === 'tag' && cooccurringTags.length > 0">
        <p class="mx-3.5 mt-4 mb-1.5 shrink-0 text-xs text-[#777780] dark:text-(--wui-color-text-secondary)">
          关联标签
        </p>
        <div class="shrink-0 overflow-hidden rounded-[18px] bg-(--wui-color-surface,#fff) px-[15px] py-3">
          <div class="flex flex-wrap gap-2">
            <button
              v-for="tag in cooccurringTags"
              :key="tag.tag_id"
              type="button"
              class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border-0 px-2.5 py-1 text-xs font-medium transition-opacity hover:opacity-85"
              :class="tagClass(tag.color)"
              @click="emit('switchTag', tag.tag_id)"
            >
              <span>{{ tag.name }}</span>
              <span class="opacity-65 tabular-nums">{{ tag.resource_count }}</span>
            </button>
          </div>
        </div>
      </template>

      <!-- 资源列表 iOS 卡片（固定头部与底部，卡片内部滚动铺满 drawer） -->
      <p
        class="mx-3.5 mb-1.5 flex shrink-0 items-center justify-between text-xs text-[#777780] dark:text-(--wui-color-text-secondary)"
        :class="mode?.kind === 'tag' && cooccurringTags.length > 0 ? 'mt-4' : 'mt-0'"
      >
        <span>{{ resourceSectionTitle }}</span>
        <span class="shrink-0"><MonoDigits :text="`${total} 项`" /></span>
      </p>

      <div
        v-if="loading && resources.length === 0"
        class="flex min-h-0 flex-1 items-center justify-center rounded-[18px] bg-(--wui-color-surface,#fff) py-12"
      >
        <span class="text-xs text-[#777780] dark:text-(--wui-color-text-secondary)">正在加载资源…</span>
      </div>

      <div
        v-else-if="resources.length === 0"
        class="flex min-h-0 flex-1 items-center justify-center rounded-[18px] bg-(--wui-color-surface,#fff) py-10"
      >
        <web-ui-empty title="暂无关联资源" description="当前主题下还没有可展示的资源。" :size="56" />
      </div>

      <OverlayScrollbarsComponent
        v-else
        :options="appScrollbarsOptions"
        :class="[
          'min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-[18px] bg-(--wui-color-surface,#fff) p-1.5 [--app-scrollbar-padding-axis:12px]',
          resourceDialogScrollbarFocusClass
        ]"
        @os-initialized="handleListScrollbarsInitialized"
        @os-destroyed="handleListScrollbarsDestroyed"
      >
        <Virtualizer
          :key="listScrollRef ? 'os-viewport' : 'fallback'"
          :data="resources"
          :item-size="72"
          :buffer-size="256"
          :ssr-count="16"
          :scroll-ref="listScrollRef"
          role="listbox"
          aria-label="图谱关联资源列表"
          data-testid="map-drawer-resource-grid"
          @contextmenu.prevent
        >
          <template #default="{ item: resource, index }">
            <div :key="resource.id" class="map-drawer-row min-w-0 pb-1">
              <ResourceRow
                :resource="resource"
                :index="index"
                :total="total"
                :media-url="primarySource(resource)?.mediaUrl ?? null"
                :thumbnail-url="primarySource(resource)?.thumbnailUrl ?? null"
                :active="resource.id === activeResourceId"
                :checked="false"
                :checked-above="false"
                :checked-below="false"
                :selection-mode="false"
                :editing-name-key="null"
                :editor-ref="noopEditorRef"
                :tabbable="index === 0"
                @select="handleRowSelect"
                @contextmenu="(res, ev) => emit('contextmenuResource', res, ev)"
                @thumbnail-preview="emit('thumbnailPreview', $event)"
              />
            </div>
          </template>
        </Virtualizer>
      </OverlayScrollbarsComponent>
    </div>
  </web-ui-drawer>
</template>
