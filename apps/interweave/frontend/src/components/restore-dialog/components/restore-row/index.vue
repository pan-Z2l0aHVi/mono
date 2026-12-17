<script setup lang="ts">
import { lucideFolderOpen, lucideLink, radixIconsReset } from '@greypan/web-ui/icons'
import { computed } from 'vue'

import { MonoDigits } from '@/components/mono-digits'
import ResourceThumbnail from '@/components/resource-thumbnail/index.vue'
import type { ResourceKind, ResourceSourceView } from '@/stores/library'
import { formatListJoin } from '@/utils/library/presentation'
import { resourceDialogRowClass } from '@/utils/library/resource-dialog-styles'
import type { LibraryRestoreQueueItem } from '@/utils/library/restore'

const props = defineProps<{
  item: LibraryRestoreQueueItem
  pending: boolean
  location: string
  preview?: { kind: ResourceKind; mediaUrl: string | null; thumbnailUrl?: string | null }
  source: ResourceSourceView | null
  locked: boolean
  active: boolean
  candidateCount: number
  matchReasons: string[]
  isLast?: boolean
}>()
const emit = defineEmits<{ prepare: []; cancelPrepare: []; chooseCandidates: []; previewThumbnail: [] }>()

const locationPrefix = computed(() => {
  if (!props.pending) return '新位置：'
  return props.item.kind === 'url' ? '原链接：' : '原位置：'
})
const formattedMatchReasons = computed(() => formatListJoin(props.matchReasons))
const candidateButtonText = computed(() =>
  props.pending ? `共 ${props.candidateCount} 个候选，选择文件` : `共 ${props.candidateCount} 个候选，切换文件`
)
const actionTooltip = computed(() => (props.pending ? '手动选取' : '撤回'))
const actionAriaLabel = computed(() =>
  props.pending ? `手动选择 ${props.item.resourceTitle}` : `撤回 ${props.item.resourceTitle}`
)
/** 已找到的图像资源拿得到高清 mediaUrl：缩略图升级为可点开的预览入口，与导入弹窗同一交互。 */
const previewedImage = computed(() => {
  if (props.pending || props.preview?.kind !== 'image') return null
  return props.preview.mediaUrl ? props.preview : null
})
</script>

<template>
  <div
    data-dialog-row
    :data-restoring="active ? 'true' : undefined"
    :class="[
      resourceDialogRowClass,
      isLast ? 'after:hidden' : '',
      active ? 'bg-[color-mix(in_srgb,var(--wui-color-accent)_6%,transparent)]' : ''
    ]"
  >
    <button
      v-if="previewedImage"
      data-queue-thumbnail
      type="button"
      class="grid size-10 shrink-0 cursor-zoom-in place-items-center overflow-hidden rounded-[10px] p-0 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-(--wui-color-focus-ring)"
      :aria-label="`预览 ${item.resourceTitle}`"
      aria-haspopup="dialog"
      @click="emit('previewThumbnail')"
    >
      <ResourceThumbnail
        :kind="previewedImage.kind"
        :source="source"
        :media-url="previewedImage.mediaUrl"
        :thumbnail-url="previewedImage.thumbnailUrl ?? null"
      />
    </button>
    <ResourceThumbnail
      v-else
      data-queue-thumbnail
      :kind="!pending && preview ? preview.kind : item.resourceKind"
      :source="pending ? (item.source ?? null) : (source ?? item.source ?? null)"
      :media-url="pending ? null : (preview?.mediaUrl ?? null)"
      :thumbnail-url="pending ? (item.source?.thumbnailUrl ?? null) : (preview?.thumbnailUrl ?? null)"
    />
    <div class="grid min-w-0 flex-[1_1_auto] grid-cols-[minmax(0,1fr)] content-between gap-0.5 self-stretch">
      <web-ui-middle-ellipsis
        class="min-w-0 text-sm font-medium leading-[1.35] text-(--wui-color-text)"
        :text="item.resourceTitle"
        :aria-label="item.resourceTitle"
        role="text"
      />
      <span
        class="block min-w-0 truncate text-xs leading-4 text-(--wui-color-text-secondary)"
        :title="pending ? item.location : location"
        >{{ locationPrefix
        }}<span :class="item.kind === 'url' ? 'text-(--wui-color-accent) underline' : ''">{{
          pending ? item.location : location
        }}</span></span
      >
      <span
        v-if="!pending && matchReasons.length"
        class="min-w-0 wrap-anywhere text-xs text-(--wui-color-text-secondary)"
        >匹配依据：{{ formattedMatchReasons }}</span
      >
      <button
        v-if="candidateCount > 1"
        type="button"
        class="w-fit rounded-sm text-xs text-(--wui-color-accent) underline"
        @click="emit('chooseCandidates')"
      >
        <MonoDigits :text="candidateButtonText" />
      </button>
    </div>
    <span class="relative flex shrink-0 items-center">
      <span :class="{ 'invisible pointer-events-none': active }" :aria-hidden="active ? 'true' : undefined">
        <web-ui-tooltip portal :content="actionTooltip" placement="bottom">
          <web-ui-button
            icon
            variant="ghost"
            size="24"
            :disabled="locked || active"
            :aria-label="actionAriaLabel"
            @click="pending ? emit('prepare') : emit('cancelPrepare')"
          >
            <web-ui-icon
              :icon="pending ? (item.kind === 'file' ? lucideFolderOpen : lucideLink) : radixIconsReset"
              :class="pending ? '' : 'text-(--wui-color-danger)'"
            />
          </web-ui-button>
        </web-ui-tooltip>
      </span>
      <span
        v-if="active"
        role="status"
        class="absolute inset-y-0 right-0 inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-[color-mix(in_srgb,var(--wui-color-accent)_10%,var(--wui-color-surface-raised))] px-2 text-xs font-medium text-(--wui-color-accent)"
      >
        <web-ui-spinner :size="12" />
        <span>找回中</span>
      </span>
    </span>
  </div>
</template>
