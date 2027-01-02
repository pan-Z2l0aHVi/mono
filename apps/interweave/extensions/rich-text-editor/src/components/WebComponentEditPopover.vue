<script setup lang="ts">
import { lucideCheck, lucideX } from '@greypan/icons/lucide'
import { computed, ref, watch } from 'vue'

import { getWebComponentDefinition, type WebComponentEditRequest } from '../editor/nodes/web-component-node'
import { useRteI18n } from '../i18n'

const { t } = useRteI18n()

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
    class="iw-rte-wc-popover wui-glass"
    data-testid="web-component-popover"
    role="dialog"
    :aria-label="t('editCustomComponent')"
    :style="{ top: `${topPx}px`, left: `${leftPx}px` }"
  >
    <div class="iw-rte-wc-header">
      <span class="iw-rte-wc-tag">&lt;{{ request.tag }}&gt;</span>
      <web-ui-button icon variant="ghost" size="24" :aria-label="t('close')" @click="emit('close')">
        <web-ui-icon :icon="lucideX" :size="14" />
      </web-ui-button>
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
        <span class="iw-rte-wc-label">{{ t('content') }}</span>
        <textarea v-model="draftContent" rows="3" class="iw-rte-wc-textarea" data-testid="wc-content-input" />
      </label>

      <div class="iw-rte-wc-actions">
        <web-ui-button variant="secondary" size="28" @click="emit('close')">{{ t('cancel') }}</web-ui-button>
        <web-ui-button variant="primary" size="28" data-testid="wc-save-btn" @click="handleSubmit">
          <web-ui-icon slot="prefix" :icon="lucideCheck" :size="14" />
          {{ t('save') }}
        </web-ui-button>
      </div>
    </form>
  </div>
</template>

<style scoped>
.iw-rte-wc-popover {
  --wui-glass-corner-radius: 16px;
  position: absolute;
  z-index: 50;

  width: 300px;
  max-width: calc(100% - 16px);
  padding: 14px;
  border-radius: 16px;

  color: var(--wui-color-text);
}

.iw-rte-wc-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}

.iw-rte-wc-tag {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: var(--wui-font-size-caption, 12px);
  font-weight: 600;
  color: var(--wui-color-accent);
}

.iw-rte-wc-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.iw-rte-wc-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.iw-rte-wc-label {
  font-size: var(--wui-font-size-caption, 12px);
  color: var(--wui-color-text-secondary);
}

.iw-rte-wc-input,
.iw-rte-wc-textarea {
  box-sizing: border-box;
  width: 100%;
  padding: 6px 10px;
  border: 1px solid var(--wui-color-border);
  border-radius: 10px;

  font-family: inherit;
  font-size: var(--wui-font-size-readout, 13px);
  color: inherit;

  background: var(--wui-color-surface-control);
}

.iw-rte-wc-input:focus-visible,
.iw-rte-wc-textarea:focus-visible {
  border-color: var(--wui-color-accent);
  outline: 2px solid var(--wui-color-focus-ring);
  outline-offset: 0;
}

.iw-rte-wc-actions {
  display: flex;
  gap: 8px;
  justify-content: flex-end;
  margin-top: 4px;
}
</style>
