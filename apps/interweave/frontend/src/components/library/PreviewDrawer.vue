<script setup lang="ts">
import type { WebUiDrawer, WebUiDropdown, WebUiEvent } from '@greypan/web-ui'
import {
  akarIconsMoreHorizontal,
  hugeiconsNoInternet,
  icOutlineContentCopy,
  lucideArrowRight,
  lucideExternalLink,
  lucideInfo,
  lucideRotateCcw,
  lucideRotateCw,
  lucideUndo2,
  lucideZoomIn,
  lucideZoomOut
} from '@greypan/web-ui/icons'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import ConvergeButton from '@/components/ConvergeButton.vue'
import type { ResourceSourceView, ResourceView } from '@/stores/library'

import { arrowUpRight } from './icons'
import { useDefaultOpenWith } from './openWith'
import {
  availableFileSource,
  copyableSource,
  copyLocationLabel,
  fileManagerIcon,
  fileManagerLabel,
  resourceIcon,
  unavailableResourceIcon
} from './presentation'
import PreviewCode from './PreviewCode.vue'
import PreviewImage from './PreviewImage.vue'
import PreviewMarkdown from './PreviewMarkdown.vue'
import { createPreviewSession } from './previewSession'
import ResourceThumbnail from './ResourceThumbnail.vue'
import {
  SAMPLE_CANVAS_EDGE,
  THUMBNAIL_JPEG_QUALITY,
  THUMBNAIL_MAX_EDGE,
  canvasToJpegBlob,
  isBlackFrame
} from './thumbnail'
import {
  bumpThumbnailVersion,
  isThumbnailBackfillAttempted,
  isThumbnailKnownCached,
  markThumbnailBackfillAttempted,
  markThumbnailKnownCached
} from './thumbnailState'

const VIDEO_CAPTURE_MAX_ATTEMPTS = 4
const VIDEO_CAPTURE_RETRY_INTERVAL_MS = 1000
const VIDEO_SEEK_STEP_SECONDS = 5
const VIDEO_SEEK_LARGE_STEP_SECONDS = 10
const INTERACTIVE_SHORTCUT_SELECTOR =
  'button, a[href], input, textarea, select, [contenteditable="true"], web-ui-button'

const props = defineProps<{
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
}>()

const recoverResourceLabel = computed(() => '找回资源')
const openInBrowserLabel = computed(() => '在浏览器中打开')
const openWithMenuLabel = computed(() => '打开方式')
const defaultOpenWithAppLabel = computed(() => '系统默认应用')

const emit = defineEmits<{
  'update:open': [value: boolean]
  recover: [source: ResourceSourceView]
  detail: [resource: ResourceView]
  showInFileManager: [source: ResourceSourceView]
  copy: [resource: ResourceView]
  copyLocation: [source: ResourceSourceView]
}>()

const { defaultOpenWithName, defaultOpenWithIconUrl } = useDefaultOpenWith(
  () => props.open,
  () => props.resource,
  res => props.resolveDefaultOpenWith?.(res) ?? Promise.resolve(''),
  res => props.resolveDefaultOpenWithIcon?.(res) ?? Promise.resolve(null)
)

const placement = computed(() => (props.mobile ? 'bottom' : 'right'))
const drawerRef = ref<WebUiDrawer | null>(null)
const videoRef = ref<HTMLVideoElement | null>(null)
const session = createPreviewSession(
  {
    open: () => props.open,
    resource: () => props.resource
  },
  {
    openExternal: target => props.openExternal(target)
  }
)
const state = session.state
const isDocumentMode = computed(
  () => state.value.kind === 'text' || state.value.kind === 'markdown' || state.value.kind === 'code'
)
const openInDefaultAppLabel = computed(() =>
  defaultOpenWithName.value ? `使用 ${defaultOpenWithName.value} 打开` : '在系统默认应用中打开'
)
const emptyExternalActionLabel = computed(() =>
  state.value.kind === 'empty' && state.value.reason === 'embed-blocked'
    ? openInBrowserLabel.value
    : openInDefaultAppLabel.value
)
const moreDropdownRef = ref<WebUiDropdown | null>(null)
const moreMenuSource = computed(() => {
  if (!props.resource || state.value.kind === 'closed') return null
  if (state.value.kind === 'empty' && !state.value.canOpenExternal) return null
  return copyableSource(props.resource)
})
const failedPreviewAction = computed(() => {
  const resource = props.resource
  const source = session.source.value
  if (!resource || !source) return null
  if (!resource.available && source.type === 'file') {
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

function handleMoreDetail() {
  moreDropdownRef.value?.hide?.({ instant: true })
  if (props.resource) emit('detail', props.resource)
}

function handleMoreOpenExternal() {
  moreDropdownRef.value?.hide?.()
  if (moreMenuSource.value?.location) void props.openExternal(moreMenuSource.value.location)
}

function handleMoreShowInFileManager() {
  moreDropdownRef.value?.hide?.()
  const source = availableFileSource(props.resource)
  if (source) emit('showInFileManager', source)
}

function handleMoreCopy() {
  moreDropdownRef.value?.hide?.()
  if (props.resource) emit('copy', props.resource)
}

function handleMoreCopyLocation() {
  moreDropdownRef.value?.hide?.()
  if (moreMenuSource.value) emit('copyLocation', moreMenuSource.value)
}

/*
 * 图像预览的玻璃控制组（缩小/放大、逆/顺时针旋转、复原）。控制状态读 PreviewImage
 * 暴露的响应式布尔：mediaKey 换图时组件重建，变换与禁用态随之自然归零。
 */
const previewImageRef = ref<InstanceType<typeof PreviewImage> | null>(null)
const imageCanZoomOut = computed(() => previewImageRef.value?.canZoomOut ?? false)
const imageCanZoomIn = computed(() => previewImageRef.value?.canZoomIn ?? false)
const imagePristine = computed(() => previewImageRef.value?.pristine ?? true)

interface VideoBackfillContext {
  mediaKey: string
  sourceId: string
  location: string
  thumbnailUrl: string
  expectedSrc: string
  headChecked: boolean
  needsBackfill: boolean
  videoLoaded: boolean
  videoEl: HTMLVideoElement | null
  attempts: number
  lastAttemptAt: number
  uploading: boolean
  terminal: boolean
  abortController: AbortController
}

let unmounted = false
let activeBackfill: VideoBackfillContext | null = null

function resetActiveBackfill() {
  if (activeBackfill) {
    activeBackfill.abortController.abort()
    activeBackfill = null
  }
}

watch(
  [() => state.value.kind, () => (state.value.kind === 'video' ? state.value.mediaKey : '')] as const,
  ([kind, mediaKey]) => {
    resetActiveBackfill()
    if (kind !== 'video' || !mediaKey) return
    const source = session.source.value
    if (!source?.id || !source.thumbnailUrl) return
    if (
      isThumbnailKnownCached(source.id, source.location) ||
      isThumbnailBackfillAttempted(source.id, source.location)
    ) {
      return
    }
    const ctx: VideoBackfillContext = {
      mediaKey,
      sourceId: source.id,
      location: source.location,
      thumbnailUrl: source.thumbnailUrl,
      expectedSrc: state.value.kind === 'video' ? state.value.src : '',
      headChecked: false,
      needsBackfill: false,
      videoLoaded: false,
      videoEl: null,
      attempts: 0,
      lastAttemptAt: 0,
      uploading: false,
      terminal: false,
      abortController: new AbortController()
    }
    activeBackfill = ctx
    void checkThumbnailCacheHead(ctx)
  },
  { immediate: true }
)

async function checkThumbnailCacheHead(ctx: VideoBackfillContext) {
  try {
    const response = await fetch(ctx.thumbnailUrl, {
      method: 'HEAD',
      signal: ctx.abortController.signal
    })
    if (unmounted || activeBackfill !== ctx || ctx.terminal) return
    ctx.headChecked = true
    if (response.ok) {
      ctx.needsBackfill = false
      ctx.terminal = true
      markThumbnailKnownCached(ctx.sourceId, ctx.location)
      return
    }
    if (response.status === 404) {
      ctx.needsBackfill = true
      if (ctx.videoLoaded && ctx.videoEl) {
        void tryCaptureVideoFrame(ctx, ctx.videoEl)
      }
    }
  } catch {
    // 网络抖动或主动中止：不标记 attemptedBackfillKeys，允许后续重新打开时再探测。
  }
}

function isSameActiveVideo(ctx: VideoBackfillContext, video: HTMLVideoElement): boolean {
  if (unmounted || activeBackfill !== ctx || ctx.terminal) return false
  if (state.value.kind !== 'video' || state.value.mediaKey !== ctx.mediaKey) return false
  if (session.source.value?.id !== ctx.sourceId) return false
  if (!video.isConnected) return false
  if (ctx.expectedSrc && video.getAttribute('src') !== ctx.expectedSrc && video.currentSrc !== ctx.expectedSrc) {
    return false
  }
  return true
}

function sampleVideoIsBlack(video: HTMLVideoElement): boolean | 'tainted' {
  if (typeof document === 'undefined') return 'tainted'
  const sampleCanvas = document.createElement('canvas')
  sampleCanvas.width = SAMPLE_CANVAS_EDGE
  sampleCanvas.height = SAMPLE_CANVAS_EDGE
  const context = sampleCanvas.getContext('2d', { willReadFrequently: true })
  if (!context) return false
  try {
    context.drawImage(video, 0, 0, SAMPLE_CANVAS_EDGE, SAMPLE_CANVAS_EDGE)
    const { data } = context.getImageData(0, 0, SAMPLE_CANVAS_EDGE, SAMPLE_CANVAS_EDGE)
    return isBlackFrame(data)
  } catch (error) {
    if (error instanceof DOMException && error.name === 'SecurityError') {
      return 'tainted'
    }
    return 'tainted'
  }
}

async function uploadCapturedBlob(thumbnailUrl: string, blob: Blob): Promise<boolean> {
  if (props.saveThumbnail) {
    const result = await props.saveThumbnail(thumbnailUrl, blob)
    return result !== false
  }
  try {
    const response = await fetch(thumbnailUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'image/jpeg' },
      body: blob
    })
    return response.ok
  } catch {
    return false
  }
}

async function tryCaptureVideoFrame(ctx: VideoBackfillContext, video: HTMLVideoElement) {
  if (!ctx.headChecked || !ctx.needsBackfill || ctx.uploading || ctx.terminal) return
  if (!isSameActiveVideo(ctx, video)) return
  if (video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) return

  const now = Date.now()
  if (ctx.attempts > 0 && now - ctx.lastAttemptAt < VIDEO_CAPTURE_RETRY_INTERVAL_MS) return
  ctx.attempts += 1
  ctx.lastAttemptAt = now

  const blackCheck = sampleVideoIsBlack(video)
  if (blackCheck === 'tainted') {
    // 跨域视频无 CORS 头触发 canvas 污染：静默放弃并记终态，绝不破坏播放。
    ctx.terminal = true
    markThumbnailBackfillAttempted(ctx.sourceId, ctx.location)
    return
  }

  if (blackCheck && ctx.attempts < VIDEO_CAPTURE_MAX_ATTEMPTS) {
    // 片头黑帧：等待后续 timeupdate 节流重试。
    return
  }

  if (typeof document === 'undefined') return
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, THUMBNAIL_MAX_EDGE / Math.max(video.videoWidth, video.videoHeight))
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
  const context = canvas.getContext('2d')
  if (!context) return

  try {
    context.drawImage(video, 0, 0, canvas.width, canvas.height)
  } catch {
    ctx.terminal = true
    markThumbnailBackfillAttempted(ctx.sourceId, ctx.location)
    return
  }

  ctx.uploading = true
  try {
    const blob = await canvasToJpegBlob(canvas, THUMBNAIL_JPEG_QUALITY)
    if (!blob || !isSameActiveVideo(ctx, video)) return
    const saved = await uploadCapturedBlob(ctx.thumbnailUrl, blob)
    if (unmounted || activeBackfill !== ctx) return
    if (saved) {
      ctx.terminal = true
      markThumbnailKnownCached(ctx.sourceId, ctx.location)
      markThumbnailBackfillAttempted(ctx.sourceId, ctx.location)
      bumpThumbnailVersion(ctx.sourceId)
    } else if (ctx.attempts >= VIDEO_CAPTURE_MAX_ATTEMPTS) {
      ctx.terminal = true
      markThumbnailBackfillAttempted(ctx.sourceId, ctx.location)
    }
  } finally {
    ctx.uploading = false
  }
}

function isInteractiveEventTarget(event: Event): boolean {
  return event
    .composedPath()
    .some(
      node => node instanceof HTMLElement && (node.isContentEditable || node.matches(INTERACTIVE_SHORTCUT_SELECTOR))
    )
}

function seekVideo(video: HTMLVideoElement, deltaSeconds: number) {
  const nextTime = video.currentTime + deltaSeconds
  const maxTime = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : Infinity
  video.currentTime = Math.min(Math.max(0, nextTime), maxTime)
}

function toggleVideoPlayback(video: HTMLVideoElement) {
  if (video.paused || video.ended) {
    void Promise.resolve(video.play?.()).catch(() => {})
  } else {
    video.pause()
  }
}

function handleVideoShortcutKeydown(event: KeyboardEvent) {
  if (!props.open || state.value.kind !== 'video' || state.value.status === 'failed') return
  const video = videoRef.value
  if (!video || !video.isConnected) return
  if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return

  const drawer = drawerRef.value
  const active = document.activeElement
  if (drawer && active && active !== document.body && active !== document.documentElement && !drawer.contains(active)) {
    return
  }
  if (isInteractiveEventTarget(event)) return

  const key = event.key
  if (key === ' ' || event.code === 'Space' || key === 'k' || key === 'K') {
    event.preventDefault()
    if (!event.repeat) toggleVideoPlayback(video)
    return
  }
  if (key === 'ArrowLeft') {
    event.preventDefault()
    seekVideo(video, -VIDEO_SEEK_STEP_SECONDS)
    return
  }
  if (key === 'ArrowRight') {
    event.preventDefault()
    seekVideo(video, VIDEO_SEEK_STEP_SECONDS)
    return
  }
  if (key === 'j' || key === 'J') {
    event.preventDefault()
    seekVideo(video, -VIDEO_SEEK_LARGE_STEP_SECONDS)
    return
  }
  if (key === 'l' || key === 'L') {
    event.preventDefault()
    seekVideo(video, VIDEO_SEEK_LARGE_STEP_SECONDS)
    return
  }
  if (key === 'Home') {
    event.preventDefault()
    video.currentTime = 0
    return
  }
  if (key === 'End' && Number.isFinite(video.duration) && video.duration > 0) {
    event.preventDefault()
    video.currentTime = video.duration
  }
}

watch(
  [
    () => props.open,
    () => state.value.kind,
    () => (state.value.kind === 'video' ? state.value.status : ''),
    () => (state.value.kind === 'video' ? state.value.mediaKey : '')
  ] as const,
  ([open, kind, status]) => {
    if (!open || kind !== 'video' || status !== 'ready') return
    void nextTick(() => {
      const video = videoRef.value
      if (!video || !video.isConnected || !props.open) return
      video.focus({ preventScroll: true })
    })
  },
  { immediate: true }
)

onMounted(() => {
  window.addEventListener('keydown', handleVideoShortcutKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleVideoShortcutKeydown)
  unmounted = true
  resetActiveBackfill()
  session.dispose()
})

/*
 * web-ui 的 `open-change` 是 bubbles + composed 契约：抽屉内部的 tooltip / popover / dropdown
 * 收起时也会派发同名事件并冒泡经过宿主。只认抽屉自己派发的那一份，否则鼠标悬停控制组按钮后
 * 移开（tooltip 收起）会被当成「关闭抽屉」的请求——表现为点一下按钮抽屉就关。
 */
function handleOpenChange(event: WebUiEvent<WebUiDrawer, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  emit('update:open', event.detail.open)
}

function handleMediaLoaded(mediaKey: string, event: Event) {
  session.onMediaLoaded(mediaKey)
  const element = event.target
  if (element instanceof HTMLMediaElement && element.paused) {
    void Promise.resolve(element.play?.()).catch(() => {})
  }
  if (element instanceof HTMLVideoElement && activeBackfill && activeBackfill.mediaKey === mediaKey) {
    activeBackfill.videoLoaded = true
    activeBackfill.videoEl = element
    if (activeBackfill.headChecked && activeBackfill.needsBackfill) {
      void tryCaptureVideoFrame(activeBackfill, element)
    }
  }
}

function handleVideoTimeUpdate(mediaKey: string, event: Event) {
  const video = event.target
  if (!(video instanceof HTMLVideoElement)) return
  if (!activeBackfill || activeBackfill.mediaKey !== mediaKey) return
  if (activeBackfill.headChecked && activeBackfill.needsBackfill && !activeBackfill.terminal) {
    activeBackfill.videoEl = video
    void tryCaptureVideoFrame(activeBackfill, video)
  }
}

function handleVideoMetadata(mediaKey: string, event: Event) {
  const video = event.target as HTMLVideoElement
  session.onVideoMetadata(mediaKey, video.videoWidth, video.videoHeight)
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
    :open="open"
    :placement="placement"
    aria-dialog-label="资源预览"
    draggable
    :drag-handle-only="!mobile"
    fullable
    controlled
    class="mobile:[--wui-drawer-height:80vh] mobile:[--wui-drawer-inset:0px] mobile:[--wui-drawer-radius:28px_28px_0_0] [--wui-drawer-width:max(60vw,320px)] [--wui-drawer-content-padding:0px] [--wui-empty-padding:0px] [--wui-drawer-drag-zone-size:32px]"
    @open-change="handleOpenChange"
  >
    <!--
      open && resource 双重守卫：selectedResource 由行点击即赋值，而 previewOpen 仍是 false，
      此时 dialog 是 display:none。加上 state.kind !== 'closed' && resource 让媒体元素随关闭一并卸载。
    -->
    <div
      v-if="state.kind !== 'closed' && resource"
      class="min-h-0 rounded-[var(--wui-drawer-radius,28px)]"
      :class="
        isDocumentMode
          ? 'min-h-full w-full'
          : 'grid h-full w-full grid-rows-[minmax(0,1fr)] overflow-hidden mobile:h-(--wui-drawer-height)'
      "
    >
      <div v-if="state.kind === 'empty'" class="min-h-0 overflow-y-auto">
        <div class="grid min-h-full place-items-center">
          <web-ui-empty :size="72" :title="state.title" :description="state.description">
            <web-ui-icon
              slot="icon"
              :icon="
                state.reason === 'embed-blocked'
                  ? hugeiconsNoInternet
                  : !resource.available || state.reason === 'source-unavailable'
                    ? unavailableResourceIcon(resource.kind, state.source)
                    : resourceIcon(resource.kind)
              "
              :size="40"
            />
            <ConvergeButton
              v-if="state.canRecover && state.source"
              slot="action"
              variant="primary"
              @click="emit('recover', state.source)"
            >
              <template #suffix>
                <web-ui-icon :icon="lucideArrowRight" :size="16" />
              </template>
              {{ recoverResourceLabel }}
            </ConvergeButton>
            <ConvergeButton
              v-else-if="state.canOpenExternal && state.externalTarget"
              slot="action"
              variant="primary"
              @click="openExternal(state.externalTarget)"
            >
              <template #suffix>
                <web-ui-icon :icon="lucideArrowRight" :size="16" />
              </template>
              {{ emptyExternalActionLabel }}
            </ConvergeButton>
          </web-ui-empty>
        </div>
      </div>

      <div v-else-if="state.kind === 'image'" class="relative min-h-0 overflow-hidden">
        <web-ui-empty
          v-if="state.status === 'failed'"
          :size="72"
          title="无法显示这张图像"
          description="文件可能已被移动、损坏或格式不受支持，可尝试找回或在默认应用中打开。"
        >
          <web-ui-icon slot="icon" :icon="unavailableResourceIcon(resource.kind, session.source.value)" :size="40" />
          <ConvergeButton v-if="failedPreviewAction" slot="action" variant="primary" @click="failedPreviewAction.run()">
            <template #suffix>
              <web-ui-icon :icon="lucideArrowRight" :size="16" />
            </template>
            {{ failedPreviewAction.label }}
          </ConvergeButton>
        </web-ui-empty>
        <PreviewImage
          v-else
          ref="previewImageRef"
          :key="state.mediaKey"
          :src="state.src"
          :alt="resource.title"
          :class="{ invisible: state.status === 'loading' }"
          @load="session.onMediaLoaded(state.mediaKey)"
          @error="session.onMediaError(state.mediaKey)"
        />
        <!--
          图像资源的玻璃控制组：布局为 [缩小/放大] [逆时针/顺时针] [复原] 三段，均带 tooltip。
          缩放/旋转是视图变换，不落库不改变原文件；按钮与手势（滚轮/双指/双击）共用同一变换状态。
          pointer-events-none 外框让空隙透传给舞台手势，pointer-events-auto 只给按钮组。
          桌面贴右下角；移动端是底部抽屉，控制组水平居中贴底。
        -->
        <div
          v-if="state.status !== 'failed'"
          data-preview-controls
          class="pointer-events-none absolute bottom-4 z-10 flex items-center gap-2"
          :class="mobile ? 'left-1/2 -translate-x-1/2' : 'right-15'"
        >
          <web-ui-button-group aria-label="缩放图像" class="pointer-events-auto">
            <web-ui-tooltip portal content="缩小">
              <web-ui-button icon aria-label="缩小" :disabled="!imageCanZoomOut" @click="previewImageRef?.zoomOut()">
                <web-ui-icon :icon="lucideZoomOut" :size="15" />
              </web-ui-button>
            </web-ui-tooltip>
            <web-ui-tooltip portal content="放大">
              <web-ui-button icon aria-label="放大" :disabled="!imageCanZoomIn" @click="previewImageRef?.zoomIn()">
                <web-ui-icon :icon="lucideZoomIn" :size="15" />
              </web-ui-button>
            </web-ui-tooltip>
          </web-ui-button-group>
          <web-ui-button-group aria-label="旋转图像" class="pointer-events-auto">
            <web-ui-tooltip portal content="逆时针旋转">
              <web-ui-button icon aria-label="逆时针旋转" @click="previewImageRef?.rotateBy(-90)">
                <web-ui-icon :icon="lucideRotateCcw" :size="15" />
              </web-ui-button>
            </web-ui-tooltip>
            <web-ui-tooltip portal content="顺时针旋转">
              <web-ui-button icon aria-label="顺时针旋转" @click="previewImageRef?.rotateBy(90)">
                <web-ui-icon :icon="lucideRotateCw" :size="15" />
              </web-ui-button>
            </web-ui-tooltip>
          </web-ui-button-group>
          <web-ui-button-group aria-label="复原视图" class="pointer-events-auto">
            <web-ui-tooltip portal content="复原">
              <web-ui-button icon aria-label="复原" :disabled="imagePristine" @click="previewImageRef?.reset()">
                <web-ui-icon :icon="lucideUndo2" :size="15" />
              </web-ui-button>
            </web-ui-tooltip>
          </web-ui-button-group>
        </div>
        <div
          v-if="state.status === 'loading'"
          class="absolute inset-0 grid place-items-center"
          role="status"
          aria-label="正在加载预览"
        >
          <web-ui-spinner :size="28" />
        </div>
      </div>

      <div v-else-if="state.kind === 'video'" class="relative min-h-0 overflow-hidden">
        <div class="relative grid size-full place-items-center overflow-hidden">
          <web-ui-empty
            v-if="state.status === 'failed'"
            :size="72"
            title="无法播放这个视频"
            description="文件可能已被移动或编码不受支持，可尝试找回或在默认应用中播放。"
          >
            <web-ui-icon slot="icon" :icon="unavailableResourceIcon(resource.kind, session.source.value)" :size="40" />
            <ConvergeButton
              v-if="failedPreviewAction"
              slot="action"
              variant="primary"
              @click="failedPreviewAction.run()"
            >
              <template #suffix>
                <web-ui-icon :icon="lucideArrowRight" :size="16" />
              </template>
              {{ failedPreviewAction.label }}
            </ConvergeButton>
          </web-ui-empty>
          <video
            v-else
            ref="videoRef"
            :key="state.mediaKey"
            :src="state.src || undefined"
            :aria-label="resource.title"
            aria-keyshortcuts="Space k ArrowLeft ArrowRight j l Home End"
            tabindex="0"
            :class="[state.portrait ? 'h-full w-auto' : 'h-auto w-full', { invisible: state.status === 'loading' }]"
            class="absolute top-1/2 left-1/2 max-w-none -translate-x-1/2 -translate-y-1/2 bg-black focus-visible:outline-3 focus-visible:outline-offset-[-3px] focus-visible:outline-(--wui-color-focus-ring,rgb(0_136_255/0.4))"
            controls
            controlslist="nodownload"
            autoplay
            playsinline
            preload="auto"
            @loadedmetadata="handleVideoMetadata(state.mediaKey, $event)"
            @loadeddata="handleMediaLoaded(state.mediaKey, $event)"
            @timeupdate="handleVideoTimeUpdate(state.mediaKey, $event)"
            @error="session.onMediaError(state.mediaKey)"
          ></video>
          <div
            v-if="state.status === 'loading'"
            class="absolute inset-0 grid place-items-center"
            role="status"
            aria-label="正在加载预览"
          >
            <web-ui-spinner :size="28" />
          </div>
        </div>
      </div>

      <div v-else-if="state.kind === 'audio'" class="relative grid min-h-0 place-items-center overflow-hidden p-6">
        <web-ui-empty
          v-if="state.status === 'failed'"
          :size="72"
          title="无法播放这个音乐"
          description="文件可能已被移动或编码不受支持，可尝试找回或在默认应用中播放。"
        >
          <web-ui-icon slot="icon" :icon="unavailableResourceIcon(resource.kind, session.source.value)" :size="40" />
          <ConvergeButton v-if="failedPreviewAction" slot="action" variant="primary" @click="failedPreviewAction.run()">
            <template #suffix>
              <web-ui-icon :icon="lucideArrowRight" :size="16" />
            </template>
            {{ failedPreviewAction.label }}
          </ConvergeButton>
        </web-ui-empty>
        <div v-else class="grid w-full max-w-md justify-items-center gap-5">
          <ResourceThumbnail
            class="!size-24 !rounded-3xl"
            :kind="resource.kind"
            detail
            :unavailable="!resource.available"
            :source="session.source.value"
            :media-url="session.source.value?.mediaUrl ?? null"
            :thumbnail-url="session.source.value?.thumbnailUrl ?? null"
          />
          <web-ui-middle-ellipsis
            class="w-full max-w-full text-center text-base font-medium text-(--wui-color-text)"
            :text="resource.title"
            :aria-label="resource.title"
            role="text"
          />
          <audio
            :key="state.mediaKey"
            :src="state.src || undefined"
            class="w-full"
            :class="{ invisible: state.status === 'loading' }"
            controls
            controlslist="nodownload"
            autoplay
            preload="auto"
            @loadeddata="handleMediaLoaded(state.mediaKey, $event)"
            @error="session.onMediaError(state.mediaKey)"
          ></audio>
        </div>
        <div
          v-if="state.status === 'loading'"
          class="absolute inset-0 grid place-items-center"
          role="status"
          aria-label="正在加载预览"
        >
          <web-ui-spinner :size="28" />
        </div>
      </div>

      <div v-else-if="state.kind === 'text' || state.kind === 'markdown' || state.kind === 'code'" class="min-h-full">
        <div
          v-if="state.status === 'loading'"
          class="grid min-h-[calc(100vh-40px)] place-items-center mobile:min-h-(--wui-drawer-height)"
          role="status"
          aria-label="正在加载预览"
        >
          <web-ui-spinner :size="28" />
        </div>
        <div
          v-else-if="state.kind === 'markdown' && state.status === 'failed' && state.fallbackText !== undefined"
          class="p-4 text-sm text-(--wui-color-text-secondary)"
        >
          {{ state.error }}
        </div>
        <web-ui-empty
          v-else-if="state.status === 'failed'"
          :size="72"
          title="无法读取这个文件"
          :description="state.error"
        >
          <web-ui-icon slot="icon" :icon="unavailableResourceIcon(resource.kind, session.source.value)" :size="40" />
          <ConvergeButton v-if="failedPreviewAction" slot="action" variant="primary" @click="failedPreviewAction.run()">
            <template #suffix>
              <web-ui-icon :icon="lucideArrowRight" :size="16" />
            </template>
            {{ failedPreviewAction.label }}
          </ConvergeButton>
        </web-ui-empty>
        <template v-else>
          <div
            v-if="state.notice"
            role="status"
            class="mx-4 mt-4 flex items-center gap-2 rounded-full border border-black/6 bg-[#1b1b20]/[0.035] px-4 py-2.5 text-xs leading-5 text-(--wui-color-text-secondary) dark:border-white/8 dark:bg-white/[0.06]"
          >
            <web-ui-icon :icon="lucideInfo" :size="15" class="shrink-0 text-(--wui-color-text-tertiary)" />
            <span class="min-w-0">{{ state.notice }}</span>
          </div>
          <pre
            v-if="state.kind === 'text'"
            class="m-0 p-4 font-mono text-xs leading-5 whitespace-pre-wrap wrap-break-word"
            >{{ state.text }}</pre>
          <PreviewMarkdown
            v-else-if="state.kind === 'markdown'"
            :nodes="state.nodes"
            :open-link="session.openMarkdownLink"
          />
          <PreviewCode
            v-else
            :code="state.code"
            :highlighted-html="state.highlightedHtml"
            :over-highlight-limit="state.overHighlightLimit"
          />
        </template>
      </div>

      <div v-else-if="state.kind === 'url'" class="relative size-full">
        <!--
          外跳入口与图像控制组同一套放置逻辑：玻璃按钮浮在内容上，桌面右下、移动端水平居中贴底。
          容器 pointer-events-none，只有按钮接收点击，其余区域照常交给 iframe。
        -->
        <div
          data-preview-link
          class="pointer-events-none absolute bottom-4 z-10 flex items-center"
          :class="mobile ? 'left-1/2 -translate-x-1/2' : 'right-15'"
        >
          <web-ui-button class="pointer-events-auto" @click="openExternal(state.src)">
            <web-ui-icon slot="prefix" :icon="lucideExternalLink" :size="14" />
            在浏览器中打开
          </web-ui-button>
        </div>
        <iframe
          :key="state.mediaKey"
          class="size-full border-0 bg-white"
          :class="{ invisible: state.status === 'loading' }"
          :src="state.src || undefined"
          :title="`${resource.title} 网页预览`"
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
          referrerpolicy="no-referrer"
          @load="session.onMediaLoaded(state.mediaKey)"
        ></iframe>
        <div
          v-if="state.status === 'loading'"
          class="absolute inset-0 grid place-items-center"
          role="status"
          aria-label="正在加载预览"
        >
          <web-ui-spinner :size="28" />
        </div>
      </div>

      <div v-if="moreMenuSource" data-preview-more class="fixed right-4 bottom-4 z-20">
        <web-ui-dropdown ref="moreDropdownRef" placement="top-end">
          <web-ui-button slot="trigger" icon aria-label="更多操作">
            <web-ui-icon :icon="akarIconsMoreHorizontal" />
          </web-ui-button>
          <web-ui-dropdown-item @click="handleMoreDetail">
            <web-ui-icon slot="prefix" :icon="lucideInfo" :size="14" />
            详情
          </web-ui-dropdown-item>
          <web-ui-dropdown-item submenu>
            <web-ui-icon slot="prefix" :icon="arrowUpRight" :size="14" />
            {{ openWithMenuLabel }}
            <web-ui-dropdown-item @click="handleMoreOpenExternal">
              <img
                v-if="defaultOpenWithIconUrl"
                slot="prefix"
                :src="defaultOpenWithIconUrl"
                alt=""
                width="18"
                height="18"
                style="width: 18px; height: 18px"
                class="shrink-0 rounded object-contain [-webkit-user-drag:none]"
                draggable="false"
              />
              <web-ui-icon v-else slot="prefix" :icon="lucideExternalLink" :size="14" />
              {{ defaultOpenWithName || defaultOpenWithAppLabel }}
            </web-ui-dropdown-item>
            <web-ui-dropdown-item v-if="availableFileSource(resource)" @click="handleMoreShowInFileManager">
              <img
                v-if="fileManagerIconUrl"
                slot="prefix"
                :src="fileManagerIconUrl"
                alt=""
                width="18"
                height="18"
                style="width: 18px; height: 18px"
                class="shrink-0 rounded object-contain [-webkit-user-drag:none]"
                draggable="false"
              />
              <web-ui-icon v-else slot="prefix" :icon="fileManagerIcon()" :size="14" />
              {{ fileManagerLabel() }}
            </web-ui-dropdown-item>
          </web-ui-dropdown-item>
          <web-ui-dropdown-item @click="handleMoreCopy">
            <web-ui-icon slot="prefix" :icon="icOutlineContentCopy" :size="14" />
            拷贝
          </web-ui-dropdown-item>
          <web-ui-dropdown-item @click="handleMoreCopyLocation">
            <web-ui-icon slot="prefix" :icon="icOutlineContentCopy" :size="14" />
            {{ copyLocationLabel(moreMenuSource) }}
          </web-ui-dropdown-item>
        </web-ui-dropdown>
      </div>
    </div>
  </web-ui-drawer>
</template>
