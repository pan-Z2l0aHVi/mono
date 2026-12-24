<script setup lang="ts">
import type { WebUiEvent, WebUiSwitch } from '@greypan/web-ui'
import { toast } from '@greypan/web-ui/components/toast'
import { lucidePlus, materialSymbolsExtensionOutlineSharp } from '@greypan/web-ui/icons'
import { storeToRefs } from 'pinia'
import { onMounted } from 'vue'
import { useRouter } from 'vue-router'

import PageHistoryNav from '@/components/page-history-nav/index.vue'
import { canGoBack, canGoForward } from '@/composables/use-history-nav'
import type { ExtensionState } from '@/services/extensions'
import { useExtensionsStore } from '@/stores/extensions'

definePage({
  meta: { keepAlive: true }
})

const router = useRouter()
const extensionsStore = useExtensionsStore()
const { items, loading, togglingIds } = storeToRefs(extensionsStore)

onMounted(() => {
  void extensionsStore.ensureLoaded()
})

function sourceLabel(item: ExtensionState): string {
  return item.source === 'builtin' ? '内置' : '三方'
}

function connectivityLabel(item: ExtensionState): string {
  return item.manifest.connectivity === 'online' ? '联网' : '离线'
}

function statusLabel(item: ExtensionState): string {
  return item.enabled ? '已启用' : '未启用'
}

async function handleToggle(item: ExtensionState, event: WebUiEvent<WebUiSwitch, 'change'>) {
  const nextEnabled = Boolean(event.target.checked)
  if (nextEnabled === item.enabled) return
  if (!nextEnabled && extensionsStore.isExtensionDirty(item.manifest.id)) {
    const confirmed =
      typeof window !== 'undefined' && typeof window.confirm === 'function'
        ? window.confirm('该扩展当前存在未保存的编辑内容，禁用后将进入只读抢救模式，是否继续？')
        : true
    if (!confirmed) {
      event.target.checked = item.enabled
      return
    }
  }
  try {
    await extensionsStore.setEnabled(item.manifest.id, nextEnabled)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    toast.error(`切换扩展状态失败：${message}`)
  }
}
</script>

<template>
  <header
    slot="header"
    class="relative isolate flex min-h-12 shrink-0 items-center gap-4 px-8 py-3 mobile:px-3 mobile:pl-[calc(var(--wui-layout-mobile-toggle-left,8px)+44px)]"
  >
    <div data-window-drag aria-hidden="true" class="absolute inset-0 -z-10 select-none" />
    <PageHistoryNav
      class="mobile:hidden"
      :can-go-back="canGoBack"
      :can-go-forward="canGoForward"
      @back="router.back()"
      @forward="router.forward()"
    />
  </header>

  <main class="@container h-full w-full overflow-y-auto px-4 pt-3 pb-8 @md:px-6">
    <div class="mx-auto mb-6 flex min-w-0 max-w-5xl items-center gap-3">
      <web-ui-icon :icon="materialSymbolsExtensionOutlineSharp" :size="30" class="shrink-0 text-(--wui-color-accent)" />
      <h1
        class="min-w-0 text-[26px] leading-tight font-bold tracking-[-0.025em] text-(--wui-color-text) @md:text-[34px]"
      >
        扩展中心
      </h1>
    </div>

    <div v-if="loading && items.length === 0" class="grid min-h-48 place-items-center">
      <web-ui-spinner :size="28" />
    </div>

    <div v-else class="mx-auto grid max-w-5xl grid-cols-1 gap-4 @md:grid-cols-2" data-extensions-grid>
      <article
        v-for="item in items"
        :key="item.manifest.id"
        data-extension-card
        :data-extension-id="item.manifest.id"
        class="flex flex-col justify-between gap-4 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) p-5"
      >
        <div class="flex items-start justify-between gap-4">
          <div class="min-w-0 space-y-1.5">
            <h2 class="truncate text-base font-semibold text-(--wui-color-text)">
              {{ item.manifest.name }}
            </h2>
            <p class="text-sm leading-relaxed text-(--wui-color-text-secondary)">
              {{ item.manifest.description }}
            </p>
          </div>
          <web-ui-switch
            class="shrink-0"
            :checked="item.enabled"
            :disabled="togglingIds.has(item.manifest.id)"
            :aria-label="item.manifest.name"
            @change="handleToggle(item, $event)"
          />
        </div>

        <div class="flex flex-wrap items-center gap-2 text-xs">
          <span
            data-extension-source
            class="rounded-full bg-(--wui-color-surface-control) px-2.5 py-0.5 text-(--wui-color-text-secondary)"
          >
            {{ sourceLabel(item) }}
          </span>
          <span
            data-extension-connectivity
            class="rounded-full bg-(--wui-color-surface-control) px-2.5 py-0.5 text-(--wui-color-text-secondary)"
          >
            {{ connectivityLabel(item) }}
          </span>
          <span
            data-extension-status
            class="ml-auto font-medium"
            :class="item.enabled ? 'text-(--wui-color-accent)' : 'text-(--wui-color-text-tertiary)'"
          >
            {{ statusLabel(item) }}
          </span>
        </div>
      </article>

      <article
        data-extension-placeholder-card
        class="flex min-h-36 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-(--wui-color-border) p-5 text-center text-(--wui-color-text-tertiary)"
      >
        <web-ui-icon :icon="lucidePlus" :size="20" />
        <p class="text-sm font-medium text-(--wui-color-text-secondary)">更多扩展即将到来</p>
        <p class="text-xs">支持内置与第三方扩展按需接入</p>
      </article>
    </div>
  </main>
</template>
