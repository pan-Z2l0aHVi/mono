<script setup lang="ts">
import { lucideFolderOpen, lucideLink, radixIconsReset } from '@greypan/web-ui/icons'

import type { ResourceKind, ResourceSourceView } from '@/stores/library'

import { resourceDialogRowClass } from './resourceDialogStyles'
import ResourceThumbnail from './ResourceThumbnail.vue'
import type { LibraryRestoreQueueItem } from './restore'

defineProps<{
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
        >{{ pending ? (item.kind === 'url' ? '原链接' : '原位置') : '新位置' }}：<span
          :class="item.kind === 'url' ? 'text-(--wui-color-accent) underline' : ''"
          >{{ pending ? item.location : location }}</span
        ></span
      >
      <span v-if="!pending && matchReasons.length" class="text-xs text-(--wui-color-text-secondary)"
        >匹配依据：{{ matchReasons.join('、') }}</span
      >
      <button
        v-if="candidateCount > 1"
        type="button"
        class="w-fit rounded-sm text-xs text-(--wui-color-accent) underline"
        @click="emit('chooseCandidates')"
      >
        共 <span class="font-mono tabular-nums">{{ candidateCount }}</span> 个候选，{{
          pending ? '选择文件' : '切换文件'
        }}
      </button>
      <span v-if="active" class="text-xs text-(--wui-color-text-secondary)">处理中</span>
    </div>
    <web-ui-tooltip portal :content="pending ? '手动选取' : '撤回'" placement="bottom">
      <web-ui-button
        icon
        variant="ghost"
        size="24"
        :disabled="locked"
        :aria-label="`${pending ? '手动选择' : '撤回'} ${item.resourceTitle}`"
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
