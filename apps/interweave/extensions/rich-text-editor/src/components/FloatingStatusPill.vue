<script setup lang="ts">
import { lucideAlertTriangle, lucideLock, lucideRefreshCw, lucideShieldAlert } from '@greypan/icons/lucide'
import { computed } from 'vue'

import type { DocumentErrorCode } from '../composables/use-document-save'
import type { LossySyntaxFinding } from '../editor/markdown/fidelity'

import { splitNumericSegments } from './numeric-segments'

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

const protectedMessageSegments = computed(() => {
  const message = `检测到 ${props.lossyFindings.length} 类扩展 Markdown 语法，当前为只读保护`
  return splitNumericSegments(message)
})
</script>

<template>
  <div v-if="hasVisiblePill" class="iw-rte-status-layer" role="status" aria-live="polite">
    <div v-if="conflictError" class="iw-rte-pill wui-glass iw-rte-pill-danger" data-testid="status-conflict">
      <web-ui-icon :icon="lucideAlertTriangle" :size="15" />
      <span>文件已被外部修改，自动保存已暂停</span>
      <web-ui-button variant="secondary" size="24" data-testid="btn-reload-conflict" @click="emit('reloadConflict')">
        <web-ui-icon slot="prefix" :icon="lucideRefreshCw" :size="14" />
        重新加载
      </web-ui-button>
    </div>

    <div v-else-if="saveErrorCode" class="iw-rte-pill wui-glass iw-rte-pill-danger" data-testid="status-save-error">
      <web-ui-icon :icon="lucideAlertTriangle" :size="15" />
      <span>{{ saveErrorMessage }}</span>
      <web-ui-button
        v-if="saveErrorCode === 'save_failed'"
        variant="secondary"
        size="24"
        data-testid="btn-retry-save"
        @click="emit('retry')"
      >
        重试
      </web-ui-button>
    </div>

    <div v-else-if="isProtected" class="iw-rte-pill wui-glass iw-rte-pill-warning" data-testid="status-protected">
      <web-ui-icon :icon="lucideShieldAlert" :size="15" />
      <span
        ><template v-for="(segment, index) in protectedMessageSegments" :key="index"
          ><span v-if="segment.numeric" class="iw-rte-numeric">{{ segment.text }}</span
          ><template v-else>{{ segment.text }}</template></template
        ></span
      >
      <web-ui-button variant="secondary" size="24" data-testid="btn-unlock-protected" @click="emit('requestUnlock')">
        继续编辑
      </web-ui-button>
    </div>

    <div v-else-if="isReadonly" class="iw-rte-pill wui-glass iw-rte-pill-muted" data-testid="status-readonly">
      <web-ui-icon :icon="lucideLock" :size="14" />
      <span>只读</span>
    </div>

    <div v-else-if="showSaving" class="iw-rte-pill wui-glass iw-rte-pill-muted" data-testid="status-saving">
      <web-ui-spinner :size="14" />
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
  --wui-glass-corner-radius: 9999px;
  pointer-events: auto;

  display: inline-flex;
  gap: 8px;
  align-items: center;

  max-width: calc(100vw - 32px);
  height: fit-content;
  padding: 5px 12px;
  border-radius: 9999px;

  font-size: var(--wui-font-size-caption, 12px);
  line-height: 1.4;
  color: var(--wui-color-text);
}

.iw-rte-pill-muted {
  color: var(--wui-color-text-secondary);
}

.iw-rte-pill-warning {
  color: color-mix(in srgb, var(--wui-color-warning) 75%, var(--wui-color-text));
}

.iw-rte-pill-danger {
  color: var(--wui-color-danger);
}

.iw-rte-numeric {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-variant-numeric: tabular-nums;
}
</style>
