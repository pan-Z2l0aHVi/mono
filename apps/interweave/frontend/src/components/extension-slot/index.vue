<script setup lang="ts">
import { computed, onBeforeUnmount, onErrorCaptured, ref, shallowRef, watch, type Component } from 'vue'

import {
  createExtensionsRuntime,
  type ExtensionHost,
  type ExtensionModule,
  type ExtensionMountFn,
  type ExtensionMountHandle,
  type ExtensionsRuntime,
  type ExtensionState
} from '@/services/extensions'
import { resolveBuiltinAsyncComponent } from '@/services/extensions/builtin-components'

interface FlushableExtensionInstance {
  flush?: () => Promise<void>
}

const props = defineProps<{
  extension: ExtensionState
  slotName: string
  host: ExtensionHost
  runtime?: ExtensionsRuntime
}>()

const emit = defineEmits<{
  loaded: []
  error: [error: Error]
}>()

const containerRef = ref<HTMLElement | null>(null)
const vueComponent = shallowRef<Component | null>(null)
const vueInstanceRef = ref<FlushableExtensionInstance | null>(null)

let mountHandle: ExtensionMountHandle | null = null
let loadSeq = 0

const slotEntry = computed(() => props.extension.manifest.frontend?.[props.slotName]?.entry ?? '')

function isVueComponentExport(candidate: unknown): candidate is Component {
  if (!candidate || typeof candidate !== 'object') return false
  const record = candidate as Record<string, unknown>
  return (
    typeof record.render === 'function' ||
    typeof record.setup === 'function' ||
    typeof record.template === 'string' ||
    '__vccOpts' in record
  )
}

function cleanupMounted() {
  if (mountHandle) {
    try {
      mountHandle.unmount()
    } catch {
      // 忽略插件卸载阶段异常，避免影响宿主状态清理。
    }
    mountHandle = null
  }
  vueComponent.value = null
  vueInstanceRef.value = null
  if (containerRef.value) {
    containerRef.value.replaceChildren()
  }
}

async function flush(): Promise<void> {
  const fn = vueInstanceRef.value?.flush
  if (typeof fn === 'function') {
    await fn()
  }
}

async function mountExtension() {
  const seq = ++loadSeq
  cleanupMounted()

  const entry = slotEntry.value
  if (!entry) {
    emit('error', new Error(`Extension ${props.extension.manifest.id} has no entry for slot ${props.slotName}`))
    return
  }

  // 1. 生产与 Demo 路径（未显式注入 test runtime 时）：优先以 Vue 异步组件挂载内置扩展。
  if (!props.runtime) {
    const asyncComp = resolveBuiltinAsyncComponent(props.extension.manifest.id, props.slotName, {
      onLoaded() {
        if (seq !== loadSeq) return
        emit('loaded')
      },
      onError(err) {
        if (seq !== loadSeq) return
        cleanupMounted()
        emit('error', err)
      }
    })
    if (asyncComp) {
      vueComponent.value = asyncComp
      return
    }
  }

  const rt = props.runtime ?? createExtensionsRuntime()
  try {
    const mod: ExtensionModule = await rt.loadModule(props.extension.manifest.id, entry)
    if (seq !== loadSeq) return

    // 2. Vue 组件导出形态：直接交给宿主 Vue 渲染树挂载。
    if (isVueComponentExport(mod.default)) {
      vueComponent.value = mod.default
      emit('loaded')
      return
    }

    // 3. 框架无关挂载函数形态：优先命名导出 mount，其次 default 函数。
    const mountFn: ExtensionMountFn | null =
      typeof mod.mount === 'function'
        ? mod.mount
        : typeof mod.default === 'function'
          ? (mod.default as ExtensionMountFn)
          : null

    if (!mountFn) {
      throw new Error(`Extension ${props.extension.manifest.id} exported no valid mount function or Vue component`)
    }

    const container = containerRef.value
    if (!container) return

    const returned = mountFn(container, props.host)
    if (typeof returned === 'function') {
      mountHandle = { unmount: returned }
    } else if (returned && typeof returned === 'object' && typeof returned.unmount === 'function') {
      mountHandle = returned
    } else {
      mountHandle = {
        unmount() {
          container.replaceChildren()
        }
      }
    }
    emit('loaded')
  } catch (err) {
    if (seq !== loadSeq) return
    cleanupMounted()
    emit('error', err instanceof Error ? err : new Error(String(err)))
  }
}

onErrorCaptured(err => {
  cleanupMounted()
  emit('error', err instanceof Error ? err : new Error(String(err)))
  return false
})

watch(
  [() => props.extension.manifest.id, () => props.slotName, slotEntry, containerRef] as const,
  ([, , , container]) => {
    if (!container) return
    void mountExtension()
  },
  { immediate: true }
)

watch(
  () => props.host,
  nextHost => {
    if (mountHandle?.update) {
      try {
        mountHandle.update(nextHost)
      } catch (err) {
        emit('error', err instanceof Error ? err : new Error(String(err)))
      }
    }
  }
)

onBeforeUnmount(() => {
  loadSeq++
  cleanupMounted()
})

defineExpose({
  flush
})
</script>

<template>
  <div
    class="relative h-full w-full min-h-0"
    :data-extension-slot="slotName"
    :data-extension-id="extension.manifest.id"
  >
    <component :is="vueComponent" v-if="vueComponent" ref="vueInstanceRef" :host="host" />
    <div v-show="!vueComponent" ref="containerRef" class="h-full w-full min-h-0" />
  </div>
</template>
