<script setup lang="ts">
import { lucideFilm, lucideMusic } from '@greypan/icons/lucide'
import { tablerMovieOff } from '@greypan/icons/tabler'
import { vadivamImage, vadivamImageOff } from '@greypan/icons/vadivam'
import type { WebUiEditableText, WebUiEvent } from '@greypan/web-ui'
import { computed, nextTick, ref, watch } from 'vue'

import AdaptiveThumbnailSlots from '@/components/adaptive-thumbnail-slots/index.vue'
import type { ResourceDownloadProgress } from '@/composables/download-progress'
import { hasEditableFocus } from '@/composables/plain-text-clipboard'
import { useAdaptiveThumbnailUrl } from '@/composables/use-adaptive-thumbnail-url'
import { computeGallerySpinnerSize } from '@/pages/gallery/-components/gallery-masonry/components/gallery-card/utils/spinner-size'
import { useDelayedLoading } from '@/pages/gallery/-components/gallery-masonry/components/gallery-card/utils/use-delayed-loading'
import { formatMediaDuration, GALLERY_CARD_SIZE_WIDTH, type GalleryCardSize } from '@/stores/gallery'
import type { ResourceView } from '@/stores/library'
import type { NameEditorRef } from '@/utils/library/rename'
import {
  getThumbnailVersion,
  isThumbnailKnownFailed,
  markThumbnailKnownCached,
  markThumbnailKnownFailed,
  recordLoadedThumbnail
} from '@/utils/library/thumbnail-state'

import GalleryCardAudioControls from './components/gallery-card-audio-controls/index.vue'
import GalleryCardAudioScrubBar from './components/gallery-card-audio-scrub-bar/index.vue'
import GalleryCardDownloadOverlay, {
  type GalleryDownloadOverlayVariant
} from './components/gallery-card-download-overlay/index.vue'
import GalleryCardVideoOverlay from './components/gallery-card-video-overlay/index.vue'

const props = defineProps<{
  resource: ResourceView
  cardSize: GalleryCardSize
  selectionMode: boolean
  checked: boolean
  hoverVideoActive: boolean
  audioPlaying: boolean
  audioActive: boolean
  audioProgress: number
  audioCurrentTimeMs?: number
  downloadProgress?: ResourceDownloadProgress | null
  editingName?: boolean
  editorRef?: NameEditorRef
}>()

const emit = defineEmits<{
  openPreview: [resource: ResourceView]
  toggleChecked: [resource: ResourceView]
  hoverEnter: [resourceId: string]
  hoverLeave: [resourceId: string]
  toggleAudio: [resource: ResourceView]
  seekAudio: [resource: ResourceView, ratio: number]
  mediaMetaObserved: [sourceId: string, width: number, height: number, durationMs: number]
  mediaPlaybackError: [resource: ResourceView]
  cardContextMenu: [resource: ResourceView, event: MouseEvent]
  renameChange: [resource: ResourceView, event: WebUiEvent<WebUiEditableText, 'change'>]
  cancelRename: []
}>()

const cardRef = ref<HTMLElement | null>(null)
const triggerRef = ref<HTMLButtonElement | null>(null)
const mediaCoverRef = ref<HTMLElement | null>(null)
const audioCoverRef = ref<HTMLElement | null>(null)
const thumbTargetRef = ref<HTMLElement | null>(null)
const fallbackImgRef = ref<HTMLImageElement | null>(null)
const videoOverlayRef = ref<InstanceType<typeof GalleryCardVideoOverlay> | null>(null)
const fallbackLoaded = ref(false)
const fallbackFailed = ref(false)
const videoCurrentTimeSec = ref(0)
const videoDurationSec = ref(0)
const videoPlaying = ref(false)
const videoPlaybackFailed = ref(false)
const localDimensions = ref<{ width: number; height: number } | null>(null)
const localDurationMs = ref(0)

const isImage = computed(() => props.resource.kind === 'image')
const isAudio = computed(() => props.resource.kind === 'audio')
const isVideo = computed(() => props.resource.kind === 'video')

/** 本地 file 来源走后端 mediaUrl，直链 url 来源直接走 location 原图/原媒体地址 */
const originalMediaUrl = computed(() => {
  const preferred = props.resource.preferred
  if (!preferred) return ''
  if (preferred.mediaUrl) return preferred.mediaUrl
  if (preferred.type === 'url' && preferred.location) return preferred.location
  return ''
})

watch(
  [isAudio, audioCoverRef, mediaCoverRef],
  ([audio, aEl, mEl]) => {
    thumbTargetRef.value = audio ? aEl : mEl
  },
  { immediate: true, flush: 'post' }
)

const preferredSource = computed(() => props.resource.preferred ?? null)
const thumbVersion = computed(() => getThumbnailVersion(preferredSource.value?.id, isVideo.value))
const skipServerThumb = computed(
  () =>
    !preferredSource.value?.thumbnailUrl ||
    Boolean(
      preferredSource.value?.id && isThumbnailKnownFailed(preferredSource.value.id, preferredSource.value.location)
    )
)

const effectiveDimensions = computed(() => {
  const pw = props.resource.preferred?.width ?? 0
  const ph = props.resource.preferred?.height ?? 0
  const w = pw > 0 ? pw : (localDimensions.value?.width ?? 0)
  const h = ph > 0 ? ph : (localDimensions.value?.height ?? 0)
  return w > 0 && h > 0 ? { width: w, height: h } : null
})

const hintWidth = computed(() => {
  const baseW = GALLERY_CARD_SIZE_WIDTH[props.cardSize]
  return isAudio.value ? Math.round(baseW / 2) : baseW
})

const hintHeight = computed(() => {
  if (isAudio.value) return hintWidth.value
  const dims = effectiveDimensions.value
  if (dims && dims.width > 0 && dims.height > 0) {
    return Math.round(hintWidth.value * (dims.height / dims.width))
  }
  return Math.round(hintWidth.value * 0.75)
})

let sourceEpoch = 0
const slotSourceEpochs: [number, number] = [0, 0]

watch(
  () => [preferredSource.value?.id ?? '', preferredSource.value?.location ?? ''] as const,
  () => {
    sourceEpoch += 1
  },
  { flush: 'sync' }
)

const adaptive = useAdaptiveThumbnailUrl({
  targetRef: thumbTargetRef,
  baseUrl: () => preferredSource.value?.thumbnailUrl ?? null,
  fallbackWidth: hintWidth,
  fallbackHeight: hintHeight,
  objectFit: 'cover',
  sourceWidth: () => effectiveDimensions.value?.width,
  sourceHeight: () => effectiveDimensions.value?.height,
  version: thumbVersion,
  skip: skipServerThumb,
  onLoad: loaded => {
    const preferred = preferredSource.value
    if (preferred?.id) {
      if (slotSourceEpochs[loaded.slotIdx] !== sourceEpoch) return
      markThumbnailKnownCached(preferred.id, preferred.location, isVideo.value)
      recordLoadedThumbnail(preferred.id, preferred.location, loaded.url, loaded.width, loaded.version, isVideo.value)
    }
  },
  onError: () => {
    const preferred = preferredSource.value
    if (preferred?.id) {
      markThumbnailKnownFailed(preferred.id, preferred.location, Date.now(), isVideo.value)
    }
  }
})

const serverThumbActive = computed(
  () => !skipServerThumb.value && !adaptive.failed.value && Boolean(adaptive.activeSrc.value)
)

const imageFallbackSrc = computed(() => {
  if (!isImage.value || serverThumbActive.value) return ''
  return originalMediaUrl.value
})

const imageFallbackActive = computed(() => Boolean(imageFallbackSrc.value) && !fallbackFailed.value)

const imgFallbackReferrerPolicy = computed(() => (preferredSource.value?.type === 'url' ? 'no-referrer' : undefined))

watch(
  [() => props.resource.id, () => props.resource.preferred?.id, originalMediaUrl, () => props.resource.available],
  () => {
    videoPlaybackFailed.value = false
  }
)

const canPlayHoverVideo = computed(
  () =>
    !props.selectionMode &&
    props.hoverVideoActive &&
    isVideo.value &&
    props.resource.available &&
    !videoPlaybackFailed.value &&
    Boolean(originalMediaUrl.value)
)

const hasVisibleMedia = computed(
  () => (serverThumbActive.value && adaptive.isReady.value) || (imageFallbackActive.value && fallbackLoaded.value)
)
const hasPendingMedia = computed(() => serverThumbActive.value || imageFallbackActive.value)

watch([() => props.resource.id, imageFallbackSrc], () => {
  fallbackFailed.value = false
  fallbackLoaded.value = false
  void nextTick(() => {
    const img = fallbackImgRef.value
    if (img && img.complete && img.naturalWidth > 0) {
      fallbackLoaded.value = true
    }
  })
})

// 与应用内其它位置保持一致：250ms 防闪烁延时，出现后至少维持 300ms
const showSkeleton = useDelayedLoading(() => hasPendingMedia.value && !hasVisibleMedia.value)

const effectiveDurationMs = computed(() => {
  const persisted = props.resource.preferred?.durationMs ?? 0
  if (persisted > 0) return persisted
  if (localDurationMs.value > 0) return localDurationMs.value
  return videoDurationSec.value > 0 ? Math.round(videoDurationSec.value * 1000) : 0
})

const durationText = computed(() => formatMediaDuration(effectiveDurationMs.value))

const currentVideoTimeText = computed(() => {
  const currentMs = Math.round(videoCurrentTimeSec.value * 1000)
  return formatMediaDuration(currentMs) || '00:00'
})

const videoBadgeText = computed(() => {
  if (!durationText.value) return ''
  if (canPlayHoverVideo.value && videoPlaying.value) {
    return `${currentVideoTimeText.value} / ${durationText.value}`
  }
  return durationText.value
})

const currentAudioTimeText = computed(() => {
  const rawMs = props.audioCurrentTimeMs ?? 0
  const currentMs =
    rawMs > 0 ? rawMs : effectiveDurationMs.value > 0 ? Math.round(props.audioProgress * effectiveDurationMs.value) : 0
  return formatMediaDuration(currentMs) || '00:00'
})

const audioBadgeText = computed(() => {
  if (!durationText.value) return ''
  if (props.audioActive) {
    return `${currentAudioTimeText.value} / ${durationText.value}`
  }
  return durationText.value
})

const resolutionText = computed(() => {
  const dims = effectiveDimensions.value
  return dims ? `${dims.width} × ${dims.height}` : ''
})

// 图像/视频按原始宽高比渲染；音频卡片固定为 2:1 严格左右 55 分（左侧 1:1 封面 + 右侧 1:1 控制区）
const mediaAspectStyle = computed(() => {
  if (isAudio.value) {
    return { aspectRatio: '2 / 1' }
  }
  const dims = effectiveDimensions.value
  if (dims) {
    return { aspectRatio: `${dims.width} / ${dims.height}` }
  }
  return { aspectRatio: '4 / 3' }
})

const fallbackIcon = computed(() => {
  if (props.resource.kind === 'video') {
    return !props.resource.available || videoPlaybackFailed.value ? tablerMovieOff : lucideFilm
  }
  if (props.resource.kind === 'audio') return lucideMusic
  return !props.resource.available || fallbackFailed.value ? vadivamImageOff : vadivamImage
})

const fallbackIconSize = computed(() => {
  if (props.cardSize === 'small') return 36
  if (props.cardSize === 'large') return 58
  return 46
})

const loadingSpinnerSize = computed(() =>
  computeGallerySpinnerSize(adaptive.effectiveSize.value.width, adaptive.effectiveSize.value.height)
)

function handleCardClick() {
  if (props.editingName) return
  if (props.selectionMode) {
    emit('toggleChecked', props.resource)
    return
  }
  emit('openPreview', props.resource)
}

function handleCardContextMenu(event: MouseEvent) {
  emit('cardContextMenu', props.resource, event)
}

function handleNameChange(event: WebUiEvent<WebUiEditableText, 'change'>) {
  emit('renameChange', props.resource, event)
}

function hasOverlayFocus(): boolean {
  let current: Element | null = document.activeElement
  while (current) {
    if (current.closest('dialog[open], [role="dialog"], [role="alertdialog"], [role="menu"]')) return true
    if (current.shadowRoot?.querySelector('dialog[open], [role="menu"]')) return true
    current = current.shadowRoot?.activeElement ?? null
  }
  return false
}

function handlePointerEnter(event: PointerEvent) {
  if (event.pointerType !== 'touch') {
    const card = cardRef.value
    const trigger = triggerRef.value
    if (
      !props.editingName &&
      card &&
      trigger &&
      !card.contains(document.activeElement) &&
      !hasEditableFocus() &&
      !hasOverlayFocus()
    ) {
      trigger.focus({ preventScroll: true })
    }
  }
  if (
    !props.editingName &&
    !props.selectionMode &&
    isVideo.value &&
    props.resource.available &&
    !videoPlaybackFailed.value &&
    originalMediaUrl.value
  ) {
    emit('hoverEnter', props.resource.id)
  }
}

function handlePointerLeave() {
  if (isVideo.value) {
    videoOverlayRef.value?.resetScrub()
    emit('hoverLeave', props.resource.id)
  }
}

function setAdaptiveImgRef(el: unknown, slotIdx: 0 | 1) {
  const img = el instanceof HTMLImageElement ? el : null
  if (img) {
    slotSourceEpochs[slotIdx] = sourceEpoch
    adaptive.syncCachedComplete(img, slotIdx)
  }
}

function handleFallbackImageLoad(event: Event) {
  fallbackLoaded.value = true
  const img = event.target as HTMLImageElement | null
  if (!img || !img.naturalWidth || !img.naturalHeight) return
  if (props.resource.kind === 'image') {
    const preferred = props.resource.preferred
    if (preferred && ((preferred.width ?? 0) <= 0 || (preferred.height ?? 0) <= 0)) {
      localDimensions.value = { width: img.naturalWidth, height: img.naturalHeight }
      emit('mediaMetaObserved', preferred.id, img.naturalWidth, img.naturalHeight, 0)
    }
  }
}

function handleVideoMetaObserved(w: number, h: number, dur: number) {
  const preferred = props.resource.preferred
  if (!preferred) return
  if (w > 0 && h > 0) localDimensions.value = { width: w, height: h }
  if (dur > 0) localDurationMs.value = dur
  if ((w > 0 && (preferred.width ?? 0) <= 0) || (dur > 0 && (preferred.durationMs ?? 0) <= 0)) {
    emit('mediaMetaObserved', preferred.id, w, h, dur)
  }
}

function handleVideoPlaybackChange(payload: { playing: boolean; currentTimeSec: number; durationSec: number }) {
  videoPlaying.value = payload.playing
  videoCurrentTimeSec.value = payload.currentTimeSec
  videoDurationSec.value = payload.durationSec
}

function handleVideoPlaybackError(payload: { isDecodeError: boolean }) {
  videoPlaybackFailed.value = true
  emit('hoverLeave', props.resource.id)
  if (!payload.isDecodeError) {
    emit('mediaPlaybackError', props.resource)
  }
}

const downloadOverlayVariant = computed<GalleryDownloadOverlayVariant>(() => {
  if (isAudio.value) {
    return props.cardSize === 'small' ? 'compact' : 'regular'
  }
  if (hintHeight.value < 84) return 'pill'
  if (hintHeight.value < 112) return 'compact'
  return 'regular'
})

const mediaBadgeClass =
  'pointer-events-none absolute top-2 right-2 flex h-5 items-center rounded-full bg-black/55 px-2 text-xs leading-none font-medium text-white/95 tabular-nums backdrop-blur-md'
</script>

<template>
  <article
    ref="cardRef"
    data-gallery-card
    :data-resource-id="resource.id"
    class="group relative w-full min-w-0 cursor-default select-none rounded-[18px] [contain:layout_style]"
    @click="handleCardClick"
    @contextmenu.prevent.stop="handleCardContextMenu"
    @pointerenter="handlePointerEnter"
    @pointerleave="handlePointerLeave"
  >
    <!-- 无边框封面区：保持四角 18px 圆角，内容铺满无黑边/白边，不画聚焦色环不缩放不跳变 -->
    <div
      ref="mediaCoverRef"
      data-gallery-card-cover
      class="relative isolate w-full rounded-[18px] overflow-hidden flex"
      :class="[
        isAudio
          ? 'items-stretch bg-gradient-to-br from-[color-mix(in_srgb,var(--wui-color-accent)_12%,var(--wui-color-surface))] to-[color-mix(in_srgb,var(--wui-color-accent)_4%,var(--wui-color-surface))]'
          : 'items-center justify-center bg-black/5 dark:bg-white/5',
        checked ? 'ring-2 ring-(--wui-color-accent) ring-offset-2 ring-offset-(--wui-color-page)' : ''
      ]"
      :style="mediaAspectStyle"
    >
      <button
        ref="triggerRef"
        type="button"
        data-gallery-card-trigger
        :aria-label="resource.title"
        :aria-pressed="selectionMode ? checked : undefined"
        class="absolute inset-0 z-0 border-0 bg-transparent p-0 cursor-default"
      />
      <!-- 音频卡片：2:1 严格左右 55 分（左侧 1:1 封面/fallback + 右侧 1:1 居中播放控制） -->
      <template v-if="isAudio">
        <div
          ref="audioCoverRef"
          data-gallery-audio-cover
          class="relative z-[1] w-1/2 h-full shrink-0 overflow-hidden flex items-center justify-center"
          :class="
            hasPendingMedia
              ? 'bg-black/5 dark:bg-white/5'
              : 'bg-gradient-to-br from-[color-mix(in_srgb,var(--wui-color-accent)_26%,var(--wui-color-surface))] to-[color-mix(in_srgb,var(--wui-color-accent)_10%,var(--wui-color-surface))] text-(--wui-color-accent)'
          "
        >
          <div
            v-if="showSkeleton"
            data-thumbnail-loading
            aria-hidden="true"
            class="absolute inset-0 flex items-center justify-center pointer-events-none"
          >
            <div class="absolute inset-0 bg-black/8 dark:bg-white/10 animate-pulse" />
            <web-ui-spinner :size="loadingSpinnerSize" class="relative z-[1]" />
          </div>
          <AdaptiveThumbnailSlots
            v-if="serverThumbActive"
            :slots="adaptive.slots.value"
            :active-slot="adaptive.activeSlot.value"
            :ready="adaptive.isReady.value"
            :suppress-fade="adaptive.hasDisplayed.value"
            :alt="resource.title"
            img-class="w-full h-full object-cover transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
            @img-ref="setAdaptiveImgRef"
            @load="adaptive.onSlotLoad"
            @error="adaptive.onSlotError"
          />
          <web-ui-icon
            v-else
            data-gallery-fallback-icon
            :icon="fallbackIcon"
            :size="fallbackIconSize"
            class="[--wui-icon-color:var(--wui-color-accent)]"
          />
        </div>

        <GalleryCardAudioControls
          :title="resource.title"
          :card-size="cardSize"
          :visible="Boolean(resource.available && originalMediaUrl && !selectionMode)"
          :playing="audioPlaying"
          @toggle="emit('toggleAudio', resource)"
        />
      </template>

      <!-- 图像/视频卡片：全幅封面 -->
      <template v-else>
        <!-- 防闪烁灰色骨架屏 + 居中加载指示器（250ms 延迟） -->
        <div
          v-if="showSkeleton"
          data-thumbnail-loading
          aria-hidden="true"
          class="absolute inset-0 flex items-center justify-center pointer-events-none"
        >
          <div class="absolute inset-0 bg-black/8 dark:bg-white/10 animate-pulse" />
          <web-ui-spinner :size="loadingSpinnerSize" class="relative z-[1]" />
        </div>

        <AdaptiveThumbnailSlots
          v-if="serverThumbActive"
          :slots="adaptive.slots.value"
          :active-slot="adaptive.activeSlot.value"
          :ready="adaptive.isReady.value"
          :suppress-fade="adaptive.hasDisplayed.value"
          :alt="resource.title"
          img-class="w-full h-full object-cover transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          @img-ref="setAdaptiveImgRef"
          @load="adaptive.onSlotLoad"
          @error="adaptive.onSlotError"
        />

        <img
          v-else-if="imageFallbackActive"
          ref="fallbackImgRef"
          :src="imageFallbackSrc"
          :referrerpolicy="imgFallbackReferrerPolicy"
          :alt="resource.title"
          loading="lazy"
          decoding="async"
          draggable="false"
          class="w-full h-full object-cover transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          :class="fallbackLoaded ? 'opacity-100' : 'opacity-0'"
          @load="handleFallbackImageLoad"
          @error="fallbackFailed = true"
        />

        <div v-else class="flex flex-col items-center justify-center gap-2 p-4 text-(--wui-color-text-secondary)">
          <web-ui-icon data-gallery-fallback-icon :icon="fallbackIcon" :size="fallbackIconSize" />
        </div>
      </template>

      <GalleryCardVideoOverlay
        ref="videoOverlayRef"
        :active="canPlayHoverVideo"
        :src="originalMediaUrl"
        :effective-duration-ms="effectiveDurationMs"
        :spinner-size="loadingSpinnerSize"
        @meta-observed="handleVideoMetaObserved"
        @playback-change="handleVideoPlaybackChange"
        @playback-error="handleVideoPlaybackError"
      />

      <!-- 视频右上角常驻深色磨砂时长徽章（top=8px, right=8px；hover 预览时展示 当前进度 / 总时长） -->
      <span v-if="isVideo && videoBadgeText" data-gallery-media-badge aria-hidden="true" :class="mediaBadgeClass">
        {{ videoBadgeText }}
      </span>

      <!-- 音频右上角常驻深色磨砂时长徽章（top=8px, right=8px；播放/激活时展示 当前进度 / 总时长） -->
      <span
        v-if="isAudio && audioBadgeText"
        data-gallery-media-badge
        data-audio-time-badge
        aria-hidden="true"
        :class="[mediaBadgeClass, 'z-[6]']"
      >
        {{ audioBadgeText }}
      </span>

      <!-- 图像右上角常驻深色磨砂分辨率徽章（top=8px, right=8px） -->
      <span
        v-if="isImage && resolutionText"
        data-gallery-media-badge
        data-image-resolution-badge
        aria-hidden="true"
        :class="mediaBadgeClass"
      >
        {{ resolutionText }}
      </span>

      <GalleryCardAudioScrubBar
        :active="isAudio && audioActive"
        :selection-mode="selectionMode"
        :progress="audioProgress"
        @seek="emit('seekAudio', resource, $event)"
      />

      <!-- 所有类型卡片统一在整张卡片水平/垂直居中展示下载进度 -->
      <GalleryCardDownloadOverlay
        v-if="downloadProgress"
        :progress="downloadProgress"
        :title="resource.title"
        :variant="downloadOverlayVariant"
      />

      <!-- 选择态全圆角 web-ui-checkbox 指示 -->
      <web-ui-checkbox
        v-if="selectionMode"
        :checked="checked"
        tabindex="-1"
        aria-hidden="true"
        class="absolute top-2 left-2 z-[8] pointer-events-none [--wui-checkbox-radius:9999px]"
      />
    </div>

    <!-- 统一封面下方常驻 14px 多行完整标题（行内多行跟随换行；hover/focus 从左向右展开，mouseout/blur 从反方向向右缩短离开，维持原文字色） -->
    <div class="pt-1.5 px-0.5 min-w-0">
      <p
        class="min-w-0 w-full text-sm leading-snug font-medium text-(--wui-color-text) m-0 [overflow-wrap:anywhere] break-words"
      >
        <span
          v-if="!editingName"
          data-gallery-focus-underline
          class="inline bg-gradient-to-r from-(--wui-color-accent)/45 to-(--wui-color-accent)/45 dark:from-(--wui-color-accent)/55 dark:to-(--wui-color-accent)/55 bg-no-repeat bg-right-bottom bg-[length:0%_4px] transition-[background-size] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none [@media(hover:hover)]:group-hover:bg-left-bottom [@media(hover:hover)]:group-hover:bg-[length:100%_4px] group-has-[[data-gallery-card-trigger]:focus]:bg-left-bottom group-has-[[data-gallery-card-trigger]:focus]:bg-[length:100%_4px]"
        >
          {{ resource.title }}
        </span>
        <!--
          开启 commit-on-unmount：虚拟瀑布流卡片离开渲染窗口时会被卸载，避免 WebKit 在节点卸载时不派发 blur 导致编辑草稿丢失；
          使用 block w-full 保持与展示态 span 完全一致的排版盒（font/line-height/overflow-wrap），避免进入/退出编辑态时 UI 跳变。
        -->
        <web-ui-editable-text
          v-else
          commit-on-unmount
          :ref="editorRef"
          :value="resource.title"
          class="block w-full align-top caret-(--wui-color-accent) select-text [-webkit-touch-callout:default]"
          :aria-label="`修改 ${resource.title} 的标题`"
          @click.stop
          @contextmenu.stop
          @change="handleNameChange"
          @cancel="emit('cancelRename')"
        />
      </p>
    </div>
  </article>
</template>
