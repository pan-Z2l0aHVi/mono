<script setup lang="ts">
import appScrollbarsOptions from '@greypan/app-scrollbars'
import { lucideShapes } from '@greypan/icons/lucide'
import type { WebUiDrawer, WebUiEvent } from '@greypan/web-ui'
import { OverlayScrollbarsComponent } from 'overlayscrollbars-vue'
import { Virtualizer } from 'virtua/vue'
import { computed } from 'vue'

import ResourceRow from '@/components/resource-row/index.vue'
import ResourceTag from '@/components/resource-tag/index.vue'
import { useLongPressClickGuard } from '@/composables/use-long-press-click-guard'
import { useOverlayScrollbarsViewport } from '@/composables/use-overlay-scrollbars-viewport'
import type { MapDrawerMode } from '@/pages/map/-utils/map-session'
import type { CooccurringTagDTO } from '@/services/library'
import type { ResourceView } from '@/stores/library'
import { hasActiveTextSelection, primarySource } from '@/utils/library/presentation'
import { resourceDialogScrollbarFocusClass } from '@/utils/library/resource-dialog-styles'

export type { MapDrawerMode }

const props = defineProps<{
  open: boolean
  mode: MapDrawerMode | null
  mobile: boolean
  loading: boolean
  resources: ResourceView[]
  total: number
  cooccurringTags: readonly CooccurringTagDTO[]
  activeResourceId: string | null
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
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
const resourceSectionTitle = computed(() =>
  props.mode?.kind === 'bridge' ? '共同资源' : props.mode?.kind === 'untagged' ? '未分类资源' : '关联资源'
)
const noopEditorRef = () => {}
const {
  onPointerDown: handleListPointerDown,
  onPointerMove: handleListPointerMove,
  onPointerUp: handleListPointerUp,
  onPointerCancel: handleListPointerCancel,
  consumeSuppressedClick
} = useLongPressClickGuard()

function handleRowSelect(resource: ResourceView) {
  if (consumeSuppressedClick() || hasActiveTextSelection()) return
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
        <span
          class="min-w-0 truncate text-title leading-[var(--wui-line-height-tight,1.2)] font-semibold text-(--wui-color-text)"
        >
          {{ mode.tagName }}
        </span>
        <web-ui-tooltip content="在资源库中查看">
          <web-ui-button
            icon
            aria-label="在资源库中查看"
            class="[--wui-button-cursor:pointer]"
            data-testid="map-drawer-open-library"
            @click="emit('openInLibrary', mode.tagName)"
          >
            <web-ui-icon :icon="lucideShapes" />
          </web-ui-button>
        </web-ui-tooltip>
      </template>

      <template v-else-if="mode?.kind === 'bridge'">
        <span
          class="min-w-0 truncate text-title leading-[var(--wui-line-height-tight,1.2)] font-semibold text-(--wui-color-text)"
        >
          {{ mode.tagAName }} × {{ mode.tagBName }}
        </span>
      </template>

      <template v-else-if="mode?.kind === 'untagged'">
        <span
          class="min-w-0 truncate text-title leading-[var(--wui-line-height-tight,1.2)] font-semibold text-(--wui-color-text)"
        >
          未分类资源
        </span>
      </template>
    </div>

    <div
      class="map-drawer-body flex h-full flex-col overflow-hidden text-left text-[length:var(--wui-font-size,14px)] leading-[1.4] text-(--wui-color-text)"
    >
      <!-- 关联标签 iOS 卡片 -->
      <template v-if="mode?.kind === 'tag' && cooccurringTags.length > 0">
        <p class="mx-3.5 mt-4 mb-1.5 shrink-0 text-xs text-(--wui-color-text-secondary)">关联标签</p>
        <div class="shrink-0 overflow-hidden rounded-[18px] bg-(--wui-color-surface) px-4 py-3">
          <div class="flex flex-wrap gap-2">
            <ResourceTag
              v-for="tag in cooccurringTags"
              :key="tag.tag_id"
              interactive
              :name="tag.name"
              :color="tag.color"
              :count="tag.resource_count"
              @click="emit('switchTag', tag.tag_id)"
            />
          </div>
        </div>
      </template>

      <!-- 资源列表 iOS 卡片 -->
      <p
        class="mx-3.5 mb-1.5 flex shrink-0 items-center justify-between text-xs text-(--wui-color-text-secondary)"
        :class="mode?.kind === 'tag' && cooccurringTags.length > 0 ? 'mt-4' : 'mt-0'"
      >
        <span>{{ resourceSectionTitle }}</span>
        <span class="shrink-0">{{ total }} 项</span>
      </p>

      <div
        v-if="loading && resources.length === 0"
        class="flex min-h-0 flex-1 items-center justify-center rounded-[18px] bg-(--wui-color-surface) py-12"
      >
        <span class="text-xs text-(--wui-color-text-secondary)">正在加载资源…</span>
      </div>

      <div
        v-else-if="resources.length === 0"
        class="flex min-h-0 flex-1 items-center justify-center rounded-[18px] bg-(--wui-color-surface) py-10"
      >
        <web-ui-empty title="暂无关联资源" description="当前主题下还没有可展示的资源。" :size="56" />
      </div>

      <OverlayScrollbarsComponent
        v-else
        :options="appScrollbarsOptions"
        :class="[
          'min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-[18px] bg-(--wui-color-surface) p-1.5 [--app-scrollbar-padding-axis:12px]',
          resourceDialogScrollbarFocusClass
        ]"
        @os-initialized="handleListScrollbarsInitialized"
        @os-destroyed="handleListScrollbarsDestroyed"
        @pointerdown.capture="handleListPointerDown"
        @pointermove.capture="handleListPointerMove"
        @pointerup.capture="handleListPointerUp"
        @pointercancel.capture="handleListPointerCancel"
      >
        <Virtualizer
          :key="listScrollRef ? 'os-viewport' : 'fallback'"
          :data="resources"
          :item-size="72"
          :buffer-size="256"
          :ssr-count="16"
          :scroll-ref="listScrollRef"
          role="listbox"
          aria-label="星图关联资源列表"
          data-testid="map-drawer-resource-grid"
          @contextmenu.prevent
        >
          <template #default="{ item: resource, index }">
            <div
              :key="resource.id"
              class="map-drawer-row min-w-0"
              :class="index === resources.length - 1 ? 'pb-0' : 'pb-1'"
            >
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
