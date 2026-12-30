<script setup lang="ts">
import { cooliconsBoxImport } from '@greypan/icons/coolicons'
import { keylineIconsPuzzleOffDuotone } from '@greypan/icons/keyline-icons'
import { lucidePuzzle, lucideRefreshCw, lucideUpload } from '@greypan/icons/lucide'
import { octiconTrash16 } from '@greypan/icons/octicon'
import type { WebUiContextMenu } from '@greypan/web-ui'
import { toast } from '@greypan/web-ui/components/toast'
import { storeToRefs } from 'pinia'
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'

import aiAssistantIcon from '@/assets/mock-extensions/ai-assistant.svg'
import ebookReaderIcon from '@/assets/mock-extensions/ebook-reader.svg'
import markdownPreviewIcon from '@/assets/mock-extensions/markdown-preview.svg'
import pdfAnnotatorIcon from '@/assets/mock-extensions/pdf-annotator.svg'
import textEditorIcon from '@/assets/mock-extensions/text-editor.svg'
import ConfirmDialog from '@/components/confirm-dialog/index.vue'
import { MONO_DIGITS_CLASS } from '@/components/mono-digits'
import PageHistoryNav from '@/components/page-history-nav/index.vue'
import { useDelayedLoading } from '@/composables/use-delayed-loading'
import { canGoBack, canGoForward } from '@/composables/use-history-nav'
import { useLingering } from '@/composables/use-lingering'
import { currentLocale } from '@/i18n'
import {
  resolveExtensionLogoUrl,
  resolveExtensionManifestText,
  type ExtensionInstallProgressPayload,
  type ExtensionManifest,
  type ExtensionState
} from '@/services/extensions'
import { useExtensionsStore } from '@/stores/extensions'
import { useUiStore } from '@/stores/ui'
import { formatSize } from '@/utils/library/presentation'

import codeEditorIcon from '../../../../extensions/code-editor/logo.svg'

import ExtensionDetailDrawer from './-components/extension-detail-drawer/index.vue'

definePage({
  meta: { keepAlive: true }
})

const router = useRouter()
const uiStore = useUiStore()
const { mobile } = storeToRefs(uiStore)
const extensionsStore = useExtensionsStore()
const {
  items,
  loading,
  importing,
  isAvailable,
  installingIds,
  updatingIds,
  availableUpdates,
  installingProgressMap,
  uninstallingIds,
  assetVersionMap
} = storeToRefs(extensionsStore)
const updatingAll = ref(false)
const showExtensionsLoadingSpinner = useDelayedLoading(loading)
const failedLogos = reactive<Record<string, boolean>>({})

const MOCK_EXTENSIONS: ExtensionState[] = [
  {
    manifest: {
      schemaVersion: 1,
      id: 'mock.text-editor',
      name: '纯文本编辑',
      version: '0.2.0',
      summary: '纯文本快速编辑与自动保存',
      description: '在预览中直接编辑纯文本文件，支持自动保存、撤销重做与只读保护。',
      locales: {
        'zh-CN': {
          name: '纯文本编辑',
          summary: '纯文本快速编辑与自动保存',
          description: '在预览中直接编辑纯文本文件，支持自动保存、撤销重做与只读保护。'
        },
        en: {
          name: 'Text Editor',
          summary: 'Plain-text editing with auto-save',
          description:
            'Edit plain-text files directly in preview with auto-save, undo history, and read-only protection.'
        }
      },
      connectivity: 'offline',
      frontend: {
        preview: {
          entry: 'builtin:preview',
          arg1: ['.txt', '.text', '.log', '.csv', '.tsv']
        }
      }
    },
    source: 'builtin',
    installed: true,
    enabled: true
  },
  {
    manifest: {
      schemaVersion: 1,
      id: 'mock.markdown-preview',
      name: 'Markdown 编辑器',
      version: '0.4.1',
      summary: '目录大纲、公式与 Mermaid 图表渲染',
      description: '提供目录大纲、数学公式、Mermaid 图表与代码高亮增强渲染，适合长文阅读与技术文档预览。',
      locales: {
        'zh-CN': {
          name: 'Markdown 编辑器',
          summary: '目录大纲、公式与 Mermaid 图表渲染',
          description: '提供目录大纲、数学公式、Mermaid 图表与代码高亮增强渲染，适合长文阅读与技术文档预览。'
        },
        en: {
          name: 'Markdown Editor',
          summary: 'Outline, math, and Mermaid diagram rendering',
          description:
            'Enhanced Markdown editor with outline navigation, math formulas, Mermaid diagrams, and syntax highlighting.'
        }
      },
      connectivity: 'offline',
      frontend: {
        preview: {
          entry: 'builtin:preview',
          arg1: ['.md', '.mdx']
        }
      }
    },
    source: 'builtin',
    installed: true,
    enabled: true
  },
  {
    manifest: {
      schemaVersion: 1,
      id: 'mock.code-editor',
      name: '代码编辑',
      version: '0.1.0',
      summary: '多语言代码高亮与编辑',
      description: '支持常见编程语言与配置文件的语法高亮、行号、明暗主题同步与自动保存。',
      locales: {
        'zh-CN': {
          name: '代码编辑',
          summary: '多语言代码高亮与编辑',
          description: '支持常见编程语言与配置文件的语法高亮、行号、明暗主题同步与自动保存。'
        },
        en: {
          name: 'Code Editor',
          summary: 'Syntax-highlighted code editor',
          description: 'Edit code and config files with syntax highlighting, line numbers, theme sync, and auto-save.'
        }
      },
      connectivity: 'offline',
      frontend: {
        preview: {
          entry: 'builtin:preview',
          arg1: [
            '.bash',
            '.c',
            '.cc',
            '.cpp',
            '.cs',
            '.css',
            '.cxx',
            '.diff',
            '.dockerfile',
            '.geojson',
            '.go',
            '.h',
            '.hpp',
            '.htm',
            '.html',
            '.ini',
            '.java',
            '.js',
            '.json',
            '.jsonl',
            '.jsx',
            '.kt',
            '.less',
            '.lua',
            '.mjs',
            '.ndjson',
            '.patch',
            '.php',
            '.py',
            '.rb',
            '.rs',
            '.scss',
            '.sh',
            '.sql',
            '.swift',
            '.toml',
            '.ts',
            '.tsx',
            '.vue',
            '.xml',
            '.yaml',
            '.yml',
            '.zsh'
          ]
        }
      }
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
      summary: '高亮标注、书签跳转与语义摘要',
      description: '支持 PDF 高亮标注、书签跳转与联网语义摘要提取。',
      locales: {
        'zh-CN': {
          name: 'PDF 批注与摘要',
          summary: '高亮标注、书签跳转与语义摘要',
          description: '支持 PDF 高亮标注、书签跳转与联网语义摘要提取。'
        },
        en: {
          name: 'PDF Annotator',
          summary: 'Highlights, bookmarks, and semantic summaries',
          description: 'Highlight passages, jump across bookmarks, and extract online semantic summaries for PDFs.'
        }
      },
      connectivity: 'online',
      frontend: {
        preview: {
          entry: 'dist/index.mjs',
          arg1: ['.pdf']
        }
      }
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
      summary: '沉浸式排版阅读与书签进度同步',
      description: '沉浸式排版阅读与书签进度同步，支持章节目录跳转与明暗主题自适应。',
      locales: {
        'zh-CN': {
          name: '电子书阅读器',
          summary: '沉浸式排版阅读与书签进度同步',
          description: '沉浸式排版阅读与书签进度同步，支持章节目录跳转与明暗主题自适应。'
        },
        en: {
          name: 'E-Book Reader',
          summary: 'Immersive reading with bookmark sync',
          description:
            'Immersive typography, bookmark progress sync, chapter navigation, and adaptive light/dark themes.'
        }
      },
      connectivity: 'offline',
      frontend: {
        preview: {
          entry: 'builtin:preview',
          arg1: ['.epub']
        }
      }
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
      summary: '用自然语言对话管理所有资源',
      description: '以自然语言对话的方式管理应用内所有资源，支持检索、打标、新增与删除等操作。',
      locales: {
        'zh-CN': {
          name: 'AI 助手',
          summary: '用自然语言对话管理所有资源',
          description: '以自然语言对话的方式管理应用内所有资源，支持检索、打标、新增与删除等操作。'
        },
        en: {
          name: 'AI Assistant',
          summary: 'Manage all resources through natural language',
          description:
            'Manage all your library resources through natural language chat, including search, tagging, adding, and deleting.'
        }
      },
      connectivity: 'online'
    },
    source: 'builtin',
    installed: false,
    enabled: false
  }
]

const MOCK_EXTENSION_LOGOS: Record<string, string> = {
  'mock.text-editor': textEditorIcon,
  'mock.markdown-preview': markdownPreviewIcon,
  'mock.code-editor': codeEditorIcon,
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
  'mock.text-editor': Math.round(1.6 * 1024 * 1024),
  'mock.markdown-preview': Math.round(4.2 * 1024 * 1024)
}

function localizedText(manifest: Pick<ExtensionManifest, 'name' | 'summary' | 'description' | 'locales'>) {
  return resolveExtensionManifestText(manifest, currentLocale.value)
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

const hasInstalledBuiltinExtensions = computed(() => installedItems.value.some(item => item.source === 'builtin'))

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

const activeExtensionId = ref<string | null>(null)
const detailOpen = ref(false)

const activeExtension = computed<ExtensionState | null>(() => {
  if (!activeExtensionId.value) return null
  return (
    installedItems.value.find(item => item.manifest.id === activeExtensionId.value) ??
    availableItems.value.find(item => item.manifest.id === activeExtensionId.value) ??
    null
  )
})

const drawerExtension = useLingering(() => activeExtension.value)

watch(activeExtension, next => {
  if (!next && detailOpen.value) {
    detailOpen.value = false
    activeExtensionId.value = null
  }
})

const suppressCardFocusRingId = ref<string | null>(null)

function handleGlobalKeydown(event: KeyboardEvent) {
  if (
    suppressCardFocusRingId.value &&
    (event.key === 'Tab' ||
      event.key === 'ArrowUp' ||
      event.key === 'ArrowDown' ||
      event.key === 'ArrowLeft' ||
      event.key === 'ArrowRight')
  ) {
    suppressCardFocusRingId.value = null
  }
}

function openDetail(item: ExtensionState, fromKeyboard = false) {
  suppressCardFocusRingId.value = fromKeyboard ? null : item.manifest.id
  activeExtensionId.value = item.manifest.id
  detailOpen.value = true
}

function handleDetailOpenChange(open: boolean) {
  detailOpen.value = open
  if (!open) {
    activeExtensionId.value = null
  }
}

function extensionSizeText(item: ExtensionState): string | null {
  const bytes =
    item.sizeBytes && item.sizeBytes > 0
      ? item.sizeBytes
      : isShowingMock.value
        ? MOCK_PACKAGE_SIZES_BYTES[item.manifest.id]
        : undefined
  if (!bytes || bytes <= 0) return null
  return formatSize(bytes)
}

function isInstalling(id: string): boolean {
  if (isShowingMock.value) {
    return id in mockInstallProgressMap
  }
  return installingIds.value.has(id)
}

function isUpdating(id: string): boolean {
  if (isShowingMock.value) return false
  return updatingIds.value.has(id)
}

function hasUpdate(id: string): boolean {
  if (isShowingMock.value) return false
  return Boolean(availableUpdates.value[id]?.hasUpdate)
}

function formatUpdateError(error: unknown): string {
  return formatInstallError(error)
    .replace(/^安装失败：/, '更新失败：')
    .replace(/^安装扩展失败：/, '更新扩展失败：')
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
  const displayName = localizedText(item.manifest).name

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
        toast.success(`已安装「${displayName}」`)
      }
    }, 180)
    installTimers.set(id, timer)
    return
  }

  try {
    await extensionsStore.installBuiltin(id)
    delete failedLogos[id]
    toast.success(`已安装「${displayName}」`)
  } catch (error) {
    toast.error(formatInstallError(error))
  }
}

async function handleUninstallExtension(item: ExtensionState) {
  const id = item.manifest.id
  if (uninstallingIds.value.has(id)) return
  const displayName = localizedText(item.manifest).name

  if (isShowingMock.value) {
    if (AVAILABLE_MOCK_EXTENSIONS.some(ext => ext.manifest.id === id)) {
      installedMockIds.value = installedMockIds.value.filter(installedId => installedId !== id)
    } else if (!removedMockIds.value.includes(id)) {
      removedMockIds.value = [...removedMockIds.value, id]
    }
    delete failedLogos[id]
    toast.info(`已卸载「${displayName}」`)
    return
  }

  const wasDirty = extensionsStore.isExtensionDirty(id)
  try {
    await extensionsStore.uninstall(id)
    delete failedLogos[id]
    if (wasDirty) {
      toast.info(`已卸载「${displayName}」，未保存编辑已切换至只读保护模式`)
    } else {
      toast.info(`已卸载「${displayName}」`)
    }
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error)
    toast.error(`卸载扩展失败：${raw}`)
  }
}

onMounted(async () => {
  window.addEventListener('keydown', handleGlobalKeydown, true)
  await extensionsStore.ensureLoaded()
  if (isAvailable.value && items.value.some(item => item.source === 'builtin' && item.installed)) {
    void extensionsStore.checkUpdates().catch(() => {})
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleGlobalKeydown, true)
})

function logoUrl(item: ExtensionState): string | null {
  if (MOCK_EXTENSION_LOGOS[item.manifest.id]) {
    return MOCK_EXTENSION_LOGOS[item.manifest.id]
  }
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
  const target = pendingOverwrite.value
  if (!target) return ''
  const existingName = localizedText(target.existing.manifest).name
  const base = `已安装第三方扩展「${existingName}」（v${target.existing.manifest.version}），是否用新包（v${target.incoming.version}）覆盖？`
  if (extensionsStore.isExtensionDirty(target.existing.manifest.id)) {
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

const pendingUpdateExtension = ref<ExtensionState | null>(null)
const dirtyUpdateConfirmOpen = ref(false)

async function performUpdateExtension(item: ExtensionState) {
  const id = item.manifest.id
  if (item.source !== 'builtin' || !item.installed || isUpdating(id)) return
  const displayName = localizedText(item.manifest).name
  try {
    const result = await extensionsStore.updateBuiltin(id)
    delete failedLogos[id]
    if (result.updated) {
      toast.success(`已将「${displayName}」更新至 v${result.extension.manifest.version}`)
    } else {
      toast.info(`「${displayName}」已是最新版本`)
    }
  } catch (error) {
    toast.error(formatUpdateError(error))
  }
}

function handleUpdateExtension(item: ExtensionState) {
  if (item.source !== 'builtin' || !item.installed) return
  if (isUpdating(item.manifest.id)) return
  if (!extensionsStore.isAvailable) {
    toast.info('当前运行环境不支持检查扩展更新')
    return
  }
  if (extensionsStore.isExtensionDirty(item.manifest.id)) {
    pendingUpdateExtension.value = item
    dirtyUpdateConfirmOpen.value = true
    return
  }
  void performUpdateExtension(item)
}

async function confirmDirtyUpdate() {
  const target = pendingUpdateExtension.value
  dirtyUpdateConfirmOpen.value = false
  if (!target) return
  await performUpdateExtension(target)
}

function cancelDirtyUpdate() {
  dirtyUpdateConfirmOpen.value = false
}

function handleDirtyUpdateDialogClosed() {
  if (!dirtyUpdateConfirmOpen.value) {
    pendingUpdateExtension.value = null
  }
}

async function handleUpdateAllExtensions() {
  if (updatingAll.value || !hasInstalledBuiltinExtensions.value) return
  if (!extensionsStore.isAvailable) {
    toast.info('当前运行环境不支持检查扩展更新')
    return
  }
  updatingAll.value = true
  try {
    let updates
    try {
      updates = await extensionsStore.checkUpdates({ force: true })
    } catch (error) {
      toast.error(formatUpdateError(error))
      return
    }
    const candidates = updates.filter(entry => entry.hasUpdate)
    if (candidates.length === 0) {
      toast.info('所有内置扩展已是最新版本')
      return
    }
    let updatedCount = 0
    let failedCount = 0
    let skippedDirtyCount = 0
    for (const entry of candidates) {
      const target = items.value.find(item => item.manifest.id === entry.id)
      if (!target || target.source !== 'builtin' || !target.installed) continue
      if (entry.currentVersion !== target.manifest.version) continue
      if (extensionsStore.isExtensionDirty(entry.id)) {
        skippedDirtyCount += 1
        continue
      }
      try {
        const res = await extensionsStore.updateBuiltin(entry.id)
        if (res.updated) {
          delete failedLogos[entry.id]
          updatedCount += 1
        }
      } catch {
        failedCount += 1
      }
    }
    const parts: string[] = []
    if (updatedCount > 0) parts.push(`已更新 ${updatedCount} 个扩展`)
    if (failedCount > 0) parts.push(`${failedCount} 个失败`)
    if (skippedDirtyCount > 0) parts.push(`${skippedDirtyCount} 个因有未保存编辑已跳过`)
    if (parts.length === 0) {
      toast.info('所有内置扩展已是最新版本')
    } else if (failedCount > 0) {
      toast.error(parts.join('，'))
    } else if (skippedDirtyCount > 0) {
      toast.info(parts.join('，'))
    } else {
      toast.success(parts.join('，'))
    }
  } finally {
    updatingAll.value = false
  }
}

function notifyExtensionExport(item: ExtensionState) {
  toast.info(`「${localizedText(item.manifest).name}」导出扩展包功能即将支持`)
}

function handleExtensionUpdate() {
  const target = contextExtension.value
  if (!target) return
  handleUpdateExtension(target)
}

function handleExtensionExport() {
  const target = contextExtension.value
  if (!target) return
  notifyExtensionExport(target)
}

function handleContextMenuUninstall() {
  const target = contextExtension.value
  if (!target) return
  void handleUninstallExtension(target)
}

const pendingImportQueue = ref<string[]>([])
const importSummary = reactive({ imported: 0, overwritten: 0, failed: 0, skipped: 0 })

function resetImportSummary() {
  importSummary.imported = 0
  importSummary.overwritten = 0
  importSummary.failed = 0
  importSummary.skipped = 0
}

function flushImportSummaryIfMultiple(hadMultiple: boolean) {
  if (!hadMultiple) return
  const parts: string[] = []
  if (importSummary.imported > 0) parts.push(`已导入 ${importSummary.imported} 个`)
  if (importSummary.overwritten > 0) parts.push(`覆盖 ${importSummary.overwritten} 个`)
  if (importSummary.failed > 0) parts.push(`${importSummary.failed} 个失败`)
  if (importSummary.skipped > 0) parts.push(`跳过 ${importSummary.skipped} 个`)
  if (parts.length > 0) {
    const msg = parts.join('，')
    if (importSummary.failed > 0) toast.error(msg)
    else toast.success(msg)
  }
}

let currentImportHadMultiple = false

async function processNextImportFromQueue() {
  while (pendingImportQueue.value.length > 0) {
    const zipPath = pendingImportQueue.value.shift()!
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
      importSummary.imported += 1
      if (!currentImportHadMultiple) {
        toast.success(`已导入并安装「${localizedText(result.extension.manifest).name}」`)
      }
    } catch (error) {
      importSummary.failed += 1
      if (!currentImportHadMultiple) {
        toast.error(formatImportError(error))
      }
    }
  }
  flushImportSummaryIfMultiple(currentImportHadMultiple)
  currentImportHadMultiple = false
}

async function handleImportPackage() {
  if (importing.value) return
  if (!extensionsStore.isAvailable) {
    toast.error('当前运行环境不支持导入本地扩展包')
    return
  }

  let zipPaths: string[] = []
  try {
    zipPaths = await extensionsStore.chooseExtensionPackages()
  } catch (error) {
    toast.error(formatImportError(error))
    return
  }
  if (zipPaths.length === 0) return

  resetImportSummary()
  currentImportHadMultiple = zipPaths.length > 1
  pendingImportQueue.value = [...zipPaths]
  await processNextImportFromQueue()
}

async function confirmOverwrite() {
  const target = pendingOverwrite.value
  if (!target || importing.value) return
  try {
    const result = await extensionsStore.importPackage(target.zipPath, true, target.existing.manifest.id)
    overwriteConfirmOpen.value = false
    if (result.status === 'imported') {
      delete failedLogos[result.extension.manifest.id]
      importSummary.overwritten += 1
      if (!currentImportHadMultiple) {
        toast.success(`已覆盖并安装「${localizedText(result.extension.manifest).name}」`)
      }
    }
  } catch (error) {
    overwriteConfirmOpen.value = false
    importSummary.failed += 1
    if (!currentImportHadMultiple) {
      toast.error(formatImportError(error))
    }
  }
}

function cancelOverwrite() {
  if (importing.value) return
  importSummary.skipped += 1
  overwriteConfirmOpen.value = false
}

function handleOverwriteDialogClosed() {
  if (!overwriteConfirmOpen.value) {
    pendingOverwrite.value = null
    if (pendingImportQueue.value.length > 0 || currentImportHadMultiple) {
      void processNextImportFromQueue()
    }
  }
}

const compactCardClass =
  'wui-glass flex cursor-default items-center gap-3.5 rounded-[22px] px-4 py-3.5 [--wui-glass-corner-radius:22px] wui-no-select transition-[background-color] duration-(--wui-duration-press) hover:not-has-[[data-extension-action-wrap]:hover]:bg-(--wui-color-state-layer-hover) focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-(--wui-color-focus-ring)'
const extensionsGridClass = 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,320px),1fr))] gap-x-8 gap-y-6'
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
        variant="ghost"
        class="[--wui-button-color:var(--wui-color-accent)] [--wui-icon-color:var(--wui-color-accent)]"
        data-update-all-extensions-button
        :disabled="updatingAll || !hasInstalledBuiltinExtensions"
        :loading="updatingAll"
        @click="handleUpdateAllExtensions"
      >
        更新全部
      </web-ui-button>
      <web-ui-button
        data-import-extension-button
        :disabled="importing"
        :loading="importing"
        @click="handleImportPackage"
      >
        <web-ui-icon slot="prefix" :icon="cooliconsBoxImport" class="text-(--wui-color-accent)" />
        导入扩展
      </web-ui-button>
    </div>
  </header>

  <main class="@container h-full w-full overflow-y-auto px-8 pt-4 pb-10 @md:px-14 @2xl:px-20" @contextmenu.prevent>
    <div class="mx-auto max-w-[840px]">
      <h1
        class="mb-6 min-w-0 text-[26px] leading-tight font-bold tracking-[-0.025em] text-(--wui-color-text) @md:text-[30px]"
      >
        扩展中心
      </h1>

      <div v-if="loading && items.length === 0" class="grid min-h-48 place-items-center">
        <web-ui-spinner v-if="showExtensionsLoadingSpinner" :size="28" />
      </div>

      <template v-else>
        <section aria-labelledby="extensions-installed-heading">
          <h2
            id="extensions-installed-heading"
            class="mb-4 text-[12px] leading-4 font-medium text-(--wui-color-text-secondary)"
          >
            已安装
          </h2>
          <div v-if="installedItems.length > 0" :class="extensionsGridClass" data-extensions-grid>
            <article
              v-for="item in installedItems"
              :key="item.manifest.id"
              role="button"
              tabindex="0"
              data-extension-card
              :data-extension-id="item.manifest.id"
              :class="[
                compactCardClass,
                suppressCardFocusRingId === item.manifest.id ? 'focus-visible:outline-none!' : ''
              ]"
              @click="openDetail(item, false)"
              @keydown.enter.self.prevent="openDetail(item, true)"
              @keydown.space.self.prevent="openDetail(item, true)"
              @contextmenu="handleCardContextMenu(item, $event)"
            >
              <div
                class="grid size-11 shrink-0 place-items-center overflow-hidden rounded-[22.37%] bg-(--wui-color-surface-control)"
                data-extension-logo-wrap
              >
                <img
                  v-if="logoUrl(item)"
                  :src="logoUrl(item)!"
                  :alt="`${localizedText(item.manifest).name} 图标`"
                  class="block size-full object-cover"
                  data-extension-logo
                  @error="handleLogoError(item.manifest.id)"
                />
                <web-ui-icon
                  v-else
                  :icon="lucidePuzzle"
                  :size="22"
                  class="text-(--wui-color-text-secondary)"
                  aria-hidden="true"
                />
              </div>

              <div class="min-w-0 flex-1">
                <div class="flex min-w-0 items-baseline gap-1.5">
                  <h3
                    class="m-0 min-w-0 truncate text-[15px] leading-snug font-semibold tracking-[-0.015em] text-(--wui-color-text)"
                  >
                    {{ localizedText(item.manifest).name }}
                  </h3>
                  <span
                    v-if="extensionSizeText(item)"
                    data-extension-size
                    :class="[
                      'shrink-0 text-[12px] leading-none font-normal text-(--wui-color-text-secondary)',
                      MONO_DIGITS_CLASS
                    ]"
                  >
                    {{ extensionSizeText(item) }}
                  </span>
                </div>
                <p
                  data-extension-summary
                  class="m-0 mt-0.5 truncate text-[13px] leading-snug text-(--wui-color-text-secondary)"
                >
                  {{ localizedText(item.manifest).summary }}
                </p>
              </div>

              <div class="flex shrink-0 items-center gap-2" data-extension-action-wrap @click.stop @keydown.stop>
                <div
                  v-if="isUpdating(item.manifest.id)"
                  data-extension-update-progress
                  class="inline-flex h-6 items-center gap-1.5"
                >
                  <web-ui-progress-circle
                    v-if="getInstallProgress(item.manifest.id).total > 0"
                    variant="ring"
                    value-placement="left"
                    :value="getInstallProgress(item.manifest.id).percent"
                    :max="100"
                    :class="[
                      '[--wui-progress-circle-size:18px] [--wui-progress-circle-stroke-width:14] gap-1.5 text-xs font-medium text-(--wui-color-text-secondary)',
                      MONO_DIGITS_CLASS
                    ]"
                  >
                    {{ formatInstallProgress(getInstallProgress(item.manifest.id)) }}
                  </web-ui-progress-circle>
                  <template v-else>
                    <span :class="['text-xs font-medium text-(--wui-color-text-secondary)', MONO_DIGITS_CLASS]">
                      {{ formatInstallProgress(getInstallProgress(item.manifest.id)) }}
                    </span>
                    <web-ui-spinner :size="14" />
                  </template>
                </div>
                <web-ui-button
                  v-else-if="item.source === 'builtin' && hasUpdate(item.manifest.id)"
                  class="[--wui-button-color:var(--wui-color-accent)]"
                  variant="secondary"
                  size="24"
                  data-extension-update-button
                  @click="handleUpdateExtension(item)"
                >
                  更新
                </web-ui-button>
                <web-ui-button
                  class="[--wui-button-color:var(--wui-color-danger)]"
                  variant="secondary"
                  size="24"
                  data-extension-uninstall-button
                  :disabled="uninstallingIds.has(item.manifest.id) || isUpdating(item.manifest.id)"
                  :loading="uninstallingIds.has(item.manifest.id)"
                  @click="handleUninstallExtension(item)"
                >
                  卸载
                </web-ui-button>
              </div>
            </article>
          </div>
          <web-ui-empty
            v-else
            data-extensions-empty-installed
            title="暂未安装任何扩展"
            description="从下方列表选择安装，或点击右上角「导入扩展」。"
            class="[--wui-empty-min-height:0px] [--wui-empty-padding:24px_0px]"
          >
            <web-ui-icon slot="icon" :icon="keylineIconsPuzzleOffDuotone" :size="48" aria-hidden="true" />
          </web-ui-empty>
        </section>

        <section v-if="availableItems.length > 0" class="mt-10" aria-labelledby="extensions-available-heading">
          <h2
            id="extensions-available-heading"
            class="mb-4 text-[12px] leading-4 font-medium text-(--wui-color-text-secondary)"
          >
            未安装
          </h2>
          <div :class="extensionsGridClass" data-extensions-available-grid>
            <article
              v-for="item in availableItems"
              :key="item.manifest.id"
              role="button"
              tabindex="0"
              data-extension-available-card
              :data-extension-id="item.manifest.id"
              :class="[
                compactCardClass,
                suppressCardFocusRingId === item.manifest.id ? 'focus-visible:outline-none!' : ''
              ]"
              @click="openDetail(item, false)"
              @keydown.enter.self.prevent="openDetail(item, true)"
              @keydown.space.self.prevent="openDetail(item, true)"
            >
              <div
                class="grid size-11 shrink-0 place-items-center overflow-hidden rounded-[22.37%] bg-(--wui-color-surface-control)"
                data-extension-logo-wrap
              >
                <img
                  v-if="logoUrl(item)"
                  :src="logoUrl(item)!"
                  :alt="`${localizedText(item.manifest).name} 图标`"
                  class="block size-full object-cover"
                  data-extension-logo
                  @error="handleLogoError(item.manifest.id)"
                />
                <web-ui-icon
                  v-else
                  :icon="lucidePuzzle"
                  :size="22"
                  class="text-(--wui-color-text-secondary)"
                  aria-hidden="true"
                />
              </div>

              <div class="min-w-0 flex-1">
                <div class="flex min-w-0 items-baseline gap-1.5">
                  <h3
                    class="m-0 min-w-0 truncate text-[15px] leading-snug font-semibold tracking-[-0.015em] text-(--wui-color-text)"
                  >
                    {{ localizedText(item.manifest).name }}
                  </h3>
                  <span
                    v-if="extensionSizeText(item)"
                    data-extension-size
                    :class="[
                      'shrink-0 text-[12px] leading-none font-normal text-(--wui-color-text-secondary)',
                      MONO_DIGITS_CLASS
                    ]"
                  >
                    {{ extensionSizeText(item) }}
                  </span>
                </div>
                <p
                  data-extension-summary
                  class="m-0 mt-0.5 truncate text-[13px] leading-snug text-(--wui-color-text-secondary)"
                >
                  {{ localizedText(item.manifest).summary }}
                </p>
              </div>

              <div class="shrink-0" data-extension-action-wrap @click.stop @keydown.stop>
                <div
                  v-if="isInstalling(item.manifest.id)"
                  data-extension-install-progress
                  class="inline-flex h-6 items-center gap-1.5"
                >
                  <web-ui-progress-circle
                    v-if="getInstallProgress(item.manifest.id).total > 0"
                    variant="ring"
                    value-placement="left"
                    :value="getInstallProgress(item.manifest.id).percent"
                    :max="100"
                    :class="[
                      '[--wui-progress-circle-size:18px] [--wui-progress-circle-stroke-width:14] gap-1.5 text-xs font-medium text-(--wui-color-text-secondary)',
                      MONO_DIGITS_CLASS
                    ]"
                  >
                    {{ formatInstallProgress(getInstallProgress(item.manifest.id)) }}
                  </web-ui-progress-circle>
                  <template v-else>
                    <span :class="['text-xs font-medium text-(--wui-color-text-secondary)', MONO_DIGITS_CLASS]">
                      {{ formatInstallProgress(getInstallProgress(item.manifest.id)) }}
                    </span>
                    <web-ui-spinner :size="14" />
                  </template>
                </div>
                <web-ui-button
                  v-else
                  class="[--wui-button-color:var(--wui-color-accent)]"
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

    <ExtensionDetailDrawer
      :open="detailOpen"
      :extension="activeExtension"
      :mobile="mobile"
      :logo-url="drawerExtension ? logoUrl(drawerExtension) : null"
      :size-text="drawerExtension ? extensionSizeText(drawerExtension) : null"
      :installing="drawerExtension ? isInstalling(drawerExtension.manifest.id) : false"
      :updating="drawerExtension ? isUpdating(drawerExtension.manifest.id) : false"
      :has-update="drawerExtension ? hasUpdate(drawerExtension.manifest.id) : false"
      :install-progress="
        drawerExtension
          ? getInstallProgress(drawerExtension.manifest.id)
          : { id: '', downloaded: 0, total: 0, percent: 0 }
      "
      :install-progress-text="
        drawerExtension ? formatInstallProgress(getInstallProgress(drawerExtension.manifest.id)) : ''
      "
      :uninstalling="drawerExtension ? uninstallingIds.has(drawerExtension.manifest.id) : false"
      @update:open="handleDetailOpenChange"
      @install="handleInstallExtension"
      @uninstall="handleUninstallExtension"
      @update="handleUpdateExtension"
      @export="notifyExtensionExport"
      @logo-error="handleLogoError"
    />

    <web-ui-context-menu ref="contextMenuRef" data-extension-context-menu>
      <div class="contents" slot="context-menu-hidden">
        <web-ui-dropdown-item
          v-if="contextExtension?.source === 'builtin' && contextExtension?.installed"
          data-extension-action="update"
          @click="handleExtensionUpdate"
        >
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
      :title="`覆盖已安装的「${pendingOverwrite ? localizedText(pendingOverwrite.existing.manifest).name : ''}」？`"
      :message="overwriteConfirmMessage"
      confirm-label="覆盖并安装"
      :busy="importing"
      :danger="false"
      compact
      @confirm="confirmOverwrite"
      @cancel="cancelOverwrite"
      @closed="handleOverwriteDialogClosed"
    />

    <ConfirmDialog
      data-dirty-update-extension-dialog
      :open="dirtyUpdateConfirmOpen"
      :title="`更新「${pendingUpdateExtension ? localizedText(pendingUpdateExtension.manifest).name : ''}」？`"
      message="当前该扩展存在未保存的编辑内容，更新后将重新加载，是否继续？"
      confirm-label="继续更新"
      :busy="false"
      :danger="false"
      compact
      @confirm="confirmDirtyUpdate"
      @cancel="cancelDirtyUpdate"
      @closed="handleDirtyUpdateDialogClosed"
    />
  </main>
</template>
