<script setup lang="ts">
import { lucideFolderOpen, lucideLink, radixIconsReset } from '@greypan/web-ui/icons'
import { computed } from 'vue'

import type { ResourceKind, ResourceSourceView } from '@/stores/library'

import { formatListJoin, monoDigitsClass, splitNumericSegments } from './presentation'
import { resourceDialogRowClass } from './resourceDialogStyles'
import ResourceThumbnail from './ResourceThumbnail.vue'
import type { LibraryRestoreQueueItem } from './restore'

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
const emit = defineEmits<{ prepare: []; cancelPrepare: []; chooseCandidates: [] }>()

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
</script>

<template>
  <div data-dialog-row :class="[resourceDialogRowClass, isLast ? 'after:hidden' : '']">
    <ResourceThumbnail
      data-queue-thumbnail
      :kind="!pending && preview ? preview.kind : item.resourceKind"
      :source="pending || item.kind === 'url' ? (item.source ?? null) : source"
      :media-url="pending ? null : (preview?.mediaUrl ?? null)"
      :thumbnail-url="pending ? (item.source?.thumbnailUrl ?? null) : (preview?.thumbnailUrl ?? null)"
    />
    <div class="grid min-w-0 flex-[1_1_auto] grid-cols-[minmax(0,1fr)] content-between gap-0.5 self-stretch">
      <span
        class="min-w-0 truncate text-[14px] font-medium leading-[1.35] text-[#22212a] dark:text-(--wui-color-text)"
        :title="item.resourceTitle"
        >{{ item.resourceTitle }}</span
      >
      <span
        class="block min-w-0 truncate text-xs leading-4 text-[#6a6a70] dark:text-(--wui-color-text-secondary)"
        :title="pending ? item.location : location"
        >{{ locationPrefix
        }}<span :class="item.kind === 'url' ? 'text-(--wui-color-accent) underline' : ''">{{
          pending ? item.location : location
        }}</span></span
      >
      <span v-if="!pending && matchReasons.length" class="text-xs text-(--wui-color-text-secondary)"
        >匹配依据：{{ formattedMatchReasons }}</span
      >
      <button
        v-if="candidateCount > 1"
        type="button"
        class="w-fit rounded-sm text-xs text-(--wui-color-accent) underline"
        @click="emit('chooseCandidates')"
      >
        <template v-for="(segment, segIndex) in splitNumericSegments(candidateButtonText)" :key="segIndex"
          ><span v-if="segment.numeric" :class="monoDigitsClass">{{ segment.text }}</span
          ><template v-else>{{ segment.text }}</template></template
        >
      </button>
      <span v-if="active" class="text-xs text-(--wui-color-text-secondary)">处理中</span>
    </div>
    <web-ui-tooltip portal :content="actionTooltip" placement="bottom">
      <web-ui-button
        icon
        variant="ghost"
        size="24"
        :disabled="locked"
        :aria-label="actionAriaLabel"
        @click="pending ? emit('prepare') : emit('cancelPrepare')"
      >
        <web-ui-icon
          :icon="pending ? (item.kind === 'file' ? lucideFolderOpen : lucideLink) : radixIconsReset"
          :size="16"
        />
      </web-ui-button>
    </web-ui-tooltip>
  </div>
</template>
