<script setup lang="ts">
import { heroiconsXMark16Solid } from '@greypan/icons/heroicons'
import { computed } from 'vue'

const props = withDefaults(
  defineProps<{
    condition?: string
    count?: number
    disabled?: boolean
    title?: string
    closeAriaLabel?: string
  }>(),
  {
    condition: '',
    count: undefined,
    disabled: false,
    title: undefined,
    closeAriaLabel: '移除 AI 筛选'
  }
)

const emit = defineEmits<{
  close: []
}>()

const hasCondition = computed(() => props.condition.trim().length > 0)

/*
 * 与 TagPill 共用相同的字体垂直裁剪策略，使 AI 筛选胶囊与普通筛选芯片在 26px 高度内
 * 保持一致的字形视觉居中，并保留 ±3px 安全余量防止 truncate 裁切笔画。
 */
const CHIP_TEXT_CLASS = '-my-[3px] py-[3px] leading-none [text-box-edge:cap_alphabetic] [text-box-trim:trim-both]'

function handleClose() {
  if (props.disabled) return
  emit('close')
}
</script>

<template>
  <span
    class="ai-filter-chip wui-no-select relative isolate inline-flex h-[26px] min-w-0 items-center rounded-full bg-white pl-2.5 pr-1 text-xs font-medium tracking-[-0.01em] whitespace-nowrap text-(--wui-color-text) shadow-[inset_0_0_0_1px_rgb(0_0_0/0.04),0_1px_2px_rgb(0_0_0/0.045)] dark:bg-[#161720] dark:shadow-[inset_0_0_0_1px_rgb(255_255_255/0.08),0_1px_3px_rgb(0_0_0/0.32)] forced-colors:border forced-colors:border-[ButtonText] forced-colors:bg-[Canvas] forced-colors:shadow-none"
    :class="{ 'opacity-55': disabled }"
    data-ai-filter-pill
    :title="title"
    :aria-disabled="disabled ? 'true' : undefined"
  >
    <span
      class="ai-filter-chip-backdrop pointer-events-none absolute inset-0 z-0 overflow-hidden rounded-[inherit] forced-colors:hidden"
      aria-hidden="true"
    >
      <span
        class="ai-filter-chip-wave ai-filter-chip-wave-warm pointer-events-none absolute z-0 dark:bg-[radial-gradient(36%_125%_at_18%_48%,rgb(255_112_72/0.56)_0%,transparent_72%)] dark:mix-blend-screen motion-reduce:animate-none motion-reduce:will-change-auto"
        aria-hidden="true"
      />
      <span
        class="ai-filter-chip-wave ai-filter-chip-wave-rose pointer-events-none absolute z-0 dark:bg-[radial-gradient(40%_125%_at_50%_44%,rgb(216_70_239/0.5)_0%,transparent_72%)] dark:mix-blend-screen motion-reduce:animate-none motion-reduce:will-change-auto"
        aria-hidden="true"
      />
      <span
        class="ai-filter-chip-wave ai-filter-chip-wave-cool pointer-events-none absolute z-0 dark:bg-[radial-gradient(38%_125%_at_84%_54%,rgb(34_196_255/0.58)_0%,transparent_72%)] dark:mix-blend-screen motion-reduce:animate-none motion-reduce:will-change-auto"
        aria-hidden="true"
      />
    </span>
    <span class="relative z-2 inline-flex min-w-0 flex-1 items-center gap-1">
      <span
        class="shrink-0 font-normal text-(--wui-color-text-secondary)"
        :class="CHIP_TEXT_CLASS"
        data-ai-filter-badge
      >
        AI 筛选
      </span>
      <span v-if="hasCondition" class="min-w-0 flex-1 truncate" :class="CHIP_TEXT_CLASS" data-ai-filter-condition>
        {{ condition }}
      </span>
      <span
        v-if="count !== undefined"
        class="ml-0.5 shrink-0 font-normal text-(--wui-color-text-secondary) tabular-nums"
        :class="CHIP_TEXT_CLASS"
        data-ai-filter-count
      >
        {{ count }}
      </span>
      <web-ui-button
        icon
        variant="ghost"
        size="20"
        class="shrink-0 opacity-65 transition-opacity hover:opacity-100 [--wui-button-color:currentColor]"
        :disabled="disabled"
        :aria-label="closeAriaLabel"
        @click.stop="handleClose"
      >
        <web-ui-icon :icon="heroiconsXMark16Solid" :size="11" />
      </web-ui-button>
    </span>
  </span>
</template>

<style scoped>
@layer components {
  /*
   * 置于 components 层：未传 max-w-* 时默认不溢出父容器，
   * 外部传入 Tailwind max-w-72 或 motion-reduce:* 等 utilities 类时可自然覆写，无需 !important。
   */
  .ai-filter-chip {
    max-width: 100%;
  }

  .ai-filter-chip-wave {
    will-change: transform;
    inset: -35% -18%;
    filter: blur(9px);
  }

  /*
   * 三层邻近色相液态光团（左暖桃 -> 中玫瑰丁香 -> 右天蓝冰青），各自以互质周期做多节点
   * 2D 平移与非等比缩放，避免互补色大面积混灰与扁长容器旋转露底，且全程纯 GPU transform。
   */
  .ai-filter-chip-wave-warm {
    background: radial-gradient(34% 125% at 18% 48%, rgb(255 138 96 / 0.42) 0%, transparent 72%);
    animation: interweave-ai-chip-roam-a 5.3s ease-in-out infinite;
  }

  .ai-filter-chip-wave-rose {
    background: radial-gradient(38% 125% at 50% 42%, rgb(232 106 255 / 0.34) 0%, transparent 72%);
    animation: interweave-ai-chip-roam-b 6.7s ease-in-out infinite;
  }

  .ai-filter-chip-wave-cool {
    background: radial-gradient(36% 125% at 84% 54%, rgb(56 189 248 / 0.44) 0%, transparent 72%);
    animation: interweave-ai-chip-roam-c 4.1s ease-in-out infinite;
  }
}

@keyframes interweave-ai-chip-roam-a {
  0%,
  100% {
    transform: translate(-10%, -8%) scale(1.04, 0.96);
  }

  28% {
    transform: translate(12%, 10%) scale(1.16, 1.08);
  }

  58% {
    transform: translate(3%, -12%) scale(0.94, 1.12);
  }

  82% {
    transform: translate(-14%, 8%) scale(1.12, 0.98);
  }
}

@keyframes interweave-ai-chip-roam-b {
  0%,
  100% {
    transform: translate(10%, 10%) scale(1.08, 1);
  }

  25% {
    transform: translate(-12%, -6%) scale(0.96, 1.14);
  }

  55% {
    transform: translate(14%, -10%) scale(1.14, 0.94);
  }

  78% {
    transform: translate(-5%, 12%) scale(1.02, 1.1);
  }
}

@keyframes interweave-ai-chip-roam-c {
  0%,
  100% {
    transform: translate(12%, -10%) scale(1.02, 1.08);
  }

  33% {
    transform: translate(-14%, 10%) scale(1.18, 0.96);
  }

  66% {
    transform: translate(4%, 8%) scale(0.96, 1.12);
  }
}
</style>
