<script setup lang="ts">
import {
  createSandboxHost,
  SANDBOX_THEME_ELEMENT_ID,
  type SandboxSnapshot,
  type SandboxTheme
} from '@greypan/codeblock-sandbox'
import { computed, onBeforeUnmount, onMounted, shallowRef, watch } from 'vue'

interface SandboxLayer {
  readonly key: number
  readonly src: string
  readonly role: 'active' | 'outgoing' | 'incoming'
  readonly height: number
}

const props = defineProps<{
  sandboxId: string
}>()

const emit = defineEmits<{
  reloaded: []
  reloadError: []
  heightChange: [height: number]
}>()

function readHostTheme(): SandboxTheme {
  if (typeof document === 'undefined') return 'light'
  const themeEl = document.querySelector('web-ui-theme')
  return themeEl?.getAttribute('resolved-appearance') === 'dark' ? 'dark' : 'light'
}

function createActiveLayer(next: SandboxSnapshot): SandboxLayer {
  return {
    key: next.reloadKey,
    src: next.src,
    role: 'active',
    height: next.height
  }
}

const host = createSandboxHost({
  baseUrl: import.meta.env.BASE_URL,
  sandboxId: props.sandboxId,
  initialTheme: readHostTheme(),
  minHeight: 0,
  defaultHeight: 0
})

const snapshot = shallowRef<SandboxSnapshot>(host.getSnapshot())
const layers = shallowRef<readonly SandboxLayer[]>([createActiveLayer(snapshot.value)])

let hasReadyFrame = snapshot.value.status === 'ready' || snapshot.value.status === 'error'
const frameMap = new Map<number, HTMLIFrameElement>()
const targetFrameRef = shallowRef<HTMLIFrameElement | null>(null)

function syncTargetFrame() {
  targetFrameRef.value = frameMap.get(snapshot.value.reloadKey) ?? null
}

function setLayerFrame(key: number, el: HTMLIFrameElement | null) {
  if (el) {
    frameMap.set(key, el)
  } else {
    frameMap.delete(key)
  }
  if (key === snapshot.value.reloadKey) {
    targetFrameRef.value = el
  }
}

function syncOutgoingTheme(nextTheme: SandboxTheme) {
  const outgoing = layers.value.find(layer => layer.role === 'outgoing')
  if (!outgoing) return
  const doc = frameMap.get(outgoing.key)?.contentDocument
  if (!doc) return
  doc.documentElement.dataset.theme = nextTheme
  doc.getElementById(SANDBOX_THEME_ELEMENT_ID)?.setAttribute('appearance', nextTheme)
}

function reconcileLayers(next: SandboxSnapshot) {
  const prev = layers.value
  const currentActive = prev.find(layer => layer.role === 'outgoing') ?? prev.find(layer => layer.role === 'active')

  if (next.status === 'ready' || next.status === 'error') {
    hasReadyFrame = true
    layers.value = [createActiveLayer(next)]
    return
  }

  // 重载且已有就绪帧：保留旧帧在原位显示，新帧在底层透明预加载，就绪后再原子切换
  if (hasReadyFrame && currentActive) {
    const outgoing = prev.find(layer => layer.role === 'outgoing')
    if (outgoing) {
      const incoming = prev.find(layer => layer.role === 'incoming')
      if (next.reloadKey !== outgoing.key) {
        layers.value = [
          outgoing,
          {
            key: next.reloadKey,
            src: next.src,
            role: 'incoming',
            height: outgoing.height
          }
        ]
      } else if (incoming) {
        layers.value = [outgoing, { ...incoming, src: next.src, height: outgoing.height }]
      } else {
        layers.value = [outgoing]
      }
      return
    }

    if (currentActive.key !== next.reloadKey) {
      layers.value = [
        { ...currentActive, role: 'outgoing' },
        {
          key: next.reloadKey,
          src: next.src,
          role: 'incoming',
          height: currentActive.height
        }
      ]
      return
    }
  }

  layers.value = [createActiveLayer(next)]
}

let pendingReloadKey: number | null = null

const unsubscribe = host.subscribe(() => {
  const next = host.getSnapshot()
  snapshot.value = next
  reconcileLayers(next)
  syncTargetFrame()
  if (pendingReloadKey !== null && next.reloadKey === pendingReloadKey) {
    if (next.status === 'ready') {
      pendingReloadKey = null
      emit('reloaded')
    } else if (next.status === 'error') {
      pendingReloadKey = null
      emit('reloadError')
    }
  }
})

watch(
  targetFrameRef,
  (frame, _, onCleanup) => {
    const detach = host.attach(frame)
    onCleanup(detach)
  },
  { flush: 'post' }
)

const containerHeight = computed(() => {
  const visible = layers.value.find(layer => layer.role !== 'incoming') ?? layers.value[0]
  return visible ? visible.height : snapshot.value.height
})

watch(
  containerHeight,
  height => {
    emit('heightChange', height)
  },
  { immediate: true }
)

let observer: MutationObserver | undefined
onMounted(() => {
  const themeEl = document.querySelector('web-ui-theme')
  if (themeEl) {
    observer = new MutationObserver(() => {
      const nextTheme = readHostTheme()
      host.setTheme(nextTheme)
      syncOutgoingTheme(nextTheme)
    })
    observer.observe(themeEl, { attributes: true, attributeFilter: ['resolved-appearance'] })
  }
})

onBeforeUnmount(() => {
  observer?.disconnect()
  unsubscribe()
  frameMap.clear()
  host.dispose()
})

defineExpose({
  reload: () => {
    pendingReloadKey = host.getSnapshot().reloadKey + 1
    host.reload()
  }
})
</script>

<template>
  <div
    class="relative w-full"
    :class="containerHeight > 0 ? '' : 'min-h-[120px] overflow-hidden'"
    :style="containerHeight > 0 ? { height: `${containerHeight}px` } : undefined"
  >
    <iframe
      v-for="layer in layers"
      :key="layer.key"
      :ref="el => setLayerFrame(layer.key, el as HTMLIFrameElement | null)"
      :src="layer.src"
      :title="layer.role === 'incoming' ? undefined : '代码运行沙箱'"
      :aria-hidden="layer.role === 'incoming' ? 'true' : undefined"
      :tabindex="layer.role === 'incoming' ? -1 : undefined"
      allow="clipboard-read; clipboard-write"
      :style="{ height: `${layer.height}px` }"
      class="block w-full overflow-hidden rounded-md bg-(--wui-color-page)"
      :class="layer.role === 'incoming' ? 'pointer-events-none absolute inset-0 opacity-0' : ''"
    />
  </div>
</template>
