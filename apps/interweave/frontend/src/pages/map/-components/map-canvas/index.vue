<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import {
  canHoverPlanetOrbits,
  computeContextualFitCamera,
  computeTieredFlyToCamera,
  hitTestPlanetOrbit,
  hitTestUniverse,
  defineMapCanvasRenderer,
  MAX_ZOOM,
  normalizeLeftInset,
  resolveLodTier,
  resolveTargetWorldPosition,
  screenToWorld,
  worldToScreen,
  zoomAtScreenPoint,
  type CameraState,
  type EvaluatedUniversePositions,
  type MapCanvasRendererApi,
  type MapTheme,
  type RenderUniverse,
  type UniverseFocusTarget,
  type UniverseHitTarget,
  type ViewportSize
} from '@/utils/map-engine'
import { invalidateLabelMeasureCache } from '@/utils/map-engine/draw-labels'

const DRAG_THRESHOLD_PX = 4
const DOUBLE_CLICK_MS = 320
const DOUBLE_CLICK_DIST_PX = 8

const props = defineProps<{
  universe: RenderUniverse
  focusedTarget: UniverseFocusTarget | null
  searchPreviewIds: ReadonlySet<string>
  motionEnabled: boolean
  pausedByOverlay: boolean
  thumbVersion?: number
  topInset?: number
  leftInset?: number
}>()

const emit = defineEmits<{
  focusTarget: [target: UniverseFocusTarget]
  clearFocus: []
  openStarDrawer: [tagId: string]
  openGravityLinkDrawer: [sourceId: string, targetId: string]
  previewResource: [resourceId: string]
  contextmenuResource: [resourceId: string, event: MouseEvent]
  viewStateChange: [state: { canZoomOut: boolean; canZoomIn: boolean; canFitView: boolean }]
  visibleSystemsChange: [systemIds: number[], lod: 'macro' | 'meso' | 'micro']
}>()

const containerRef = ref<HTMLDivElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)
const pillRef = ref<HTMLButtonElement | null>(null)
const tooltipRef = ref<HTMLDivElement | null>(null)

const hoveredTarget = ref<UniverseHitTarget | null>(null)
const hoveredOrbitPlanetId = ref<string | null>(null)
const currentLodTier = ref<'macro' | 'meso' | 'micro'>('meso')
const cursorStyle = ref<'default'>('default')

let renderer: MapCanvasRendererApi | null = null
let resizeObserver: ResizeObserver | null = null
let themeObserver: MutationObserver | null = null
let dprMediaQuery: MediaQueryList | null = null
let observedFontSet: FontFaceSet | null = null
let hasInitializedCamera = false
let prevTotalResources = 0

// 指针交互状态机（所有天体禁止拖拽，画布拖拽严格用于视口平移）
let activePointerId: number | null = null
let downScreen = { x: 0, y: 0 }
let lastScreen = { x: 0, y: 0 }
let downTarget: UniverseHitTarget | null = null
let didMoveBeyondThreshold = false
let isPanning = false
let lastClickMeta: { targetKey: string; time: number; x: number; y: number } | null = null
let lastViewState = { canZoomOut: true, canZoomIn: true, canFitView: false }
let lastVisibleSystemsSig = ''

const focusedStar = computed(() =>
  props.focusedTarget?.kind === 'star'
    ? (props.universe.stars.find(s => s.id === props.focusedTarget?.id) ?? null)
    : null
)

const focusedGravityLink = computed(() =>
  props.focusedTarget?.kind === 'gravityLink'
    ? (props.universe.gravityLinks.find(l => l.id === props.focusedTarget?.id) ?? null)
    : null
)

const focusedPlanetOrComet = computed(() => {
  const target = props.focusedTarget
  if (!target) return null
  if (target.kind === 'planet') return props.universe.planets.find(p => p.id === target.id) ?? null
  if (target.kind === 'comet') return props.universe.comets.find(c => c.id === target.id) ?? null
  return null
})

const pillLabel = computed(() => {
  if (focusedStar.value) return `查看 ${focusedStar.value.resourceCount} 项资源`
  if (focusedGravityLink.value) return `查看 ${focusedGravityLink.value.weight} 项共同资源`
  if (focusedPlanetOrComet.value) return '预览'
  return ''
})

const showFocusPill = computed(() => Boolean(pillLabel.value))

const hoveredResourceTitle = computed(() => {
  if (currentLodTier.value !== 'meso') return ''
  const h = hoveredTarget.value
  if (!h || (h.kind !== 'planet' && h.kind !== 'comet')) return ''
  if (props.focusedTarget && props.focusedTarget.kind === h.kind && props.focusedTarget.id === h.id) return ''
  if (h.kind === 'planet') return props.universe.planets.find(p => p.id === h.id)?.title ?? ''
  return props.universe.comets.find(c => c.id === h.id)?.title ?? ''
})

function detectTheme(): MapTheme {
  if (typeof document === 'undefined') return 'light'
  // 优先读取最近祖先的嵌套 web-ui-theme（支持星图页局部强制 dark，不受全局外观影响）
  const themeEl = containerRef.value?.closest('web-ui-theme') ?? document.querySelector('web-ui-theme')
  const appearance = themeEl?.getAttribute('appearance')
  if (appearance === 'dark') return 'dark'
  if (appearance === 'light') return 'light'
  const root = document.documentElement
  if (root.classList.contains('dark')) return 'dark'
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function resolveBodyRadius(target: UniverseFocusTarget): number {
  if (target.kind === 'star') return props.universe.stars.find(s => s.id === target.id)?.radius ?? 24
  if (target.kind === 'planet') return props.universe.planets.find(p => p.id === target.id)?.radius ?? 14
  if (target.kind === 'comet') return props.universe.comets.find(c => c.id === target.id)?.radius ?? 12
  return 0
}

function updateOverlays(camera: CameraState, viewport: ViewportSize, positions: EvaluatedUniversePositions) {
  if (viewport.width <= 0 || viewport.height <= 0) return
  const nextLod = resolveLodTier(camera.zoom, currentLodTier.value)
  if (nextLod !== currentLodTier.value) {
    currentLodTier.value = nextLod
  }
  if (hoveredOrbitPlanetId.value !== null && !canHoverPlanetOrbits(camera.zoom, nextLod)) {
    hoveredOrbitPlanetId.value = null
  }
  // 视口相交星系按需行星加载通知（仅在离开宏观 LOD 或单星系屏幕半径 ≥ 24px 时收集，避免每帧重复触发）
  const halfW = (viewport.width * 0.5) / camera.zoom
  const halfH = (viewport.height * 0.5) / camera.zoom
  const marginX = halfW * 0.25
  const marginY = halfH * 0.25
  const visMinX = camera.x - halfW - marginX
  const visMaxX = camera.x + halfW + marginX
  const visMinY = camera.y - halfH - marginY
  const visMaxY = camera.y + halfH + marginY
  const neededSystemIds: number[] = []
  for (const sys of props.universe.systems) {
    if (nextLod === 'macro' && sys.boundingRadius * camera.zoom < 24) continue
    const sp = positions.systems.get(sys.id)
    if (!sp) continue
    const pad = sys.boundingRadius + 60
    if (sp.x + pad >= visMinX && sp.x - pad <= visMaxX && sp.y + pad >= visMinY && sp.y - pad <= visMaxY) {
      neededSystemIds.push(sys.id)
    }
  }
  const sig = `${nextLod}:${neededSystemIds.join(',')}`
  if (sig !== lastVisibleSystemsSig) {
    lastVisibleSystemsSig = sig
    emit('visibleSystemsChange', neededSystemIds, nextLod)
  }
  if (renderer) {
    const minZoom = renderer.getMinZoom()
    const fitCam = computeContextualFitCamera(
      props.universe,
      props.focusedTarget,
      positions,
      viewport,
      minZoom,
      props.leftInset ?? 0
    )
    const canZoomOut = camera.zoom > minZoom + 1e-4
    const canZoomIn = camera.zoom < MAX_ZOOM - 1e-4
    const isAtFit =
      Math.abs(camera.x - fitCam.x) < 1.5 &&
      Math.abs(camera.y - fitCam.y) < 1.5 &&
      Math.abs(camera.zoom - fitCam.zoom) < 0.005
    const canFitView = !isAtFit
    if (
      canZoomOut !== lastViewState.canZoomOut ||
      canZoomIn !== lastViewState.canZoomIn ||
      canFitView !== lastViewState.canFitView
    ) {
      lastViewState = { canZoomOut, canZoomIn, canFitView }
      emit('viewStateChange', lastViewState)
    }
  }
  const minY = Math.max(28, (props.topInset ?? 0) + 16)
  const inset = normalizeLeftInset(props.leftInset)

  const pill = pillRef.value
  if (pill && props.focusedTarget) {
    const anchor = resolveTargetWorldPosition(props.focusedTarget, positions)
    if (anchor) {
      const screen = worldToScreen(anchor, camera, viewport)
      const bodyR = resolveBodyRadius(props.focusedTarget)
      const offsetY = -(Math.max(bodyR * camera.zoom, 10) + 28)
      const minPillX = inset + 84
      const maxPillX = Math.max(minPillX, viewport.width - 84)
      const clampedX = Math.max(minPillX, Math.min(maxPillX, screen.x))
      const clampedY = Math.max(minY, Math.min(viewport.height - 64, screen.y + offsetY))
      pill.style.transform = `translate3d(${Math.round(clampedX)}px, ${Math.round(clampedY)}px, 0) translate(-50%, -50%)`
    }
  }

  const tip = tooltipRef.value
  const h = hoveredTarget.value
  if (tip && h && (h.kind === 'planet' || h.kind === 'comet') && hoveredResourceTitle.value) {
    const anchor = resolveTargetWorldPosition(h, positions)
    if (anchor) {
      const screen = worldToScreen(anchor, camera, viewport)
      const bodyR = resolveBodyRadius(h)
      const offsetY = -(Math.max(bodyR * camera.zoom, 8) + 24)
      const halfTipW = Math.max(40, (tip.offsetWidth || 80) * 0.5 + 12)
      const minTipX = inset + halfTipW
      const maxTipX = Math.max(minTipX, viewport.width - halfTipW)
      const clampedX = Math.max(minTipX, Math.min(maxTipX, screen.x))
      const clampedY = Math.max(minY, Math.min(viewport.height - 40, screen.y + offsetY))
      tip.style.transform = `translate3d(${Math.round(clampedX)}px, ${Math.round(clampedY)}px, 0) translate(-50%, -50%)`
    }
  }
}

function isTargetAliveInUniverse(target: UniverseHitTarget | null, uni: RenderUniverse): boolean {
  if (!target) return false
  if (target.kind === 'star') return uni.stars.some(s => s.id === target.id)
  if (target.kind === 'planet') return uni.planets.some(p => p.id === target.id)
  if (target.kind === 'comet') return uni.comets.some(c => c.id === target.id)
  return (
    uni.gravityLinks.some(l => l.id === target.id) &&
    uni.stars.some(s => s.id === target.sourceId) &&
    uni.stars.some(s => s.id === target.targetId)
  )
}

function syncRendererState() {
  if (!renderer) return
  renderer.setState({
    universe: props.universe,
    focusedTarget: props.focusedTarget,
    hoveredTarget: hoveredTarget.value,
    hoveredOrbitPlanetId: hoveredOrbitPlanetId.value,
    searchPreviewIds: props.searchPreviewIds,
    motionEnabled: props.motionEnabled,
    pausedByOverlay: props.pausedByOverlay,
    thumbVersion: props.thumbVersion ?? 0
  })
}

watch(
  [
    () => props.universe,
    () => props.focusedTarget,
    () => props.searchPreviewIds,
    () => props.motionEnabled,
    () => props.pausedByOverlay,
    () => props.thumbVersion,
    hoveredTarget,
    hoveredOrbitPlanetId
  ],
  () => {
    if (hoveredTarget.value && !isTargetAliveInUniverse(hoveredTarget.value, props.universe)) {
      hoveredTarget.value = null
      if (!isPanning) cursorStyle.value = 'default'
    }
    syncRendererState()
    const total = props.universe.totalResourceCount
    const becameNonEmpty = prevTotalResources === 0 && total > 0
    prevTotalResources = total

    if ((!hasInitializedCamera || becameNonEmpty) && total > 0 && renderer) {
      const vp = renderer.getViewport()
      if (vp.width > 0 && vp.height > 0) {
        fitView(false)
        hasInitializedCamera = true
      }
    }
  },
  { flush: 'post' }
)

watch(
  () => props.leftInset,
  val => {
    renderer?.setLeftInset(val ?? 0)
  }
)

watch(
  () => props.topInset,
  () => {
    renderer?.requestFrame()
  }
)

function fitView(animate = true) {
  if (!renderer) return
  const target = computeContextualFitCamera(
    props.universe,
    props.focusedTarget,
    renderer.getPositions(),
    renderer.getViewport(),
    renderer.getMinZoom(),
    props.leftInset ?? 0
  )
  if (animate) renderer.animateCameraTo(target, props.focusedTarget)
  else renderer.setCameraImmediate(target)
}

function flyToTarget(target: UniverseFocusTarget) {
  if (!renderer) return
  const worldPos = renderer.getTargetWorldPosition(target)
  if (!worldPos) return
  const camTarget = computeTieredFlyToCamera(
    worldPos,
    target.kind,
    renderer.getCamera().zoom,
    renderer.getMinZoom(),
    props.leftInset ?? 0
  )
  renderer.animateCameraTo(camTarget, target)
}

function zoomBy(factor: number) {
  if (!renderer) return
  const vp = renderer.getViewport()
  const inset = normalizeLeftInset(props.leftInset)
  const next = zoomAtScreenPoint(
    renderer.getCamera(),
    vp,
    { x: inset + (vp.width - inset) * 0.5, y: vp.height * 0.5 },
    factor,
    renderer.getMinZoom()
  )
  renderer.animateCameraTo(next)
}

function getScreenPoint(event: PointerEvent | WheelEvent | MouseEvent): { x: number; y: number } {
  const rect = canvasRef.value?.getBoundingClientRect()
  if (!rect) return { x: 0, y: 0 }
  return { x: event.clientX - rect.left, y: event.clientY - rect.top }
}

function targetKeyOf(target: UniverseHitTarget | null): string {
  if (!target) return ''
  return `${target.kind}:${target.id}`
}

function hitTestAt(
  pt: { x: number; y: number },
  preferredTarget: UniverseHitTarget | null = null
): UniverseHitTarget | null {
  if (!renderer) return null
  const cam = renderer.getCamera()
  const vp = renderer.getViewport()
  const world = screenToWorld(pt, cam, vp)
  const active = hoveredTarget.value ?? props.focusedTarget
  const promotedCometIds = active?.kind === 'comet' ? new Set([active.id]) : undefined
  return hitTestUniverse(world, props.universe, renderer.getPositions(), cam.zoom, preferredTarget, {
    lod: renderer.getLod(),
    promotedCometIds
  })
}

function handlePointerDown(event: PointerEvent) {
  if (event.button !== 0 || !renderer || !canvasRef.value) return
  const pt = getScreenPoint(event)
  activePointerId = event.pointerId
  downScreen = pt
  lastScreen = pt
  downTarget = hitTestAt(pt, hoveredTarget.value)
  didMoveBeyondThreshold = false
  isPanning = false
  renderer.cancelCameraAnimation()
  canvasRef.value.setPointerCapture?.(event.pointerId)
}

function handlePointerMove(event: PointerEvent) {
  if (!renderer) return
  const pt = getScreenPoint(event)
  const cam = renderer.getCamera()

  if (activePointerId === event.pointerId) {
    const totalDist = Math.hypot(pt.x - downScreen.x, pt.y - downScreen.y)
    if (!didMoveBeyondThreshold && totalDist > DRAG_THRESHOLD_PX) {
      didMoveBeyondThreshold = true
      isPanning = true
      hoveredTarget.value = null
      hoveredOrbitPlanetId.value = null
      cursorStyle.value = 'default'
    }

    if (isPanning) {
      const stepDx = (pt.x - lastScreen.x) / cam.zoom
      const stepDy = (pt.y - lastScreen.y) / cam.zoom
      renderer.setCameraImmediate({
        x: cam.x - stepDx,
        y: cam.y - stepDy,
        zoom: cam.zoom
      })
      lastScreen = pt
    }
    return
  }

  // 空闲悬停命中检测（局部悬停暂停对应层级公转防漂移；目标未变化时跳过写入避免重复重算/重绘）
  const hit = hitTestAt(pt, hoveredTarget.value)
  if (targetKeyOf(hit) !== targetKeyOf(hoveredTarget.value)) {
    hoveredTarget.value = hit
  }
  const nextOrbitId = hit
    ? null
    : hitTestPlanetOrbit(
        screenToWorld(pt, cam, renderer.getViewport()),
        props.universe,
        renderer.getPositions(),
        cam.zoom,
        renderer.getLod()
      )
  if (nextOrbitId !== hoveredOrbitPlanetId.value) {
    hoveredOrbitPlanetId.value = nextOrbitId
  }
  cursorStyle.value = 'default'
}

function handlePointerUp(event: PointerEvent) {
  if (activePointerId !== event.pointerId) return
  const pt = getScreenPoint(event)
  canvasRef.value?.releasePointerCapture?.(event.pointerId)

  if (didMoveBeyondThreshold) {
    isPanning = false
    cursorStyle.value = 'default'
    activePointerId = null
    downTarget = null
    return
  }

  const now = performance.now()
  const key = targetKeyOf(downTarget)
  const isDoubleClick =
    key !== '' &&
    lastClickMeta !== null &&
    lastClickMeta.targetKey === key &&
    now - lastClickMeta.time <= DOUBLE_CLICK_MS &&
    Math.hypot(pt.x - lastClickMeta.x, pt.y - lastClickMeta.y) <= DOUBLE_CLICK_DIST_PX

  if (downTarget) {
    if (isDoubleClick) {
      lastClickMeta = null
      emit('focusTarget', downTarget)
      if (downTarget.kind === 'star') {
        emit('openStarDrawer', downTarget.id)
      } else if (downTarget.kind === 'gravityLink') {
        emit('openGravityLinkDrawer', downTarget.sourceId, downTarget.targetId)
      } else {
        emit('previewResource', downTarget.id)
      }
    } else {
      lastClickMeta = { targetKey: key, time: now, x: pt.x, y: pt.y }
      emit('focusTarget', downTarget)
    }
  } else {
    lastClickMeta = null
    emit('clearFocus')
  }

  activePointerId = null
  downTarget = null
}

function handlePointerCancel(event: PointerEvent) {
  if (activePointerId !== event.pointerId) return
  canvasRef.value?.releasePointerCapture?.(event.pointerId)
  isPanning = false
  didMoveBeyondThreshold = false
  activePointerId = null
  downTarget = null
  lastClickMeta = null
  cursorStyle.value = 'default'
}

function handlePointerLeave() {
  if (activePointerId !== null) return
  hoveredTarget.value = null
  hoveredOrbitPlanetId.value = null
  cursorStyle.value = 'default'
}

function handleContextMenu(event: MouseEvent) {
  const pt = getScreenPoint(event)
  const hit = hitTestAt(pt, hoveredTarget.value)
  if (hit && (hit.kind === 'planet' || hit.kind === 'comet')) {
    event.preventDefault()
    event.stopPropagation()
    emit('focusTarget', hit)
    emit('contextmenuResource', hit.id, event)
  }
}

function handleWheel(event: WheelEvent) {
  if (!renderer) return
  event.preventDefault()
  renderer.cancelCameraAnimation()
  const pt = getScreenPoint(event)
  const delta = -event.deltaY
  const intensity = event.ctrlKey ? 0.008 : 0.0018
  const factor = Math.exp(Math.max(-0.35, Math.min(0.35, delta * intensity)))
  const next = zoomAtScreenPoint(renderer.getCamera(), renderer.getViewport(), pt, factor, renderer.getMinZoom())
  renderer.setCameraImmediate(next)
}

function handlePillClick() {
  const target = props.focusedTarget
  if (!target) return
  if (target.kind === 'star') {
    emit('openStarDrawer', target.id)
  } else if (target.kind === 'gravityLink') {
    emit('openGravityLinkDrawer', target.sourceId, target.targetId)
  } else {
    emit('previewResource', target.id)
  }
}

function bindDprListener() {
  if (typeof window === 'undefined' || !window.matchMedia) return
  dprMediaQuery?.removeEventListener?.('change', handleDprChange)
  dprMediaQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
  dprMediaQuery.addEventListener?.('change', handleDprChange)
}

function handleDprChange() {
  if (containerRef.value && renderer) {
    const rect = containerRef.value.getBoundingClientRect()
    renderer.resize(rect.width, rect.height, window.devicePixelRatio || 1)
  }
  bindDprListener()
}

function handleFontsLoadingDone() {
  invalidateLabelMeasureCache()
  renderer?.requestFrame()
}

function bindFontsListener() {
  if (typeof document === 'undefined' || !document.fonts) return
  observedFontSet = document.fonts
  observedFontSet.addEventListener('loadingdone', handleFontsLoadingDone)
}

function unbindFontsListener() {
  observedFontSet?.removeEventListener('loadingdone', handleFontsLoadingDone)
  observedFontSet = null
}

onMounted(() => {
  const canvas = canvasRef.value
  const container = containerRef.value
  if (!canvas || !container) return

  renderer = defineMapCanvasRenderer().make({
    canvas,
    theme: detectTheme(),
    onFrame: (cam, vp, positions) => updateOverlays(cam, vp, positions)
  })

  renderer.setLeftInset(props.leftInset ?? 0)
  const rect = container.getBoundingClientRect()
  renderer.resize(rect.width, rect.height)
  syncRendererState()

  prevTotalResources = props.universe.totalResourceCount
  if (props.universe.totalResourceCount > 0 && rect.width > 0 && rect.height > 0) {
    fitView(false)
    hasInitializedCamera = true
  }

  resizeObserver = new ResizeObserver(entries => {
    const entry = entries[0]
    if (!entry || !renderer) return
    const { width, height } = entry.contentRect
    renderer.resize(width, height)
    if (!hasInitializedCamera && props.universe.totalResourceCount > 0 && width > 0 && height > 0) {
      fitView(false)
      hasInitializedCamera = true
    }
  })
  resizeObserver.observe(container)

  themeObserver = new MutationObserver(() => {
    renderer?.setTheme(detectTheme())
  })
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] })
  const themeEl = container.closest('web-ui-theme') ?? document.querySelector('web-ui-theme')
  if (themeEl) {
    themeObserver.observe(themeEl, { attributes: true, attributeFilter: ['appearance'] })
  }

  bindDprListener()
  bindFontsListener()
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  themeObserver?.disconnect()
  dprMediaQuery?.removeEventListener?.('change', handleDprChange)
  unbindFontsListener()
  renderer?.destroy()
  renderer = null
})

defineExpose({
  fitView,
  flyToTarget,
  zoomBy,
  getCamera: () => renderer?.getCamera() ?? { x: 0, y: 0, zoom: 1 }
})
</script>

<template>
  <div ref="containerRef" class="relative h-full w-full overflow-hidden select-none">
    <canvas
      ref="canvasRef"
      data-testid="map-canvas"
      class="block h-full w-full touch-none"
      :style="{ cursor: cursorStyle }"
      @pointerdown="handlePointerDown"
      @pointermove="handlePointerMove"
      @pointerup="handlePointerUp"
      @pointercancel="handlePointerCancel"
      @pointerleave="handlePointerLeave"
      @contextmenu="handleContextMenu"
      @wheel="handleWheel"
    />

    <!-- 聚焦胶囊：rAF 逐帧追踪运动坐标，零 Vue 响应式重算；样式与 web-ui-tooltip 对齐 -->
    <button
      v-show="showFocusPill"
      ref="pillRef"
      type="button"
      data-testid="map-focus-pill"
      class="absolute left-0 top-0 z-10 inline-flex items-center gap-1.5 rounded-[var(--wui-radius-menu,22px)] bg-[var(--wui-color-surface-menu,rgb(250_250_253/0.76))] px-3 py-1.5 text-[13px] font-medium text-(--wui-color-text-secondary) shadow-[var(--wui-shadow-panel,0_0_0_0.5px_rgb(0_0_0/0.08),0_4px_12px_rgb(0_0_0/0.08),0_12px_28px_rgb(0_0_0/0.14))] backdrop-blur-md hover:text-(--wui-color-text)"
      @click="handlePillClick"
    >
      {{ pillLabel }}
    </button>

    <!-- 行星/彗星轻量悬停标题提示 -->
    <div
      v-show="Boolean(hoveredResourceTitle)"
      ref="tooltipRef"
      role="tooltip"
      data-testid="map-hover-tooltip"
      class="pointer-events-none absolute left-0 top-0 z-10 whitespace-nowrap text-xs font-medium text-(--wui-color-text)"
    >
      {{ hoveredResourceTitle }}
    </div>
  </div>
</template>
