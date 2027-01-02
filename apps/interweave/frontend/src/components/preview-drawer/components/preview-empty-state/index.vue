<script setup lang="ts">
import { lucideArrowRight } from '@greypan/icons/lucide'
import type { WebUiIcon } from '@greypan/web-ui'
import { computed } from 'vue'

import ConvergeButton from '@/components/converge-button/index.vue'

const props = withDefaults(
  defineProps<{
    title: string
    description?: string
    icon: WebUiIcon['icon']
    actionLabel?: string | null
    actionPointer?: boolean
    secondaryActionLabel?: string | null
    secondaryActionPointer?: boolean
    fill?: 'full' | 'min-full' | 'document'
  }>(),
  {
    fill: 'full'
  }
)

const emit = defineEmits<{
  action: []
  secondaryAction: []
}>()

const containerSizeClass = computed(() => {
  if (props.fill === 'document') return 'min-h-[calc(100vh-40px)] mobile:min-h-(--wui-drawer-height)'
  if (props.fill === 'min-full') return 'min-h-full'
  return 'size-full'
})
</script>

<template>
  <div class="grid place-items-center p-6" :class="containerSizeClass">
    <web-ui-empty :size="72" :title="title" :description="description">
      <web-ui-icon slot="icon" :icon="icon" :size="40" />
      <ConvergeButton
        v-if="actionLabel && !secondaryActionLabel"
        slot="action"
        variant="primary"
        :class="actionPointer ? '[--wui-button-cursor:pointer]' : undefined"
        @click="emit('action')"
      >
        <template #suffix>
          <web-ui-icon :icon="lucideArrowRight" />
        </template>
        {{ actionLabel }}
      </ConvergeButton>
      <div
        v-else-if="actionLabel || secondaryActionLabel"
        slot="action"
        class="flex flex-wrap items-center justify-center gap-2"
      >
        <ConvergeButton
          v-if="actionLabel"
          variant="primary"
          :class="actionPointer ? '[--wui-button-cursor:pointer]' : undefined"
          @click="emit('action')"
        >
          <template #suffix>
            <web-ui-icon :icon="lucideArrowRight" />
          </template>
          {{ actionLabel }}
        </ConvergeButton>
        <ConvergeButton
          v-if="secondaryActionLabel"
          variant="secondary"
          :class="secondaryActionPointer ? '[--wui-button-cursor:pointer]' : undefined"
          @click="emit('secondaryAction')"
        >
          {{ secondaryActionLabel }}
        </ConvergeButton>
      </div>
    </web-ui-empty>
  </div>
</template>
