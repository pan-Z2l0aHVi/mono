<script setup lang="ts">
import { lucideFolderOpen, lucideLink, radixIconsReset } from '@greypan/web-ui/icons'
import { computed } from 'vue'

import { MonoDigits } from '@/components/mono-digits'
import type { ResourceKind, ResourceSourceView } from '@/stores/library'

import { formatListJoin } from './presentation'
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
  <div
    data-dialog-row
    :data-restoring="active ? 'true' : undefined"
    :class="[
      resourceDialogRowClass,
      isLast ? 'after:hidden' : '',
      active ? 'bg-[color-mix(in_srgb,var(--wui-color-accent,#08f)_6%,transparent)]' : ''
    ]"
  >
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
              :size="16"
            />
          </web-ui-button>
        </web-ui-tooltip>
      </span>
      <span
        v-if="active"
        role="status"
        class="absolute inset-y-0 right-0 inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-[color-mix(in_srgb,var(--wui-color-accent,#08f)_10%,var(--wui-color-surface-raised,white))] px-2 text-xs font-medium text-(--wui-color-accent)"
      >
        <web-ui-spinner :size="12" />
        <span>找回中</span>
      </span>
    </span>
  </div>
</template>
