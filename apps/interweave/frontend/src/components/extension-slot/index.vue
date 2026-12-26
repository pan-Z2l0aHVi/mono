<script setup lang="ts">
import { getActivePinia } from 'pinia'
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
import { useExtensionsStore } from '@/stores/extensions'

interface FlushableExtensionInstance {
  flush?: () => Promise<void>
}

const FLUSH_TIMEOUT_MS = 5000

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

const activePinia = getActivePinia()
const extensionsStore = activePinia ? useExtensionsStore(activePinia) : null

const containerRef = ref<HTMLElement | null>(null)
const vueComponent = shallowRef<Component | null>(null)
const vueInstanceRef = ref<FlushableExtensionInstance | null>(null)

let mountHandle: ExtensionMountHandle | null = null
const loadSeq = ref(0)

const slotEntry = computed(() => props.extension.manifest.frontend?.[props.slotName]?.entry ?? '')
const slotVersion = computed(() =>
  extensionsStore
    ? extensionsStore.getAssetVersion(props.extension.manifest.id, props.extension.manifest.version)
    : props.extension.manifest.version
)

function normalizeError(err: unknown): Error {
  return err instanceof Error ? err : new Error(String(err))
}

function createScopedHost(baseHost: ExtensionHost, seq: number): ExtensionHost {
  const upstreamReport = baseHost.ui.reportError
  return {
    ...baseHost,
    ui: {
      ...baseHost.ui,
      reportError(err: unknown) {
        if (seq !== loadSeq.value || baseHost.signal.aborted) return
        const normalized = normalizeError(err)
        upstreamReport?.(normalized)
        cleanupMounted()
        emit('error', normalized)
      }
    }
  }
}

const scopedVueHost = computed(() => createScopedHost(props.host, loadSeq.value))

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

async function runWithTimeout(task: () => Promise<void>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | null = null
  try {
    await Promise.race([
      task(),
      new Promise<void>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Extension flush timed out after ${FLUSH_TIMEOUT_MS}ms`))
        }, FLUSH_TIMEOUT_MS)
      })
    ])
  } finally {
    if (timer !== null) clearTimeout(timer)
  }
}

async function flush(): Promise<void> {
  const tasks: Array<() => Promise<void>> = []
  const vueInstance = vueInstanceRef.value
  if (typeof vueInstance?.flush === 'function') {
    tasks.push(() => vueInstance.flush!())
  }
  const currentMountHandle = mountHandle
  if (typeof currentMountHandle?.flush === 'function') {
    tasks.push(() => currentMountHandle.flush!())
  }
  for (const task of tasks) {
    try {
      await runWithTimeout(task)
    } catch (err) {
      emit('error', normalizeError(err))
    }
  }
}

async function mountExtension() {
  const seq = ++loadSeq.value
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
        if (seq !== loadSeq.value) return
        emit('loaded')
      },
      onError(err) {
        if (seq !== loadSeq.value) return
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
    const mod: ExtensionModule = await rt.loadModule(props.extension.manifest.id, entry, slotVersion.value)
    if (seq !== loadSeq.value) return

    // 2. Vue 组件导出形态：直接交给宿主 Vue 渲染树挂载。
    if (isVueComponentExport(mod.default)) {
      vueComponent.value = mod.default
      emit('loaded')
      return
    }

    // 3. 跨框架 / 原生命令式挂载形态：优先具名导出 mount，其次 default 函数。
    const mountFn: ExtensionMountFn | null =
      typeof mod.mount === 'function'
        ? mod.mount
        : typeof mod.default === 'function'
          ? (mod.default as ExtensionMountFn)
          : null

    if (!mountFn) {
      throw new Error(`Extension ${props.extension.manifest.id} exported no valid mount function or Vue component`)
    }

    const hostContainer = containerRef.value
    if (!hostContainer) return

    // 为每次挂载创建独立子容器，避免异步卸载竞态下旧扩展向新扩展容器写入脏 DOM。
    const mountRoot = document.createElement('div')
    mountRoot.className = 'h-full w-full min-h-0'
    hostContainer.replaceChildren(mountRoot)

    const scopedHost = createScopedHost(props.host, seq)
    const returned = mountFn(mountRoot, scopedHost)
    if (typeof returned === 'function') {
      mountHandle = { unmount: returned }
    } else if (returned && typeof returned === 'object' && typeof returned.unmount === 'function') {
      mountHandle = returned
    } else {
      mountHandle = {
        unmount() {
          mountRoot.replaceChildren()
        }
      }
    }
    emit('loaded')
  } catch (err) {
    if (seq !== loadSeq.value) return
    cleanupMounted()
    emit('error', normalizeError(err))
  }
}

onErrorCaptured(err => {
  cleanupMounted()
  emit('error', normalizeError(err))
  return false
})

watch(
  [() => props.extension.manifest.id, () => props.slotName, slotEntry, slotVersion, containerRef] as const,
  ([, , , , container]) => {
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
        mountHandle.update(createScopedHost(nextHost, loadSeq.value))
      } catch (err) {
        emit('error', normalizeError(err))
      }
    }
  }
)

onBeforeUnmount(() => {
  loadSeq.value++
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
    <component :is="vueComponent" v-if="vueComponent" ref="vueInstanceRef" :host="scopedVueHost" />
    <div v-show="!vueComponent" ref="containerRef" class="h-full w-full min-h-0" />
  </div>
</template>
