<script setup lang="ts">
import { computed } from 'vue'

import TagPill, { type TagPillPrefixTone, type TagPillState } from '@/components/tag-pill/index.vue'
import type { TagColor } from '@/stores/library'
import { tagIconClass } from '@/utils/library/presentation'

export type ResourceTagState = TagPillState
export type ResourceTagPrefixTone = TagPillPrefixTone

const props = withDefaults(
  defineProps<{
    name: string
    color?: TagColor | string | null
    locked?: boolean
    closable?: boolean
    disabled?: boolean
    interactive?: boolean
    ghostHover?: boolean
    state?: ResourceTagState
    prefix?: string
    prefixTone?: ResourceTagPrefixTone
    count?: number
    ariaPressed?: 'true' | 'mixed' | 'false'
    ariaLabel?: string
  }>(),
  {
    color: null,
    locked: false,
    closable: false,
    disabled: false,
    interactive: false,
    ghostHover: false,
    state: 'default',
    prefix: '',
    prefixTone: undefined,
    count: undefined,
    ariaPressed: undefined,
    ariaLabel: undefined
  }
)

const emit = defineEmits<{
  close: []
  click: [event: MouseEvent]
  contextmenu: [event: MouseEvent]
}>()

const hashClass = computed(() => tagIconClass(props.color))
const removeAriaLabel = computed(() => `移除标签 ${props.name}`)
</script>

<template>
  <TagPill
    :label="name"
    hash
    :hash-class="hashClass"
    :prefix="prefix"
    :prefix-tone="prefixTone"
    :count="count"
    :locked="locked"
    :closable="locked ? false : closable"
    :disabled="disabled"
    :interactive="interactive"
    :ghost-hover="ghostHover"
    :state="state"
    :close-aria-label="removeAriaLabel"
    :aria-pressed="ariaPressed"
    :aria-label="ariaLabel"
    @close="emit('close')"
    @click="emit('click', $event)"
    @contextmenu="emit('contextmenu', $event)"
  />
</template>
