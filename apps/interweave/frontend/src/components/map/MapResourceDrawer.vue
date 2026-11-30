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
const noopEditorRef = () => {}

function handleOpenChange(event: WebUiEvent<WebUiDrawer, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  emit('update:open', event.detail.open)
}
</script>

<template>
  <web-ui-drawer
    :open="open"
    controlled
    :placement="placement"
    class="[--wui-drawer-size:min(440px,92vw)]"
    data-testid="map-resource-drawer"
    @open-change="handleOpenChange"
  >
    <div slot="header" class="flex min-w-0 items-center gap-2 pr-2">
      <template v-if="mode?.kind === 'tag'">
        <span
          class="inline-flex max-w-[200px] items-center truncate rounded-lg px-2.5 py-0.5 text-sm font-medium"
          :class="tagClass(mode.tagColor)"
        >
          {{ mode.tagName }}
        </span>
        <span class="shrink-0 text-xs text-[#8a8a94] dark:text-(--wui-color-text-secondary)">
          <MonoDigits :text="`${total} 项`" />
        </span>
      </template>

      <template v-else-if="mode?.kind === 'bridge'">
        <span
          class="inline-flex max-w-[120px] items-center truncate rounded-lg px-2 py-0.5 text-xs font-medium"
          :class="tagClass(mode.tagAColor)"
        >
          {{ mode.tagAName }}
        </span>
        <span class="text-xs text-[#8a8a94]">×</span>
        <span
          class="inline-flex max-w-[120px] items-center truncate rounded-lg px-2 py-0.5 text-xs font-medium"
          :class="tagClass(mode.tagBColor)"
        >
          {{ mode.tagBName }}
        </span>
        <span class="shrink-0 text-xs text-[#8a8a94] dark:text-(--wui-color-text-secondary)">
          <MonoDigits :text="`${total} 项`" />
        </span>
      </template>

      <template v-else-if="mode?.kind === 'unconnected'">
        <web-ui-icon :icon="lucideInbox" class="text-base text-[#8a8a94]" />
        <span class="truncate text-sm font-medium">未标记资源</span>
        <span class="shrink-0 text-xs text-[#8a8a94] dark:text-(--wui-color-text-secondary)">
          <MonoDigits :text="`${total} 项`" />
        </span>
      </template>
    </div>

    <div class="flex h-full flex-col gap-4">
      <!-- 顶部操作区：在资料库中查看 + 共现标签快切 -->
      <div v-if="mode?.kind === 'tag'" class="flex flex-col gap-3">
        <div class="flex items-center justify-between gap-2">
          <web-ui-button
            size="sm"
            variant="secondary"
            data-testid="map-drawer-open-library"
            @click="emit('openInLibrary', mode.tagName)"
          >
            <web-ui-icon slot="prefix" :icon="lucideExternalLink" />
            在资料库中查看
          </web-ui-button>
        </div>

        <div v-if="cooccurringTags.length > 0" class="flex flex-col gap-1.5">
          <div class="text-[11px] font-medium text-[#8a8a94] dark:text-(--wui-color-text-secondary)">关联标签</div>
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="tag in cooccurringTags"
              :key="tag.tag_id"
              type="button"
              class="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium transition-opacity hover:opacity-85"
              :class="tagClass(tag.color)"
              @click="emit('switchTag', tag.tag_id)"
            >
              <span>{{ tag.name }}</span>
              <span class="opacity-65 tabular-nums">{{ tag.resource_count }}</span>
            </button>
          </div>
        </div>
      </div>

      <!-- 资源列表 -->
      <div v-if="loading && resources.length === 0" class="flex flex-1 items-center justify-center py-12">
        <span class="text-xs text-[#8a8a94] dark:text-(--wui-color-text-secondary)">正在加载资源…</span>
      </div>

      <div v-else-if="resources.length === 0" class="flex flex-1 items-center justify-center py-12">
        <web-ui-empty title="暂无资源" description="当前筛选条件下没有可展示的资源。" :size="56" />
      </div>

      <div v-else class="flex flex-col gap-1 pb-4" role="listbox" aria-label="图谱关联资源列表">
        <ResourceRow
          v-for="(resource, index) in resources"
          :key="resource.id"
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

        <div v-if="hasMore" class="mt-3 flex justify-center">
          <web-ui-button
            size="sm"
            variant="secondary"
            :loading="loadingMore"
            data-testid="map-drawer-load-more"
            @click="emit('loadMore')"
          >
            加载更多
          </web-ui-button>
        </div>
      </div>
    </div>
  </web-ui-drawer>
</template>
