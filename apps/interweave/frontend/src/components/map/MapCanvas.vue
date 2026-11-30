<script setup lang="ts">
import { lucideEye, lucideInbox, lucideListRestart, lucideMinus, lucidePlus } from '@greypan/web-ui/icons'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import { MonoDigits } from '@/components/mono-digits'

import {
  computeEdgeControlPoint,
  computeFitViewCamera,
  computeFlyToCamera,
  evalQuadraticBezier,
  hitTestMap,
  MapCanvasRenderer,
  screenToWorld,
  worldToScreen,
  zoomAtScreenPoint,
  type CameraState,
  type MapHitTarget,
  type MapTheme,
  type RenderTagEdge,
  type RenderTagNode,
  type ViewportSize
} from './engine'

const DRAG_THRESHOLD_PX = 4
const DOUBLE_CLICK_MS = 320
const DOUBLE_CLICK_DIST_PX = 8

const props = defineProps<{
  nodes: readonly RenderTagNode[]
  edges: readonly RenderTagEdge[]
  focusedNodeId: string | null
  focusedEdgeId: string | null
  searchPreviewIds: ReadonlySet<string>
  isolatedVisible: boolean
  unconnectedCount: number
  isolatedCount: number
}>()

const emit = defineEmits<{
  focusNode: [nodeId: string]
  focusEdge: [edgeId: string]
  clearFocus: []
  openNodeDrawer: [nodeId: string]
  openEdgeDrawer: [sourceId: string, targetId: string]
  openUnconnectedDrawer: []
  moveNode: [nodeId: string, dx: number, dy: number]
  toggleIsolated: []
}>()

const containerRef = ref<HTMLDivElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)
const pillRef = ref<HTMLButtonElement | null>(null)

const hoveredNodeId = ref<string | null>(null)
const hoveredEdgeId = ref<string | null>(null)
const draggingNodeId = ref<string | null>(null)
const liveDragDelta = ref<{ nodeId: string; dx: number; dy: number } | null>(null)
const cursorStyle = ref<'grab' | 'grabbing' | 'pointer'>('grab')

let renderer: MapCanvasRenderer | null = null
let resizeObserver: ResizeObserver | null = null
let themeObserver: MutationObserver | null = null
let dprMediaQuery: MediaQueryList | null = null
let hasInitializedCamera = false

// 指针交互状态机（不触发 Vue 响应式，保证 60fps+ 零开销）
let activePointerId: number | null = null
let downScreen = { x: 0, y: 0 }
let lastScreen = { x: 0, y: 0 }
let downTarget: MapHitTarget | null = null
let didMoveBeyondThreshold = false
let isPanning = false
let lastClickMeta: { targetKey: string; time: number; x: number; y: number } | null = null

const effectiveNodes = computed<RenderTagNode[]>(() => {
  const drag = liveDragDelta.value
  if (!drag) return props.nodes as RenderTagNode[]
  return props.nodes.map(node =>
    node.id === drag.nodeId ? { ...node, x: node.x + drag.dx, y: node.y + drag.dy } : node
  )
})

const focusedNode = computed(() =>
  props.focusedNodeId ? (effectiveNodes.value.find(n => n.id === props.focusedNodeId) ?? null) : null
)

const focusedEdge = computed(() =>
  props.focusedEdgeId ? (props.edges.find(e => e.id === props.focusedEdgeId) ?? null) : null
)

const pillLabel = computed(() => {
  if (focusedNode.value) {
    return `查看 ${focusedNode.value.resourceCount} 项资源`
  }
  if (focusedEdge.value) {
    return `查看 ${focusedEdge.value.weight} 项共同资源`
  }
  return ''
})

const showFocusPill = computed(() => Boolean(focusedNode.value || focusedEdge.value))

function detectTheme(): MapTheme {
  if (typeof document === 'undefined') return 'light'
  const root = document.documentElement
  if (root.classList.contains('dark')) return 'dark'
  const themeEl = document.querySelector('web-ui-theme')
  const appearance = themeEl?.getAttribute('appearance')
  if (appearance === 'dark') return 'dark'
  if (appearance === 'light') return 'light'
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function updatePillPosition(camera: CameraState, viewport: ViewportSize) {
  const el = pillRef.value
  if (!el || viewport.width <= 0 || viewport.height <= 0) return

  let anchorWorld: { x: number; y: number } | null = null
  let offsetY = 34

  const node = focusedNode.value
  if (node) {
    anchorWorld = { x: node.x, y: node.y }
    offsetY = -(node.radius * camera.zoom + 30)
  } else {
    const edge = focusedEdge.value
    if (edge) {
      const src = effectiveNodes.value.find(n => n.id === edge.sourceId)
      const dst = effectiveNodes.value.find(n => n.id === edge.targetId)
      if (src && dst) {
        const cp = computeEdgeControlPoint(src.x, src.y, dst.x, dst.y)
        anchorWorld = evalQuadraticBezier(src, cp, dst, 0.5)
        offsetY = -30
      }
    }
  }

  if (!anchorWorld) return

  const screen = worldToScreen(anchorWorld, camera, viewport)
  const clampedX = Math.max(84, Math.min(viewport.width - 84, screen.x))
  const clampedY = Math.max(28, Math.min(viewport.height - 64, screen.y + offsetY))
  el.style.transform = `translate3d(${Math.round(clampedX)}px, ${Math.round(clampedY)}px, 0) translate(-50%, -50%)`
}

function syncRendererState() {
  if (!renderer) return
  renderer.setState({
    nodes: effectiveNodes.value,
    edges: props.edges as RenderTagEdge[],
    focusedNodeId: props.focusedNodeId,
    focusedEdgeId: props.focusedEdgeId,
    hoveredNodeId: hoveredNodeId.value,
    hoveredEdgeId: hoveredEdgeId.value,
    draggingNodeId: draggingNodeId.value,
    searchPreviewIds: props.searchPreviewIds,
    isolatedVisible: props.isolatedVisible
  })
}

watch(
  [
    effectiveNodes,
    () => props.edges,
    () => props.focusedNodeId,
    () => props.focusedEdgeId,
    () => props.searchPreviewIds,
    () => props.isolatedVisible,
    hoveredNodeId,
    hoveredEdgeId,
    draggingNodeId
  ],
  () => {
    syncRendererState()
    if (!hasInitializedCamera && props.nodes.length > 0 && renderer) {
      const vp = renderer.getViewport()
      if (vp.width > 0 && vp.height > 0) {
        fitView(false)
        hasInitializedCamera = true
      }
    }
  },
  { flush: 'post' }
)

function fitView(animate = true) {
  if (!renderer) return
  const target = computeFitViewCamera(effectiveNodes.value, props.isolatedVisible, renderer.getViewport())
  if (animate) renderer.animateCameraTo(target)
  else renderer.setCameraImmediate(target)
}

function flyToNode(nodeId: string) {
  if (!renderer) return
  const node = effectiveNodes.value.find(n => n.id === nodeId)
  if (!node) return
  const target = computeFlyToCamera({ x: node.x, y: node.y }, renderer.getCamera().zoom)
  renderer.animateCameraTo(target)
}

function zoomBy(factor: number) {
  if (!renderer) return
  const vp = renderer.getViewport()
  const next = zoomAtScreenPoint(renderer.getCamera(), vp, { x: vp.width / 2, y: vp.height / 2 }, factor)
  renderer.animateCameraTo(next)
}

function getScreenPoint(event: PointerEvent | WheelEvent): { x: number; y: number } {
  const rect = canvasRef.value?.getBoundingClientRect()
  if (!rect) return { x: 0, y: 0 }
  return { x: event.clientX - rect.left, y: event.clientY - rect.top }
}

function targetKeyOf(target: MapHitTarget | null): string {
  if (!target) return ''
  return target.kind === 'node' ? `node:${target.nodeId}` : `edge:${target.edgeId}`
}

function handlePointerDown(event: PointerEvent) {
  if (event.button !== 0 || !renderer || !canvasRef.value) return
  const pt = getScreenPoint(event)
  const world = screenToWorld(pt, renderer.getCamera(), renderer.getViewport())
  const hit = hitTestMap(world, effectiveNodes.value, props.edges, renderer.getCamera().zoom, props.isolatedVisible)

  activePointerId = event.pointerId
  downScreen = pt
  lastScreen = pt
  downTarget = hit
  didMoveBeyondThreshold = false
  isPanning = false
  renderer.cancelCameraAnimation()
  canvasRef.value.setPointerCapture?.(event.pointerId)
}

function handlePointerMove(event: PointerEvent) {
  if (!renderer) return
  const pt = getScreenPoint(event)
  const cam = renderer.getCamera()
  const vp = renderer.getViewport()

  if (activePointerId === event.pointerId) {
    const totalDist = Math.hypot(pt.x - downScreen.x, pt.y - downScreen.y)
    if (!didMoveBeyondThreshold && totalDist > DRAG_THRESHOLD_PX) {
      didMoveBeyondThreshold = true
      if (downTarget?.kind === 'node') {
        draggingNodeId.value = downTarget.nodeId
        cursorStyle.value = 'grabbing'
      } else {
        isPanning = true
        cursorStyle.value = 'grabbing'
      }
    }

    if (didMoveBeyondThreshold) {
      if (draggingNodeId.value) {
        const dx = (pt.x - downScreen.x) / cam.zoom
        const dy = (pt.y - downScreen.y) / cam.zoom
        liveDragDelta.value = { nodeId: draggingNodeId.value, dx, dy }
      } else if (isPanning) {
        const stepDx = (pt.x - lastScreen.x) / cam.zoom
        const stepDy = (pt.y - lastScreen.y) / cam.zoom
        renderer.setCameraImmediate({
          x: cam.x - stepDx,
          y: cam.y - stepDy,
          zoom: cam.zoom
        })
      }
      lastScreen = pt
    }
    return
  }

  // 空闲悬停命中检测
  const world = screenToWorld(pt, cam, vp)
  const hit = hitTestMap(world, effectiveNodes.value, props.edges, cam.zoom, props.isolatedVisible)
  if (hit?.kind === 'node') {
    hoveredNodeId.value = hit.nodeId
    hoveredEdgeId.value = null
    cursorStyle.value = 'pointer'
  } else if (hit?.kind === 'edge') {
    hoveredNodeId.value = null
    hoveredEdgeId.value = hit.edgeId
    cursorStyle.value = 'pointer'
  } else {
    hoveredNodeId.value = null
    hoveredEdgeId.value = null
    cursorStyle.value = 'grab'
  }
}

function handlePointerUp(event: PointerEvent) {
  if (activePointerId !== event.pointerId) return
  const pt = getScreenPoint(event)
  canvasRef.value?.releasePointerCapture?.(event.pointerId)

  if (didMoveBeyondThreshold) {
    if (draggingNodeId.value && liveDragDelta.value) {
      const { nodeId, dx, dy } = liveDragDelta.value
      liveDragDelta.value = null
      draggingNodeId.value = null
      emit('moveNode', nodeId, dx, dy)
    }
    isPanning = false
    cursorStyle.value = 'grab'
    activePointerId = null
    downTarget = null
    return
  }

  // 点击 / 双击判定（严格绑定至初始 pointerdown 目标 ID，<= 4px 抖动内）
  const now = performance.now()
  const key = targetKeyOf(downTarget)
  const isDoubleClick =
    key !== '' &&
    lastClickMeta !== null &&
    lastClickMeta.targetKey === key &&
    now - lastClickMeta.time <= DOUBLE_CLICK_MS &&
    Math.hypot(pt.x - lastClickMeta.x, pt.y - lastClickMeta.y) <= DOUBLE_CLICK_DIST_PX

  if (downTarget?.kind === 'node') {
    if (isDoubleClick) {
      lastClickMeta = null
      emit('focusNode', downTarget.nodeId)
      emit('openNodeDrawer', downTarget.nodeId)
    } else {
      lastClickMeta = { targetKey: key, time: now, x: pt.x, y: pt.y }
      emit('focusNode', downTarget.nodeId)
    }
  } else if (downTarget?.kind === 'edge') {
    if (isDoubleClick) {
      lastClickMeta = null
      emit('focusEdge', downTarget.edgeId)
      emit('openEdgeDrawer', downTarget.sourceId, downTarget.targetId)
    } else {
      lastClickMeta = { targetKey: key, time: now, x: pt.x, y: pt.y }
      emit('focusEdge', downTarget.edgeId)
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
  liveDragDelta.value = null
  draggingNodeId.value = null
  isPanning = false
  didMoveBeyondThreshold = false
  activePointerId = null
  downTarget = null
  lastClickMeta = null
  cursorStyle.value = 'grab'
}

function handlePointerLeave() {
  if (activePointerId !== null) return
  hoveredNodeId.value = null
  hoveredEdgeId.value = null
  cursorStyle.value = 'grab'
}

function handleWheel(event: WheelEvent) {
  if (!renderer) return
  event.preventDefault()
  renderer.cancelCameraAnimation()
  const pt = getScreenPoint(event)
  const delta = -event.deltaY
  const intensity = event.ctrlKey ? 0.008 : 0.0018
  const factor = Math.exp(Math.max(-0.35, Math.min(0.35, delta * intensity)))
  const next = zoomAtScreenPoint(renderer.getCamera(), renderer.getViewport(), pt, factor)
  renderer.setCameraImmediate(next)
}

function handlePillClick() {
  if (focusedNode.value) {
    emit('openNodeDrawer', focusedNode.value.id)
  } else if (focusedEdge.value) {
    emit('openEdgeDrawer', focusedEdge.value.sourceId, focusedEdge.value.targetId)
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

onMounted(() => {
  const canvas = canvasRef.value
  const container = containerRef.value
  if (!canvas || !container) return

  renderer = new MapCanvasRenderer({
    canvas,
    theme: detectTheme(),
    onFrame: (cam, vp) => updatePillPosition(cam, vp)
  })

  const rect = container.getBoundingClientRect()
  renderer.resize(rect.width, rect.height)
  syncRendererState()

  if (props.nodes.length > 0 && rect.width > 0 && rect.height > 0) {
    fitView(false)
    hasInitializedCamera = true
  }

  resizeObserver = new ResizeObserver(entries => {
    const entry = entries[0]
    if (!entry || !renderer) return
    const { width, height } = entry.contentRect
    renderer.resize(width, height)
    if (!hasInitializedCamera && props.nodes.length > 0 && width > 0 && height > 0) {
      fitView(false)
      hasInitializedCamera = true
    }
  })
  resizeObserver.observe(container)

  themeObserver = new MutationObserver(() => {
    renderer?.setTheme(detectTheme())
  })
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] })
  const themeEl = document.querySelector('web-ui-theme')
  if (themeEl) {
    themeObserver.observe(themeEl, { attributes: true, attributeFilter: ['appearance'] })
  }

  bindDprListener()
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  themeObserver?.disconnect()
  dprMediaQuery?.removeEventListener?.('change', handleDprChange)
  renderer?.destroy()
  renderer = null
})

defineExpose({
  fitView,
  flyToNode,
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
      @wheel="handleWheel"
    />

    <!-- 聚焦胶囊：rAF 直接驱动 transform，平移缩放期间零 Vue 响应式重算 -->
    <button
      v-show="showFocusPill"
      ref="pillRef"
      type="button"
      data-testid="map-focus-pill"
      class="absolute left-0 top-0 z-10 inline-flex items-center gap-1.5 rounded-full border border-[#1b1b20]/10 bg-white/92 px-3.5 py-1.5 text-xs font-medium text-[#22212a] shadow-md backdrop-blur-md transition-colors hover:bg-white dark:border-white/14 dark:bg-[#232533]/92 dark:text-white dark:hover:bg-[#2c2f40]"
      @click="handlePillClick"
    >
      <MonoDigits :text="pillLabel" />
    </button>

    <!-- 左下角常驻未标记资源胶囊 -->
    <div
      v-if="unconnectedCount > 0"
      class="pointer-events-none absolute bottom-5 left-5 z-10 mobile:bottom-4 mobile:left-3"
    >
      <button
        type="button"
        data-testid="map-unconnected-pill"
        class="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-[#1b1b20]/10 bg-white/88 px-3.5 py-2 text-xs font-medium text-[#3c3c46] shadow-sm backdrop-blur-md transition-colors hover:bg-white hover:text-[#18181f] dark:border-white/12 dark:bg-[#1e202b]/88 dark:text-neutral-200 dark:hover:bg-[#272a38] dark:hover:text-white"
        @click="emit('openUnconnectedDrawer')"
      >
        <web-ui-icon :icon="lucideInbox" class="text-sm opacity-75" />
        <MonoDigits :text="`未标记资源 ${unconnectedCount}`" />
      </button>
    </div>

    <!-- 右下角常驻画布 HUD 控制组 -->
    <div
      class="pointer-events-none absolute bottom-5 right-5 z-10 flex items-center gap-2 mobile:bottom-4 mobile:right-3"
    >
      <div class="pointer-events-auto flex items-center gap-2">
        <web-ui-tooltip
          v-if="isolatedCount > 0"
          :content="isolatedVisible ? '隐藏孤立标签' : `显示 ${isolatedCount} 个孤立标签`"
          portal
        >
          <web-ui-button
            icon
            :variant="isolatedVisible ? 'glass' : 'primary'"
            :aria-label="isolatedVisible ? '隐藏孤立标签' : '显示孤立标签'"
            :aria-pressed="!isolatedVisible"
            data-testid="map-toggle-isolated-btn"
            @click="emit('toggleIsolated')"
          >
            <web-ui-icon :icon="lucideEye" />
          </web-ui-button>
        </web-ui-tooltip>

        <web-ui-button-group aria-label="画布视图控制">
          <web-ui-tooltip content="缩小" portal>
            <web-ui-button icon variant="glass" aria-label="缩小" data-testid="map-zoom-out-btn" @click="zoomBy(0.8)">
              <web-ui-icon :icon="lucideMinus" />
            </web-ui-button>
          </web-ui-tooltip>
          <web-ui-tooltip content="放大" portal>
            <web-ui-button icon variant="glass" aria-label="放大" data-testid="map-zoom-in-btn" @click="zoomBy(1.25)">
              <web-ui-icon :icon="lucidePlus" />
            </web-ui-button>
          </web-ui-tooltip>
          <web-ui-tooltip content="适应画布" portal>
            <web-ui-button
              icon
              variant="glass"
              aria-label="适应画布"
              data-testid="map-fit-view-btn"
              @click="fitView(true)"
            >
              <web-ui-icon :icon="lucideListRestart" />
            </web-ui-button>
          </web-ui-tooltip>
        </web-ui-button-group>
      </div>
    </div>
  </div>
</template>
