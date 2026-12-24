<script setup lang="ts">
import { lucidePlus, lucidePuzzle } from '@greypan/icons'
import type { WebUiEvent, WebUiSwitch } from '@greypan/web-ui'
import { toast } from '@greypan/web-ui/components/toast'
import { storeToRefs } from 'pinia'
import { onMounted, reactive } from 'vue'
import { useRouter } from 'vue-router'

import PageHistoryNav from '@/components/page-history-nav/index.vue'
import { canGoBack, canGoForward } from '@/composables/use-history-nav'
import { resolveExtensionLogoUrl, type ExtensionState } from '@/services/extensions'
import { useExtensionsStore } from '@/stores/extensions'

definePage({
  meta: { keepAlive: true }
})

const router = useRouter()
const extensionsStore = useExtensionsStore()
const { items, loading, togglingIds } = storeToRefs(extensionsStore)
const failedLogos = reactive<Record<string, boolean>>({})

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

function logoUrl(item: ExtensionState): string | null {
  if (failedLogos[item.manifest.id]) return null
  return resolveExtensionLogoUrl(item.manifest.id, item.manifest.logo)
}

function handleLogoError(id: string) {
  failedLogos[id] = true
}

function handleImportPackage() {
  toast.info('导入扩展包功能即将支持')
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
    class="relative isolate flex min-h-12 shrink-0 items-center justify-between gap-4 px-8 py-3 mobile:px-3 mobile:pl-[calc(var(--wui-layout-mobile-toggle-left,8px)+44px)]"
  >
    <div data-window-drag aria-hidden="true" class="absolute inset-0 -z-10 select-none" />
    <PageHistoryNav
      class="mobile:hidden"
      :can-go-back="canGoBack"
      :can-go-forward="canGoForward"
      @back="router.back()"
      @forward="router.forward()"
    />
    <web-ui-button class="ml-auto shrink-0" data-import-extension-button @click="handleImportPackage">
      导入扩展包
    </web-ui-button>
  </header>

  <main class="@container h-full w-full overflow-y-auto px-8 pt-4 pb-10 @md:px-14 @2xl:px-20">
    <div class="mx-auto max-w-4xl">
      <h1
        class="mb-7 min-w-0 text-[28px] leading-tight font-bold tracking-[-0.025em] text-(--wui-color-text) @md:text-[34px]"
      >
        扩展中心
      </h1>

      <div v-if="loading && items.length === 0" class="grid min-h-48 place-items-center">
        <web-ui-spinner :size="28" />
      </div>

      <div v-else class="grid grid-cols-1 gap-5 @md:grid-cols-2" data-extensions-grid>
        <article
          v-for="item in items"
          :key="item.manifest.id"
          data-extension-card
          :data-extension-id="item.manifest.id"
          class="flex flex-col justify-between gap-4 rounded-[28px] border border-(--wui-color-border)/70 bg-(--wui-color-surface) p-5 shadow-[0_2px_12px_rgba(15,23,42,0.04)] transition-[box-shadow,border-color] duration-200 hover:shadow-[0_6px_22px_rgba(15,23,42,0.07)] dark:shadow-[0_4px_18px_rgba(0,0,0,0.22)] dark:hover:shadow-[0_8px_28px_rgba(0,0,0,0.3)]"
        >
          <div class="flex items-start gap-4">
            <div
              class="grid size-14 shrink-0 place-items-center overflow-hidden rounded-[16px] bg-(--wui-color-surface-control) shadow-[0_2px_8px_rgba(15,23,42,0.08)]"
              data-extension-logo-wrap
            >
              <img
                v-if="logoUrl(item)"
                :src="logoUrl(item)!"
                :alt="`${item.manifest.name} 图标`"
                class="size-full object-cover"
                data-extension-logo
                @error="handleLogoError(item.manifest.id)"
              />
              <web-ui-icon
                v-else
                :icon="lucidePuzzle"
                :size="28"
                class="text-(--wui-color-text-secondary)"
                aria-hidden="true"
              />
            </div>

            <div class="flex min-w-0 flex-1 items-start justify-between gap-3">
              <div class="min-w-0 space-y-1">
                <h2 class="truncate text-base font-semibold tracking-[-0.015em] text-(--wui-color-text)">
                  {{ item.manifest.name }}
                </h2>
                <p class="line-clamp-3 text-sm leading-relaxed text-(--wui-color-text-secondary)">
                  {{ item.manifest.description }}
                </p>
              </div>
              <web-ui-switch
                class="mt-0.5 shrink-0"
                :checked="item.enabled"
                :disabled="togglingIds.has(item.manifest.id)"
                :aria-label="item.manifest.name"
                @change="handleToggle(item, $event)"
              />
            </div>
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
          class="flex min-h-36 flex-col items-center justify-center gap-2 rounded-[28px] border border-dashed border-(--wui-color-border) bg-(--wui-color-surface)/40 p-5 text-center text-(--wui-color-text-tertiary)"
        >
          <web-ui-icon :icon="lucidePlus" :size="20" />
          <p class="text-sm font-medium text-(--wui-color-text-secondary)">更多扩展即将到来</p>
          <p class="text-xs">支持内置与第三方扩展按需接入</p>
        </article>
      </div>
    </div>
  </main>
</template>
