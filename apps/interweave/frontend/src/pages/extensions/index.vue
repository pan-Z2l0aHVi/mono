<script setup lang="ts">
import { lucidePackageOpen, lucidePlus, lucidePuzzle, lucideRefreshCw, lucideUpload } from '@greypan/icons/lucide'
import { octiconTrash16 } from '@greypan/icons/octicon'
import type { WebUiContextMenu, WebUiEvent, WebUiSwitch } from '@greypan/web-ui'
import { toast } from '@greypan/web-ui/components/toast'
import { storeToRefs } from 'pinia'
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'

import aiAssistantIcon from '@/assets/mock-extensions/ai-assistant.svg'
import ebookReaderIcon from '@/assets/mock-extensions/ebook-reader.svg'
import markdownPreviewIcon from '@/assets/mock-extensions/markdown-preview.svg'
import pdfAnnotatorIcon from '@/assets/mock-extensions/pdf-annotator.svg'
import textEditorIcon from '@/assets/mock-extensions/text-editor.svg'
import ConfirmDialog from '@/components/confirm-dialog/index.vue'
import PageHistoryNav from '@/components/page-history-nav/index.vue'
import { canGoBack, canGoForward } from '@/composables/use-history-nav'
import { resolveExtensionLogoUrl, type ExtensionManifest, type ExtensionState } from '@/services/extensions'
import { useExtensionsStore } from '@/stores/extensions'

definePage({
  meta: { keepAlive: true }
})

const router = useRouter()
const extensionsStore = useExtensionsStore()
const { items, loading, importing, togglingIds, assetVersionMap } = storeToRefs(extensionsStore)
const failedLogos = reactive<Record<string, boolean>>({})
const mockEnabledMap = reactive<Record<string, boolean>>({
  'mock.document-editor': true,
  'mock.markdown-preview': true,
  'mock.pdf-annotator': false
})

const MOCK_EXTENSIONS: ExtensionState[] = [
  {
    manifest: {
      schemaVersion: 1,
      id: 'mock.document-editor',
      name: '纯文本编辑',
      version: '0.2.0',
      description: '在预览中直接编辑纯文本文件，自动保存并支持撤销重做。支持格式：.txt、.text、.log',
      connectivity: 'offline'
    },
    source: 'builtin',
    enabled: true
  },
  {
    manifest: {
      schemaVersion: 1,
      id: 'mock.markdown-preview',
      name: 'Markdown 增强预览',
      version: '0.4.1',
      description: '提供目录大纲、数学公式、Mermaid 图表与代码高亮增强渲染。支持格式：.md、.mdx',
      connectivity: 'offline'
    },
    source: 'builtin',
    enabled: true
  },
  {
    manifest: {
      schemaVersion: 1,
      id: 'mock.pdf-annotator',
      name: 'PDF 批注与摘要',
      version: '0.1.3',
      description: '支持高亮标注、书签跳转与联网语义摘要提取。支持格式：.pdf',
      connectivity: 'online'
    },
    source: 'third-party',
    enabled: false
  }
]

const AVAILABLE_MOCK_EXTENSIONS: ExtensionState[] = [
  {
    manifest: {
      schemaVersion: 1,
      id: 'mock.ebook-reader',
      name: '电子书阅读器',
      version: '0.3.0',
      description: '沉浸式排版阅读与书签进度同步，支持章节目录跳转。支持格式：.epub',
      connectivity: 'offline'
    },
    source: 'third-party',
    enabled: true
  },
  {
    manifest: {
      schemaVersion: 1,
      id: 'mock.ai-assistant',
      name: 'AI 助手',
      version: '1.0.0',
      description: '基于资源内容进行智能摘要、关键词提取与语义问答检索。',
      connectivity: 'online'
    },
    source: 'third-party',
    enabled: true
  }
]

const MOCK_EXTENSION_LOGOS: Record<string, string> = {
  'mock.document-editor': textEditorIcon,
  'mock.markdown-preview': markdownPreviewIcon,
  'mock.pdf-annotator': pdfAnnotatorIcon,
  'mock.ebook-reader': ebookReaderIcon,
  'mock.ai-assistant': aiAssistantIcon
}

const removedMockIds = ref<string[]>([])
const installedMockIds = ref<string[]>([])
const installProgressMap = reactive<Record<string, number>>({})
const installTimers = new Map<string, ReturnType<typeof setInterval>>()

const MOCK_PACKAGE_SIZES_MB: Record<string, number> = {
  'mock.ebook-reader': 3.4,
  'mock.ai-assistant': 12.8
}

function formatInstallProgress(id: string, percent: number): string {
  const total = MOCK_PACKAGE_SIZES_MB[id] ?? 4.0
  const downloaded = ((total * percent) / 100).toFixed(1)
  return `${downloaded} / ${total.toFixed(1)} MB`
}

function clearInstallTimer(id: string) {
  const timer = installTimers.get(id)
  if (timer !== undefined) {
    clearInterval(timer)
    installTimers.delete(id)
  }
}

onBeforeUnmount(() => {
  for (const timer of installTimers.values()) clearInterval(timer)
  installTimers.clear()
})

const isShowingMock = computed(() => items.value.length === 0)
const displayItems = computed<ExtensionState[]>(() => {
  if (items.value.length > 0) return items.value
  const promoted = AVAILABLE_MOCK_EXTENSIONS.filter(item => installedMockIds.value.includes(item.manifest.id))
  return [...MOCK_EXTENSIONS, ...promoted]
    .filter(item => !removedMockIds.value.includes(item.manifest.id))
    .map(item => ({
      ...item,
      enabled: mockEnabledMap[item.manifest.id] ?? item.enabled
    }))
})
const availableItems = computed<ExtensionState[]>(() =>
  isShowingMock.value
    ? AVAILABLE_MOCK_EXTENSIONS.filter(item => !installedMockIds.value.includes(item.manifest.id))
    : []
)

function handleInstallExtension(item: ExtensionState) {
  const id = item.manifest.id
  if (id in installProgressMap) return
  installProgressMap[id] = 0
  clearInstallTimer(id)
  const timer = setInterval(() => {
    const next = Math.min((installProgressMap[id] ?? 0) + 12, 100)
    installProgressMap[id] = next
    if (next >= 100) {
      clearInstallTimer(id)
      delete installProgressMap[id]
      if (!installedMockIds.value.includes(id)) {
        installedMockIds.value = [...installedMockIds.value, id]
      }
      removedMockIds.value = removedMockIds.value.filter(removedId => removedId !== id)
      mockEnabledMap[id] = true
      toast.info(`已安装「${item.manifest.name}」`)
    }
  }, 180)
  installTimers.set(id, timer)
}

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
  if (MOCK_EXTENSION_LOGOS[item.manifest.id]) return MOCK_EXTENSION_LOGOS[item.manifest.id]!
  if (isShowingMock.value) return null
  if (failedLogos[item.manifest.id]) return null
  return resolveExtensionLogoUrl(item.manifest.id, item.manifest.logo, assetVersionMap.value[item.manifest.id])
}

function handleLogoError(id: string) {
  failedLogos[id] = true
}

const contextMenuRef = ref<WebUiContextMenu | null>(null)
const contextExtension = ref<ExtensionState | null>(null)
const uninstallTarget = ref<ExtensionState | null>(null)
const uninstallConfirmOpen = ref(false)

interface PendingOverwrite {
  zipPath: string
  existing: ExtensionState
  incoming: ExtensionManifest
}

const pendingOverwrite = ref<PendingOverwrite | null>(null)
const overwriteConfirmOpen = ref(false)

const overwriteConfirmMessage = computed(() => {
  const pending = pendingOverwrite.value
  if (!pending) return ''
  const base = `已安装第三方扩展「${pending.existing.manifest.name}」（v${pending.existing.manifest.version}），是否用新包（v${pending.incoming.version}）覆盖并保持启用？`
  if (extensionsStore.isExtensionDirty(pending.existing.manifest.id)) {
    return `${base} 当前该扩展存在未保存的编辑内容，覆盖后将重新加载。`
  }
  return base
})

function formatImportError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error)
  if (raw.includes('EXTENSION_IMPORT_BUILTIN_CONFLICT')) {
    return '导入失败：扩展 ID 与内置扩展冲突，无法导入'
  }
  if (raw.includes('EXTENSION_IMPORT_INVALID_ZIP')) {
    return '导入失败：所选文件不是有效的 .zip 扩展包'
  }
  if (raw.includes('EXTENSION_IMPORT_TOO_LARGE')) {
    return '导入失败：扩展包体积或文件数量超过安全限制'
  }
  if (raw.includes('EXTENSION_IMPORT_INVALID_MANIFEST')) {
    return '导入失败：扩展包缺少有效的 manifest.json 或配置不合法'
  }
  if (raw.includes('EXTENSION_IMPORT_MISSING_ASSET')) {
    return '导入失败：扩展包缺少清单中声明的入口或图标文件'
  }
  if (raw.includes('EXTENSION_IMPORT_DISALLOWED_ENTRY') || raw.includes('invalid extension asset path')) {
    return '导入失败：扩展包包含不允许的入口路径或符号链接'
  }
  if (raw.includes('EXTENSION_IMPORT_TARGET_MISMATCH')) {
    return '导入失败：待覆盖的扩展包内容已变化，请重新选择导入'
  }
  return `导入扩展包失败：${raw}`
}

function handleCardContextMenu(item: ExtensionState, event: MouseEvent) {
  event.preventDefault()
  event.stopPropagation()
  contextExtension.value = item
  contextMenuRef.value?.openAt(event.clientX, event.clientY)
}

function handleExtensionUpdate() {
  const item = contextExtension.value
  if (!item) return
  toast.info(`「${item.manifest.name}」检查更新功能即将支持`)
}

function handleExtensionExport() {
  const item = contextExtension.value
  if (!item) return
  toast.info(`「${item.manifest.name}」导出扩展包功能即将支持`)
}

function handleExtensionUninstall() {
  const item = contextExtension.value
  if (!item) return
  uninstallTarget.value = item
  uninstallConfirmOpen.value = true
}

function confirmUninstall() {
  const target = uninstallTarget.value
  uninstallConfirmOpen.value = false
  if (!target) return
  if (isShowingMock.value) {
    const id = target.manifest.id
    if (AVAILABLE_MOCK_EXTENSIONS.some(item => item.manifest.id === id)) {
      installedMockIds.value = installedMockIds.value.filter(installedId => installedId !== id)
    } else {
      removedMockIds.value = [...removedMockIds.value, id]
    }
    toast.info(`已卸载「${target.manifest.name}」`)
    return
  }
  toast.info(`「${target.manifest.name}」卸载功能即将支持`)
}

function cancelUninstall() {
  uninstallConfirmOpen.value = false
}

async function handleImportPackage() {
  if (importing.value) return
  if (!extensionsStore.isAvailable) {
    toast.error('当前运行环境不支持导入本地扩展包')
    return
  }
  let zipPath: string | null
  try {
    zipPath = await extensionsStore.chooseExtensionPackage()
  } catch (error) {
    toast.error(formatImportError(error))
    return
  }
  if (!zipPath) return
  try {
    const result = await extensionsStore.importPackage(zipPath, false)
    if (result.status === 'conflict') {
      pendingOverwrite.value = {
        zipPath,
        existing: result.existing,
        incoming: result.incoming
      }
      overwriteConfirmOpen.value = true
      return
    }
    delete failedLogos[result.extension.manifest.id]
    toast.success(`已导入并启用「${result.extension.manifest.name}」`)
  } catch (error) {
    toast.error(formatImportError(error))
  }
}

async function confirmOverwrite() {
  const pending = pendingOverwrite.value
  if (!pending || importing.value) return
  try {
    const result = await extensionsStore.importPackage(pending.zipPath, true, pending.existing.manifest.id)
    overwriteConfirmOpen.value = false
    if (result.status === 'imported') {
      delete failedLogos[result.extension.manifest.id]
      toast.success(`已覆盖并启用「${result.extension.manifest.name}」`)
    }
  } catch (error) {
    overwriteConfirmOpen.value = false
    toast.error(formatImportError(error))
  }
}

function cancelOverwrite() {
  if (importing.value) return
  overwriteConfirmOpen.value = false
}

function handleOverwriteDialogClosed() {
  if (!overwriteConfirmOpen.value) {
    pendingOverwrite.value = null
  }
}

async function handleToggle(item: ExtensionState, event: WebUiEvent<WebUiSwitch, 'change'>) {
  const nextEnabled = Boolean(event.target.checked)
  if (nextEnabled === item.enabled) return
  if (isShowingMock.value) {
    mockEnabledMap[item.manifest.id] = nextEnabled
    return
  }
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
    class="relative isolate flex w-full min-h-12 shrink-0 items-center gap-4 px-8 py-3 mobile:px-3 mobile:pl-[calc(var(--wui-layout-mobile-toggle-left,8px)+44px)]"
  >
    <div data-window-drag aria-hidden="true" class="absolute inset-0 -z-10 select-none" />
    <PageHistoryNav
      class="mobile:hidden"
      :can-go-back="canGoBack"
      :can-go-forward="canGoForward"
      @back="router.back()"
      @forward="router.forward()"
    />
    <div class="ml-auto flex min-w-0 shrink-0 items-center gap-3">
      <web-ui-button
        class="[--wui-button-color:var(--wui-color-accent)] [--wui-icon-color:var(--wui-color-accent)]"
        data-import-extension-button
        :disabled="importing"
        :loading="importing"
        @click="handleImportPackage"
      >
        <web-ui-icon slot="prefix" :icon="lucidePackageOpen" />
        导入扩展包
      </web-ui-button>
    </div>
  </header>

  <main class="@container h-full w-full overflow-y-auto px-8 pt-4 pb-10 @md:px-14 @2xl:px-20" @contextmenu.prevent>
    <div class="mx-auto max-w-[740px]">
      <h1
        class="mb-6 min-w-0 text-[26px] leading-tight font-bold tracking-[-0.025em] text-(--wui-color-text) @md:text-[30px]"
      >
        扩展中心
      </h1>

      <div v-if="loading && items.length === 0" class="grid min-h-48 place-items-center">
        <web-ui-spinner :size="28" />
      </div>

      <template v-else>
        <section aria-labelledby="extensions-installed-heading">
          <h2
            id="extensions-installed-heading"
            class="mb-3.5 text-[12px] leading-4 font-medium text-(--wui-color-text-secondary)"
          >
            已安装
          </h2>
          <div class="grid auto-rows-fr grid-cols-1 gap-7 @md:grid-cols-2" data-extensions-grid>
            <article
              v-for="item in displayItems"
              :key="item.manifest.id"
              data-extension-card
              :data-extension-id="item.manifest.id"
              class="wui-glass flex flex-col justify-between gap-4 rounded-[28px] p-5 [--wui-glass-corner-radius:28px] transition-transform duration-200"
              @contextmenu="handleCardContextMenu(item, $event)"
            >
              <div class="flex items-start gap-4">
                <div
                  class="grid size-14 shrink-0 place-items-center overflow-hidden rounded-[22.37%] bg-(--wui-color-surface-control) shadow-[0_2px_8px_rgba(15,23,42,0.08)] ring-1 ring-inset ring-black/6 dark:ring-white/10"
                  data-extension-logo-wrap
                >
                  <img
                    v-if="logoUrl(item)"
                    :src="logoUrl(item)!"
                    :alt="`${item.manifest.name} 图标`"
                    class="block size-full object-cover"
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

                <div class="min-w-0 flex-1 space-y-1">
                  <h3 class="truncate text-base font-semibold tracking-[-0.015em] text-(--wui-color-text)">
                    {{ item.manifest.name }}
                  </h3>
                  <p class="line-clamp-3 text-sm leading-relaxed text-(--wui-color-text-secondary)">
                    {{ item.manifest.description }}
                  </p>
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
                <div class="ml-auto flex shrink-0 items-center gap-2.5">
                  <span
                    data-extension-status
                    role="img"
                    :title="statusLabel(item)"
                    :aria-label="statusLabel(item)"
                    class="inline-flex items-center"
                  >
                    <span
                      class="size-1.5 rounded-full"
                      :class="item.enabled ? 'bg-[#34c759]' : 'bg-[#ffcc00]'"
                      aria-hidden="true"
                    />
                  </span>
                  <web-ui-switch
                    :checked="item.enabled"
                    :disabled="togglingIds.has(item.manifest.id)"
                    :aria-label="item.manifest.name"
                    @change="handleToggle(item, $event)"
                  />
                </div>
              </div>
            </article>
          </div>
        </section>

        <section class="mt-9" aria-labelledby="extensions-available-heading">
          <h2
            id="extensions-available-heading"
            class="mb-3.5 text-[12px] leading-4 font-medium text-(--wui-color-text-secondary)"
          >
            未安装
          </h2>
          <div class="grid auto-rows-fr grid-cols-1 gap-7 @md:grid-cols-2" data-extensions-available-grid>
            <article
              v-for="item in availableItems"
              :key="item.manifest.id"
              data-extension-available-card
              :data-extension-id="item.manifest.id"
              class="wui-glass flex h-full flex-col justify-between gap-4 rounded-[28px] p-5 [--wui-glass-corner-radius:28px] transition-transform duration-200"
            >
              <div class="flex items-start gap-4">
                <div
                  class="grid size-14 shrink-0 place-items-center overflow-hidden rounded-[22.37%] bg-(--wui-color-surface-control) shadow-[0_2px_8px_rgba(15,23,42,0.08)] ring-1 ring-inset ring-black/6 dark:ring-white/10"
                  data-extension-logo-wrap
                >
                  <img
                    v-if="logoUrl(item)"
                    :src="logoUrl(item)!"
                    :alt="`${item.manifest.name} 图标`"
                    class="block size-full object-cover"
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

                <div class="min-w-0 flex-1 space-y-1">
                  <h3 class="truncate text-base font-semibold tracking-[-0.015em] text-(--wui-color-text)">
                    {{ item.manifest.name }}
                  </h3>
                  <p class="line-clamp-3 text-sm leading-relaxed text-(--wui-color-text-secondary)">
                    {{ item.manifest.description }}
                  </p>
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
                <div
                  v-if="item.manifest.id in installProgressMap"
                  data-extension-install-progress
                  class="ml-auto inline-flex h-6 shrink-0 items-center"
                >
                  <web-ui-progress-circle
                    variant="ring"
                    value-placement="left"
                    :value="installProgressMap[item.manifest.id] ?? 0"
                    :max="100"
                    class="[--wui-progress-circle-size:18px] [--wui-progress-circle-stroke-width:14] gap-1.5 text-xs font-medium tabular-nums text-(--wui-color-text-secondary)"
                  >
                    {{ formatInstallProgress(item.manifest.id, installProgressMap[item.manifest.id] ?? 0) }}
                  </web-ui-progress-circle>
                </div>
                <web-ui-button
                  v-else
                  class="ml-auto shrink-0 [--wui-button-color:var(--wui-color-accent)]"
                  variant="secondary"
                  size="24"
                  data-extension-install-button
                  @click="handleInstallExtension(item)"
                >
                  安装
                </web-ui-button>
              </div>
            </article>

            <article
              data-extension-placeholder-card
              class="flex h-full min-h-36 flex-col items-center justify-center gap-2 rounded-[28px] border border-dashed border-(--wui-color-border) bg-(--wui-color-surface)/40 p-5 text-center text-(--wui-color-text-tertiary)"
            >
              <web-ui-icon :icon="lucidePlus" :size="20" />
              <p class="text-sm font-medium text-(--wui-color-text-secondary)">更多扩展即将上线</p>
              <p class="text-xs">将陆续支持更多格式与工具能力</p>
            </article>
          </div>
        </section>
      </template>
    </div>

    <web-ui-context-menu ref="contextMenuRef" data-extension-context-menu>
      <div class="contents" slot="context-menu-hidden">
        <web-ui-dropdown-item data-extension-action="update" @click="handleExtensionUpdate">
          <web-ui-icon slot="prefix" :icon="lucideRefreshCw" :size="14" />
          更新
        </web-ui-dropdown-item>
        <web-ui-dropdown-item data-extension-action="export" @click="handleExtensionExport">
          <web-ui-icon slot="prefix" :icon="lucideUpload" :size="14" />
          导出
        </web-ui-dropdown-item>
        <web-ui-dropdown-divider />
        <web-ui-dropdown-item
          data-extension-action="uninstall"
          style="--wui-icon-color: var(--wui-color-danger); color: var(--wui-color-danger)"
          @click="handleExtensionUninstall"
        >
          <web-ui-icon slot="prefix" :icon="octiconTrash16" />
          卸载
        </web-ui-dropdown-item>
      </div>
    </web-ui-context-menu>

    <ConfirmDialog
      :open="uninstallConfirmOpen"
      :title="`卸载「${uninstallTarget?.manifest.name ?? ''}」？`"
      message="卸载后将无法继续使用该扩展，相关数据可能被清理，是否继续？"
      confirm-label="卸载"
      :busy="false"
      danger
      compact
      @confirm="confirmUninstall"
      @cancel="cancelUninstall"
      @closed="uninstallTarget = null"
    />

    <ConfirmDialog
      data-overwrite-extension-dialog
      :open="overwriteConfirmOpen"
      :title="`覆盖已安装的「${pendingOverwrite?.existing.manifest.name ?? ''}」？`"
      :message="overwriteConfirmMessage"
      confirm-label="覆盖并启用"
      :busy="importing"
      :danger="false"
      compact
      @confirm="confirmOverwrite"
      @cancel="cancelOverwrite"
      @closed="handleOverwriteDialogClosed"
    />
  </main>
</template>
