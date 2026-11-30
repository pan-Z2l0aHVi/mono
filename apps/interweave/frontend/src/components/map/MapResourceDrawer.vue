<script setup lang="ts">
import type { WebUiDrawer, WebUiEvent } from '@greypan/web-ui'
import { lucideExternalLink, lucideInbox } from '@greypan/web-ui/icons'
import { computed } from 'vue'

import { primarySource, tagClass } from '@/components/library/presentation'
import ResourceRow from '@/components/library/ResourceRow.vue'
import { MonoDigits } from '@/components/mono-digits'
import type { TagNodeDTO } from '@/services/library'
import type { ResourceView, TagColor } from '@/stores/library'

export type MapDrawerMode =
  | { kind: 'tag'; tagId: string; tagName: string; tagColor: TagColor }
  | {
      kind: 'bridge'
      tagAId: string
      tagAName: string
      tagAColor: TagColor
      tagBId: string
      tagBName: string
      tagBColor: TagColor
    }
  | { kind: 'unconnected' }

const props = defineProps<{
  open: boolean
  mode: MapDrawerMode | null
  mobile: boolean
  loading: boolean
  loadingMore: boolean
  resources: readonly ResourceView[]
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
const resourceSectionTitle = computed(() => {
  if (props.mode?.kind === 'bridge') return '共同资源'
  if (props.mode?.kind === 'unconnected') return '未标记资源'
  return '关联资源'
})
const noopEditorRef = () => {}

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
    :draggable="mobile || undefined"
    :placement="placement"
    class="[--wui-drawer-width:420px] mobile:[--wui-drawer-height:85vh] mobile:[--wui-drawer-inset:0px]"
    data-testid="map-resource-drawer"
    @open-change="handleOpenChange"
  >
    <div slot="header" class="flex min-w-0 items-center gap-2 pr-2">
      <template v-if="mode?.kind === 'tag'">
        <span
          class="inline-flex max-w-[200px] items-center truncate rounded-lg px-2.5 py-0.5 text-sm font-semibold"
          :class="tagClass(mode.tagColor)"
        >
          {{ mode.tagName }}
        </span>
        <span class="shrink-0 text-xs text-[#777780] dark:text-(--wui-color-text-secondary)">
          <MonoDigits :text="`${total} 项`" />
        </span>
      </template>

      <template v-else-if="mode?.kind === 'bridge'">
        <span
          class="inline-flex max-w-[120px] items-center truncate rounded-lg px-2 py-0.5 text-xs font-semibold"
          :class="tagClass(mode.tagAColor)"
        >
          {{ mode.tagAName }}
        </span>
        <span class="text-xs text-[#777780]">×</span>
        <span
          class="inline-flex max-w-[120px] items-center truncate rounded-lg px-2 py-0.5 text-xs font-semibold"
          :class="tagClass(mode.tagBColor)"
        >
          {{ mode.tagBName }}
        </span>
        <span class="shrink-0 text-xs text-[#777780] dark:text-(--wui-color-text-secondary)">
          <MonoDigits :text="`${total} 项`" />
        </span>
      </template>

      <template v-else-if="mode?.kind === 'unconnected'">
        <web-ui-icon :icon="lucideInbox" class="text-base text-[#777780]" />
        <span class="truncate text-base font-semibold">未标记资源</span>
        <span class="shrink-0 text-xs text-[#777780] dark:text-(--wui-color-text-secondary)">
          <MonoDigits :text="`${total} 项`" />
        </span>
      </template>
    </div>

    <div
      class="map-drawer-body flex min-h-full flex-col pb-4 text-left font-[system-ui,sans-serif] text-[length:var(--wui-font-size,14px)] leading-[1.4] text-(--wui-color-text,#1c1c1e)"
    >
      <!-- 顶部快捷操作（保持 web-ui-button 默认尺寸） -->
      <div v-if="mode?.kind === 'tag'" class="mb-1 pt-1">
        <web-ui-button
          full
          variant="secondary"
          data-testid="map-drawer-open-library"
          @click="emit('openInLibrary', mode.tagName)"
        >
          <web-ui-icon slot="prefix" :icon="lucideExternalLink" />
          在资料库中查看
        </web-ui-button>
      </div>

      <!-- 关联标签 iOS 卡片 -->
      <template v-if="mode?.kind === 'tag' && cooccurringTags.length > 0">
        <p class="mx-3.5 mt-4 mb-1.5 text-xs text-[#777780] dark:text-(--wui-color-text-secondary)">关联标签</p>
        <div class="overflow-hidden rounded-[18px] bg-(--wui-color-surface,#fff) px-[15px] py-3">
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

      <!-- 资源列表 iOS 卡片（按容器宽度动态网格分列，单项最小宽度 320px） -->
      <p
        class="mx-3.5 mt-4 mb-1.5 flex items-center justify-between text-xs text-[#777780] dark:text-(--wui-color-text-secondary)"
      >
        <span>{{ resourceSectionTitle }}</span>
        <MonoDigits :text="`${total} 项`" />
      </p>

      <div
        v-if="loading && resources.length === 0"
        class="flex items-center justify-center rounded-[18px] bg-(--wui-color-surface,#fff) py-12"
      >
        <span class="text-xs text-[#777780] dark:text-(--wui-color-text-secondary)">正在加载资源…</span>
      </div>

      <div
        v-else-if="resources.length === 0"
        class="flex items-center justify-center rounded-[18px] bg-(--wui-color-surface,#fff) py-10"
      >
        <web-ui-empty title="暂无资源" description="当前筛选条件下没有可展示的资源。" :size="56" />
      </div>

      <template v-else>
        <div
          class="map-drawer-grid overflow-hidden rounded-[18px] bg-(--wui-color-surface,#fff) p-1.5"
          role="listbox"
          aria-label="图谱关联资源列表"
          data-testid="map-drawer-resource-grid"
          @contextmenu.prevent
        >
          <div v-for="(resource, index) in resources" :key="resource.id" class="map-drawer-row min-w-0">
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
              @select="emit('selectResource', $event)"
              @contextmenu="(res, ev) => emit('contextmenuResource', res, ev)"
              @thumbnail-preview="emit('thumbnailPreview', $event)"
            />
          </div>
        </div>

        <div v-if="hasMore" class="mt-4 flex justify-center">
          <web-ui-button
            full
            variant="secondary"
            :loading="loadingMore"
            data-testid="map-drawer-load-more"
            @click="emit('loadMore')"
          >
            加载更多
          </web-ui-button>
        </div>
      </template>
    </div>
  </web-ui-drawer>
</template>

<style scoped>
.map-drawer-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr));
  gap: 4px 12px;
}
</style>
