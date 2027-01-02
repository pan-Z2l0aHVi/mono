import { definePlugin } from '@greypan/js-kit'

import {
  applyLeftInsetToCameraX,
  computeMinZoom,
  DEFAULT_FIT_PADDING,
  normalizeLeftInset,
  resolveLodTier
} from './camera'
import {
  buildHierarchyRenderStructure,
  drawCometsAndPlanets,
  drawGravityLinks,
  drawHierarchyStructure,
  drawHighlightedCometOrbits,
  drawHighlightedPlanetOrbits,
  drawMacroStarDustAndHalos,
  drawOuterCometDustBand,
  drawSpiralBackground,
  drawStars,
  getHierarchyNodeIndex,
  type HierarchyRenderStructure
} from './draw-bodies'
import { drawUniverseLabels } from './draw-labels'
import { canHoverPlanetOrbits } from './hit-test'
import {
  evaluatePlanetPosition,
  planetOrbitKey,
  evaluateUniversePositions,
  resolveTargetWorldPosition
} from './kinematics'
import { MACRO_PLANET_CULL_MIN_DIAMETER_PX, type HighlightSets, type ViewWorldBounds } from './metrics'
import { MAP_PALETTES } from './palette'
import {
  buildSystemClockKeyMap,
  computeHasUnpausedMotion,
  createEmptyPauseScope,
  nodePauseKey,
  prunePauseOffsets,
  resolveMotionPauseScope,
  type MotionPauseScope,
  type PauseOffsetMaps
} from './pause-scope'
import { easeOutCubic, stepLinearProgress, stepSpring, type SpringState } from './spring'
import { createMapThumbnailStore } from './thumbnail-store'
import type {
  CameraState,
  EvaluatedUniversePositions,
  LodTier,
  MapTheme,
  RenderComet,
  RenderPlanet,
  RenderStar,
  RenderStarNode,
  RenderUniverse,
  UniverseClockState,
  UniverseFocusTarget,
  UniverseVisualState,
  ViewportSize,
  WorldPoint
} from './types'

const TRANSITION_DURATION_SEC = 0.4
const FOCUS_FADE_DURATION_SEC = 0.3
const FLY_TO_TRACK_MAX_SEC = 0.85

export interface MapRendererOptions {
  canvas: HTMLCanvasElement
  theme: MapTheme
  onFrame?: (camera: CameraState, viewport: ViewportSize, positions: EvaluatedUniversePositions) => void
}

export interface MapCanvasRendererApi {
  setTheme: (theme: MapTheme) => void
  setState: (next: UniverseVisualState) => void
  resize: (width: number, height: number, dpr?: number) => void
  setLeftInset: (px: number) => void
  getCamera: () => CameraState
  getViewport: () => ViewportSize
  getMinZoom: () => number
  getLod: () => LodTier
  getPositions: () => EvaluatedUniversePositions
  getOrbitalTime: () => number
  getTargetWorldPosition: (target: UniverseFocusTarget) => WorldPoint | null
  setCameraImmediate: (target: CameraState) => void
  animateCameraTo: (target: CameraState, trackTarget?: UniverseFocusTarget | null) => void
  cancelCameraAnimation: () => void
  isRunning: () => boolean
  requestFrame: () => void
  destroy: () => void
}

function emptyUniverse(): RenderUniverse {
  return {
    systems: [],
    stars: [],
    planets: [],
    comets: [],
    gravityLinks: [],
    systemsEnvelopeRadius: 0,
    maxSpiralT: 4.2,
    galacticAngularSpeed: -0.0125,
    totalResourceCount: 0,
    bounds: { minX: 0, maxX: 0, minY: 0, maxY: 0 },
    topologyHash: ''
  }
}

function focusTargetKey(target: UniverseFocusTarget | null): string {
  if (!target) return ''
  return `${target.kind}:${target.id}`
}

function collectHierarchyAnchors(universe: RenderUniverse, target: UniverseFocusTarget | null): RenderStarNode[] {
  const nodes = universe.nodes
  if (!nodes || nodes.length === 0 || !target || target.kind === 'comet') return []
  const byId = new Map(nodes.map(node => [node.id, node]))
  const leafByStar = new Map<string, RenderStarNode>()
  for (const node of nodes) {
    if (node.kind === 'leaf' && node.starId) leafByStar.set(node.starId, node)
  }
  if (target.kind === 'star') {
    const leaf = leafByStar.get(target.id)
    return leaf ? [leaf] : []
  }
  if (target.kind === 'gravityLink') {
    const anchors: RenderStarNode[] = []
    const source = leafByStar.get(target.sourceId)
    const dest = leafByStar.get(target.targetId)
    if (source) anchors.push(source)
    if (dest && dest !== source) anchors.push(dest)
    return anchors
  }
  const planet = universe.planets.find(p => p.id === target.id)
  if (!planet) return []
  if (planet.shared) {
    const anchor = planet.anchorNodeId ? byId.get(planet.anchorNodeId) : undefined
    if (anchor) return [anchor]
  }
  const leaf = planet.starIds[0] ? leafByStar.get(planet.starIds[0]) : undefined
  return leaf ? [leaf] : []
}

function hierarchyAncestorPath(byId: ReadonlyMap<string, RenderStarNode>, anchor: RenderStarNode): RenderStarNode[] {
  const path: RenderStarNode[] = []
  let cursor: RenderStarNode | undefined = anchor
  let guard = 0
  while (cursor && guard++ < 128) {
    path.push(cursor)
    cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined
  }
  path.reverse()
  return path
}

function migrateHierarchyPauseOffsets(
  prevUniverse: RenderUniverse,
  nextUniverse: RenderUniverse,
  prevSysKeys: ReadonlyMap<number, string>,
  nextSysKeys: ReadonlyMap<number, string>,
  masterTime: number,
  offsets: Map<string, number>,
  targets: readonly (UniverseFocusTarget | null)[],
  nextPausedNodeKeys: ReadonlySet<string>
): void {
  if (!prevUniverse.nodes?.length || !nextUniverse.nodes?.length) return
  const oldById = new Map(prevUniverse.nodes.map(node => [node.id, node]))
  const newById = new Map(nextUniverse.nodes.map(node => [node.id, node]))
  for (const target of targets) {
    if (!target) continue
    const oldAnchors = collectHierarchyAnchors(prevUniverse, target)
    const newAnchors = collectHierarchyAnchors(nextUniverse, target)
    if (oldAnchors.length === 0 || newAnchors.length === 0) continue
    const oldPhasePaths = oldAnchors.map(anchor =>
      hierarchyAncestorPath(oldById, anchor).map(node => ({
        omega: node.angularSpeed,
        phase: node.angularSpeed * (masterTime - (offsets.get(nodePauseKey(node, prevSysKeys)) ?? 0))
      }))
    )
    for (let k = 0; k < newAnchors.length; k++) {
      const newPath = hierarchyAncestorPath(newById, newAnchors[k]!)
      const oldPath = oldPhasePaths[Math.min(k, oldPhasePaths.length - 1)]!
      for (let i = 0; i < newPath.length; i++) {
        const node = newPath[i]!
        const key = nodePauseKey(node, nextSysKeys)
        if (!nextPausedNodeKeys.has(key)) continue
        const ref = oldPath[Math.min(i, oldPath.length - 1)]!
        if (node.angularSpeed === 0) offsets.set(key, 0)
        else offsets.set(key, masterTime - ref.phase / node.angularSpeed)
      }
    }
  }
}

function buildHierarchyNodeTransitionDeltas(
  nextUniverse: RenderUniverse,
  prevPos: EvaluatedUniversePositions,
  nextPos: EvaluatedUniversePositions
): Map<string, WorldPoint> {
  const deltas = new Map<string, WorldPoint>()
  const nodes = nextUniverse.nodes
  if (!nodes || nodes.length === 0) return deltas
  const byId = new Map(nodes.map(node => [node.id, node]))
  const memo = new Map<string, { sx: number; sy: number; count: number }>()

  const visit = (node: RenderStarNode): { sx: number; sy: number; count: number } => {
    const cached = memo.get(node.id)
    if (cached) return cached
    let result: { sx: number; sy: number; count: number }
    if (node.kind === 'leaf') {
      const pp = prevPos.stars.get(node.starId)
      const np = nextPos.stars.get(node.starId)
      result = pp && np ? { sx: pp.x - np.x, sy: pp.y - np.y, count: 1 } : { sx: 0, sy: 0, count: 0 }
    } else {
      const left = node.leftId ? byId.get(node.leftId) : undefined
      const right = node.rightId ? byId.get(node.rightId) : undefined
      const a = left ? visit(left) : { sx: 0, sy: 0, count: 0 }
      const b = right ? visit(right) : { sx: 0, sy: 0, count: 0 }
      result = { sx: a.sx + b.sx, sy: a.sy + b.sy, count: a.count + b.count }
    }
    memo.set(node.id, result)
    if (result.count > 0 && (Math.abs(result.sx) > 1e-6 || Math.abs(result.sy) > 1e-6)) {
      const dx = result.sx / result.count
      const dy = result.sy / result.count
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) deltas.set(`node:${node.id}`, { x: dx, y: dy })
    }
    return result
  }
  for (const node of nodes) {
    if (!node.parentId) visit(node)
  }
  for (const node of nodes) visit(node)
  return deltas
}

function planetAnchorNodeDelta(
  planet: RenderPlanet,
  starById: ReadonlyMap<string, RenderStar>,
  nodeDeltas: ReadonlyMap<string, WorldPoint>
): WorldPoint | null {
  if (planet.shared) {
    return planet.anchorNodeId ? (nodeDeltas.get(`node:${planet.anchorNodeId}`) ?? null) : null
  }
  const starId = planet.starIds[0]
  if (!starId) return null
  const star = starById.get(starId)
  return star ? (nodeDeltas.get(`node:${star.nodeId}`) ?? null) : null
}

/**
 * 返回行星轨道当前的平均近点角（与 kinematics 的 m0 + ωt 同口径，不是偏近点角 E），
 * 供拓扑键变化时迁移暂停时钟，保持轨道相位连续。
 */
function planetOrbitPhase(planet: RenderPlanet, pTime: number): number {
  const { orbit } = planet
  if (!planet.shared && orbit.semiMajor > 0 && Math.abs(orbit.focusShift) > 1e-6) {
    const e = orbit.focusShift / orbit.semiMajor
    return orbit.initialPhase + e * Math.sin(orbit.initialPhase) + orbit.angularSpeed * pTime
  }
  return orbit.initialPhase + orbit.angularSpeed * pTime
}

/**
 * 聚焦行星时若拓扑刷新改变了锚点或轨道几何，planetOrbitKey 会变化；把旧轨道当前相位迁移到新键，
 * 避免 prune 删除旧偏移后被聚焦行星瞬移重启。
 */
function migratePlanetPauseOffsets(
  prevUniverse: RenderUniverse,
  nextUniverse: RenderUniverse,
  prevSysKeys: ReadonlyMap<number, string>,
  nextSysKeys: ReadonlyMap<number, string>,
  masterTime: number,
  offsets: Map<string, number>,
  nextPausedOrbitKeys: ReadonlySet<string>
): void {
  const nextById = new Map(nextUniverse.planets.map(planet => [planet.id, planet]))
  for (const prevPlanet of prevUniverse.planets) {
    const oldKey = planetOrbitKey(prevPlanet, prevSysKeys.get(prevPlanet.systemId))
    const oldOffset = offsets.get(oldKey)
    if (oldOffset === undefined) continue
    const nextPlanet = nextById.get(prevPlanet.id)
    if (!nextPlanet) continue
    const newKey = planetOrbitKey(nextPlanet, nextSysKeys.get(nextPlanet.systemId))
    if (newKey === oldKey || !nextPausedOrbitKeys.has(newKey)) continue
    const oldPhase = planetOrbitPhase(prevPlanet, masterTime - oldOffset)
    const { orbit } = nextPlanet
    if (orbit.angularSpeed === 0) {
      offsets.set(newKey, 0)
      continue
    }
    const pTime = (oldPhase - planetOrbitPhase(nextPlanet, 0)) / orbit.angularSpeed
    offsets.set(newKey, masterTime - pTime)
  }
}

/**
 * 层级模式下节点位移只覆盖锚点；行星轨道几何/锚点变化时的剩余位置差按锚点相对量补齐，
 * 避免拓扑刷新首帧行星从旧位置直接跳到新轨道。
 */
function buildPlanetAnchorRelativeTransitionDeltas(
  nextUniverse: RenderUniverse,
  prevPos: EvaluatedUniversePositions,
  nextPos: EvaluatedUniversePositions,
  nodeDeltas: ReadonlyMap<string, WorldPoint>
): Map<string, WorldPoint> {
  const deltas = new Map<string, WorldPoint>()
  const starById = new Map(nextUniverse.stars.map(star => [star.id, star]))
  for (const planet of nextUniverse.planets) {
    const nextPoint = nextPos.planets.get(planet.id)
    if (!nextPoint) continue
    const prevPoint = prevPos.planets.get(planet.id) ?? prevPos.comets.get(planet.id)
    if (!prevPoint) continue
    const anchorDelta = planetAnchorNodeDelta(planet, starById, nodeDeltas)
    const dx = prevPoint.x - nextPoint.x - (anchorDelta?.x ?? 0)
    const dy = prevPoint.y - nextPoint.y - (anchorDelta?.y ?? 0)
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) deltas.set(`res:${planet.id}`, { x: dx, y: dy })
  }
  return deltas
}

/**
 * 拓扑刷新时的暂停偏移编排：必须先迁移存续/重分叉目标到新键，再剪枝失效键，
 * 否则旧 planetOrbitKey 会先被 prune 删除而无法迁移相位。
 */
function migrateTransitionPauseOffsets(
  prevUniverse: RenderUniverse,
  nextUniverse: RenderUniverse,
  prevSysKeys: ReadonlyMap<number, string>,
  nextSysKeys: ReadonlyMap<number, string>,
  masterTime: number,
  offsets: PauseOffsetMaps,
  targets: readonly (UniverseFocusTarget | null)[],
  nextPausedNodeKeys: ReadonlySet<string>,
  nextPausedPlanetOrbitKeys: ReadonlySet<string>
): void {
  if (prevUniverse.nodes?.length && nextUniverse.nodes?.length) {
    migrateHierarchyPauseOffsets(
      prevUniverse,
      nextUniverse,
      prevSysKeys,
      nextSysKeys,
      masterTime,
      offsets.node,
      targets,
      nextPausedNodeKeys
    )
  }
  migratePlanetPauseOffsets(
    prevUniverse,
    nextUniverse,
    prevSysKeys,
    nextSysKeys,
    masterTime,
    offsets.planetOrbit,
    nextPausedPlanetOrbitKeys
  )
  prunePauseOffsets(nextUniverse, nextSysKeys, offsets)
}

export const __transitionInternals = {
  buildHierarchyNodeTransitionDeltas,
  buildPlanetAnchorRelativeTransitionDeltas,
  migratePlanetPauseOffsets,
  migrateTransitionPauseOffsets,
  planetOrbitPhase
}

export const __highlightInternals = {
  buildHighlightSets
}

function buildHighlightSets(state: UniverseVisualState, currentLod: LodTier, cameraZoom: number): HighlightSets {
  const { universe, focusedTarget, hoveredTarget, hoveredOrbitPlanetId, searchPreviewIds } = state
  const active = hoveredTarget ?? focusedTarget

  const highlightedStars = new Set<string>()
  const highlightedPlanets = new Set<string>()
  const highlightedComets = new Set<string>()
  const highlightedLinks = new Set<string>()
  const highlightedOrbits = new Set<string>()
  const highlightedCometOrbits = new Set<string>()
  const forcedLabelIds = new Set<string>(searchPreviewIds)

  if (hoveredOrbitPlanetId && canHoverPlanetOrbits(cameraZoom, currentLod)) {
    highlightedOrbits.add(hoveredOrbitPlanetId)
  }

  if (focusedTarget) forcedLabelIds.add(focusedTarget.id)
  if (hoveredTarget && currentLod !== 'macro') forcedLabelIds.add(hoveredTarget.id)

  if (!active && searchPreviewIds.size === 0) {
    return {
      hasActive: false,
      highlightedStars,
      highlightedPlanets,
      highlightedComets,
      highlightedLinks,
      highlightedOrbits,
      highlightedCometOrbits,
      forcedLabelIds
    }
  }

  const highlightedNodeIds = new Set<string>()
  const hierarchyIndex = getHierarchyNodeIndex(universe.nodes)
  const addNodeAncestors = (startId: string | undefined) => {
    let cursorId = startId
    let guard = 0
    while (cursorId && guard++ < 128) {
      if (highlightedNodeIds.has(cursorId)) break
      highlightedNodeIds.add(cursorId)
      cursorId = hierarchyIndex?.byId.get(cursorId)?.parentId
    }
  }
  const addStarAncestors = (starId: string) => {
    const leafId = hierarchyIndex?.leafIdByStarId.get(starId)
    if (leafId) addNodeAncestors(leafId)
  }
  const addSharedPlanetAnchor = (anchorNodeId: string | undefined) => {
    if (!anchorNodeId) return
    addNodeAncestors(anchorNodeId)
    const anchor = hierarchyIndex?.byId.get(anchorNodeId)
    if (!anchor) return
    if (anchor.leftId) highlightedNodeIds.add(anchor.leftId)
    if (anchor.rightId) highlightedNodeIds.add(anchor.rightId)
  }

  if (!active) {
    const previewStarIds = new Set<string>()
    const previewPlanets: RenderPlanet[] = []
    for (const star of universe.stars) {
      if (searchPreviewIds.has(star.id)) previewStarIds.add(star.id)
    }
    for (const planet of universe.planets) {
      if (searchPreviewIds.has(planet.id)) previewPlanets.push(planet)
    }
    for (const comet of universe.comets) {
      if (searchPreviewIds.has(comet.id)) highlightedCometOrbits.add(comet.id)
    }
    for (const starId of previewStarIds) addStarAncestors(starId)

    const previewPlanetStarPairs = new Set<string>()
    for (const planet of previewPlanets) {
      highlightedOrbits.add(planet.id)
      if (planet.shared) {
        addSharedPlanetAnchor(planet.anchorNodeId)
      } else if (planet.starIds[0]) {
        addStarAncestors(planet.starIds[0])
      }
      for (const sourceId of planet.starIds) {
        for (const targetId of planet.starIds) {
          if (sourceId !== targetId) previewPlanetStarPairs.add(`${sourceId}\u0000${targetId}`)
        }
      }
    }

    if (previewStarIds.size > 0 || previewPlanetStarPairs.size > 0) {
      for (const link of universe.gravityLinks) {
        if (
          previewStarIds.has(link.sourceId) ||
          previewStarIds.has(link.targetId) ||
          previewPlanetStarPairs.has(`${link.sourceId}\u0000${link.targetId}`)
        ) {
          highlightedLinks.add(link.id)
        }
      }
    }

    return {
      hasActive: false,
      highlightedStars,
      highlightedPlanets,
      highlightedComets,
      highlightedLinks,
      highlightedOrbits,
      highlightedCometOrbits,
      highlightedNodeIds,
      forcedLabelIds
    }
  }

  if (active.kind === 'star') {
    highlightedStars.add(active.id)
    addStarAncestors(active.id)
    for (const link of universe.gravityLinks) {
      if (link.sourceId === active.id || link.targetId === active.id) {
        highlightedLinks.add(link.id)
        highlightedStars.add(link.sourceId)
        highlightedStars.add(link.targetId)
      }
    }
    for (const planet of universe.planets) {
      if (planet.starIds.includes(active.id)) {
        highlightedPlanets.add(planet.id)
        highlightedOrbits.add(planet.id)
      }
    }
  } else if (active.kind === 'gravityLink') {
    highlightedLinks.add(active.id)
    highlightedStars.add(active.sourceId)
    highlightedStars.add(active.targetId)
    addStarAncestors(active.sourceId)
    addStarAncestors(active.targetId)
    for (const planet of universe.planets) {
      if (planet.starIds.includes(active.sourceId) && planet.starIds.includes(active.targetId)) {
        highlightedPlanets.add(planet.id)
        highlightedOrbits.add(planet.id)
      }
    }
  } else if (active.kind === 'planet') {
    highlightedPlanets.add(active.id)
    highlightedOrbits.add(active.id)
    const pl = universe.planets.find(p => p.id === active.id)
    if (pl) {
      const starSet = new Set(pl.starIds)
      for (const sid of pl.starIds) highlightedStars.add(sid)
      if (pl.shared) {
        addSharedPlanetAnchor(pl.anchorNodeId)
      } else if (pl.starIds[0]) {
        addStarAncestors(pl.starIds[0])
      }
      for (const link of universe.gravityLinks) {
        if (starSet.has(link.sourceId) && starSet.has(link.targetId)) {
          highlightedLinks.add(link.id)
        }
      }
    }
  } else if (active.kind === 'comet') {
    highlightedComets.add(active.id)
    highlightedCometOrbits.add(active.id)
  }

  return {
    hasActive: true,
    highlightedStars,
    highlightedPlanets,
    highlightedComets,
    highlightedLinks,
    highlightedOrbits,
    highlightedCometOrbits,
    highlightedNodeIds,
    forcedLabelIds
  }
}

/**
 * 星系图自研 Canvas 2D 渲染引擎：
 * - 三档绝对 zoom LOD（< 0.22 / 0.22–0.72 / ≥ 0.72，±0.02 迟滞）
 * - 两级视锥裁剪（整星系外包络粗剔除 → 个体天体细剔除）与同样式路径合批
 * - 双态 rAF + Dirty Flag 调度：静止/全冻结/隐藏/叠层打开且无瞬态动画时彻底停帧回落 0% CPU
 * - 简单 URL 索引 Map 微观缩略图缓存 + 正下方→正上方固定优先级屏幕空间标签避让
 */
export const defineMapCanvasRenderer = () =>
  definePlugin<MapCanvasRendererApi, MapRendererOptions>(options => {
    const { canvas, onFrame } = options
    const ctx = canvas.getContext('2d')

    let theme: MapTheme = options.theme
    let viewport: ViewportSize = { width: 0, height: 0 }
    let leftInset = 0
    let dpr = 1
    let camera: CameraState = { x: 0, y: 0, zoom: 0.5 }
    let currentLod: LodTier = 'meso'

    let state: UniverseVisualState = {
      universe: emptyUniverse(),
      focusedTarget: null,
      hoveredTarget: null,
      searchPreviewIds: new Set(),
      motionEnabled: true,
      pausedByOverlay: false,
      thumbVersion: 0
    }

    let masterTime = 0
    let galacticPauseOffset = 0
    const systemCorePauseOffsets = new Map<string, number>()
    const nodePauseOffsets = new Map<string, number>()
    const planetOrbitPauseOffsets = new Map<string, number>()
    const cometPauseOffsets = new Map<string, number>()
    let sysClockKeyById = new Map<number, string>()
    let cachedStarById = new Map<string, RenderStar>()
    let cachedStarsBySystem = new Map<number, RenderStar[]>()
    let cachedPlanetsBySystem = new Map<number, RenderPlanet[]>()
    let cachedPlanetById = new Map<string, RenderPlanet>()
    let cachedHighlightSets: HighlightSets | null = null
    let cachedHighlightLod: LodTier | null = null
    let cachedHighlightCanHoverOrbit = false
    let hierarchyStructure: HierarchyRenderStructure = { rings: [], barycenters: [], links: [] }
    let maxPlanetRadius = 8
    let lastVisibleSystemIds: Set<number> | null = null
    const drawScratch = {
      visibleStars: [] as RenderStar[],
      visiblePlanets: [] as RenderPlanet[],
      visibleComets: [] as RenderComet[]
    }
    let motionPauseScope: MotionPauseScope = createEmptyPauseScope()
    let hasUnpausedMotion = false

    let lastPositions: EvaluatedUniversePositions = {
      systems: new Map(),
      stars: new Map(),
      planets: new Map(),
      comets: new Map()
    }

    // 瞬态动画状态
    let cameraSprings: { x: SpringState; y: SpringState; zoom: SpringState } | null = null
    let flyToTrackTarget: UniverseFocusTarget | null = null
    let flyToElapsedSec = 0
    let focusProgress = 1
    let lastFocusKey = ''

    // 拓扑变更 ~400ms 位移弹簧过渡（key 为 star:<id> 或 res:<id>）
    let transitionDeltas = new Map<string, WorldPoint>()
    let transitionProgress = 1

    const thumbnailStore = createMapThumbnailStore({
      requestFrame: () => requestFrame()
    })
    let lastThumbVersion = 0

    // 双态 rAF 调度状态
    let rafId: number | null = null
    let lastFrameTime = 0
    let dirty = false
    let destroyed = false
    let documentHidden = typeof document !== 'undefined' ? document.hidden : false

    const handleVisibilityChange = () => {
      documentHidden = typeof document !== 'undefined' ? document.hidden : false
      if (!documentHidden) {
        lastFrameTime = 0
        requestFrame()
      }
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange)
    }

    function setTheme(nextTheme: MapTheme): void {
      if (theme === nextTheme) return
      theme = nextTheme
      requestFrame()
    }

    function buildClockState(): UniverseClockState {
      return {
        masterTime,
        galacticPauseOffset,
        systemCorePauseOffsets,
        nodePauseOffsets,
        planetOrbitPauseOffsets,
        cometPauseOffsets
      }
    }

    function setState(next: UniverseVisualState): void {
      const prevUniverse = state.universe
      const nextUniverse = next.universe

      // thumbVersion 变化时清空微观缩略图缓存
      if (next.thumbVersion !== lastThumbVersion) {
        lastThumbVersion = next.thumbVersion
        thumbnailStore.reset()
      }

      const nextSysKeyById = nextUniverse !== prevUniverse ? buildSystemClockKeyMap(nextUniverse) : sysClockKeyById
      const pauseOffsetMaps = {
        systemCore: systemCorePauseOffsets,
        node: nodePauseOffsets,
        planetOrbit: planetOrbitPauseOffsets,
        comet: cometPauseOffsets
      }
      const nextPauseScope = resolveMotionPauseScope(
        nextUniverse,
        nextSysKeyById,
        next.hoveredTarget,
        next.focusedTarget
      )

      // 拓扑哈希变更且非首次空态载入：记录每个存续天体（含彗星↔行星流转）的初始位移差用于 ~400ms 平滑过渡
      if (
        prevUniverse.topologyHash &&
        nextUniverse.topologyHash &&
        prevUniverse.topologyHash !== nextUniverse.topologyHash &&
        prevUniverse.totalResourceCount > 0 &&
        nextUniverse.totalResourceCount > 0
      ) {
        const prevPos = evaluateUniversePositions(prevUniverse, buildClockState(), computeActiveTransitionOffsets())
        migrateTransitionPauseOffsets(
          prevUniverse,
          nextUniverse,
          sysClockKeyById,
          nextSysKeyById,
          masterTime,
          pauseOffsetMaps,
          [state.focusedTarget, state.hoveredTarget, flyToTrackTarget, next.focusedTarget, next.hoveredTarget],
          nextPauseScope.pausedNodeKeys,
          nextPauseScope.pausedPlanetOrbitKeys
        )
        const nextPos = evaluateUniversePositions(nextUniverse, buildClockState())
        const deltas = nextUniverse.nodes?.length
          ? buildHierarchyNodeTransitionDeltas(nextUniverse, prevPos, nextPos)
          : new Map<string, WorldPoint>()
        if (nextUniverse.nodes?.length) {
          for (const [key, delta] of buildPlanetAnchorRelativeTransitionDeltas(
            nextUniverse,
            prevPos,
            nextPos,
            deltas
          )) {
            deltas.set(key, delta)
          }
        }

        if (!nextUniverse.nodes?.length) {
          for (const [starId, np] of nextPos.stars) {
            const pp = prevPos.stars.get(starId)
            if (pp && (Math.abs(pp.x - np.x) > 0.5 || Math.abs(pp.y - np.y) > 0.5)) {
              deltas.set(`star:${starId}`, { x: pp.x - np.x, y: pp.y - np.y })
            }
          }
          for (const [resId, np] of nextPos.planets) {
            const pp = prevPos.planets.get(resId) ?? prevPos.comets.get(resId)
            if (pp && (Math.abs(pp.x - np.x) > 0.5 || Math.abs(pp.y - np.y) > 0.5)) {
              deltas.set(`res:${resId}`, { x: pp.x - np.x, y: pp.y - np.y })
            }
          }
        }
        for (const [resId, np] of nextPos.comets) {
          const pp = prevPos.comets.get(resId) ?? prevPos.planets.get(resId)
          if (pp && (Math.abs(pp.x - np.x) > 0.5 || Math.abs(pp.y - np.y) > 0.5)) {
            deltas.set(`res:${resId}`, { x: pp.x - np.x, y: pp.y - np.y })
          }
        }

        transitionDeltas = deltas
        transitionProgress = deltas.size > 0 ? 0 : 1
      } else if (prevUniverse.topologyHash !== nextUniverse.topologyHash) {
        prunePauseOffsets(nextUniverse, nextSysKeyById, pauseOffsetMaps)
      }

      const nextFocusKey = focusTargetKey(next.focusedTarget)
      if (nextFocusKey !== lastFocusKey) {
        lastFocusKey = nextFocusKey
        focusProgress = nextFocusKey ? 0 : 1
      }

      sysClockKeyById = nextSysKeyById
      if (nextUniverse !== prevUniverse) {
        if (nextUniverse.stars !== prevUniverse.stars || nextUniverse.topologyHash !== prevUniverse.topologyHash) {
          cachedStarById = new Map()
          cachedStarsBySystem = new Map()
          for (const s of nextUniverse.stars) {
            cachedStarById.set(s.id, s)
            let starsBucket = cachedStarsBySystem.get(s.systemId)
            if (!starsBucket) {
              starsBucket = []
              cachedStarsBySystem.set(s.systemId, starsBucket)
            }
            starsBucket.push(s)
          }
        }
        if (nextUniverse.nodes !== prevUniverse.nodes || nextUniverse.topologyHash !== prevUniverse.topologyHash) {
          hierarchyStructure = buildHierarchyRenderStructure(nextUniverse)
        }
        if (nextUniverse.planets !== prevUniverse.planets || nextUniverse.topologyHash !== prevUniverse.topologyHash) {
          cachedPlanetsBySystem = new Map()
          cachedPlanetById = new Map()
          let maxR = 8
          for (const pl of nextUniverse.planets) {
            cachedPlanetById.set(pl.id, pl)
            if (pl.radius > maxR) maxR = pl.radius
            let planetsBucket = cachedPlanetsBySystem.get(pl.systemId)
            if (!planetsBucket) {
              planetsBucket = []
              cachedPlanetsBySystem.set(pl.systemId, planetsBucket)
            }
            planetsBucket.push(pl)
          }
          maxPlanetRadius = maxR
        }
      }
      cachedHighlightSets = null
      state = next
      motionPauseScope = nextPauseScope
      hasUnpausedMotion = computeHasUnpausedMotion(state.universe, sysClockKeyById, motionPauseScope)
      recomputePositions()
      requestFrame()
    }

    function resize(
      width: number,
      height: number,
      nextDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
    ): void {
      const safeW = Math.max(0, Math.round(width))
      const safeH = Math.max(0, Math.round(height))
      const safeDpr = Math.max(1, Math.min(3, nextDpr))
      if (safeW === viewport.width && safeH === viewport.height && safeDpr === dpr) return

      viewport = { width: safeW, height: safeH }
      dpr = safeDpr
      thumbnailStore.setDpr(safeDpr)
      canvas.width = Math.round(safeW * safeDpr)
      canvas.height = Math.round(safeH * safeDpr)
      requestFrame()
    }

    function getCamera(): CameraState {
      return { ...camera }
    }

    function getViewport(): ViewportSize {
      return { ...viewport }
    }

    function setLeftInset(px: number): void {
      const next = normalizeLeftInset(px)
      if (next === leftInset) return
      leftInset = next
      requestFrame()
    }

    function getMinZoom(): number {
      return computeMinZoom(state.universe.bounds, viewport, DEFAULT_FIT_PADDING, leftInset)
    }

    function getPositions(): EvaluatedUniversePositions {
      return lastPositions
    }

    function getOrbitalTime(): number {
      return masterTime
    }

    function getTargetWorldPosition(target: UniverseFocusTarget): WorldPoint | null {
      const existing = resolveTargetWorldPosition(target, lastPositions)
      if (existing || target.kind !== 'planet') return existing
      const pl = state.universe.planets.find(p => p.id === target.id)
      if (!pl) return null
      const pTime =
        masterTime - (planetOrbitPauseOffsets.get(planetOrbitKey(pl, sysClockKeyById.get(pl.systemId))) ?? 0)
      return evaluatePlanetPosition(pl, pTime, lastPositions.stars, lastPositions.systems, lastPositions.nodes)
    }

    function setCameraImmediate(target: CameraState): void {
      cameraSprings = null
      flyToTrackTarget = null
      flyToElapsedSec = 0
      camera = { ...target }
      currentLod = resolveLodTier(camera.zoom, currentLod)
      requestFrame()
    }

    function animateCameraTo(target: CameraState, trackTarget: UniverseFocusTarget | null = null): void {
      flyToTrackTarget = trackTarget
      flyToElapsedSec = 0
      cameraSprings = {
        x: { value: camera.x, target: target.x, velocity: cameraSprings?.x.velocity ?? 0 },
        y: { value: camera.y, target: target.y, velocity: cameraSprings?.y.velocity ?? 0 },
        zoom: { value: camera.zoom, target: target.zoom, velocity: cameraSprings?.zoom.velocity ?? 0 }
      }
      requestFrame()
    }

    function cancelCameraAnimation(): void {
      cameraSprings = null
      flyToTrackTarget = null
      flyToElapsedSec = 0
    }

    function isRunning(): boolean {
      return rafId !== null
    }

    function requestFrame(): void {
      if (destroyed) return
      dirty = true
      if (rafId === null) {
        lastFrameTime = 0
        rafId = requestAnimationFrame(tick)
      }
    }

    function destroy(): void {
      destroyed = true
      if (rafId !== null) {
        cancelAnimationFrame(rafId)
        rafId = null
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange)
      }
      thumbnailStore.reset()
    }

    function isOrbitalClockActive(): boolean {
      return (
        state.motionEnabled &&
        !state.pausedByOverlay &&
        !documentHidden &&
        state.universe.totalResourceCount > 0 &&
        hasUnpausedMotion
      )
    }

    function hasTransientAnimation(): boolean {
      return cameraSprings !== null || transitionProgress < 1 || focusProgress < 1
    }

    function computeActiveTransitionOffsets(): ReadonlyMap<string, WorldPoint> | undefined {
      if (transitionProgress >= 1 || transitionDeltas.size === 0) return undefined
      const weight = 1 - easeOutCubic(transitionProgress)
      if (weight <= 0.001) return undefined
      const active = new Map<string, WorldPoint>()
      for (const [key, delta] of transitionDeltas) {
        active.set(key, { x: delta.x * weight, y: delta.y * weight })
      }
      return active
    }

    function computeViewBounds(cam: CameraState, vp: ViewportSize): ViewWorldBounds {
      const halfW = (vp.width * 0.5) / cam.zoom
      const halfH = (vp.height * 0.5) / cam.zoom
      return {
        minX: cam.x - halfW,
        maxX: cam.x + halfW,
        minY: cam.y - halfH,
        maxY: cam.y + halfH
      }
    }

    function computeVisibleSystemIds(
      uni: RenderUniverse,
      pos: EvaluatedUniversePositions,
      viewBounds: ViewWorldBounds
    ): Set<number> {
      const visible = new Set<number>()
      for (const sys of uni.systems) {
        const sp = pos.systems.get(sys.id)
        if (!sp) continue
        const pad = sys.boundingRadius + 60
        if (
          sp.x + pad >= viewBounds.minX &&
          sp.x - pad <= viewBounds.maxX &&
          sp.y + pad >= viewBounds.minY &&
          sp.y - pad <= viewBounds.maxY
        ) {
          visible.add(sys.id)
        }
      }
      return visible
    }

    function recomputePositions(): void {
      const clocks = buildClockState()
      const transitionOffsets = computeActiveTransitionOffsets()
      const canCullByViewport = viewport.width > 0 && viewport.height > 0 && transitionProgress >= 1
      // 宏观（macro）LOD 统一跳过普通行星与彗星的开普勒轨道求值，改由恒星星尘与外环星尘带表达；
      // 中观/微观（meso/micro）仅对与视口相交的已加载星系求值。
      const skipMacroBodies =
        (currentLod === 'macro' || maxPlanetRadius * 2 * camera.zoom < MACRO_PLANET_CULL_MIN_DIAMETER_PX) &&
        transitionProgress >= 1

      if (!canCullByViewport && !skipMacroBodies) {
        lastVisibleSystemIds = null
        lastPositions = evaluateUniversePositions(state.universe, clocks, transitionOffsets, { reuseBuffers: true })
        return
      }

      const includedPlanetIds = new Set<string>(state.searchPreviewIds)
      const includedCometIds = new Set<string>(state.searchPreviewIds)
      for (const t of [state.focusedTarget, state.hoveredTarget, flyToTrackTarget]) {
        if (!t) continue
        if (t.kind === 'planet') includedPlanetIds.add(t.id)
        else if (t.kind === 'comet') includedCometIds.add(t.id)
      }

      if (canCullByViewport) {
        // 先求值星系/恒星算出视口 visibleSystemIds，跳过屏外整星系的行星运动学计算
        const coarse = evaluateUniversePositions(state.universe, clocks, transitionOffsets, {
          systemsAndStarsOnly: true,
          reuseBuffers: true
        })
        const vis = computeVisibleSystemIds(state.universe, coarse, computeViewBounds(camera, viewport))
        lastVisibleSystemIds = vis
        lastPositions = evaluateUniversePositions(state.universe, clocks, transitionOffsets, {
          skipPlanets: skipMacroBodies,
          skipComets: skipMacroBodies,
          visibleSystemIds: vis,
          includedPlanetIds,
          includedCometIds,
          precomputedSystems: coarse.systems,
          precomputedStars: coarse.stars,
          precomputedNodes: coarse.nodes,
          reuseBuffers: true
        })
        return
      }

      lastVisibleSystemIds = null
      lastPositions = evaluateUniversePositions(state.universe, clocks, undefined, {
        skipPlanets: true,
        skipComets: true,
        includedPlanetIds,
        includedCometIds,
        reuseBuffers: true
      })
    }

    const tick = (now: number) => {
      rafId = null
      if (destroyed) return

      const dtSec = lastFrameTime > 0 ? Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000)) : 1 / 60
      lastFrameTime = now

      let needsAnotherFrame = false

      // 1. 连续公转主时钟 + 局部悬停/聚焦稀疏 pauseOffsets 推进
      if (isOrbitalClockActive()) {
        masterTime += dtSec
        if (motionPauseScope.pauseGalactic) {
          galacticPauseOffset += dtSec
        }
        for (const key of motionPauseScope.pausedSystemCoreKeys) {
          systemCorePauseOffsets.set(key, (systemCorePauseOffsets.get(key) ?? 0) + dtSec)
        }
        for (const key of motionPauseScope.pausedNodeKeys) {
          nodePauseOffsets.set(key, (nodePauseOffsets.get(key) ?? 0) + dtSec)
        }
        for (const key of motionPauseScope.pausedPlanetOrbitKeys) {
          planetOrbitPauseOffsets.set(key, (planetOrbitPauseOffsets.get(key) ?? 0) + dtSec)
        }
        for (const id of motionPauseScope.pausedCometIds) {
          cometPauseOffsets.set(id, (cometPauseOffsets.get(id) ?? 0) + dtSec)
        }
        dirty = true
        needsAnotherFrame = true
      }

      // 2. 拓扑变更 ~400ms 位移弹簧衰减
      if (transitionProgress < 1) {
        transitionProgress = stepLinearProgress(transitionProgress, dtSec, TRANSITION_DURATION_SEC)
        if (transitionProgress >= 1) {
          transitionDeltas.clear()
        } else {
          needsAnotherFrame = true
        }
        dirty = true
      }

      // 3. 聚焦 300ms 渐显进度
      if (focusProgress < 1) {
        focusProgress = stepLinearProgress(focusProgress, dtSec, FOCUS_FADE_DURATION_SEC)
        dirty = true
        if (focusProgress < 1) needsAnotherFrame = true
      }

      // 重算实时天体坐标（供动态飞镜跟踪与本帧绘制共用）
      recomputePositions()

      // 4. 相机飞镜/缩放弹簧（飞镜期间动态追踪运动中的天体目标，0.85s 后释放追踪仅保留弹簧平滑收敛）
      if (cameraSprings) {
        if (flyToTrackTarget) {
          flyToElapsedSec += dtSec
          if (flyToElapsedSec >= FLY_TO_TRACK_MAX_SEC) {
            flyToTrackTarget = null
          } else {
            const liveTarget = resolveTargetWorldPosition(flyToTrackTarget, lastPositions)
            if (liveTarget) {
              cameraSprings.x.target = applyLeftInsetToCameraX(liveTarget.x, cameraSprings.zoom.target, leftInset)
              cameraSprings.y.target = liveTarget.y
            }
          }
        }
        const ax = stepSpring(cameraSprings.x, dtSec, 220, 26, 0.25)
        const ay = stepSpring(cameraSprings.y, dtSec, 220, 26, 0.25)
        const az = stepSpring(cameraSprings.zoom, dtSec, 220, 26, 0.0005)
        camera = {
          x: cameraSprings.x.value,
          y: cameraSprings.y.value,
          zoom: cameraSprings.zoom.value
        }
        currentLod = resolveLodTier(camera.zoom, currentLod)
        dirty = true
        if (ax || ay || az) {
          needsAnotherFrame = true
        } else {
          cameraSprings = null
          flyToTrackTarget = null
          flyToElapsedSec = 0
        }
      }

      if (dirty) {
        dirty = false
        draw()
        onFrame?.(getCamera(), getViewport(), lastPositions)
      }

      if (needsAnotherFrame || isOrbitalClockActive() || hasTransientAnimation()) {
        rafId = requestAnimationFrame(tick)
      } else {
        lastFrameTime = 0
      }
    }

    function getOrRequestThumbnail(baseUrl: string, screenDiameter: number): HTMLImageElement | null {
      return thumbnailStore.getOrRequest(baseUrl, screenDiameter)
    }

    function draw(): void {
      if (!ctx || viewport.width <= 0 || viewport.height <= 0) return
      thumbnailStore.beginFrame()

      const { width, height } = viewport
      const palette = MAP_PALETTES[theme]
      const cam = camera
      const z = cam.zoom
      const lod = currentLod
      const uni = state.universe
      const pos = lastPositions
      const canHoverOrbit = canHoverPlanetOrbits(z, lod)
      let hl = cachedHighlightSets
      if (hl === null || cachedHighlightLod !== lod || cachedHighlightCanHoverOrbit !== canHoverOrbit) {
        hl = __highlightInternals.buildHighlightSets(state, lod, z)
        cachedHighlightSets = hl
        cachedHighlightLod = lod
        cachedHighlightCanHoverOrbit = canHoverOrbit
      }
      const focusAlpha = easeOutCubic(focusProgress)

      // 视口世界坐标包围盒（用于两级视锥裁剪）
      const viewBounds = computeViewBounds(cam, viewport)
      const visibleSystemIds = lastVisibleSystemIds ?? computeVisibleSystemIds(uni, pos, viewBounds)

      const starById = cachedStarById
      drawScratch.visibleStars.length = 0
      drawScratch.visiblePlanets.length = 0
      drawScratch.visibleComets.length = 0
      const visibleStars = drawScratch.visibleStars
      const visiblePlanets = drawScratch.visiblePlanets
      const visibleComets = drawScratch.visibleComets
      for (const sysId of visibleSystemIds) {
        const sysStars = cachedStarsBySystem.get(sysId)
        if (sysStars) {
          for (let i = 0; i < sysStars.length; i++) {
            const s = sysStars[i]!
            const p = pos.stars.get(s.id)
            if (!p) continue
            const pad = Math.max(s.radius, 14 / z) + 40 / z
            if (
              p.x + pad >= viewBounds.minX &&
              p.x - pad <= viewBounds.maxX &&
              p.y + pad >= viewBounds.minY &&
              p.y - pad <= viewBounds.maxY
            ) {
              visibleStars.push(s)
            }
          }
        }
        if (lod !== 'macro' && pos.planets.size > 0) {
          const sysPlanets = cachedPlanetsBySystem.get(sysId)
          if (sysPlanets) {
            for (let i = 0; i < sysPlanets.length; i++) {
              const pl = sysPlanets[i]!
              const p = pos.planets.get(pl.id)
              if (!p) continue
              const pad = Math.max(pl.radius + 22, 30) + 24 / z
              if (
                p.x + pad >= viewBounds.minX &&
                p.x - pad <= viewBounds.maxX &&
                p.y + pad >= viewBounds.minY &&
                p.y - pad <= viewBounds.maxY
              ) {
                visiblePlanets.push(pl)
              }
            }
          }
        }
      }

      if (lod === 'macro' && pos.planets.size > 0) {
        for (const [plId, p] of pos.planets) {
          const pl = cachedPlanetById.get(plId)
          if (!pl) continue
          const pad = Math.max(pl.radius + 22, 30) + 24 / z
          if (
            p.x + pad >= viewBounds.minX &&
            p.x - pad <= viewBounds.maxX &&
            p.y + pad >= viewBounds.minY &&
            p.y - pad <= viewBounds.maxY
          ) {
            visiblePlanets.push(pl)
          }
        }
      }

      for (const cm of uni.comets) {
        const p = pos.comets.get(cm.id)
        if (!p) continue
        const pad = cm.radius * 14.0 + 24 / z
        if (
          p.x + pad >= viewBounds.minX &&
          p.x - pad <= viewBounds.maxX &&
          p.y + pad >= viewBounds.minY &&
          p.y - pad <= viewBounds.maxY
        ) {
          visibleComets.push(cm)
        }
      }

      ctx.save()
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.fillStyle = palette.background
      ctx.fillRect(0, 0, width, height)

      ctx.save()
      ctx.translate(width * 0.5 - cam.x * z, height * 0.5 - cam.y * z)
      ctx.scale(z, z)

      drawSpiralBackground(ctx, theme, palette, uni, z, masterTime, galacticPauseOffset, viewBounds)
      drawOuterCometDustBand(ctx, theme, palette, uni, z, masterTime, galacticPauseOffset, viewBounds)
      drawHierarchyStructure(ctx, palette, pos, z, lod, hl, viewBounds, visibleSystemIds, hierarchyStructure)
      drawHighlightedCometOrbits(ctx, palette, uni, z, focusAlpha, hl.highlightedCometOrbits)
      drawHighlightedPlanetOrbits(
        ctx,
        theme,
        palette,
        uni,
        pos,
        starById,
        z,
        lod,
        focusAlpha,
        hl,
        state.hoveredOrbitPlanetId,
        sysClockKeyById
      )
      drawGravityLinks(ctx, theme, palette, uni, pos, starById, z, lod, focusAlpha, hl)
      // 宏观 LOD 绘制恒星能量晕与确定性星尘粒子，替代逐颗行星渲染
      if (lod === 'macro') {
        drawMacroStarDustAndHalos(ctx, theme, z, visibleStars, pos, hl)
      }
      // 原子层级：恒星层（含两层同心几何光晕）整体在下，行星/彗星层（含行星环/卫星）整体在上
      drawStars(ctx, theme, palette, z, lod, visibleStars, pos, hl, state.searchPreviewIds)
      drawCometsAndPlanets(
        ctx,
        theme,
        palette,
        z,
        lod,
        masterTime,
        visiblePlanets,
        visibleComets,
        starById,
        pos,
        hl,
        state.searchPreviewIds,
        getOrRequestThumbnail
      )

      ctx.restore() // 退出世界变换，进入屏幕空间标签绘制

      drawUniverseLabels(ctx, {
        theme,
        palette,
        camera: cam,
        viewport,
        lod,
        state,
        visibleStars,
        visiblePlanets,
        visibleComets,
        positions: pos,
        hl
      })
      thumbnailStore.flush()

      ctx.restore()
    }

    return {
      setTheme,
      setState,
      resize,
      setLeftInset,
      getCamera,
      getViewport,
      getMinZoom,
      getLod: () => currentLod,
      getPositions,
      getOrbitalTime,
      getTargetWorldPosition,
      setCameraImmediate,
      animateCameraTo,
      cancelCameraAnimation,
      isRunning,
      requestFrame,
      destroy
    }
  })
