<script setup lang="ts">
import { createSandboxHost, type SandboxTheme } from '@greypan/codeblock-sandbox'
import { onBeforeUnmount, onMounted, shallowRef, watch } from 'vue'

const props = defineProps<{
  sandboxId: string
}>()

function readHostTheme(): SandboxTheme {
  if (typeof document === 'undefined') return 'light'
  const themeEl = document.querySelector('web-ui-theme')
  return themeEl?.getAttribute('resolved-appearance') === 'dark' ? 'dark' : 'light'
}

const host = createSandboxHost({
  baseUrl: import.meta.env.BASE_URL,
  sandboxId: props.sandboxId,
  initialTheme: readHostTheme()
})

const snapshot = shallowRef(host.getSnapshot())
const unsubscribe = host.subscribe(() => {
  snapshot.value = host.getSnapshot()
})

const frameRef = shallowRef<HTMLIFrameElement | null>(null)

watch(
  frameRef,
  (frame, _, onCleanup) => {
    const detach = host.attach(frame)
    onCleanup(detach)
  },
  { flush: 'post' }
)

let observer: MutationObserver | undefined
onMounted(() => {
  const themeEl = document.querySelector('web-ui-theme')
  if (themeEl) {
    observer = new MutationObserver(() => {
      host.setTheme(readHostTheme())
    })
    observer.observe(themeEl, { attributes: true, attributeFilter: ['resolved-appearance'] })
  }
})

onBeforeUnmount(() => {
  observer?.disconnect()
  unsubscribe()
  host.dispose()
})

defineExpose({
  reload: () => host.reload()
})
</script>

<template>
  <iframe
    :key="snapshot.reloadKey"
    ref="frameRef"
    :src="snapshot.src"
    title="代码运行沙箱"
    allow="clipboard-read; clipboard-write"
    class="w-full overflow-hidden rounded-md border border-(--wui-color-border) bg-(--wui-color-page)"
  />
</template>
