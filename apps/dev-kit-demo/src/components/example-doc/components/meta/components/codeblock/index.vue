<script setup lang="ts">
import appScrollbarsOptions from '@greypan/app-scrollbars'
import { hasSandboxFlag, resolveSandboxId } from '@greypan/codeblock-sandbox'
import {
  codeScrollbarsEvents,
  createCodeblockController,
  fenceGroupInfo,
  observeStickyToolbar,
  PACKAGE_MANAGER_ICONS,
  PEEK_HEIGHT,
  TS_JS_FLAVOR_ICON_CLASS,
  TS_JS_FLAVOR_ICONS,
  TS_JS_FLAVOR_LABELS,
  TS_JS_FLAVORS,
  tsJsFlavorOf,
  type CodeblockVariant,
  type TsJsFlavor
} from '@greypan/doc-demo-kit'
import type { MetaNode } from '@greypan/md-to-meta'
import {
  akarIconsCircleCheck,
  lucideChevronDown,
  lucideChevronUp,
  lucideCircleAlert,
  lucideCopy,
  lucideRotateCcw
} from '@greypan/web-ui/icons'
import { OverlayScrollbarsComponent } from 'overlayscrollbars-vue'
import { computed, onBeforeUnmount, ref, shallowRef, useId, watch, watchEffect } from 'vue'

import { resolveDocSandboxNamespace } from '@/i18n/examples'

import CodeblockSandbox from './components/codeblock-sandbox/index.vue'
import PressDrawIcon from './components/press-draw-icon/index.vue'

const NATIVE_FLAVOR: TsJsFlavor = 'ts'
const FLAVOR_ORDER: readonly TsJsFlavor[] = TS_JS_FLAVORS

const props = defineProps<{
  nodes: readonly MetaNode[]
  preview: boolean
  docKey?: string
  variants?: readonly CodeblockVariant[]
  switchLabel?: string
}>()

const panelId = `codeblock-${useId()}`
const controller = createCodeblockController({
  nodes: props.nodes,
  variants: props.variants,
  nativeFlavor: NATIVE_FLAVOR,
  flavors: TS_JS_FLAVORS,
  flavorOf: tsJsFlavorOf,
  getPanel: () => document.getElementById(panelId)
})

const snapshot = shallowRef(controller.getSnapshot())
controller.subscribe(() => {
  snapshot.value = controller.getSnapshot()
})
watch([() => props.nodes, () => props.variants], ([nodes, variants]) => {
  controller.setInputs({ nodes, variants })
  snapshot.value = controller.getSnapshot()
})
onBeforeUnmount(() => controller.dispose())

const groupInfo = computed(() => fenceGroupInfo(props.nodes, tsJsFlavorOf))
const sandboxId = computed(() => {
  if (!props.preview || !props.docKey || !hasSandboxFlag(groupInfo.value.meta)) return undefined
  return resolveSandboxId(resolveDocSandboxNamespace(props.docKey), props.nodes[0]?.path)
})

const sandboxRef = shallowRef<InstanceType<typeof CodeblockSandbox> | null>(null)
const sandboxHeight = ref(0)
watch(sandboxId, () => {
  sandboxHeight.value = 0
})
const reloadIconRef = shallowRef<InstanceType<typeof PressDrawIcon> | null>(null)
const reloadStatus = ref<'idle' | 'reloaded' | 'failed'>('idle')
const RELOAD_IDLE_DELAY = 1600
let reloadFeedbackTimer: ReturnType<typeof setTimeout> | undefined
onBeforeUnmount(() => clearTimeout(reloadFeedbackTimer))

function reloadSandbox() {
  clearTimeout(reloadFeedbackTimer)
  reloadStatus.value = 'idle'
  sandboxRef.value?.reload()
}

function setReloadFeedback(status: 'reloaded' | 'failed') {
  reloadStatus.value = status
  reloadIconRef.value?.replay()
  clearTimeout(reloadFeedbackTimer)
  reloadFeedbackTimer = setTimeout(() => {
    reloadStatus.value = 'idle'
  }, RELOAD_IDLE_DELAY)
}

const flavor = computed(() => snapshot.value.flavor)
const expanded = computed(() => snapshot.value.expanded)
const active = computed(() => snapshot.value.active)
const collapsible = computed(() => snapshot.value.collapsible)
const surfaceRef = shallowRef<HTMLElement | null>(null)
const toolbarRef = shallowRef<HTMLElement | null>(null)
const toolbarStuck = ref(false)
watchEffect(onCleanup => {
  if (!collapsible.value || !expanded.value || !surfaceRef.value || !toolbarRef.value) {
    toolbarStuck.value = false
    return
  }
  onCleanup(
    observeStickyToolbar(surfaceRef.value, toolbarRef.value, stuck => {
      toolbarStuck.value = stuck
    })
  )
})
const copied = computed(() => snapshot.value.copy.status)
const showFlavorSwitch = computed(() => !props.variants && !groupInfo.value.singleFlavor && props.nodes.length > 1)

function selectFlavorFromEvent(event: Event) {
  const target = event.currentTarget as { value?: string } | null
  if (target?.value) controller.selectFlavor(target.value)
}

function expandFromPeek() {
  if (expanded.value) return
  controller.toggleExpanded()
}

function copyCode() {
  void controller.copy()
}

const copyLabel = () => (copied.value === 'copied' ? '已复制' : copied.value === 'failed' ? '复制失败' : '复制代码')
const copyIcon = () => (copied.value === 'failed' ? lucideCircleAlert : lucideCopy)
const copyAnnouncement = () => (copied.value === 'idle' ? '' : copyLabel())

const reloadLabel = () =>
  reloadStatus.value === 'reloaded' ? '已重载' : reloadStatus.value === 'failed' ? '重载失败' : '重载示例'
const reloadIcon = () => (reloadStatus.value === 'failed' ? lucideCircleAlert : lucideRotateCcw)
const reloadAnnouncement = () => (reloadStatus.value === 'idle' ? '' : reloadLabel())
</script>

<template>
  <article
    class="flex flex-col [--codeblock-radius:calc(var(--wui-control-size,36px)_/_2_+_var(--wui-space-3,12px))]"
    :class="sandboxId && sandboxHeight > 0 ? 'gap-3' : ''"
    :data-codeblock="active?.lang || 'text'"
    :data-sandbox-id="sandboxId || undefined"
  >
    <div
      v-if="sandboxId"
      :class="sandboxHeight > 0 ? 'relative z-20 px-1 py-4' : 'h-0 overflow-hidden'"
      data-codeblock-preview
    >
      <CodeblockSandbox
        :key="sandboxId"
        ref="sandboxRef"
        :sandbox-id="sandboxId"
        @height-change="sandboxHeight = $event"
        @reloaded="setReloadFeedback('reloaded')"
        @reload-error="setReloadFeedback('failed')"
      />
    </div>

    <div class="isolate">
      <div
        ref="surfaceRef"
        data-codeblock-surface
        class="wui-glass rounded-[var(--codeblock-radius)] [--wui-glass-corner-radius:var(--codeblock-radius)]"
      >
        <div
          ref="toolbarRef"
          data-codeblock-toolbar
          :data-stuck="toolbarStuck ? 'true' : undefined"
          class="z-10 flex flex-wrap items-center justify-between gap-3 rounded-t-[var(--codeblock-radius)] p-3"
          :class="
            collapsible && expanded
              ? toolbarStuck
                ? 'sticky top-[52px] bg-(--wui-color-surface-glass) backdrop-blur-[var(--wui-glass-blur,8px)]'
                : 'sticky top-[52px]'
              : 'relative'
          "
        >
          <web-ui-segmented
            v-if="variants && variants.length > 1"
            :value="flavor"
            :aria-label="switchLabel"
            class="[--wui-font-size:12px] [--wui-segmented-trigger-px:6px]"
            @input="selectFlavorFromEvent"
          >
            <web-ui-segmented-trigger v-for="item in variants" :key="item.value" :value="item.value">
              <span class="flex items-center gap-1.5">
                <web-ui-icon
                  v-if="PACKAGE_MANAGER_ICONS[item.value]"
                  :icon="PACKAGE_MANAGER_ICONS[item.value]"
                  :size="13"
                />
                {{ item.label }}
              </span>
            </web-ui-segmented-trigger>
          </web-ui-segmented>
          <web-ui-segmented
            v-else-if="showFlavorSwitch"
            :value="flavor"
            data-flavor-switch
            aria-label="示例代码语言"
            class="[--wui-font-size:12px] [--wui-segmented-trigger-px:10px]"
            @input="selectFlavorFromEvent"
          >
            <web-ui-segmented-trigger v-for="item in FLAVOR_ORDER" :key="item" :value="item">
              <span class="flex items-center gap-1.5">
                <web-ui-icon :icon="TS_JS_FLAVOR_ICONS[item]" :size="13" :class="TS_JS_FLAVOR_ICON_CLASS[item]" />
                {{ TS_JS_FLAVOR_LABELS[item] }}
              </span>
            </web-ui-segmented-trigger>
          </web-ui-segmented>

          <span v-else class="pl-3 pr-1 font-mono text-xs leading-none tracking-wide text-(--wui-color-text-secondary)">
            {{ active?.lang || 'text' }}
          </span>

          <div class="flex items-center">
            <span class="sr-only" aria-live="polite">{{ copyAnnouncement() }}</span>
            <span class="sr-only" aria-live="polite">{{ reloadAnnouncement() }}</span>
            <web-ui-button-group>
              <web-ui-tooltip portal :content="copyLabel()">
                <web-ui-button icon variant="ghost" data-copy :aria-label="copyLabel()" @click="copyCode()">
                  <PressDrawIcon>
                    <web-ui-icon
                      v-if="copied === 'copied'"
                      :icon="akarIconsCircleCheck"
                      :size="15"
                      class="text-(--wui-color-success)"
                    />
                    <web-ui-icon
                      v-else
                      :icon="copyIcon()"
                      :size="15"
                      :class="copied === 'failed' ? 'text-(--wui-color-danger)' : ''"
                    />
                  </PressDrawIcon>
                </web-ui-button>
              </web-ui-tooltip>
              <web-ui-tooltip v-if="sandboxId" portal :content="reloadLabel()">
                <web-ui-button
                  icon
                  variant="ghost"
                  data-reload-sandbox
                  :aria-label="reloadLabel()"
                  @click="reloadSandbox()"
                >
                  <PressDrawIcon ref="reloadIconRef" manual>
                    <web-ui-icon
                      v-if="reloadStatus === 'reloaded'"
                      :icon="akarIconsCircleCheck"
                      :size="15"
                      class="text-(--wui-color-success)"
                    />
                    <web-ui-icon
                      v-else
                      :icon="reloadIcon()"
                      :size="15"
                      :class="reloadStatus === 'failed' ? 'text-(--wui-color-danger)' : ''"
                    />
                  </PressDrawIcon>
                </web-ui-button>
              </web-ui-tooltip>
              <web-ui-tooltip v-if="collapsible" portal :content="expanded ? '收起代码' : '展开代码'">
                <web-ui-button
                  icon
                  variant="ghost"
                  data-toggle-code
                  :aria-label="expanded ? '收起代码' : '展开代码'"
                  :aria-expanded="expanded"
                  :aria-controls="panelId"
                  @click="controller.toggleExpanded()"
                >
                  <web-ui-icon :icon="expanded ? lucideChevronUp : lucideChevronDown" :size="15" />
                </web-ui-button>
              </web-ui-tooltip>
            </web-ui-button-group>
          </div>
        </div>

        <web-ui-collapse
          v-if="collapsible"
          :open="expanded"
          :peek="`${PEEK_HEIGHT}px`"
          class="rounded-b-[var(--codeblock-radius)] [--wui-collapse-peek-edge-color:var(--wui-color-surface-glass)] [--wui-collapse-peek-edge-ratio:0.6]"
          @click="expandFromPeek()"
        >
          <OverlayScrollbarsComponent
            slot="content"
            :id="panelId"
            :options="appScrollbarsOptions"
            :events="codeScrollbarsEvents"
            class="contain-inline-size overflow-x-auto rounded-b-[var(--codeblock-radius)] p-3 pt-0 font-mono text-xs leading-6"
            data-code
          >
            <div v-html="active?.content ?? ''"></div>
          </OverlayScrollbarsComponent>
        </web-ui-collapse>

        <OverlayScrollbarsComponent
          v-else
          :id="panelId"
          :options="appScrollbarsOptions"
          :events="codeScrollbarsEvents"
          class="overflow-x-auto rounded-b-[var(--codeblock-radius)] p-3 pt-0 font-mono text-xs leading-6"
          data-code
        >
          <div v-html="active?.content ?? ''"></div>
        </OverlayScrollbarsComponent>
      </div>
    </div>
  </article>
</template>
