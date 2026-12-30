<script setup lang="ts">
import appScrollbarsOptions from '@greypan/app-scrollbars'
import { lucideInfo } from '@greypan/icons/lucide'
import type { WebUiDrawer, WebUiEvent } from '@greypan/web-ui'
import { toast } from '@greypan/web-ui/components/toast'
import { OverlayScrollbarsComponent } from 'overlayscrollbars-vue'
import { getActivePinia } from 'pinia'
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, ref, watch } from 'vue'

import ExtensionSlot from '@/components/extension-slot/index.vue'
import { useDelayedLoading } from '@/composables/use-delayed-loading'
import {
  createExtensionsRuntime,
  EXTENSION_THEME_TOKENS,
  type ExtensionHost,
  type ExtensionsRuntime
} from '@/services/extensions'
import { PLACEHOLDER_SNAPSHOT } from '@/services/settings'
import {
  findInactivePreviewExtension,
  resolvePreviewExtension,
  useExtensionsStore,
  type InactivePreviewExtensionMatch,
  type MatchedExtensionSlot
} from '@/stores/extensions'
import type { ResourceSourceView, ResourceView } from '@/stores/library'
import {
  getMediaMemoryKey,
  isSameRate,
  isSameVolume,
  resolveRestoreTime,
  resolveMediaMemory,
  type MediaKind
} from '@/stores/media-memory'
import { onAccentFor, useSettingsStore } from '@/stores/settings'
import { useDefaultOpenWith } from '@/utils/library/open-with'
import { copyableSource, resourceIcon, unavailableResourceIcon } from '@/utils/library/presentation'
import {
  createPreviewSession,
  PreviewTextFetchError,
  type PreviewTextFailureKind,
  type PreviewTextFetchContext,
  type PreviewTextResponse
} from '@/utils/library/preview-session'

import ResourceThumbnail from '../resource-thumbnail/index.vue'

import PreviewEmptyState from './components/preview-empty-state/index.vue'
import PreviewImageControls from './components/preview-image-controls/index.vue'
import PreviewImage from './components/preview-image/index.vue'
import PreviewMoreMenu from './components/preview-more-menu/index.vue'
import PreviewRawEditor from './components/preview-raw-editor/index.vue'
import { MEDIA_KEY_SHORTCUTS, useMediaPreviewShortcuts } from './utils/use-media-preview-shortcuts'
import { useVideoThumbnailBackfill } from './utils/use-video-thumbnail-backfill'

const previewLoadingScrimClass =
  'absolute inset-0 z-[5] grid place-items-center bg-[color-mix(in_srgb,var(--wui-color-page)_72%,transparent)] backdrop-blur-[4px]'

const props = withDefaults(
  defineProps<{
    open: boolean
    resource: ResourceView | null
    mobile: boolean
    /** markdown 链接点击的出口：交系统浏览器打开（WebView 不自行导航）。 */
    openExternal: (target: string) => Promise<void>
    /** 视频播放首帧机会性回填出口；缺省时回退直接 POST。 */
    saveThumbnail?: ((thumbnailUrl: string, jpeg: Blob) => Promise<boolean | void>) | null
    /** 解析「打开方式」默认应用显示名；缺省时回落通用文案。 */
    resolveDefaultOpenWith?: (resource: ResourceView) => Promise<string>
    /** 「打开方式」默认应用的真实图标（PNG data URL）；null 时回落抽象图标。 */
    resolveDefaultOpenWithIcon?: (resource: ResourceView) => Promise<string | null>
    /** 系统文件管理器的真实图标（PNG data URL）；null 时回落抽象图标。 */
    fileManagerIconUrl?: string | null
    /** 是否展示「找回资源」入口（图谱页未挂载找回弹窗时传 false）。 */
    showRecover?: boolean
    /** 可选扩展运行时注入（用于测试）。 */
    extensionsRuntime?: ExtensionsRuntime
  }>(),
  {
    showRecover: true
  }
)

const recoverResourceLabel = computed(() => '找回资源')
const replaceResourceLabel = computed(() => '更换资源')

const emit = defineEmits<{
  'update:open': [value: boolean]
  'update:resource': [value: ResourceView | null]
  recover: [source: ResourceSourceView]
  replaceSource: [source: ResourceSourceView]
  detail: [resource: ResourceView]
  showInFileManager: [source: ResourceSourceView]
  copy: [resource: ResourceView]
  download: [resource: ResourceView]
  copyLocation: [source: ResourceSourceView]
  mediaPlaybackError: [resource: ResourceView]
  openExtensions: []
}>()

const committedOpen = ref(props.open)
const committedResource = ref<ResourceView | null>(props.resource)

const { defaultOpenWithName, defaultOpenWithIconUrl } = useDefaultOpenWith(
  () => committedOpen.value,
  () => committedResource.value,
  res => props.resolveDefaultOpenWith?.(res) ?? Promise.resolve(''),
  res => props.resolveDefaultOpenWithIcon?.(res) ?? Promise.resolve(null)
)

const placement = computed(() => (props.mobile ? 'bottom' : 'right'))
const drawerRef = ref<WebUiDrawer | null>(null)
const stageRef = ref<HTMLElement | null>(null)
const videoRef = ref<HTMLVideoElement | null>(null)
const audioRef = ref<HTMLAudioElement | null>(null)
const videoFocusRef = ref<HTMLElement | null>(null)
const audioFocusRef = ref<HTMLElement | null>(null)
const mediaStopped = ref(false)
const mediaActivationEpoch = ref(0)
const videoAspectRatio = ref<number | null>(null)

const mediaMemory = resolveMediaMemory()

interface ActiveMediaContext {
  kind: MediaKind
  key: string
  el: HTMLMediaElement
  expectedVolume: number
  expectedMuted: boolean
  expectedRate: number
  userChangedRate: boolean
  progressRestored: boolean
  ended: boolean
}

let activeMedia: ActiveMediaContext | null = null

function applyVolumeAndRate(ctx: ActiveMediaContext, applyRate: boolean) {
  const { el, kind, key } = ctx
  const preferences = mediaMemory.getVolumePreferences(kind)
  ctx.expectedVolume = preferences.volume
  ctx.expectedMuted = preferences.muted
  try {
    el.volume = preferences.volume
    el.muted = preferences.muted
  } catch {
    // 忽略部分 WebView/jsdom 媒体属性写入异常
  }
  if (applyRate && !ctx.userChangedRate) {
    const savedRate = mediaMemory.getPlaybackRate(key)
    ctx.expectedRate = savedRate
    try {
      el.defaultPlaybackRate = savedRate
      el.playbackRate = savedRate
    } catch {
      // 忽略部分 WebView/jsdom 媒体速率写入异常
    }
  }
}

function bindActiveMedia(kind: MediaKind, el: HTMLMediaElement | null) {
  if (!el) return
  const key = getMediaMemoryKey(session.source.value)
  if (!key) return
  if (activeMedia && activeMedia.el === el && activeMedia.key === key && activeMedia.kind === kind) return
  if (activeMedia && canSaveMediaProgress(activeMedia, activeMedia.el)) {
    mediaMemory.setCurrentTime(activeMedia.key, activeMedia.el.currentTime)
  }
  activeMedia = {
    kind,
    key,
    el,
    expectedVolume: 1,
    expectedMuted: false,
    expectedRate: 1,
    userChangedRate: false,
    progressRestored: false,
    ended: false
  }
  applyVolumeAndRate(activeMedia, true)
}

function canSaveMediaProgress(ctx: ActiveMediaContext, element: HTMLMediaElement): boolean {
  return (
    ctx.el === element &&
    ctx.progressRestored &&
    !ctx.ended &&
    element.readyState > 0 &&
    Boolean(element.currentSrc || element.hasAttribute('src'))
  )
}

function handleMediaVolumeChange(kind: MediaKind, event: Event) {
  const element = event.target
  if (
    !(element instanceof HTMLMediaElement) ||
    !activeMedia ||
    activeMedia.el !== element ||
    activeMedia.kind !== kind
  ) {
    return
  }
  if (isSameVolume(element.volume, activeMedia.expectedVolume) && element.muted === activeMedia.expectedMuted) {
    return
  }
  activeMedia.expectedVolume = element.volume
  activeMedia.expectedMuted = element.muted
  mediaMemory.setVolumePreferences(kind, element.volume, element.muted)
}

function handleMediaRateChange(kind: MediaKind, event: Event) {
  const element = event.target
  if (
    !(element instanceof HTMLMediaElement) ||
    !activeMedia ||
    activeMedia.el !== element ||
    activeMedia.kind !== kind
  ) {
    return
  }
  if (isSameRate(element.playbackRate, activeMedia.expectedRate)) {
    return
  }
  activeMedia.expectedRate = element.playbackRate
  activeMedia.userChangedRate = true
  mediaMemory.setPlaybackRate(activeMedia.key, element.playbackRate)
}

function handleMediaPlay(event: Event) {
  const element = event.target
  if (!(element instanceof HTMLMediaElement) || !activeMedia || activeMedia.el !== element) return
  if (activeMedia.ended && !element.ended) {
    activeMedia.ended = false
  }
}

function handleMediaProgressUpdate(event: Event) {
  const element = event.target
  if (!(element instanceof HTMLMediaElement) || !activeMedia || !canSaveMediaProgress(activeMedia, element)) return
  mediaMemory.setCurrentTime(activeMedia.key, element.currentTime)
}

function handleMediaElementError(mediaKey: string, event: Event) {
  session.onMediaError(mediaKey)
  const resource = committedResource.value
  const source = session.source.value
  if (!resource || !source || source.type !== 'url' || !source.available) return
  const media = event.target as HTMLMediaElement | null
  const decodeCode = typeof MediaError !== 'undefined' ? MediaError.MEDIA_ERR_DECODE : 3
  if (media?.error?.code === decodeCode) return
  emit('mediaPlaybackError', resource)
}

function handleMediaEnded(event: Event) {
  const element = event.target
  if (!(element instanceof HTMLMediaElement) || !activeMedia || activeMedia.el !== element) return
  activeMedia.ended = true
  mediaMemory.resetCurrentTime(activeMedia.key)
}

function restoreMediaMetadata(kind: MediaKind, element: HTMLMediaElement) {
  bindActiveMedia(kind, element)
  const ctx = activeMedia
  if (!ctx || ctx.el !== element || ctx.kind !== kind) return
  if (!ctx.userChangedRate) {
    const savedRate = mediaMemory.getPlaybackRate(ctx.key)
    ctx.expectedRate = savedRate
    try {
      element.defaultPlaybackRate = savedRate
      element.playbackRate = savedRate
    } catch {
      // 忽略部分 WebView/jsdom 媒体速率写入异常
    }
  }
  if (!ctx.progressRestored && Number.isFinite(element.duration) && element.duration > 0) {
    const targetTime = resolveRestoreTime(mediaMemory.getCurrentTime(ctx.key), element.duration)
    if (targetTime !== null) {
      try {
        element.currentTime = targetTime
      } catch {
        // 忽略部分 WebView/jsdom 媒体 seek 异常
      }
    }
    ctx.progressRestored = true
  }
}

function handleAudioMetadata(event: Event) {
  const audio = event.target
  if (audio instanceof HTMLAudioElement) {
    restoreMediaMetadata('audio', audio)
  }
}

function stopMediaElement(element: HTMLMediaElement | null | undefined) {
  if (!element || !element.hasAttribute('src')) return
  // 先保存进度并清空活跃上下文，再 pause/removeAttribute('src')/load()，
  // 防止浏览器异步/同步清空 currentTime 为 0 时反写覆盖既有会话进度。
  if (activeMedia && activeMedia.el === element) {
    if (canSaveMediaProgress(activeMedia, element)) {
      mediaMemory.setCurrentTime(activeMedia.key, element.currentTime)
    }
    activeMedia = null
  }
  try {
    element.pause()
  } catch {
    // 忽略部分 WebView/jsdom 媒体暂停异常
  }
  element.removeAttribute('src')
  try {
    element.load()
  } catch {
    // 忽略部分 WebView/jsdom 媒体重置异常
  }
}

function stopActiveMedia() {
  mediaStopped.value = true
  stopMediaElement(videoRef.value)
  stopMediaElement(audioRef.value)
  activeMedia = null
}
const activePinia = getActivePinia()
const extensionsStore = activePinia ? useExtensionsStore() : null
const settingsStore = activePinia ? useSettingsStore() : null
const resolvedExtensionsRuntime = computed(() => props.extensionsRuntime ?? createExtensionsRuntime())

function classifyReadResourceTextError(error: unknown): PreviewTextFailureKind {
  const msg = error instanceof Error ? error.message : String(error)
  if (msg.includes('exceeds 512KB')) return 'too-large'
  if (msg.includes('not valid UTF-8')) return 'invalid-utf8'
  return 'io'
}

async function fetchPreviewText(
  url: string,
  signal: AbortSignal,
  context?: PreviewTextFetchContext
): Promise<PreviewTextResponse> {
  const tryDesktopFallback = async (originalError: unknown): Promise<PreviewTextResponse> => {
    if (signal.aborted) {
      throw originalError instanceof Error ? originalError : new DOMException('Aborted', 'AbortError')
    }
    const rt = resolvedExtensionsRuntime.value
    if (context?.sourceType === 'file' && context.available && rt.isAvailable) {
      try {
        const doc = await rt.readResourceText(context.resourceId, context.sourceId)
        return new Response(doc.content, { status: 200 })
      } catch (fallbackError) {
        const kind = classifyReadResourceTextError(fallbackError)
        const msg = fallbackError instanceof Error ? fallbackError.message : String(fallbackError)
        throw new PreviewTextFetchError(kind, msg)
      }
    }
    if (originalError instanceof PreviewTextFetchError) throw originalError
    throw new PreviewTextFetchError(
      'transport',
      originalError instanceof Error ? originalError.message : String(originalError)
    )
  }

  let response: Response
  try {
    response = await fetch(url, { signal })
  } catch (error) {
    if (signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) {
      throw error
    }
    return await tryDesktopFallback(error)
  }
  if (response.ok) return response
  return await tryDesktopFallback(new PreviewTextFetchError('transport', `读取失败（HTTP ${response.status}）`))
}

const session = createPreviewSession(
  {
    open: () => committedOpen.value,
    resource: () => committedResource.value
  },
  {
    fetchText: fetchPreviewText,
    openExternal: target => props.openExternal(target)
  }
)
const state = session.state
const isPreviewLoading = computed(
  () => state.value.kind !== 'closed' && state.value.kind !== 'empty' && state.value.status === 'loading'
)
const showLoadingSpinner = useDelayedLoading(isPreviewLoading)

const rawEditorRef = ref<InstanceType<typeof PreviewRawEditor> | null>(null)
const extensionSlotRef = ref<InstanceType<typeof ExtensionSlot> | null>(null)
const extensionLoadFailed = ref(false)
const extensionDirty = ref(false)
const isDocumentReadonly = ref(false)
const salvagedExtension = ref<MatchedExtensionSlot | null>(null)
let extensionSavedSinceOpen = false
let extensionAbortController = new AbortController()

const matchedPreviewExtension = computed<MatchedExtensionSlot | null>(() => {
  if (!committedOpen.value || !committedResource.value || !extensionsStore) return null
  const source = session.source.value
  if (!source || source.type !== 'file' || !source.available || !source.location) return null
  return resolvePreviewExtension(extensionsStore.items, source.location)
})

const activePreviewExtension = computed<MatchedExtensionSlot | null>(() => {
  if (extensionLoadFailed.value) return null
  return matchedPreviewExtension.value ?? salvagedExtension.value
})

function resetExtensionSessionState() {
  const prevExtId = activePreviewExtension.value?.extension.manifest.id
  if (prevExtId) extensionsStore?.markExtensionDirty(prevExtId, false)
  extensionAbortController.abort()
  extensionAbortController = new AbortController()
  extensionLoadFailed.value = false
  extensionDirty.value = false
  isDocumentReadonly.value = false
  salvagedExtension.value = null
  extensionSavedSinceOpen = false
}

let pendingGuardEpoch = 0

async function guardExtensionExit(options: {
  title: string
  message: string
}): Promise<'proceed' | 'cancel' | 'stale'> {
  const epoch = ++pendingGuardEpoch
  try {
    await Promise.all([extensionSlotRef.value?.flush(), rawEditorRef.value?.flush()])
  } catch {
    // flush 内部异常由扩展自身上报并保留脏状态，由后续守卫决定是否弹窗。
  }
  if (epoch !== pendingGuardEpoch) return 'stale'
  if (extensionDirty.value) {
    const ok = await confirmExtensionAction(options)
    if (epoch !== pendingGuardEpoch) return 'stale'
    if (!ok) return 'cancel'
  }
  return 'proceed'
}

watch([() => props.open, () => props.resource] as const, ([nextOpen, nextResource]) => {
  const openChanged = nextOpen !== committedOpen.value
  const prevId = committedResource.value?.id ?? ''
  const nextId = nextResource?.id ?? ''
  const resourceChanged = prevId !== nextId

  if (!openChanged && !resourceChanged) {
    committedResource.value = nextResource
    return
  }

  // 父级驱动关闭（含同 tick 同时清空/替换资源）：先尝试 flush 自动保存，仍脏时合并为单次确认。
  if (openChanged && !nextOpen && committedOpen.value && extensionDirty.value) {
    void guardExtensionExit({
      title: '有未保存的修改',
      message: '关闭预览将丢弃尚未保存的编辑内容，是否继续？'
    }).then(result => {
      if (result === 'stale') return
      if (result === 'cancel') {
        emit('update:open', true)
        if (resourceChanged) emit('update:resource', committedResource.value)
        return
      }
      rawEditorRef.value?.discardPendingSave()
      resetExtensionSessionState()
      committedOpen.value = false
      committedResource.value = nextResource
    })
    return
  }

  // 抽屉保持打开且存在未保存修改时切换资源：先尝试 flush，仍脏再确认并在取消时通知父级回退。
  if (!openChanged && committedOpen.value && resourceChanged && prevId && extensionDirty.value) {
    void guardExtensionExit({
      title: '有未保存的修改',
      message: '切换预览资源将丢弃尚未保存的编辑内容，是否继续？'
    }).then(result => {
      if (result === 'stale') return
      if (result === 'cancel') {
        emit('update:resource', committedResource.value)
        return
      }
      rawEditorRef.value?.discardPendingSave()
      resetExtensionSessionState()
      committedResource.value = nextResource
    })
    return
  }

  pendingGuardEpoch += 1
  committedOpen.value = nextOpen
  committedResource.value = nextResource
  resetExtensionSessionState()
})

watch(
  () => session.source.value?.id ?? '',
  (nextSourceId, prevSourceId) => {
    if (nextSourceId === prevSourceId) return
    resetExtensionSessionState()
  }
)

watch(matchedPreviewExtension, (nextMatch, prevMatch) => {
  if (nextMatch) {
    salvagedExtension.value = null
    if (prevMatch && prevMatch.extension.manifest.id !== nextMatch.extension.manifest.id) {
      extensionsStore?.markExtensionDirty(prevMatch.extension.manifest.id, false)
      extensionLoadFailed.value = false
      extensionDirty.value = false
    }
  } else if (prevMatch && extensionDirty.value && committedOpen.value) {
    // 扩展在有未保存编辑时被异步禁用：进入只读抢救态，避免静默丢失用户修改。
    salvagedExtension.value = prevMatch
  }
})

watch(activePreviewExtension, (nextActive, prevActive) => {
  if (!nextActive && prevActive && committedOpen.value && extensionSavedSinceOpen) {
    extensionSavedSinceOpen = false
    session.reload()
  }
})

function confirmExtensionAction(options: { title: string; message: string }): Promise<boolean> {
  if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
    return Promise.resolve(window.confirm(`${options.title}\n\n${options.message}`))
  }
  return Promise.resolve(true)
}

const previewExtensionHost = computed<ExtensionHost | null>(() => {
  const active = activePreviewExtension.value
  const resource = committedResource.value
  const source = session.source.value
  if (!active || !resource || !source) return null
  const rt = resolvedExtensionsRuntime.value
  const extId = active.extension.manifest.id
  const isReadonlySalvage = Boolean(salvagedExtension.value)
  const isEffectiveReadonly = isReadonlySalvage || isDocumentReadonly.value
  const hasCustomAccent = Boolean(
    settingsStore && settingsStore.accent && settingsStore.accent !== PLACEHOLDER_SNAPSHOT.accent
  )
  const customAccent = hasCustomAccent ? settingsStore!.accent : ''
  const customOnAccent = hasCustomAccent ? onAccentFor(settingsStore!.accent, settingsStore!.presets) : ''
  return {
    context: {
      slot: 'preview',
      locale: settingsStore?.snapshot.resolvedLocale ?? 'zh-CN',
      resource: {
        id: resource.id,
        sourceId: source.id,
        title: resource.title,
        path: source.location,
        mediaUrl: source.mediaUrl ?? '',
        available: Boolean(source.available)
      },
      arg1: active.slot.arg1,
      arg2: active.slot.arg2,
      arg3: active.slot.arg3
    },
    fs: {
      readText: async (resourceId, sourceId) => {
        const reqResourceId = resource.id
        const reqSourceId = source.id
        const reqSignal = extensionAbortController.signal
        const doc = await rt.readResourceText(resourceId, sourceId ?? source.id)
        if (
          !reqSignal.aborted &&
          committedResource.value?.id === reqResourceId &&
          session.source.value?.id === reqSourceId
        ) {
          isDocumentReadonly.value = Boolean(doc.readOnly)
        }
        return doc
      },
      writeText: async (resourceId, content, revision, meta) => {
        if (isEffectiveReadonly) {
          throw new Error(
            isReadonlySalvage
              ? 'Extension is disabled (read-only salvage mode)'
              : 'EXTENSION_READ_ONLY_FILE: File is read-only'
          )
        }
        const reqResourceId = resource.id
        const reqSourceId = source.id
        const reqSignal = extensionAbortController.signal
        try {
          return await rt.writeResourceText({
            resourceId,
            sourceId: meta?.sourceId ?? source.id,
            content,
            revision,
            lineEnding: meta?.lineEnding,
            hasBOM: meta?.hasBOM
          })
        } catch (error) {
          const msg = error instanceof Error ? error.message : String(error)
          if (
            msg.includes('EXTENSION_READ_ONLY_FILE') &&
            !reqSignal.aborted &&
            committedResource.value?.id === reqResourceId &&
            session.source.value?.id === reqSourceId
          ) {
            isDocumentReadonly.value = true
          }
          throw error
        }
      }
    },
    ui: {
      toast(message, type = 'info') {
        if (type === 'success') toast.success(message)
        else if (type === 'error') toast.error(message)
        else toast.info(message)
      },
      confirm: confirmExtensionAction,
      theme: {
        appearance: settingsStore?.appearance ?? 'system',
        accent: customAccent,
        onAccent: customOnAccent,
        reducedMotion: Boolean(settingsStore?.reducedMotion),
        tokens: EXTENSION_THEME_TOKENS
      }
    },
    invoke: (action, payload) => rt.invoke(extId, action, payload),
    setDirty(dirty) {
      if (activePreviewExtension.value?.extension.manifest.id !== extId || extensionAbortController.signal.aborted) {
        return
      }
      const next = Boolean(dirty)
      extensionDirty.value = next
      extensionsStore?.markExtensionDirty(extId, next)
    },
    onSaved() {
      extensionSavedSinceOpen = true
    },
    readonly: isEffectiveReadonly,
    signal: extensionAbortController.signal
  }
})

function handleExtensionSlotError() {
  extensionLoadFailed.value = true
  extensionDirty.value = false
  salvagedExtension.value = null
}

function dismissSalvage() {
  extensionDirty.value = false
  salvagedExtension.value = null
}

const documentScrollbarsClass =
  'h-full min-h-0 w-full [--app-scrollbar-padding-axis:20px] [&_[data-overlayscrollbars-viewport]]:outline-none'
const isDocumentMode = computed(
  () =>
    !activePreviewExtension.value &&
    (state.value.kind === 'text' || state.value.kind === 'markdown' || state.value.kind === 'code')
)
const inactivePreviewExtension = computed<InactivePreviewExtensionMatch | null>(() => {
  if (activePreviewExtension.value || !committedOpen.value || !committedResource.value || !extensionsStore) {
    return null
  }
  const source = session.source.value
  if (!source || source.type !== 'file' || !source.available || !source.location) return null
  return findInactivePreviewExtension(extensionsStore.items, source.location)
})
const isDocumentEmpty = computed(() => {
  const current = state.value
  if (current.kind === 'text' && current.status === 'ready') return current.text === ''
  if (current.kind === 'code' && current.status === 'ready') return current.code === ''
  if (current.kind === 'markdown' && current.status === 'ready') {
    return current.nodes.length === 0 && !current.truncated
  }
  return false
})
const rawEditorNotice = computed(() => {
  const current = state.value
  if (current.kind === 'text' && current.status === 'ready') return current.notice
  if (current.kind === 'code' && current.status === 'ready') return current.notice
  if (current.kind === 'markdown') {
    if (current.status === 'ready') return current.notice
    if (current.status === 'failed' && current.fallbackText !== undefined) return current.error
  }
  return ''
})
// 源码与文档预览使用纯色页面底色：只覆盖当前 preview drawer 自身面板背景（--wui-drawer-bg），
// 并通过内容容器重置变量，避免向嵌套 drawer / dialog 继承。
const isDocumentOrSourceSurface = computed(() => {
  const kind = committedResource.value?.kind
  return kind === 'document' || kind === 'json'
})
const openInDefaultAppLabel = computed(() =>
  defaultOpenWithName.value ? `使用 ${defaultOpenWithName.value} 打开` : '在系统默认应用中打开'
)
const isUrlSource = computed(() => session.source.value?.type === 'url')
const imageFailedDescription = computed(() =>
  isUrlSource.value
    ? '链接可能已失效、受访问限制或格式不受支持，可在默认应用中打开。'
    : '文件可能已被移动、损坏或格式不受支持，可尝试找回或在默认应用中打开。'
)
const mediaFailedDescription = computed(() =>
  isUrlSource.value
    ? '链接可能已失效、受访问限制或编码不受支持，可在默认应用中播放。'
    : '文件可能已被移动或编码不受支持，可尝试找回或在默认应用中播放。'
)
const moreMenuSource = computed(() => {
  if (!committedResource.value || state.value.kind === 'closed') return null
  if (state.value.kind === 'empty' && !state.value.canOpenExternal) return null
  return copyableSource(committedResource.value)
})
const emptyStateAction = computed(() => {
  if (state.value.kind !== 'empty') return null
  const current = state.value
  if (current.canReplace && current.source) {
    const source = current.source
    return {
      label: replaceResourceLabel.value,
      run: () => emit('replaceSource', source)
    }
  }
  if (current.canRecover && current.source && props.showRecover !== false) {
    const source = current.source
    return {
      label: recoverResourceLabel.value,
      run: () => emit('recover', source)
    }
  }
  if (current.canOpenExternal && current.externalTarget) {
    const target = current.externalTarget
    return {
      label: openInDefaultAppLabel.value,
      run: () => props.openExternal(target)
    }
  }
  return null
})
const failedPreviewAction = computed(() => {
  const resource = committedResource.value
  const source = session.source.value
  if (!resource || !source) return null
  if (!resource.available && source.type === 'file' && props.showRecover !== false) {
    return {
      label: recoverResourceLabel.value,
      run: () => emit('recover', source)
    }
  }
  if (!source.location) return null
  return {
    label: openInDefaultAppLabel.value,
    run: () => props.openExternal(source.location)
  }
})
const openExtensionsLabel = computed(() => '前往扩展中心')
const documentFailedView = computed(() => {
  const current = state.value
  if (
    (current.kind !== 'text' && current.kind !== 'markdown' && current.kind !== 'code') ||
    current.status !== 'failed'
  ) {
    return null
  }
  if (current.failureKind === 'too-large') {
    return {
      title: '文件过大，无法预览',
      description: current.error,
      action: failedPreviewAction.value,
      secondaryAction: null
    }
  }
  if (current.failureKind === 'invalid-utf8') {
    return {
      title: '无法解析文本编码',
      description: current.error,
      action: failedPreviewAction.value,
      secondaryAction: null
    }
  }
  if (current.failureKind === 'transport' && inactivePreviewExtension.value && session.source.value?.available) {
    const isDisabled = inactivePreviewExtension.value.reason === 'disabled'
    return {
      title: isDisabled ? '预览扩展未启用' : '预览扩展未安装',
      description: isDisabled
        ? '对应的预览扩展已被禁用，请在扩展中心重新启用，或使用系统默认应用打开。'
        : '尚未安装对应的预览扩展，请前往扩展中心安装，或使用系统默认应用打开。',
      action: {
        label: openExtensionsLabel.value,
        run: () => emit('openExtensions')
      },
      secondaryAction: failedPreviewAction.value
    }
  }
  return {
    title: '无法读取这个文件',
    description: current.error,
    action: failedPreviewAction.value,
    secondaryAction: null
  }
})

/*
 * 图像预览的玻璃控制组（缩小/放大、逆/顺时针旋转、复原）。控制状态读 PreviewImage
 * 暴露的响应式布尔：mediaKey 换图时组件重建，变换与禁用态随之自然归零。
 */
const previewImageRef = ref<InstanceType<typeof PreviewImage> | null>(null)
const imageCanZoomOut = computed(() => previewImageRef.value?.canZoomOut ?? false)
const imageCanZoomIn = computed(() => previewImageRef.value?.canZoomIn ?? false)
const imagePristine = computed(() => previewImageRef.value?.pristine ?? true)

const videoBackfill = useVideoThumbnailBackfill({
  state,
  source: session.source,
  saveThumbnail: () => props.saveThumbnail
})

useMediaPreviewShortcuts({
  open: () => committedOpen.value,
  state,
  drawerRef,
  videoRef,
  audioRef
})

function getDeepActiveElement(root: Document | ShadowRoot = document): Element | null {
  let active = root.activeElement
  while (active && active instanceof HTMLElement && active.shadowRoot?.activeElement) {
    active = active.shadowRoot.activeElement
  }
  return active
}

function isMediaFocusActive(): boolean {
  const current = state.value
  if ((current.kind !== 'video' && current.kind !== 'audio') || current.status !== 'ready') return false
  const mediaFocusEl = current.kind === 'video' ? videoFocusRef.value : audioFocusRef.value
  if (!mediaFocusEl) return false
  const active = getDeepActiveElement()
  return active === mediaFocusEl || (active !== null && mediaFocusEl.contains(active))
}

watch(
  () => committedOpen.value,
  open => {
    if (!open) {
      stopActiveMedia()
    } else {
      mediaStopped.value = false
    }
  },
  { flush: 'sync' }
)

function shouldStealInitialFocus(drawer: HTMLElement | null, stage: HTMLElement): boolean {
  const active = getDeepActiveElement()
  if (!active || active === document.body || active === document.documentElement) return true
  if (active === stage || active === drawer) return true
  if (drawer && !drawer.contains(active)) return true
  // 若焦点落在 PreviewMoreMenu 触发器或其内部（常见于 Space 键打开后 <dialog>.showModal() 自动聚焦首个按钮），
  // 必须收回到 stageRef，防止松开 Space 触发按钮 click 展开下拉菜单。
  if (active instanceof HTMLElement && active.closest('web-ui-dropdown')) return true
  return false
}

watch(
  committedOpen,
  async (open, prevOpen, onCleanup) => {
    if (!open || prevOpen) return
    let cancelled = false
    onCleanup(() => {
      cancelled = true
    })
    await nextTick()
    const drawer = drawerRef.value as (WebUiDrawer & { updateComplete?: Promise<unknown> }) | null
    if (drawer?.updateComplete) {
      await drawer.updateComplete
    }
    if (cancelled || !committedOpen.value || isMediaFocusActive()) return
    const stage = stageRef.value
    if (stage?.isConnected && shouldStealInitialFocus(drawer, stage)) {
      stage.focus({ preventScroll: true })
    }
  },
  { flush: 'post' }
)

watch(
  [
    videoRef,
    audioRef,
    () => (state.value.kind === 'video' || state.value.kind === 'audio' ? state.value.mediaKey : null)
  ],
  ([video, audio]) => {
    if (mediaStopped.value || !committedOpen.value) return
    if (state.value.kind === 'video' && video) {
      bindActiveMedia('video', video)
    } else if (state.value.kind === 'audio' && audio) {
      bindActiveMedia('audio', audio)
    }
  },
  { flush: 'post' }
)

watch(
  () => (state.value.kind === 'video' || state.value.kind === 'audio' ? state.value.mediaKey : null),
  (nextKey, prevKey) => {
    if (nextKey !== prevKey) {
      videoAspectRatio.value = null
      stopActiveMedia()
      if (nextKey && committedOpen.value) {
        mediaStopped.value = false
      }
    }
  },
  { flush: 'sync' }
)

onDeactivated(() => {
  stopActiveMedia()
})

onActivated(() => {
  if (committedOpen.value && mediaStopped.value) {
    mediaStopped.value = false
    mediaActivationEpoch.value += 1
  }
})

onBeforeUnmount(() => {
  const prevExtId = activePreviewExtension.value?.extension.manifest.id
  if (prevExtId) extensionsStore?.markExtensionDirty(prevExtId, false)
  extensionAbortController.abort()
  stopActiveMedia()
  videoBackfill.dispose()
  session.dispose()
})

/*
 * web-ui 的 `open-change` 是 bubbles + composed 契约：抽屉内部的 tooltip / popover / dropdown
 * 收起时也会派发同名事件并冒泡经过宿主。只认抽屉自己派发的那一份，否则鼠标悬停控制组按钮后
 * 移开（tooltip 收起）会被当成「关闭抽屉」的请求——表现为点一下按钮抽屉就关。
 */
async function handleOpenChange(event: WebUiEvent<WebUiDrawer, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  if (!event.detail.open && extensionDirty.value) {
    const result = await guardExtensionExit({
      title: '有未保存的修改',
      message: '关闭预览将丢弃尚未保存的编辑内容，是否继续？'
    })
    if (result !== 'proceed') return
    rawEditorRef.value?.discardPendingSave()
    resetExtensionSessionState()
  } else {
    pendingGuardEpoch += 1
  }
  committedOpen.value = event.detail.open
  emit('update:open', event.detail.open)
}

function handleMediaLoaded(mediaKey: string, event: Event) {
  const element = event.target
  if (!committedOpen.value || mediaStopped.value) return
  session.onMediaLoaded(mediaKey)
  if (element instanceof HTMLMediaElement && element.paused) {
    void Promise.resolve(element.play?.()).catch(() => {})
  }
  if (element instanceof HTMLVideoElement) {
    videoBackfill.onVideoLoaded(mediaKey, element)
  }
}

function handleVideoTimeUpdate(mediaKey: string, event: Event) {
  const video = event.target
  if (video instanceof HTMLVideoElement) {
    videoBackfill.onVideoTimeUpdate(mediaKey, video)
    handleMediaProgressUpdate(event)
  }
}

function handleVideoMetadata(mediaKey: string, event: Event) {
  const video = event.target as HTMLVideoElement
  restoreMediaMetadata('video', video)
  session.onVideoMetadata(mediaKey, video.videoWidth, video.videoHeight)
  if (
    state.value.kind === 'video' &&
    state.value.mediaKey === mediaKey &&
    video.videoWidth > 0 &&
    video.videoHeight > 0
  ) {
    videoAspectRatio.value = video.videoWidth / video.videoHeight
  }
}
</script>

<template>
  <!--
    drag zone 取 32px（drawer 自己的默认值是 20px，见 CHANGELOG：曾从 32px 收窄并留了
    「consumer 可覆回 32px+」的口子）。20px 在 720px 宽的 panel 边缘上太窄，拖拽命中率低。
  -->
  <web-ui-drawer
    ref="drawerRef"
    page-shift
    :open="committedOpen"
    :placement="placement"
    .ariaDialogLabel="'资源预览'"
    draggable
    .dragHandleOnly="!mobile"
    fullable
    controlled
    class="mobile:[--wui-drawer-height:80vh] mobile:[--wui-drawer-inset:0px] mobile:[--wui-drawer-radius:28px_28px_0_0] [--wui-drawer-width:max(60vw,320px)] [--wui-drawer-content-padding:0px] [--wui-empty-padding:0px] [--wui-drawer-drag-zone-size:32px]"
    :class="{ '[--wui-drawer-bg:var(--wui-color-page)]': isDocumentOrSourceSurface }"
    @open-change="handleOpenChange"
  >
    <!--
      open && resource 双重守卫：selectedResource 由行点击即赋值，而 previewOpen 仍是 false，
      此时 dialog 是 display:none。加上 state.kind !== 'closed' && resource 让媒体元素随关闭一并卸载。
    -->
    <div
      v-if="state.kind !== 'closed' && committedResource"
      ref="stageRef"
      tabindex="-1"
      autofocus
      class="grid h-full w-full min-h-0 grid-rows-[minmax(0,1fr)] overflow-hidden rounded-[var(--wui-drawer-radius,28px)] outline-none mobile:h-(--wui-drawer-height)"
      :class="{ '[--wui-drawer-bg:initial]': isDocumentOrSourceSurface }"
      :data-document-mode="isDocumentMode || undefined"
    >
      <div
        v-if="activePreviewExtension && previewExtensionHost"
        class="flex h-full w-full min-h-0 flex-col overflow-hidden"
        data-preview-extension-host
      >
        <div
          v-if="salvagedExtension"
          role="status"
          data-extension-salvage-banner
          class="flex shrink-0 items-center justify-between gap-3 border-b border-(--wui-color-border) bg-(--wui-color-state-layer-hover) px-4 py-2 text-xs text-(--wui-color-text-secondary)"
        >
          <span>该扩展已被禁用，当前处于只读抢救模式，请复制内容后退出。</span>
          <button
            type="button"
            class="rounded-md border border-(--wui-color-border) px-2.5 py-1 text-xs text-(--wui-color-text)"
            @click="dismissSalvage"
          >
            退出扩展视图
          </button>
        </div>
        <ExtensionSlot
          ref="extensionSlotRef"
          class="min-h-0 flex-1"
          :extension="activePreviewExtension.extension"
          slot-name="preview"
          :host="previewExtensionHost"
          :runtime="props.extensionsRuntime"
          @error="handleExtensionSlotError"
        />
      </div>

      <OverlayScrollbarsComponent
        v-else-if="state.kind === 'empty'"
        :options="appScrollbarsOptions"
        :class="documentScrollbarsClass"
      >
        <PreviewEmptyState
          fill="min-full"
          :title="state.title"
          :description="state.description"
          :icon="
            !committedResource.available || state.reason === 'source-unavailable'
              ? unavailableResourceIcon(committedResource.kind)
              : resourceIcon(committedResource.kind)
          "
          :action-label="emptyStateAction?.label"
          @action="emptyStateAction?.run()"
        />
      </OverlayScrollbarsComponent>

      <div v-else-if="state.kind === 'image'" class="relative min-h-0 overflow-hidden">
        <PreviewEmptyState
          v-if="state.status === 'failed'"
          title="无法显示这张图像"
          :description="imageFailedDescription"
          :icon="unavailableResourceIcon(committedResource.kind)"
          :action-label="failedPreviewAction?.label"
          @action="failedPreviewAction?.run()"
        />
        <PreviewImage
          v-else
          ref="previewImageRef"
          :key="state.mediaKey"
          :src="state.src"
          :alt="committedResource.title"
          :thumbnail-src="session.source.value?.thumbnailUrl ?? null"
          :source-id="session.source.value?.id ?? null"
          :source-location="session.source.value?.location ?? null"
          :source-width="session.source.value?.width ?? null"
          :source-height="session.source.value?.height ?? null"
          @load="session.onMediaLoaded(state.mediaKey)"
          @error="session.onMediaError(state.mediaKey)"
        />
        <PreviewImageControls
          v-if="state.status === 'ready'"
          :mobile="mobile"
          :can-zoom-out="imageCanZoomOut"
          :can-zoom-in="imageCanZoomIn"
          :pristine="imagePristine"
          @zoom-out="previewImageRef?.zoomOut()"
          @zoom-in="previewImageRef?.zoomIn()"
          @rotate="previewImageRef?.rotateBy($event)"
          @reset="previewImageRef?.reset()"
        />
        <div
          v-if="state.status === 'loading' && showLoadingSpinner"
          class="pointer-events-none absolute inset-0 z-[5] grid place-items-center"
          role="status"
          aria-label="正在加载预览"
        >
          <web-ui-spinner :size="32" variant="box" />
        </div>
      </div>

      <div
        v-else-if="state.kind === 'video'"
        data-media-focus-stage="video"
        class="relative flex min-h-0 items-center justify-center overflow-hidden rounded-[inherit] [container-type:size]"
      >
        <PreviewEmptyState
          v-if="state.status === 'failed'"
          title="无法播放这个视频"
          :description="mediaFailedDescription"
          :icon="unavailableResourceIcon(committedResource.kind)"
          :action-label="failedPreviewAction?.label"
          @action="failedPreviewAction?.run()"
        />
        <!--
          收缩包裹容器：保持视频零留白全宽/全高铺排，同时让内发光 focus 覆盖层严格贴合
          <video> 自身四边内缘（横屏/竖屏一致，不裁切且不拦截控件点击）。
        -->
        <div
          v-else
          ref="videoFocusRef"
          data-video-focus-box
          data-media-focus-surface
          role="region"
          tabindex="0"
          :aria-label="committedResource.title"
          :aria-keyshortcuts="MEDIA_KEY_SHORTCUTS"
          class="group/video-box relative flex max-h-full max-w-full bg-black"
          :class="[
            videoAspectRatio
              ? 'h-[min(100cqh,calc(100cqw/var(--video-ar)))] w-[min(100cqw,calc(100cqh*var(--video-ar)))]'
              : '',
            { invisible: state.status === 'loading' }
          ]"
          :style="videoAspectRatio ? { '--video-ar': String(videoAspectRatio) } : undefined"
        >
          <video
            ref="videoRef"
            :key="`${state.mediaKey}:${mediaActivationEpoch}`"
            :src="mediaStopped ? undefined : state.src || undefined"
            :aria-label="committedResource.title"
            :class="videoAspectRatio ? 'size-full' : 'h-auto w-auto max-h-[100cqh] max-w-[100cqw]'"
            class="block bg-black"
            controls
            controlslist="nodownload nofullscreen"
            autoplay
            playsinline
            preload="auto"
            @loadedmetadata="handleVideoMetadata(state.mediaKey, $event)"
            @loadeddata="handleMediaLoaded(state.mediaKey, $event)"
            @timeupdate="handleVideoTimeUpdate(state.mediaKey, $event)"
            @volumechange="handleMediaVolumeChange('video', $event)"
            @ratechange="handleMediaRateChange('video', $event)"
            @play="handleMediaPlay($event)"
            @playing="handleMediaPlay($event)"
            @seeking="handleMediaPlay($event)"
            @pause="handleMediaProgressUpdate($event)"
            @ended="handleMediaEnded($event)"
            @error="handleMediaElementError(state.mediaKey, $event)"
          ></video>
          <div
            v-if="state.status === 'ready'"
            aria-hidden="true"
            data-video-focus-ring
            class="pointer-events-none absolute inset-0 z-[3] opacity-0 [box-shadow:inset_0_0_0_2px_color-mix(in_srgb,var(--wui-color-accent)_78%,#fff_16%),inset_0_0_22px_color-mix(in_srgb,var(--wui-color-accent)_30%,transparent)] transition-opacity duration-180 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none group-focus-visible/video-box:opacity-100 group-has-focus-visible/video-box:opacity-100"
          />
        </div>
        <div
          v-if="state.status === 'loading' && showLoadingSpinner"
          :class="previewLoadingScrimClass"
          role="status"
          aria-label="正在加载预览"
        >
          <web-ui-spinner :size="40" variant="box" />
        </div>
      </div>

      <div v-else-if="state.kind === 'audio'" class="relative grid min-h-0 place-items-center overflow-hidden p-4">
        <PreviewEmptyState
          v-if="state.status === 'failed'"
          title="无法播放这段音频"
          :description="mediaFailedDescription"
          :icon="unavailableResourceIcon(committedResource.kind)"
          :action-label="failedPreviewAction?.label"
          @action="failedPreviewAction?.run()"
        />
        <div
          v-else
          ref="audioFocusRef"
          data-media-focus-stage="audio"
          data-media-focus-surface
          data-audio-focus-card
          tabindex="0"
          role="region"
          :aria-label="committedResource.title"
          :aria-keyshortcuts="MEDIA_KEY_SHORTCUTS"
          class="relative grid w-full max-w-md justify-items-center gap-5 rounded-3xl border border-transparent bg-[color-mix(in_srgb,var(--wui-color-text)_2.5%,transparent)] p-6 transition-[border-color,box-shadow] duration-180 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none focus-visible:[box-shadow:0_0_0_2px_var(--wui-color-page),0_0_0_4px_color-mix(in_srgb,var(--wui-color-accent)_55%,transparent)] has-focus-visible:[box-shadow:0_0_0_2px_var(--wui-color-page),0_0_0_4px_color-mix(in_srgb,var(--wui-color-accent)_55%,transparent)]"
        >
          <ResourceThumbnail
            class="!size-24 !rounded-3xl"
            :kind="committedResource.kind"
            detail
            :unavailable="!committedResource.available"
            :source="session.source.value"
            :media-url="session.source.value?.mediaUrl ?? null"
            :thumbnail-url="session.source.value?.thumbnailUrl ?? null"
          />
          <web-ui-middle-ellipsis
            class="w-full max-w-full text-center text-base font-medium text-(--wui-color-text)"
            :text="committedResource.title"
            :aria-label="committedResource.title"
            role="text"
          />
          <audio
            ref="audioRef"
            :key="`${state.mediaKey}:${mediaActivationEpoch}`"
            :src="mediaStopped ? undefined : state.src || undefined"
            data-audio-native-control
            class="w-full"
            :class="{ invisible: state.status === 'loading' }"
            controls
            controlslist="nodownload"
            autoplay
            preload="auto"
            @loadedmetadata="handleAudioMetadata($event)"
            @loadeddata="handleMediaLoaded(state.mediaKey, $event)"
            @timeupdate="handleMediaProgressUpdate($event)"
            @volumechange="handleMediaVolumeChange('audio', $event)"
            @ratechange="handleMediaRateChange('audio', $event)"
            @play="handleMediaPlay($event)"
            @playing="handleMediaPlay($event)"
            @seeking="handleMediaPlay($event)"
            @pause="handleMediaProgressUpdate($event)"
            @ended="handleMediaEnded($event)"
            @error="handleMediaElementError(state.mediaKey, $event)"
          ></audio>
        </div>
        <div
          v-if="state.status === 'loading' && showLoadingSpinner"
          :class="previewLoadingScrimClass"
          role="status"
          aria-label="正在加载预览"
        >
          <web-ui-spinner :size="40" variant="box" />
        </div>
      </div>

      <div
        v-else-if="state.kind === 'text' || state.kind === 'markdown' || state.kind === 'code'"
        class="flex h-full min-h-0 w-full flex-col overflow-hidden"
      >
        <template
          v-if="
            session.source.value &&
            session.source.value.type === 'file' &&
            session.source.value.available &&
            (state.status !== 'failed' || (state.kind === 'markdown' && state.fallbackText !== undefined))
          "
        >
          <div
            v-if="inactivePreviewExtension"
            role="status"
            data-inactive-extension-banner
            class="mx-4 mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-state-layer-hover) px-4 py-2.5 text-xs leading-5 text-(--wui-color-text-secondary)"
          >
            <div class="flex min-w-0 items-center gap-2">
              <web-ui-icon :icon="lucideInfo" :size="15" class="shrink-0 text-(--wui-color-text-tertiary)" />
              <span class="min-w-0 wrap-anywhere">
                {{
                  inactivePreviewExtension.reason === 'disabled'
                    ? '对应的预览扩展未启用，当前使用内置文本编辑器。'
                    : '对应的预览扩展未安装，当前使用内置文本编辑器。'
                }}
              </span>
            </div>
            <web-ui-button variant="secondary" size="24" data-action="open-extensions" @click="emit('openExtensions')">
              {{ openExtensionsLabel }}
            </web-ui-button>
          </div>
          <div
            v-if="rawEditorNotice"
            role="status"
            data-raw-notice
            class="mx-4 mt-4 flex shrink-0 items-center gap-2 rounded-full border border-(--wui-color-border) bg-(--wui-color-state-layer-hover) px-4 py-2.5 text-xs leading-5 text-(--wui-color-text-secondary)"
          >
            <web-ui-icon :icon="lucideInfo" :size="15" class="shrink-0 text-(--wui-color-text-tertiary)" />
            <span class="min-w-0 wrap-anywhere">{{ rawEditorNotice }}</span>
          </div>
          <span v-if="isDocumentEmpty" data-empty-document-state class="sr-only">空文件</span>
          <div class="min-h-0 flex-1 overflow-hidden">
            <PreviewRawEditor
              ref="rawEditorRef"
              :key="`${committedResource.id}|${session.source.value.id}`"
              :resource="committedResource"
              :source="session.source.value"
              :runtime="resolvedExtensionsRuntime"
              :no-wrap="state.kind === 'code'"
              :fallback-text="
                state.kind === 'text' && state.status === 'ready'
                  ? state.text
                  : state.kind === 'code' && state.status === 'ready'
                    ? state.code
                    : state.kind === 'markdown' && state.status === 'failed'
                      ? state.fallbackText
                      : undefined
              "
              @dirty-change="extensionDirty = $event"
              @saved="extensionSavedSinceOpen = true"
            />
          </div>
        </template>
        <div
          v-else-if="state.status === 'loading'"
          class="grid h-full min-h-0 place-items-center"
          role="status"
          aria-label="正在加载预览"
        >
          <web-ui-spinner v-if="showLoadingSpinner" :size="40" variant="box" />
        </div>
        <OverlayScrollbarsComponent
          v-else-if="state.status === 'failed'"
          :options="appScrollbarsOptions"
          :class="documentScrollbarsClass"
        >
          <PreviewEmptyState
            fill="document"
            :title="documentFailedView?.title ?? '无法读取这个文件'"
            :description="documentFailedView?.description ?? state.error"
            :icon="unavailableResourceIcon(committedResource.kind)"
            :action-label="documentFailedView?.action?.label"
            :secondary-action-label="documentFailedView?.secondaryAction?.label"
            @action="documentFailedView?.action?.run()"
            @secondary-action="documentFailedView?.secondaryAction?.run()"
          />
        </OverlayScrollbarsComponent>
        <OverlayScrollbarsComponent v-else :options="appScrollbarsOptions" :class="documentScrollbarsClass">
          <div
            v-if="state.notice"
            role="status"
            class="mx-4 mt-4 flex items-center gap-2 rounded-full border border-(--wui-color-border) bg-(--wui-color-state-layer-hover) px-4 py-2.5 text-xs leading-5 text-(--wui-color-text-secondary)"
          >
            <web-ui-icon :icon="lucideInfo" :size="15" class="shrink-0 text-(--wui-color-text-tertiary)" />
            <span class="min-w-0 wrap-anywhere">{{ state.notice }}</span>
          </div>
          <pre
            class="m-0 p-4 font-mono text-[length:var(--interweave-text-font-size,14px)] leading-[1.6] whitespace-pre-wrap wrap-break-word"
            >{{ state.kind === 'text' ? state.text : state.kind === 'code' ? state.code : '' }}</pre>
        </OverlayScrollbarsComponent>
      </div>

      <PreviewMoreMenu
        v-if="moreMenuSource"
        :resource="committedResource"
        :source="moreMenuSource"
        :default-open-with-name="defaultOpenWithName"
        :default-open-with-icon-url="defaultOpenWithIconUrl"
        :file-manager-icon-url="fileManagerIconUrl"
        :can-reload="state.kind === 'image' && session.source.value?.type === 'url'"
        @detail="emit('detail', $event)"
        @open-external="openExternal($event)"
        @show-in-file-manager="emit('showInFileManager', $event)"
        @copy="emit('copy', $event)"
        @download="emit('download', $event)"
        @copy-location="emit('copyLocation', $event)"
        @reload="session.reload()"
      />
    </div>
  </web-ui-drawer>
</template>
