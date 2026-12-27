<script setup lang="ts">
import { lucideAlertTriangle, lucideLock, lucideRefreshCw, lucideShieldAlert } from '@greypan/icons/lucide'
import { computed } from 'vue'

import type { DocumentErrorCode } from '../composables/use-document-save'
import type { LossySyntaxFinding } from '../editor/markdown/fidelity'

const props = defineProps<{
  showSaving: boolean
  isReadonly: boolean
  isProtected: boolean
  conflictError: boolean
  saveErrorCode: DocumentErrorCode | null
  lossyFindings: LossySyntaxFinding[]
}>()

const emit = defineEmits<{
  retry: []
  reloadConflict: []
  requestUnlock: []
}>()

const saveErrorMessage = computed(() => {
  if (props.saveErrorCode === 'save_too_large') {
    return '文件内容超过 512KB 上限，无法自动保存'
  }
  if (props.saveErrorCode === 'conflict') {
    return '文件已被外部修改，自动保存已暂停'
  }
  if (props.saveErrorCode === 'save_failed') {
    return '自动保存失败'
  }
  return ''
})

const hasVisiblePill = computed(
  () => props.conflictError || Boolean(props.saveErrorCode) || props.isProtected || props.isReadonly || props.showSaving
)
</script>

<template>
  <div v-if="hasVisiblePill" class="iw-rte-status-layer" role="status" aria-live="polite">
    <div v-if="conflictError" class="iw-rte-pill iw-rte-pill-danger" data-testid="status-conflict">
      <web-ui-icon :icon="lucideAlertTriangle" :size="15" />
      <span>文件已被外部修改，自动保存已暂停</span>
      <button type="button" class="iw-rte-pill-btn" data-testid="btn-reload-conflict" @click="emit('reloadConflict')">
        <web-ui-icon :icon="lucideRefreshCw" :size="14" />
        <span>重新加载</span>
      </button>
    </div>

    <div v-else-if="saveErrorCode" class="iw-rte-pill iw-rte-pill-danger" data-testid="status-save-error">
      <web-ui-icon :icon="lucideAlertTriangle" :size="15" />
      <span>{{ saveErrorMessage }}</span>
      <button
        v-if="saveErrorCode === 'save_failed'"
        type="button"
        class="iw-rte-pill-btn"
        data-testid="btn-retry-save"
        @click="emit('retry')"
      >
        <span>重试</span>
      </button>
    </div>

    <div v-else-if="isProtected" class="iw-rte-pill iw-rte-pill-warning" data-testid="status-protected">
      <web-ui-icon :icon="lucideShieldAlert" :size="15" />
      <span>检测到 {{ lossyFindings.length }} 类扩展 Markdown 语法，当前为只读保护</span>
      <button type="button" class="iw-rte-pill-btn" data-testid="btn-unlock-protected" @click="emit('requestUnlock')">
        <span>继续编辑</span>
      </button>
    </div>

    <div v-else-if="isReadonly" class="iw-rte-pill iw-rte-pill-muted" data-testid="status-readonly">
      <web-ui-icon :icon="lucideLock" :size="14" />
      <span>只读</span>
    </div>

    <div v-else-if="showSaving" class="iw-rte-pill iw-rte-pill-muted" data-testid="status-saving">
      <span class="iw-rte-dot" aria-hidden="true" />
      <span>正在保存…</span>
    </div>
  </div>
</template>

<style scoped>
.iw-rte-status-layer {
  pointer-events: none;

  position: sticky;
  z-index: 30;
  top: 12px;

  overflow: visible;
  display: flex;
  justify-content: flex-end;

  height: 0;
  padding: 0 16px;
}

.iw-rte-pill {
  pointer-events: auto;

  display: inline-flex;
  gap: 8px;
  align-items: center;

  max-width: calc(100vw - 32px);
  height: fit-content;
  padding: 6px 12px;
  border: 1px solid var(--wui-color-border, rgb(128 128 128 / 0.24));
  border-radius: 9999px;

  font-size: 12px;
  line-height: 1.4;
  color: var(--wui-color-text, inherit);

  background: var(--wui-color-surface, var(--wui-color-surface, #fff));
  backdrop-filter: blur(8px);
  box-shadow: 0 4px 16px rgb(0 0 0 / 0.08);
}

.iw-rte-pill-muted {
  color: var(--wui-color-text-secondary, #6b7280);
}

.iw-rte-pill-warning {
  border-color: color-mix(in srgb, #f59e0b 45%, transparent);
  background: color-mix(in srgb, #f59e0b 12%, var(--wui-color-surface, #fff));
}

.iw-rte-pill-danger {
  border-color: color-mix(in srgb, #ef4444 45%, transparent);
  background: color-mix(in srgb, #ef4444 12%, var(--wui-color-surface, #fff));
}

.iw-rte-pill-btn {
  cursor: pointer;

  display: inline-flex;
  gap: 4px;
  align-items: center;

  padding: 2.4px 8px;
  border: 1px solid currentcolor;
  border-radius: 9999px;

  font-size: 12px;
  font-weight: 500;
  color: inherit;
  white-space: nowrap;

  background: transparent;
}

.iw-rte-pill-btn:hover {
  background: color-mix(in srgb, currentcolor 12%, transparent);
}

.iw-rte-dot {
  width: 7.2px;
  height: 7.2px;
  border-radius: 9999px;

  background: var(--wui-color-accent, #3b82f6);

  animation: iw-rte-pulse 1.2s ease-in-out infinite;
}

@keyframes iw-rte-pulse {
  0%,
  100% {
    opacity: 0.35;
  }

  50% {
    opacity: 1;
  }
}
</style>
