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

function handleClose() {
  if (props.disabled) return
  emit('close')
}
</script>

<template>
  <span
    class="ai-filter-chip relative isolate inline-flex h-7 min-w-0 items-center rounded-full"
    :class="{ 'is-disabled': disabled }"
    data-ai-filter-pill
    :title="title"
    :aria-disabled="disabled ? 'true' : undefined"
  >
    <span class="ai-filter-chip-aura" aria-hidden="true" />
    <span class="ai-filter-chip-ripple" aria-hidden="true" />
    <span class="ai-filter-chip-ripple ai-filter-chip-ripple-delayed" aria-hidden="true" />
    <span class="ai-filter-chip-surface" aria-hidden="true" />
    <span class="relative z-[2] flex min-w-0 flex-1 items-center gap-[7px] pr-1 pl-1">
      <span class="ai-filter-chip-badge" data-ai-filter-badge>
        <span class="ai-filter-chip-core relative z-[1]">
          <svg data-ai-filter-icon viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="currentColor"
              d="M12 1.75c.62 5.42 4.83 9.63 10.25 10.25-5.42.62-9.63 4.83-10.25 10.25-.62-5.42-4.83-9.63-10.25-10.25C7.17 11.38 11.38 7.17 12 1.75Z"
            />
          </svg>
        </span>
        <span class="relative z-[1] whitespace-nowrap">AI 筛选</span>
      </span>
      <template v-if="hasCondition">
        <span class="ai-filter-chip-divider shrink-0" aria-hidden="true" />
        <span class="ai-filter-chip-condition min-w-0 flex-1 truncate" data-ai-filter-condition>
          {{ condition }}
        </span>
      </template>
      <span v-if="count !== undefined" class="ai-filter-chip-count shrink-0" data-ai-filter-count>
        {{ count }}
      </span>
      <web-ui-button
        icon
        variant="ghost"
        size="20"
        class="ai-filter-chip-close shrink-0"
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
@property --interweave-ai-chip-angle {
  inherits: true;
  initial-value: 0deg;
  syntax: '<angle>';
}

.ai-filter-chip {
  --interweave-ai-chip-angle: 0deg;

  animation: interweave-ai-chip-angle 6s linear infinite;
}

.ai-filter-chip.is-disabled {
  opacity: 0.55;
}

.ai-filter-chip-aura,
.ai-filter-chip-ripple,
.ai-filter-chip-surface {
  pointer-events: none;
  position: absolute;
  inset: 0;
  border-radius: inherit;
}

.ai-filter-chip-aura {
  z-index: 0;

  opacity: 0.3;
  background: conic-gradient(
    from var(--interweave-ai-chip-angle),
    #3b82f6,
    #8b5cf6,
    #ec4899,
    #f59e0b,
    #14b8a6,
    #3b82f6
  );
  filter: blur(9px);

  animation: interweave-ai-chip-aura 3.4s ease-in-out infinite;
}

.ai-filter-chip-ripple {
  z-index: 0;
  opacity: 0;
  animation: interweave-ai-chip-ripple 3.2s cubic-bezier(0.2, 0.8, 0.2, 1) infinite;
}

.ai-filter-chip-ripple-delayed {
  animation-delay: 1.6s;
}

.ai-filter-chip-surface {
  z-index: 1;

  border: 1px solid transparent;
  border-radius: inherit;

  background:
    linear-gradient(
        color-mix(in srgb, var(--wui-color-surface, #fff) 94%, transparent),
        color-mix(in srgb, var(--wui-color-surface, #fff) 94%, transparent)
      )
      padding-box,
    conic-gradient(from var(--interweave-ai-chip-angle), #60a5fa, #a78bfa, #f472b6, #fbbf24, #2dd4bf, #60a5fa)
      border-box;
  box-shadow: 0 2px 8px -2px rgb(139 92 246 / 0.24);
}

.ai-filter-chip-badge {
  position: relative;

  overflow: hidden;
  display: inline-flex;
  flex-shrink: 0;
  gap: 4px;
  align-items: center;

  height: 20px;
  padding: 0 8px 0 6px;
  border-radius: 999px;

  font-size: 12px;
  font-weight: 600;
  line-height: 1;
  color: #fff;
  letter-spacing: 0.01em;
  white-space: nowrap;

  background: linear-gradient(135deg, #2563eb 0%, #7c3aed 52%, #db2777 100%);
  box-shadow:
    inset 0 1px 0 rgb(255 255 255 / 0.38),
    0 2px 6px -2px rgb(37 99 235 / 0.45);
}

.ai-filter-chip-badge::after {
  pointer-events: none;
  content: '';

  position: absolute;
  inset: 0;
  transform: translateX(-130%);

  background: linear-gradient(105deg, transparent 20%, rgb(255 255 255 / 0.52) 48%, transparent 72%);

  animation: interweave-ai-chip-sheen 4.2s ease-in-out infinite;
}

.ai-filter-chip-core {
  display: inline-grid;
  place-items: center;

  width: 13px;
  height: 13px;

  animation: interweave-ai-chip-core 2.6s ease-in-out infinite;
}

.ai-filter-chip-core svg {
  display: block;
  width: 13px;
  height: 13px;
  filter: drop-shadow(0 0 3px rgb(255 255 255 / 0.75));
}

.ai-filter-chip-divider {
  width: 1px;
  height: 12px;
  background: linear-gradient(to bottom, transparent, color-mix(in srgb, #8b5cf6 55%, transparent), transparent);
}

.ai-filter-chip-condition {
  font-size: 12px;
  font-weight: 500;
  color: var(--wui-color-text, #1b1b20);
}

.ai-filter-chip-count {
  display: inline-grid;
  place-items: center;

  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;

  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--wui-color-text-secondary, #6a6a70);

  background: color-mix(in srgb, var(--wui-color-text, #1b1b20) 7%, transparent);
}

.ai-filter-chip-close {
  --wui-button-color: currentcolor;

  opacity: 0.65;
  transition: opacity var(--wui-duration-focus, 200ms) ease;
}

.ai-filter-chip:hover .ai-filter-chip-close {
  opacity: 1;
}

@keyframes interweave-ai-chip-angle {
  to {
    --interweave-ai-chip-angle: 360deg;
  }
}

@keyframes interweave-ai-chip-aura {
  0%,
  100% {
    opacity: 0.22;
  }

  50% {
    opacity: 0.42;
  }
}

@keyframes interweave-ai-chip-ripple {
  0% {
    opacity: 0.65;
    box-shadow: 0 0 0 0 rgb(139 92 246 / 0.5);
  }

  70%,
  100% {
    opacity: 0;
    box-shadow: 0 0 0 6px rgb(139 92 246 / 0);
  }
}

@keyframes interweave-ai-chip-sheen {
  0%,
  55% {
    transform: translateX(-130%);
  }

  85%,
  100% {
    transform: translateX(130%);
  }
}

@keyframes interweave-ai-chip-core {
  0%,
  100% {
    transform: scale(0.94) rotate(-4deg);
  }

  50% {
    transform: scale(1.12) rotate(6deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .ai-filter-chip,
  .ai-filter-chip-aura,
  .ai-filter-chip-ripple,
  .ai-filter-chip-badge::after,
  .ai-filter-chip-core {
    animation: none !important;
  }

  .ai-filter-chip-ripple {
    display: none;
  }
}

:global(web-ui-theme[motion='reduced'] .ai-filter-chip),
:global(web-ui-theme[motion='reduced'] .ai-filter-chip-aura),
:global(web-ui-theme[motion='reduced'] .ai-filter-chip-ripple),
:global(web-ui-theme[motion='reduced'] .ai-filter-chip-core) {
  animation: none !important;
}

/*
 * 伪元素必须单独成条：Vue 会把相邻的 :global(...) 选择器合成 :is(...)，
 * 而伪元素不能出现在 :is() 参数中（伪元素选择器会被整体丢弃）。
 */
:global(web-ui-theme[motion='reduced'] .ai-filter-chip-badge::after) {
  animation: none !important;
}

:global(web-ui-theme[motion='reduced'] .ai-filter-chip-ripple) {
  display: none;
}

@media (forced-colors: active) {
  .ai-filter-chip {
    border: 1px solid ButtonText;
    border-radius: 999px;
  }

  .ai-filter-chip-aura,
  .ai-filter-chip-ripple,
  .ai-filter-chip-surface {
    display: none;
  }

  .ai-filter-chip-badge {
    color: HighlightText;
    background: Highlight;
    box-shadow: none;
  }

  .ai-filter-chip-badge::after {
    display: none;
  }

  .ai-filter-chip-condition,
  .ai-filter-chip-count {
    color: CanvasText;
    background: transparent;
  }

  .ai-filter-chip-divider {
    background: ButtonText;
  }
}
</style>
