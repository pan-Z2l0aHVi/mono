<script setup lang="ts">
import type { WebUiEditableText, WebUiEvent } from '@greypan/web-ui'
import { lucidePenLine, lucideTags, octiconTrash16 } from '@greypan/web-ui/icons'
import type { ComponentPublicInstance } from 'vue'

import type { ResourceSourceView, TagColor } from '@/stores/library'

import type { ResourceKind } from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'

import { resourceDialogRowClass } from './resourceDialogStyles'
import ResourceTag from './ResourceTag.vue'
import ResourceThumbnail from './ResourceThumbnail.vue'

withDefaults(
  defineProps<{
    title: string
    location: string
    sourceKind: 'file' | 'url'
    resourceKind: ResourceKind
    source: ResourceSourceView
    mediaUrl?: string | null
    thumbnailUrl?: string | null
    tags?: string[]
    tagColors?: Record<string, TagColor>
    importing?: boolean
    failed?: boolean
    error?: string | null
    last?: boolean
    imagePreviewable?: boolean
    /** 启用右上角「重命名 / 编辑标签 / 删除」icon ghost 按钮与行内重命名。 */
    editable?: boolean
    /** 是否处于行内重命名态。 */
    editing?: boolean
    /** 禁用右上角操作按钮（如导入中或提交中）。 */
    actionsDisabled?: boolean
    /** 视觉隐藏右上角操作按钮（用于展示覆盖态，如导入中 spinner）。 */
    actionsHidden?: boolean
    tooltipPlacement?: 'top' | 'bottom'
    removeLabel?: string
    setNameEditorRef?: (el: Element | ComponentPublicInstance | null) => void
    setRenameButtonRef?: (el: Element | ComponentPublicInstance | null) => void
  }>(),
  {
    mediaUrl: null,
    thumbnailUrl: null,
    tags: () => [],
    tagColors: () => ({}),
    importing: false,
    failed: false,
    error: null,
    last: false,
    imagePreviewable: false,
    editable: false,
    editing: false,
    actionsDisabled: false,
    actionsHidden: false,
    tooltipPlacement: 'bottom',
    removeLabel: '移除待导入资源',
    setNameEditorRef: undefined,
    setRenameButtonRef: undefined
  }
)

const emit = defineEmits<{
  previewImage: [event: MouseEvent]
  startRename: []
  rename: [event: WebUiEvent<WebUiEditableText, 'change'>]
  cancelRename: []
  editTags: []
  remove: []
}>()

const nameClass = 'min-w-0 flex-1 wrap-anywhere text-sm font-medium leading-[1.35] text-(--wui-color-text)'
</script>

<template>
  <div
    data-dialog-row
    :data-importing="importing ? 'true' : undefined"
    :class="[
      resourceDialogRowClass,
      last ? 'after:hidden' : '',
      importing ? 'bg-[color-mix(in_srgb,var(--wui-color-accent)_6%,transparent)]' : ''
    ]"
  >
    <button
      v-if="imagePreviewable"
      data-queue-thumbnail
      type="button"
      class="grid size-10 shrink-0 cursor-zoom-in place-items-center overflow-hidden rounded-[10px] p-0 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-(--wui-color-focus-ring)"
      :aria-label="`预览 ${title}`"
      aria-haspopup="dialog"
      @click="emit('previewImage', $event)"
    >
      <ResourceThumbnail :kind="resourceKind" :source="source" :media-url="mediaUrl" :thumbnail-url="thumbnailUrl" />
    </button>
    <ResourceThumbnail
      v-else
      data-queue-thumbnail
      :kind="resourceKind"
      :source="source"
      :media-url="mediaUrl"
      :thumbnail-url="thumbnailUrl"
    />
    <span class="grid min-w-0 flex-[1_1_auto] gap-0">
      <div class="flex min-w-0 items-center gap-2">
        <slot name="title" :name-class="nameClass">
          <web-ui-editable-text
            v-if="editable && editing"
            :ref="setNameEditorRef"
            :value="title"
            :class="nameClass"
            class="caret-(--wui-color-accent) select-text"
            :aria-label="`修改 ${title} 的名称`"
            @click.stop
            @change="emit('rename', $event)"
            @cancel="emit('cancelRename')"
          />
          <span v-else :class="[nameClass, 'whitespace-pre-wrap']">{{ title }}</span>
        </slot>
        <slot name="actions">
          <span v-if="editable" class="relative flex shrink-0 items-center gap-1">
            <span
              class="flex shrink-0 items-center gap-1"
              :class="{ 'invisible pointer-events-none': actionsHidden }"
              :aria-hidden="actionsHidden ? 'true' : undefined"
            >
              <span v-if="editing" class="size-6" aria-hidden="true" />
              <web-ui-tooltip v-else portal content="重命名" :placement="tooltipPlacement">
                <web-ui-button
                  :ref="setRenameButtonRef"
                  icon
                  variant="ghost"
                  size="24"
                  :disabled="actionsDisabled"
                  aria-label="重命名"
                  @click="emit('startRename')"
                >
                  <web-ui-icon :icon="lucidePenLine" :size="14" />
                </web-ui-button>
              </web-ui-tooltip>
              <web-ui-tooltip portal content="编辑标签" :placement="tooltipPlacement">
                <web-ui-button
                  icon
                  variant="ghost"
                  size="24"
                  :disabled="actionsDisabled"
                  aria-label="编辑标签"
                  @click="emit('editTags')"
                >
                  <web-ui-icon :icon="lucideTags" :size="14" />
                </web-ui-button>
              </web-ui-tooltip>
              <web-ui-tooltip portal :content="removeLabel" :placement="tooltipPlacement">
                <web-ui-button
                  class="[--wui-button-color:var(--wui-color-danger)]"
                  icon
                  variant="ghost"
                  size="24"
                  :disabled="actionsDisabled"
                  :aria-label="removeLabel"
                  @click="emit('remove')"
                >
                  <web-ui-icon :icon="octiconTrash16" />
                </web-ui-button>
              </web-ui-tooltip>
            </span>
            <slot name="actions-overlay" />
          </span>
        </slot>
      </div>
      <div class="flex min-w-0 flex-wrap items-center gap-1.5">
        <span
          class="min-w-0 wrap-anywhere text-xs leading-4 text-(--wui-color-text-secondary)"
          :title="location"
          :class="sourceKind === 'url' ? 'text-(--wui-color-accent) underline' : ''"
        >
          {{ location }}
        </span>
        <span v-if="failed" class="min-w-0 flex-[0_0_100%] wrap-anywhere text-xs leading-4 text-(--wui-color-danger)">
          导入失败{{ error ? `：${error}` : '' }}
        </span>
        <div v-if="tags.length" class="flex min-w-0 flex-[0_0_100%] flex-wrap items-center gap-[5px]">
          <ResourceTag v-for="tag in tags" :key="tag" :name="tag" :color="tagColors[tag]" />
        </div>
      </div>
    </span>
  </div>
</template>
