<script setup lang="ts">
import { computed, onMounted, ref, type StyleValue } from 'vue'

import { useProgressiveImage, type NaturalSize } from '@/composables/use-progressive-image'
import { isCrossOriginMediaUrl } from '@/utils/library/thumbnail'

/**
 * 三层直接叠加的渐进图像组件（从下到上：cached → fit → main）。
 * - 全部保持 opacity: 1、不加 decoding="async"，利用浏览器流式解码自然覆盖；
 * - 已知取舍：含 Alpha 透明通道的 PNG/WebP 在流式解码期间下层缩略图会透过透明区露出，
 *   待 main @load 完成后会立即卸载前两层。
 */
const props = withDefaults(
  defineProps<{
    src: string
    alt?: string
    thumbnailSrc?: string | null
    sourceId?: string | null
    sourceLocation?: string | null
    isVideo?: boolean
    sourceWidth?: number | null
    sourceHeight?: number | null
    targetWidth?: number
    targetHeight?: number
    version?: number
    imgClass?: string | Record<string, boolean> | (string | Record<string, boolean>)[]
    imgStyle?: StyleValue
    referrerpolicy?: ReferrerPolicy
    draggable?: boolean
  }>(),
  {
    alt: '',
    thumbnailSrc: null,
    sourceId: null,
    sourceLocation: null,
    isVideo: false,
    sourceWidth: null,
    sourceHeight: null,
    targetWidth: undefined,
    targetHeight: undefined,
    version: undefined,
    imgClass: undefined,
    imgStyle: undefined,
    referrerpolicy: 'no-referrer',
    draggable: false
  }
)

const emit = defineEmits<{
  load: []
  error: []
  naturalSize: [size: NaturalSize | null]
}>()

const cachedImageEl = ref<HTMLImageElement | null>(null)
const fitImageEl = ref<HTMLImageElement | null>(null)
const mainImageEl = ref<HTMLImageElement | null>(null)

const progressive = useProgressiveImage({
  src: () => props.src,
  thumbnailSrc: () => props.thumbnailSrc,
  sourceId: () => props.sourceId,
  sourceLocation: () => props.sourceLocation,
  isVideo: () => props.isVideo,
  sourceWidth: () => props.sourceWidth,
  sourceHeight: () => props.sourceHeight,
  targetWidth: () => props.targetWidth,
  targetHeight: () => props.targetHeight,
  version: () => props.version,
  onLoad: () => {
    emit('naturalSize', progressive.effectiveNatural.value)
    emit('load')
  },
  onError: () => emit('error')
})

function crossoriginFor(url: string | null): 'anonymous' | undefined {
  return url && isCrossOriginMediaUrl(url) ? 'anonymous' : undefined
}

const cachedCrossOrigin = computed(() => crossoriginFor(progressive.cachedSrc.value))
const fitCrossOrigin = computed(() => crossoriginFor(progressive.fitSrc.value))

function syncIfComplete(
  el: HTMLImageElement | null,
  expectedSrc: string | null,
  onComplete: (img: HTMLImageElement) => void
) {
  if (!el || !expectedSrc) return
  if (el.getAttribute('src') === expectedSrc && el.complete && el.naturalWidth > 0) {
    onComplete(el)
  }
}

let lastEmittedNaturalKey = ''
function emitNaturalSizeIfChanged() {
  const size = progressive.effectiveNatural.value
  const key = size ? `${size.width}x${size.height}` : ''
  if (key === lastEmittedNaturalKey) return
  lastEmittedNaturalKey = key
  emit('naturalSize', size)
}

function setCachedRef(el: unknown) {
  const img = el instanceof HTMLImageElement ? el : null
  cachedImageEl.value = img
  syncIfComplete(img, progressive.cachedSrc.value, imgEl => {
    progressive.onCachedLoad(imgEl)
    emitNaturalSizeIfChanged()
  })
}

function setFitRef(el: unknown) {
  const img = el instanceof HTMLImageElement ? el : null
  fitImageEl.value = img
  syncIfComplete(img, progressive.fitSrc.value, imgEl => {
    progressive.onFitLoad(imgEl)
    emitNaturalSizeIfChanged()
  })
}

function setMainRef(el: unknown) {
  const img = el instanceof HTMLImageElement ? el : null
  mainImageEl.value = img
  syncIfComplete(img, progressive.mainSrc.value, imgEl => {
    progressive.onMainLoad(imgEl)
  })
}

function handleCachedLoad(event: Event) {
  progressive.onCachedLoad(event.target as HTMLImageElement)
  emitNaturalSizeIfChanged()
}

function handleFitLoad(event: Event) {
  progressive.onFitLoad(event.target as HTMLImageElement)
  emitNaturalSizeIfChanged()
}

function handleMainLoad(event: Event) {
  progressive.onMainLoad(event.target as HTMLImageElement)
}

onMounted(() => {
  syncIfComplete(cachedImageEl.value, progressive.cachedSrc.value, imgEl => {
    progressive.onCachedLoad(imgEl)
    emitNaturalSizeIfChanged()
  })
  syncIfComplete(fitImageEl.value, progressive.fitSrc.value, imgEl => {
    progressive.onFitLoad(imgEl)
    emitNaturalSizeIfChanged()
  })
  syncIfComplete(mainImageEl.value, progressive.mainSrc.value, imgEl => {
    progressive.onMainLoad(imgEl)
  })
})

defineExpose({
  mainImageEl,
  effectiveNatural: progressive.effectiveNatural
})
</script>

<template>
  <img
    v-if="progressive.cachedSrc.value"
    :ref="setCachedRef"
    data-preview-image-thumbnail="cached"
    :src="progressive.cachedSrc.value"
    alt=""
    aria-hidden="true"
    :crossorigin="cachedCrossOrigin"
    :referrerpolicy="referrerpolicy"
    :draggable="draggable"
    class="pointer-events-none"
    :class="imgClass"
    :style="imgStyle"
    @load="handleCachedLoad"
    @error="progressive.onCachedError()"
  />
  <img
    v-if="progressive.fitSrc.value"
    :ref="setFitRef"
    data-preview-image-thumbnail="fit"
    :src="progressive.fitSrc.value"
    alt=""
    aria-hidden="true"
    :crossorigin="fitCrossOrigin"
    :referrerpolicy="referrerpolicy"
    :draggable="draggable"
    class="pointer-events-none"
    :class="imgClass"
    :style="imgStyle"
    @load="handleFitLoad"
    @error="progressive.onFitError()"
  />
  <img
    :ref="setMainRef"
    data-preview-image-main
    :src="progressive.mainSrc.value"
    :alt="alt"
    :referrerpolicy="referrerpolicy"
    :draggable="draggable"
    :class="imgClass"
    :style="imgStyle"
    @load="handleMainLoad"
    @error="progressive.onMainError()"
  />
</template>
