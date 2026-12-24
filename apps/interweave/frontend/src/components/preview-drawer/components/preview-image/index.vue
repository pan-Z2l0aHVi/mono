<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'

const props = defineProps<{
  src: string
  alt: string
  thumbnailSrc?: string | null
  sourceWidth?: number | null
  sourceHeight?: number | null
  loading?: boolean
}>()
const emit = defineEmits<{ error: []; load: [] }>()
const stage = ref<HTMLElement | null>(null)
const image = ref<HTMLImageElement | null>(null)
const natural = ref<{ width: number; height: number } | null>(null)
const thumbNatural = ref<{ width: number; height: number } | null>(null)
const thumbFailed = ref(false)
let loadEmitted = false
const rotate = ref(0)
const scale = ref(1)
const x = ref(0)
const y = ref(0)
const pointers = new Map<number, { x: number; y: number }>()
let gesture: { x: number; y: number; distance: number; scale: number; offsetX: number; offsetY: number } | null = null

watch(
  () => props.src,
  () => {
    loadEmitted = false
    natural.value = null
  }
)

watch(
  () => props.thumbnailSrc,
  () => {
    thumbFailed.value = false
    thumbNatural.value = null
  }
)

/** 缩放边界与手势路径共用同一常量，按钮与双指捏合不会出现两套上限。 */
const MAX_SCALE = 5

/*
 * 90°/270° 旋转把图块的视觉宽高对调：竖图转成横图后应改按宽度适配，
 * 否则旋转后的图会溢出舞台（overflow 只裁不缩，观感是「转完缺一角」）。
 * 主图尚未解码完成前优先使用后端记录的 sourceWidth/sourceHeight 或缩略图尺寸推算方向，
 * 避免加载阶段与完成瞬间发生横竖适配跳变。
 */
const rotatedQuarter = computed(() => ((rotate.value % 180) + 180) % 180 !== 0)
const effectiveNatural = computed(() => {
  if (natural.value) return natural.value
  if (props.sourceWidth && props.sourceHeight && props.sourceWidth > 0 && props.sourceHeight > 0) {
    return { width: props.sourceWidth, height: props.sourceHeight }
  }
  return thumbNatural.value
})
const portrait = computed(
  () =>
    effectiveNatural.value !== null &&
    effectiveNatural.value.height > effectiveNatural.value.width !== rotatedQuarter.value
)
const showThumbnailUnderlay = computed(() => Boolean(props.loading && props.thumbnailSrc && !thumbFailed.value))
const transform = computed(
  () => `translate(-50%, -50%) translate(${x.value}px, ${y.value}px) rotate(${rotate.value}deg) scale(${scale.value})`
)
const pristine = computed(() => scale.value === 1 && rotate.value % 360 === 0 && x.value === 0 && y.value === 0)

function setOffset(nextX: number, nextY: number, nextScale: number) {
  if (!stage.value || !image.value) return
  const maxX = Math.max(0, (image.value.offsetWidth * nextScale - stage.value.clientWidth) / 2)
  const maxY = Math.max(0, (image.value.offsetHeight * nextScale - stage.value.clientHeight) / 2)
  x.value = Math.max(-maxX, Math.min(maxX, nextX))
  y.value = Math.max(-maxY, Math.min(maxY, nextY))
}

function point(event: PointerEvent) {
  return { x: event.clientX, y: event.clientY }
}
function origin() {
  const rect = stage.value!.getBoundingClientRect()
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
}
function zoomAt(next: number, anchorX: number, anchorY: number) {
  const value = Math.max(1, Math.min(MAX_SCALE, next))
  const ratio = value / scale.value
  setOffset(
    value === 1 ? 0 : anchorX - (anchorX - x.value) * ratio,
    value === 1 ? 0 : anchorY - (anchorY - y.value) * ratio,
    value
  )
  scale.value = value
}
function startGesture() {
  const points = [...pointers.values()]
  if (!points.length) {
    gesture = null
    return
  }
  const a = points[0]!
  const b = points[1]
  gesture = {
    x: b ? (a.x + b.x) / 2 : a.x,
    y: b ? (a.y + b.y) / 2 : a.y,
    distance: b ? Math.hypot(a.x - b.x, a.y - b.y) : 0,
    scale: scale.value,
    offsetX: x.value,
    offsetY: y.value
  }
}
function down(event: PointerEvent) {
  if (event.pointerType === 'mouse' && event.button !== 0) return
  pointers.set(event.pointerId, point(event))
  stage.value?.setPointerCapture(event.pointerId)
  startGesture()
}
function move(event: PointerEvent) {
  if (!pointers.has(event.pointerId) || !gesture) return
  pointers.set(event.pointerId, point(event))
  const points = [...pointers.values()]
  const a = points[0]!
  const b = points[1]
  if (b && gesture.distance) {
    const centerX = (a.x + b.x) / 2
    const centerY = (a.y + b.y) / 2
    const value = Math.max(1, Math.min(5, (gesture.scale * Math.hypot(a.x - b.x, a.y - b.y)) / gesture.distance))
    const center = origin()
    const ratio = value / gesture.scale
    setOffset(
      value === 1 ? 0 : centerX - center.x - (gesture.x - center.x - gesture.offsetX) * ratio,
      value === 1 ? 0 : centerY - center.y - (gesture.y - center.y - gesture.offsetY) * ratio,
      value
    )
    scale.value = value
  } else {
    setOffset(gesture.offsetX + a.x - gesture.x, gesture.offsetY + a.y - gesture.y, scale.value)
  }
}
function up(event: PointerEvent) {
  pointers.delete(event.pointerId)
  startGesture()
}
function wheel(event: WheelEvent) {
  const center = origin()
  const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY
  zoomAt(scale.value * Math.exp(-delta * 0.002), event.clientX - center.x, event.clientY - center.y)
}

/*
 * 玻璃按钮的控制出口：与手势共用 zoomAt / 偏移夹取，按钮触发的缩放以舞台中心为锚点。
 * 复原把视图变换整体归零（缩放、平移、旋转），与 1x 时的手势归零路径一致。
 */
function zoomIn() {
  zoomAt(scale.value * 1.25, 0, 0)
}
function zoomOut() {
  zoomAt(scale.value / 1.25, 0, 0)
}
function rotateBy(delta: number) {
  rotate.value += delta
}
function reset() {
  rotate.value = 0
  setOffset(0, 0, 1)
  scale.value = 1
}

defineExpose({
  /** 已到缩放下限（1x），玻璃「缩小」按钮据此禁用。 */
  canZoomOut: computed(() => scale.value > 1),
  /** 已到缩放上限（MAX_SCALE），玻璃「放大」按钮据此禁用。 */
  canZoomIn: computed(() => scale.value < MAX_SCALE),
  /** 视图未做过任何变换（缩放/平移/旋转都归零），玻璃「复原」按钮据此禁用。 */
  pristine,
  zoomIn,
  zoomOut,
  rotateBy,
  reset
})

function emitLoaded(el: HTMLImageElement) {
  if (loadEmitted) return
  loadEmitted = true
  natural.value = { width: el.naturalWidth, height: el.naturalHeight }
  emit('load')
}

function loaded(event: Event) {
  emitLoaded(event.target as HTMLImageElement)
}

function thumbLoaded(event: Event) {
  const el = event.target as HTMLImageElement
  if (el.naturalWidth > 0 && el.naturalHeight > 0) {
    thumbNatural.value = { width: el.naturalWidth, height: el.naturalHeight }
  }
}

onMounted(() => {
  const el = image.value
  if (el && el.complete && el.naturalWidth > 0) {
    emitLoaded(el)
  }
})
</script>

<template>
  <div
    ref="stage"
    class="relative size-full min-h-0 min-w-0 touch-none overflow-hidden"
    @pointerdown="down"
    @pointermove="move"
    @pointerup="up"
    @pointercancel="up"
    @lostpointercapture="up"
    @wheel.prevent="wheel"
    @dblclick="zoomAt(scale > 1 ? 1 : 2.5, 0, 0)"
  >
    <img
      v-if="showThumbnailUnderlay"
      data-preview-image-thumbnail
      :src="thumbnailSrc!"
      alt=""
      aria-hidden="true"
      referrerpolicy="no-referrer"
      draggable="false"
      class="pointer-events-none absolute top-1/2 left-1/2 max-w-none [-webkit-user-drag:none]"
      :class="portrait ? 'h-full w-auto' : 'h-auto w-full'"
      :style="{ transform }"
      @load="thumbLoaded"
      @error="thumbFailed = true"
    />
    <img
      ref="image"
      data-preview-image-main
      :src="src"
      :alt="alt"
      referrerpolicy="no-referrer"
      draggable="false"
      class="absolute top-1/2 left-1/2 max-w-none [-webkit-user-drag:none]"
      :class="portrait ? 'h-full w-auto' : 'h-auto w-full'"
      :style="{ transform }"
      @load="loaded"
      @error="emit('error')"
    />
  </div>
</template>
