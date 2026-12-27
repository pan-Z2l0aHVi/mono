<script setup lang="ts">
import { lucideCheck, lucideX } from '@greypan/icons/lucide'
import { computed, ref, watch } from 'vue'

import { getWebComponentDefinition, type WebComponentEditRequest } from '../editor/nodes/web-component-node'

const props = defineProps<{
  request: WebComponentEditRequest | null
  scrollContainer: HTMLElement | null
}>()

const emit = defineEmits<{
  save: [payload: { nodeKey: string; attributes: Record<string, string>; content: string }]
  close: []
}>()

const draftAttrs = ref<Record<string, string>>({})
const draftContent = ref('')
const topPx = ref(16)
const leftPx = ref(16)

const definition = computed(() => (props.request ? getWebComponentDefinition(props.request.tag) : undefined))

watch(
  () => props.request,
  req => {
    if (!req) return
    const attrsCopy: Record<string, string> = {}
    const def = getWebComponentDefinition(req.tag)
    if (def) {
      for (const field of def.attributes) {
        attrsCopy[field.name] = req.attributes[field.name] ?? field.defaultValue ?? ''
      }
    }
    draftAttrs.value = attrsCopy
    draftContent.value = req.content

    if (props.scrollContainer && req.anchorElement) {
      const container = props.scrollContainer
      const containerRect = container.getBoundingClientRect()
      const anchorRect = req.anchorElement.getBoundingClientRect()
      const popoverWidth = 300
      topPx.value = Math.max(8, anchorRect.bottom - containerRect.top + container.scrollTop + 6)
      leftPx.value = Math.min(
        Math.max(8, anchorRect.left - containerRect.left),
        Math.max(8, container.clientWidth - popoverWidth - 8)
      )
    }
  },
  { immediate: true }
)

function handleSubmit() {
  if (!props.request) return
  emit('save', {
    nodeKey: props.request.nodeKey,
    attributes: { ...draftAttrs.value },
    content: draftContent.value
  })
}
</script>

<template>
  <div
    v-if="request && definition"
    class="iw-rte-wc-popover"
    data-testid="web-component-popover"
    role="dialog"
    aria-label="编辑自定义组件"
    :style="{ top: `${topPx}px`, left: `${leftPx}px` }"
  >
    <div class="iw-rte-wc-header">
      <span class="iw-rte-wc-tag">&lt;{{ request.tag }}&gt;</span>
      <button type="button" class="iw-rte-wc-close" aria-label="关闭" @click="emit('close')">
        <web-ui-icon :icon="lucideX" :size="14" />
      </button>
    </div>

    <form class="iw-rte-wc-form" @submit.prevent="handleSubmit">
      <label v-for="field in definition.attributes" :key="field.name" class="iw-rte-wc-field">
        <span class="iw-rte-wc-label">{{ field.name }}</span>
        <select
          v-if="field.type === 'enum' && field.options"
          v-model="draftAttrs[field.name]"
          class="iw-rte-wc-input"
          :data-testid="`wc-attr-${field.name}`"
        >
          <option v-for="opt in field.options" :key="opt" :value="opt">{{ opt }}</option>
        </select>
        <input
          v-else
          v-model="draftAttrs[field.name]"
          type="text"
          class="iw-rte-wc-input"
          :data-testid="`wc-attr-${field.name}`"
        />
      </label>

      <label v-if="definition.hasContent !== false" class="iw-rte-wc-field">
        <span class="iw-rte-wc-label">内容</span>
        <textarea v-model="draftContent" rows="3" class="iw-rte-wc-textarea" data-testid="wc-content-input" />
      </label>

      <div class="iw-rte-wc-actions">
        <button type="button" class="iw-rte-wc-btn" @click="emit('close')">取消</button>
        <button type="submit" class="iw-rte-wc-btn iw-rte-wc-btn-primary" data-testid="wc-save-btn">
          <web-ui-icon :icon="lucideCheck" :size="14" />
          <span>保存</span>
        </button>
      </div>
    </form>
  </div>
</template>

<style scoped>
.iw-rte-wc-popover {
  position: absolute;
  z-index: 50;

  width: 300px;
  max-width: calc(100% - 16px);
  padding: 12px;
  border: 1px solid var(--wui-color-border, rgb(128 128 128 / 0.28));
  border-radius: 8px;

  color: var(--wui-color-text, inherit);

  background: var(--wui-color-surface, var(--wui-color-surface, #fff));
  box-shadow: 0 12px 32px rgb(0 0 0 / 0.18);
}

.iw-rte-wc-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}

.iw-rte-wc-tag {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
  font-weight: 600;
  color: var(--wui-color-accent, #3b82f6);
}

.iw-rte-wc-close {
  cursor: pointer;

  padding: 2.4px;
  border: none;
  border-radius: 4px;

  color: var(--wui-color-text-secondary, #6b7280);

  background: transparent;
}

.iw-rte-wc-form {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.iw-rte-wc-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.iw-rte-wc-label {
  font-size: 12px;
  color: var(--wui-color-text-secondary, #6b7280);
}

.iw-rte-wc-input,
.iw-rte-wc-textarea {
  box-sizing: border-box;
  width: 100%;
  padding: 5.6px 8px;
  border: 1px solid var(--wui-color-border, rgb(128 128 128 / 0.3));
  border-radius: 6px;

  font-family: inherit;
  font-size: 13px;
  color: inherit;

  background: var(--wui-color-surface, transparent);
}

.iw-rte-wc-actions {
  display: flex;
  gap: 6px;
  justify-content: flex-end;
  margin-top: 4px;
}

.iw-rte-wc-btn {
  cursor: pointer;

  display: inline-flex;
  gap: 4px;
  align-items: center;

  padding: 4.8px 10.4px;
  border: 1px solid var(--wui-color-border, rgb(128 128 128 / 0.3));
  border-radius: 6px;

  font-size: 12px;
  color: inherit;

  background: transparent;
}

.iw-rte-wc-btn-primary {
  border-color: var(--wui-color-accent, #3b82f6);
  color: #fff;
  background: var(--wui-color-accent, #3b82f6);
}
</style>
