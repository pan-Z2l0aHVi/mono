<script setup lang="ts">
import { lucidePackageOpen, lucidePuzzle, lucideRefreshCw, lucideUpload } from '@greypan/icons/lucide'
import { octiconTrash16 } from '@greypan/icons/octicon'
import type { WebUiContextMenu } from '@greypan/web-ui'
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
import {
  resolveExtensionLogoUrl,
  type ExtensionInstallProgressPayload,
  type ExtensionManifest,
  type ExtensionState
} from '@/services/extensions'
import { useExtensionsStore } from '@/stores/extensions'

definePage({
  meta: { keepAlive: true }
})

const router = useRouter()
const extensionsStore = useExtensionsStore()
const {
  items,
  loading,
  importing,
  isAvailable,
  installingIds,
  installingProgressMap,
  uninstallingIds,
  assetVersionMap
} = storeToRefs(extensionsStore)
const failedLogos = reactive<Record<string, boolean>>({})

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
    installed: true,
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
    installed: true,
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
    installed: true,
    enabled: true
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
    source: 'builtin',
    installed: false,
    enabled: false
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
    source: 'builtin',
    installed: false,
    enabled: false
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
const mockInstallProgressMap = reactive<Record<string, ExtensionInstallProgressPayload>>({})
const installTimers = new Map<string, ReturnType<typeof setInterval>>()

const MOCK_PACKAGE_SIZES_BYTES: Record<string, number> = {
  'mock.ebook-reader': Math.round(3.4 * 1024 * 1024),
  'mock.ai-assistant': Math.round(12.8 * 1024 * 1024),
  'mock.document-editor': Math.round(1.6 * 1024 * 1024),
  'mock.markdown-preview': Math.round(4.2 * 1024 * 1024)
}

function formatByteSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }
  if (bytes >= 1024) {
    return `${Math.round(bytes / 1024)} KB`
  }
  return `${Math.max(0, Math.round(bytes))} B`
}

function formatInstallProgress(progress: ExtensionInstallProgressPayload): string {
  if (progress.total > 0) {
    if (progress.total >= 1024 * 1024) {
      const downloadedMb = (progress.downloaded / (1024 * 1024)).toFixed(1)
      const totalMb = (progress.total / (1024 * 1024)).toFixed(1)
      return `${downloadedMb} / ${totalMb} MB`
    }
    const downloadedKb = Math.max(0, Math.round(progress.downloaded / 1024))
    const totalKb = Math.max(1, Math.round(progress.total / 1024))
    return `${downloadedKb} / ${totalKb} KB`
  }
  if (progress.downloaded > 0) {
    return formatByteSize(progress.downloaded)
  }
  return '下载中...'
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

const isShowingMock = computed(() => !isAvailable.value)

const installedItems = computed<ExtensionState[]>(() => {
  if (!isShowingMock.value) {
    return items.value.filter(item => item.installed)
  }
  const promoted = AVAILABLE_MOCK_EXTENSIONS.filter(item => installedMockIds.value.includes(item.manifest.id)).map(
    item => ({ ...item, installed: true, enabled: true })
  )
  return [...MOCK_EXTENSIONS, ...promoted].filter(item => !removedMockIds.value.includes(item.manifest.id))
})

const availableItems = computed<ExtensionState[]>(() => {
  if (!isShowingMock.value) {
    return items.value.filter(item => !item.installed)
  }
  const uninstalledBuiltins = MOCK_EXTENSIONS.filter(
    item => item.source === 'builtin' && removedMockIds.value.includes(item.manifest.id)
  ).map(item => ({ ...item, installed: false, enabled: false }))
  const remainingAvailable = AVAILABLE_MOCK_EXTENSIONS.filter(
    item => !installedMockIds.value.includes(item.manifest.id)
  )
  return [...uninstalledBuiltins, ...remainingAvailable]
})

function isInstalling(id: string): boolean {
  if (isShowingMock.value) {
    return id in mockInstallProgressMap
  }
  return installingIds.value.has(id)
}

function getInstallProgress(id: string): ExtensionInstallProgressPayload {
  if (isShowingMock.value) {
    return mockInstallProgressMap[id] ?? { id, downloaded: 0, total: 0, percent: 0 }
  }
  return installingProgressMap.value[id] ?? { id, downloaded: 0, total: 0, percent: 0 }
}

function formatInstallError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error)
  if (raw.includes('EXTENSION_INSTALL_RATE_LIMITED')) {
    return '安装失败：GitHub Releases 访问频率受限，请稍后重试'
  }
  if (raw.includes('EXTENSION_INSTALL_RELEASE_NOT_FOUND')) {
    return '安装失败：暂未找到该扩展的正式发布版本'
  }
  if (raw.includes('EXTENSION_INSTALL_ASSET_NOT_FOUND')) {
    return '安装失败：当前发布版本缺少适用于本平台的扩展包'
  }
  if (raw.includes('EXTENSION_INSTALL_CHECKSUM_MISMATCH')) {
    return '安装失败：下载的扩展包校验失败，请重试'
  }
  if (raw.includes('EXTENSION_INSTALL_IN_PROGRESS')) {
    return '该扩展正在安装中，请稍候'
  }
  if (raw.includes('EXTENSION_INSTALL_NETWORK_ERROR')) {
    return '安装失败：下载扩展包失败，请检查网络连接后重试'
  }
  return `安装扩展失败：${raw}`
}

async function handleInstallExtension(item: ExtensionState) {
  const id = item.manifest.id
  if (isInstalling(id)) return

  if (isShowingMock.value) {
    const total = MOCK_PACKAGE_SIZES_BYTES[id] ?? Math.round(4.0 * 1024 * 1024)
    mockInstallProgressMap[id] = { id, downloaded: 0, total, percent: 0 }
    clearInstallTimer(id)
    const timer = setInterval(() => {
      const current = mockInstallProgressMap[id]?.percent ?? 0
      const next = Math.min(current + 12, 100)
      mockInstallProgressMap[id] = {
        id,
        downloaded: Math.round((total * next) / 100),
        total,
        percent: next
      }
      if (next >= 100) {
        clearInstallTimer(id)
        delete mockInstallProgressMap[id]
        if (AVAILABLE_MOCK_EXTENSIONS.some(ext => ext.manifest.id === id) && !installedMockIds.value.includes(id)) {
          installedMockIds.value = [...installedMockIds.value, id]
        }
        removedMockIds.value = removedMockIds.value.filter(removedId => removedId !== id)
        delete failedLogos[id]
        toast.success(`已安装「${item.manifest.name}」`)
      }
    }, 180)
    installTimers.set(id, timer)
    return
  }

  try {
    await extensionsStore.installBuiltin(id)
    delete failedLogos[id]
    toast.success(`已安装「${item.manifest.name}」`)
  } catch (error) {
    toast.error(formatInstallError(error))
  }
}

async function handleUninstallExtension(item: ExtensionState) {
  const id = item.manifest.id
  if (uninstallingIds.value.has(id)) return

  if (isShowingMock.value) {
    if (AVAILABLE_MOCK_EXTENSIONS.some(ext => ext.manifest.id === id)) {
      installedMockIds.value = installedMockIds.value.filter(installedId => installedId !== id)
    } else if (!removedMockIds.value.includes(id)) {
      removedMockIds.value = [...removedMockIds.value, id]
    }
    delete failedLogos[id]
    toast.info(`已卸载「${item.manifest.name}」`)
    return
  }

  const wasDirty = extensionsStore.isExtensionDirty(id)
  try {
    await extensionsStore.uninstall(id)
    delete failedLogos[id]
    if (wasDirty) {
      toast.info(`已卸载「${item.manifest.name}」，未保存编辑已切换至只读保护模式`)
    } else {
      toast.info(`已卸载「${item.manifest.name}」`)
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    toast.error(`卸载扩展失败：${message}`)
  }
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
  const base = `已安装第三方扩展「${pending.existing.manifest.name}」（v${pending.existing.manifest.version}），是否用新包（v${pending.incoming.version}）覆盖？`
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

function handleContextMenuUninstall() {
  const item = contextExtension.value
  if (!item) return
  void handleUninstallExtension(item)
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
    toast.success(`已导入并安装「${result.extension.manifest.name}」`)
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
      toast.success(`已覆盖并安装「${result.extension.manifest.name}」`)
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
          <div
            v-if="installedItems.length > 0"
            class="grid auto-rows-fr grid-cols-1 gap-7 @md:grid-cols-2"
            data-extensions-grid
          >
            <article
              v-for="item in installedItems"
              :key="item.manifest.id"
              data-extension-card
              :data-extension-id="item.manifest.id"
              class="wui-glass flex min-h-[168px] flex-col justify-between gap-4 rounded-[28px] p-5 [--wui-glass-corner-radius:28px] transition-transform duration-200"
              @contextmenu="handleCardContextMenu(item, $event)"
            >
              <div class="flex items-start gap-4">
                <div
                  class="grid size-14 shrink-0 place-items-center overflow-hidden rounded-[22.37%] bg-(--wui-color-surface-control) shadow-[0_2px_8px_rgba(15,23,42,0.08)]"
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
                  <p class="break-words text-sm leading-relaxed text-(--wui-color-text-secondary)">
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
                <web-ui-button
                  class="ml-auto shrink-0 [--wui-button-color:var(--wui-color-danger)]"
                  variant="secondary"
                  size="24"
                  data-extension-uninstall-button
                  :disabled="uninstallingIds.has(item.manifest.id)"
                  :loading="uninstallingIds.has(item.manifest.id)"
                  @click="handleUninstallExtension(item)"
                >
                  卸载
                </web-ui-button>
              </div>
            </article>
          </div>
          <p v-else data-extensions-empty-installed class="text-sm text-(--wui-color-text-tertiary)">
            暂未安装任何扩展
          </p>
        </section>

        <section v-if="availableItems.length > 0" class="mt-9" aria-labelledby="extensions-available-heading">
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
              class="wui-glass flex min-h-[168px] flex-col justify-between gap-4 rounded-[28px] p-5 [--wui-glass-corner-radius:28px] transition-transform duration-200"
            >
              <div class="flex items-start gap-4">
                <div
                  class="grid size-14 shrink-0 place-items-center overflow-hidden rounded-[22.37%] bg-(--wui-color-surface-control) shadow-[0_2px_8px_rgba(15,23,42,0.08)]"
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
                  <p class="break-words text-sm leading-relaxed text-(--wui-color-text-secondary)">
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
                  v-if="isInstalling(item.manifest.id)"
                  data-extension-install-progress
                  class="ml-auto inline-flex h-6 shrink-0 items-center gap-1.5"
                >
                  <web-ui-progress-circle
                    v-if="getInstallProgress(item.manifest.id).total > 0"
                    variant="ring"
                    value-placement="left"
                    :value="getInstallProgress(item.manifest.id).percent"
                    :max="100"
                    class="[--wui-progress-circle-size:18px] [--wui-progress-circle-stroke-width:14] gap-1.5 text-xs font-medium tabular-nums text-(--wui-color-text-secondary)"
                  >
                    {{ formatInstallProgress(getInstallProgress(item.manifest.id)) }}
                  </web-ui-progress-circle>
                  <template v-else>
                    <span class="text-xs font-medium tabular-nums text-(--wui-color-text-secondary)">
                      {{ formatInstallProgress(getInstallProgress(item.manifest.id)) }}
                    </span>
                    <web-ui-spinner :size="14" />
                  </template>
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
          :disabled="contextExtension ? uninstallingIds.has(contextExtension.manifest.id) : false"
          style="--wui-icon-color: var(--wui-color-danger); color: var(--wui-color-danger)"
          @click="handleContextMenuUninstall"
        >
          <web-ui-icon slot="prefix" :icon="octiconTrash16" />
          卸载
        </web-ui-dropdown-item>
      </div>
    </web-ui-context-menu>

    <ConfirmDialog
      data-overwrite-extension-dialog
      :open="overwriteConfirmOpen"
      :title="`覆盖已安装的「${pendingOverwrite?.existing.manifest.name ?? ''}」？`"
      :message="overwriteConfirmMessage"
      confirm-label="覆盖并安装"
      :busy="importing"
      :danger="false"
      compact
      @confirm="confirmOverwrite"
      @cancel="cancelOverwrite"
      @closed="handleOverwriteDialogClosed"
    />
  </main>
</template>
