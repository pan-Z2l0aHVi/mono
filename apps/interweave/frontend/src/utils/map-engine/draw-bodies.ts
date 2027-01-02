import { hashString32, hashUnitByte } from './hash'
import { planetOrbitKey } from './kinematics'
import {
  computeMicroPlanetRingMetrics,
  computeSpiralStrokeMetrics,
  FOCUS_DIM_ALPHAS,
  MACRO_PLANET_CULL_MIN_DIAMETER_PX,
  SPIRAL_ARMS,
  SPIRAL_R0,
  spiralRadius,
  spiralTForRadius,
  type HighlightSets,
  type ViewWorldBounds
} from './metrics'
import { getKindColorSpec, getNodeColorSpec, hexToRgba, type CanvasThemePalette } from './palette'
import type {
  EvaluatedUniversePositions,
  LodTier,
  MapTheme,
  RenderComet,
  RenderPlanet,
  RenderStar,
  RenderStarNode,
  RenderUniverse
} from './types'

export type ThumbnailLoader = (baseUrl: string, screenDiameter: number) => HTMLImageElement | null

export interface HierarchyOrbitRing {
  parentId: string
  childIds: string[]
  systemId: number
  radius: number
}

export interface HierarchyBarycenter {
  id: string
  systemId: number
  extent: number
  isRoot: boolean
}

export interface HierarchyLink {
  parentId: string
  leftId: string
  rightId: string
  systemId: number
  isRoot: boolean
}

export interface HierarchyRenderStructure {
  rings: readonly HierarchyOrbitRing[]
  barycenters: readonly HierarchyBarycenter[]
  links: readonly HierarchyLink[]
}

export interface HierarchyNodeIndex {
  byId: Map<string, RenderStarNode>
  leafIdByStarId: Map<string, string>
}

const EMPTY_HIERARCHY_STRUCTURE: HierarchyRenderStructure = { rings: [], barycenters: [], links: [] }

const hierarchyNodeIndexCache = new WeakMap<readonly RenderStarNode[], HierarchyNodeIndex>()

export function getHierarchyNodeIndex(nodes: readonly RenderStarNode[] | undefined): HierarchyNodeIndex | null {
  if (!nodes || nodes.length === 0) return null
  let index = hierarchyNodeIndexCache.get(nodes)
  if (!index) {
    const byId = new Map<string, RenderStarNode>()
    const leafIdByStarId = new Map<string, string>()
    for (const node of nodes) {
      byId.set(node.id, node)
      if (node.kind === 'leaf' && node.starId) leafIdByStarId.set(node.starId, node.id)
    }
    index = { byId, leafIdByStarId }
    hierarchyNodeIndexCache.set(nodes, index)
  }
  return index
}

function isSameOrbitRadius(a: number, b: number): boolean {
  return Math.abs(a - b) <= Math.max(1e-6, Math.max(a, b) * 1e-4)
}

/**
 * 从层级节点树提取可绘制的轨道环与质心标记描述（每个宇宙拓扑只构建一次）：
 * - 每个非根节点相对父节点质心绕转，其轨道半径由 localX/localY 模长决定；
 * - 等质量兄弟节点轨道半径重合时合并为同一圆环，并保留全部 childIds 供聚焦高亮；
 * - 内部 cluster 节点的质心标记以求值时的 parent 节点位置为准。
 */
export function buildHierarchyRenderStructure(universe: RenderUniverse): HierarchyRenderStructure {
  const nodes = universe.nodes
  if (!nodes || nodes.length === 0) return EMPTY_HIERARCHY_STRUCTURE

  const nodeById = getHierarchyNodeIndex(nodes)!.byId

  const ringsByParent = new Map<string, HierarchyOrbitRing[]>()
  const rings: HierarchyOrbitRing[] = []
  for (const node of nodes) {
    if (!node.parentId) continue
    const parent = nodeById.get(node.parentId)
    if (!parent || parent.kind !== 'cluster') continue
    const radius = Math.hypot(node.localX, node.localY)
    if (!Number.isFinite(radius) || radius <= 1e-6) continue
    let parentRings = ringsByParent.get(parent.id)
    if (!parentRings) {
      parentRings = []
      ringsByParent.set(parent.id, parentRings)
    }
    const existing = parentRings.find(ring => isSameOrbitRadius(ring.radius, radius))
    if (existing) {
      if (!existing.childIds.includes(node.id)) existing.childIds.push(node.id)
      continue
    }
    const ring: HierarchyOrbitRing = {
      parentId: parent.id,
      childIds: [node.id],
      systemId: node.systemId,
      radius
    }
    parentRings.push(ring)
    rings.push(ring)
  }

  const barycenters: HierarchyBarycenter[] = []
  const links: HierarchyLink[] = []
  for (const node of nodes) {
    if (node.kind !== 'cluster') continue
    const isRoot = !node.parentId
    if (node.leftId && node.rightId && nodeById.has(node.leftId) && nodeById.has(node.rightId)) {
      links.push({
        parentId: node.id,
        leftId: node.leftId,
        rightId: node.rightId,
        systemId: node.systemId,
        isRoot
      })
    }
    const parentRings = ringsByParent.get(node.id)
    let extent = 0
    if (parentRings) {
      for (const ring of parentRings) {
        if (ring.radius > extent) extent = ring.radius
      }
    }
    if (extent <= 0) extent = node.envelopeRadius
    barycenters.push({ id: node.id, systemId: node.systemId, extent, isRoot })
  }

  return { rings, barycenters, links }
}

const HIERARCHY_RING_MIN_SCREEN_RADIUS = 8
const HIERARCHY_ACTIVE_RING_MIN_SCREEN_RADIUS = 2.5
const HIERARCHY_LINK_ROOT_WIDTH = 0.9
const HIERARCHY_LINK_CHILD_WIDTH = 0.7
const HIERARCHY_LINK_ROOT_DASH = 4
const HIERARCHY_LINK_CHILD_DASH = 2
const HIERARCHY_LINK_DASH_GAP = 4
const HIERARCHY_LINK_ACTIVE_MIN_SCREEN_LENGTH = 1
const HIERARCHY_ROOT_TICK_SCREEN_LENGTH = 6.5
const HIERARCHY_CHILD_TICK_SCREEN_LENGTH = 3.6
const HIERARCHY_ROOT_DOT_SCREEN_RADIUS = 2.2
const HIERARCHY_IDLE_GUIDE_ALPHA = 0.55

/**
 * 层级轨道环、子树质心连线与质心标记：
 * - 常态仅在 meso / micro 低调绘制轨道环与质心十字，不绘制子树连线，避免双重参考线干扰视线；
 * - 悬停 / 聚焦恒星、行星或共现边时才显示子树质心虚线并高亮祖先路径与 LCA 分支；
 * - 同样式路径合批，并做屏幕半径/线段长度与视口 AABB 裁剪，控制 10k 场景开销。
 */
export function drawHierarchyStructure(
  ctx: CanvasRenderingContext2D,
  palette: CanvasThemePalette,
  positions: EvaluatedUniversePositions,
  zoom: number,
  lod: LodTier,
  hl: HighlightSets,
  viewBounds: ViewWorldBounds,
  visibleSystemIds: ReadonlySet<number>,
  structure: HierarchyRenderStructure
): void {
  const nodePositions = positions.nodes
  if (!nodePositions || nodePositions.size === 0) return
  if (structure.rings.length === 0 && structure.barycenters.length === 0 && structure.links.length === 0) return

  const safeZoom = Math.max(1e-4, zoom)
  const activeNodeIds = hl.highlightedNodeIds
  const hasActiveNodes = !!activeNodeIds && activeNodeIds.size > 0
  const dimmed = hl.hasActive
  const idleGuideAlpha = dimmed ? FOCUS_DIM_ALPHAS.orbit : HIERARCHY_IDLE_GUIDE_ALPHA
  const ringLineWidthFor = (active: boolean) =>
    (active ? 1.35 : lod === 'micro' ? 0.8 : 0.7) / Math.max(0.45, Math.sqrt(safeZoom))

  ctx.save()

  const drawLinks = (root: boolean) => {
    if (!hasActiveNodes) return
    let count = 0
    ctx.beginPath()
    for (const link of structure.links) {
      if (link.isRoot !== root) continue
      if (!visibleSystemIds.has(link.systemId)) continue
      const isActive = activeNodeIds ? activeNodeIds.has(link.parentId) : false
      if (!isActive) continue
      const a = nodePositions.get(link.leftId)
      const b = nodePositions.get(link.rightId)
      if (!a || !b) continue
      const minX = Math.min(a.x, b.x)
      const maxX = Math.max(a.x, b.x)
      const minY = Math.min(a.y, b.y)
      const maxY = Math.max(a.y, b.y)
      if (maxX < viewBounds.minX || minX > viewBounds.maxX || maxY < viewBounds.minY || minY > viewBounds.maxY) {
        continue
      }
      const lengthPx = Math.hypot(b.x - a.x, b.y - a.y) * safeZoom
      if (lengthPx < HIERARCHY_LINK_ACTIVE_MIN_SCREEN_LENGTH) continue
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      count++
    }
    if (count === 0) return
    ctx.lineCap = 'round'
    ctx.strokeStyle = palette.hierarchyLinkActive
    ctx.lineWidth = (root ? HIERARCHY_LINK_ROOT_WIDTH : HIERARCHY_LINK_CHILD_WIDTH) / safeZoom
    const dash = root ? HIERARCHY_LINK_ROOT_DASH : HIERARCHY_LINK_CHILD_DASH
    ctx.setLineDash([dash / safeZoom, HIERARCHY_LINK_DASH_GAP / safeZoom])
    ctx.globalAlpha = 1
    ctx.stroke()
    ctx.setLineDash([])
  }

  const drawRings = (active: boolean) => {
    if (!active && lod === 'macro') return
    if (active && !hasActiveNodes) return
    let count = 0
    ctx.beginPath()
    for (const ring of structure.rings) {
      if (!visibleSystemIds.has(ring.systemId)) continue
      const isActive = activeNodeIds ? ring.childIds.some(id => activeNodeIds.has(id)) : false
      if (isActive !== active) continue
      const screenRadius = ring.radius * safeZoom
      if (screenRadius < (active ? HIERARCHY_ACTIVE_RING_MIN_SCREEN_RADIUS : HIERARCHY_RING_MIN_SCREEN_RADIUS)) {
        continue
      }
      const center = nodePositions.get(ring.parentId)
      if (!center) continue
      const r = ring.radius
      if (
        center.x + r < viewBounds.minX ||
        center.x - r > viewBounds.maxX ||
        center.y + r < viewBounds.minY ||
        center.y - r > viewBounds.maxY
      ) {
        continue
      }
      ctx.moveTo(center.x + r, center.y)
      ctx.arc(center.x, center.y, r, 0, Math.PI * 2)
      count++
    }
    if (count === 0) return
    ctx.lineCap = 'butt'
    ctx.strokeStyle = active ? palette.hierarchyOrbitActive : palette.hierarchyOrbit
    ctx.lineWidth = ringLineWidthFor(active)
    ctx.globalAlpha = active ? 1 : idleGuideAlpha
    ctx.stroke()
  }

  const drawBarycenters = (active: boolean, root: boolean) => {
    if (!active && lod === 'macro') return
    if (active && !hasActiveNodes) return
    let count = 0
    const dotPts: number[] = []
    ctx.beginPath()
    for (const marker of structure.barycenters) {
      if (marker.isRoot !== root) continue
      if (!visibleSystemIds.has(marker.systemId)) continue
      const isActive = activeNodeIds?.has(marker.id) ?? false
      if (isActive !== active) continue
      if (!active) {
        if (marker.extent * safeZoom < HIERARCHY_RING_MIN_SCREEN_RADIUS) continue
      }
      const center = nodePositions.get(marker.id)
      if (!center) continue
      const tick = (root ? HIERARCHY_ROOT_TICK_SCREEN_LENGTH : HIERARCHY_CHILD_TICK_SCREEN_LENGTH) / safeZoom
      if (
        center.x + tick < viewBounds.minX ||
        center.x - tick > viewBounds.maxX ||
        center.y + tick < viewBounds.minY ||
        center.y - tick > viewBounds.maxY
      ) {
        continue
      }
      ctx.moveTo(center.x - tick, center.y)
      ctx.lineTo(center.x + tick, center.y)
      ctx.moveTo(center.x, center.y - tick)
      ctx.lineTo(center.x, center.y + tick)
      if (root) dotPts.push(center.x, center.y)
      count++
    }
    if (count === 0) return
    ctx.lineCap = 'butt'
    ctx.strokeStyle = active
      ? root
        ? palette.hierarchyBarycenterRootActive
        : palette.hierarchyBarycenterActive
      : root
        ? palette.hierarchyBarycenterRoot
        : palette.hierarchyBarycenter
    ctx.lineWidth = (root ? (active ? 1.35 : 1.2) : active ? 1.05 : 0.9) / safeZoom
    ctx.globalAlpha = active ? 1 : idleGuideAlpha
    ctx.stroke()

    if (root && dotPts.length > 0) {
      const dotR = HIERARCHY_ROOT_DOT_SCREEN_RADIUS / safeZoom
      ctx.fillStyle = palette.hierarchyBarycenterDot
      ctx.beginPath()
      for (let i = 0; i < dotPts.length; i += 2) {
        const x = dotPts[i]!
        const y = dotPts[i + 1]!
        ctx.moveTo(x + dotR, y)
        ctx.arc(x, y, dotR, 0, Math.PI * 2)
      }
      ctx.fill()
    }
  }

  drawLinks(false)
  drawLinks(true)
  drawRings(false)
  if (hasActiveNodes) drawRings(true)
  drawBarycenters(false, false)
  drawBarycenters(false, true)
  if (hasActiveNodes) {
    drawBarycenters(true, false)
    drawBarycenters(true, true)
  }
  ctx.restore()
}

function drawKindGlyph(ctx: CanvasRenderingContext2D, kind: string, x: number, y: number, r: number, color: string) {
  const s = r * 0.45
  ctx.save()
  ctx.strokeStyle = color
  ctx.fillStyle = color
  ctx.lineWidth = Math.max(1.2, r * 0.12)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  if (kind === 'image') {
    ctx.strokeRect(x - s, y - s * 0.8, s * 2, s * 1.6)
    ctx.beginPath()
    ctx.moveTo(x - s * 0.75, y + s * 0.55)
    ctx.lineTo(x - s * 0.15, y - s * 0.1)
    ctx.lineTo(x + s * 0.25, y + s * 0.25)
    ctx.lineTo(x + s * 0.75, y - s * 0.25)
    ctx.stroke()
  } else if (kind === 'video') {
    ctx.beginPath()
    ctx.moveTo(x - s * 0.55, y - s * 0.75)
    ctx.lineTo(x + s * 0.75, y)
    ctx.lineTo(x - s * 0.55, y + s * 0.75)
    ctx.closePath()
    ctx.fill()
  } else if (kind === 'audio') {
    ctx.beginPath()
    ctx.moveTo(x - s * 0.2, y + s * 0.5)
    ctx.lineTo(x - s * 0.2, y - s * 0.7)
    ctx.lineTo(x + s * 0.65, y - s * 0.5)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(x - s * 0.45, y + s * 0.5, s * 0.3, 0, Math.PI * 2)
    ctx.fill()
  } else if (kind === 'web') {
    ctx.beginPath()
    ctx.arc(x, y, s * 0.85, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(x - s * 0.85, y)
    ctx.lineTo(x + s * 0.85, y)
    ctx.stroke()
  } else {
    ctx.beginPath()
    ctx.moveTo(x - s * 0.65, y - s * 0.45)
    ctx.lineTo(x + s * 0.65, y - s * 0.45)
    ctx.moveTo(x - s * 0.65, y)
    ctx.lineTo(x + s * 0.65, y)
    ctx.moveTo(x - s * 0.65, y + s * 0.45)
    ctx.lineTo(x + s * 0.3, y + s * 0.45)
    ctx.stroke()
  }
  ctx.restore()
}

function drawPlanetMoonsLayer(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  planetId: string,
  ringColor: string,
  moonColor: string,
  t: number,
  zoom: number,
  layer: 'back' | 'front'
): void {
  if (r * zoom < 6.5) return
  const h = hashString32(planetId)
  // 有环带、0/1/2/3 颗卫星概率严格等分（各 0.2）：0=环带，1=0卫星，2=1卫星，3=2卫星，4=3卫星
  const bucket = h % 5
  const moonCount = bucket >= 2 ? bucket - 1 : 0
  if (moonCount === 0) return

  for (let m = 0; m < moonCount; m++) {
    const rx = r * (1.36 + m * 0.22) + hashUnitByte(h, (m * 8) % 24) * r * 0.1
    const ry = rx * (0.42 + hashUnitByte(h, (m * 7 + 3) % 24) * 0.48)
    const orbitTilt = hashUnitByte(h, (m * 11 + 5) % 24) * Math.PI
    const dir = (h & (1 << (m + 1))) === 0 ? 1 : -1
    const moonSpeed = dir * (0.75 + hashUnitByte(h, (m * 6 + 4) % 24) * 0.9)
    const moonAngle = (m * Math.PI * 2) / moonCount + hashUnitByte(h, 4) * Math.PI + moonSpeed * t
    const isFront = Math.sin(moonAngle) >= 0

    // 轨道按前后半弧分层绘制：背面弧 (π..2π) 在行星之后，正面弧 (0..π) 在行星之前
    ctx.save()
    ctx.strokeStyle = ringColor
    ctx.globalAlpha *= layer === 'front' ? 0.22 : 0.11
    ctx.lineWidth = 0.6
    ctx.setLineDash([2.2, 3.2])
    ctx.beginPath()
    ctx.ellipse(x, y, rx, ry, orbitTilt, layer === 'back' ? Math.PI : 0, layer === 'back' ? Math.PI * 2 : Math.PI)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.restore()

    if ((layer === 'front') !== isFront) continue

    const lx = Math.cos(moonAngle) * rx
    const ly = Math.sin(moonAngle) * ry
    const cosT = Math.cos(orbitTilt)
    const sinT = Math.sin(orbitTilt)
    const mx = x + lx * cosT - ly * sinT
    const my = y + lx * sinT + ly * cosT
    const moonR = Math.max(1.4, r * (0.13 - m * 0.01))

    ctx.save()
    ctx.fillStyle = moonColor
    ctx.beginPath()
    ctx.arc(mx, my, moonR, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = 'rgba(255, 255, 255, 0.42)'
    ctx.beginPath()
    ctx.arc(mx - moonR * 0.26, my - moonR * 0.26, moonR * 0.4, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = ringColor
    ctx.globalAlpha *= 0.68
    ctx.lineWidth = 0.55
    ctx.beginPath()
    ctx.arc(mx, my, moonR, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }
}

function drawPlanetRingTopDown(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  h: number,
  ringColor: string
): void {
  // 俯视图同心行星环（与行星俯视自转视角一致）：完整 360° 圆环位于行星外围，保留卡西尼环缝与外 A 环层次
  const innerR = r * 1.22
  const outerR = r * (1.66 + hashUnitByte(h, 16) * 0.12)

  ctx.save()
  ctx.translate(x, y)

  if (typeof ctx.createRadialGradient === 'function') {
    const grad = ctx.createRadialGradient(0, 0, innerR, 0, 0, outerR)
    grad.addColorStop(0, 'rgba(255, 255, 255, 0)')
    grad.addColorStop(0.1, hexToRgba(ringColor, 0.25))
    grad.addColorStop(0.28, hexToRgba(ringColor, 0.72))
    grad.addColorStop(0.48, hexToRgba(ringColor, 0.6))
    // 卡西尼环缝
    grad.addColorStop(0.55, 'rgba(255, 255, 255, 0)')
    grad.addColorStop(0.61, 'rgba(255, 255, 255, 0)')
    // 外 A 环
    grad.addColorStop(0.68, hexToRgba(ringColor, 0.48))
    grad.addColorStop(0.86, hexToRgba(ringColor, 0.3))
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)')

    ctx.globalAlpha *= 0.62
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.arc(0, 0, outerR, 0, Math.PI * 2)
    ctx.arc(0, 0, innerR, Math.PI * 2, 0, true)
    ctx.closePath()
    ctx.fill()

    ctx.globalAlpha *= 0.75
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.36)'
    ctx.lineWidth = Math.max(0.8, (outerR - innerR) * 0.09)
    ctx.beginPath()
    ctx.arc(0, 0, innerR + (outerR - innerR) * 0.32, 0, Math.PI * 2)
    ctx.stroke()
  } else {
    ctx.strokeStyle = ringColor
    ctx.globalAlpha *= 0.45
    ctx.lineWidth = Math.max(1.4, r * 0.15)
    ctx.beginPath()
    ctx.arc(0, 0, (innerR + outerR) * 0.5, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.restore()
}

function drawPlanetDecorBack(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  planetId: string,
  ringColor: string,
  moonColor: string,
  t: number,
  zoom: number
): void {
  if (r * zoom < 5) return
  const h = hashString32(planetId)
  if (h % 5 === 0) {
    drawPlanetRingTopDown(ctx, x, y, r, h, ringColor)
    return
  }

  drawPlanetMoonsLayer(ctx, x, y, r, planetId, ringColor, moonColor, t, zoom, 'back')
}

function drawPlanetDecorFront(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  planetId: string,
  ringColor: string,
  moonColor: string,
  t: number,
  zoom: number
): void {
  if (r * zoom < 5) return
  const h = hashString32(planetId)
  if (h % 5 === 0) {
    // 俯视图行星环已完整绘制于背面层，正面不再覆盖行星本体
    return
  }
  drawPlanetMoonsLayer(ctx, x, y, r, planetId, ringColor, moonColor, t, zoom, 'front')
}

interface PlanetSpriteAtlas {
  shade: HTMLCanvasElement
  spinBase: HTMLCanvasElement
  spinBanded: HTMLCanvasElement
}

const PLANET_SPRITE_SIZE = 128
let planetSpritesInitAttempted = false
let planetSpritesCache: PlanetSpriteAtlas | null = null

function createOffscreenCanvas2D(size: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null
  try {
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const offCtx = canvas.getContext('2d')
    if (!offCtx || typeof offCtx.clip !== 'function' || typeof offCtx.arc !== 'function') return null
    return { canvas, ctx: offCtx }
  } catch {
    return null
  }
}

function getPlanetSprites(): PlanetSpriteAtlas | null {
  if (planetSpritesInitAttempted) return planetSpritesCache
  planetSpritesInitAttempted = true
  const shadeTarget = createOffscreenCanvas2D(PLANET_SPRITE_SIZE)
  if (!shadeTarget || typeof shadeTarget.ctx.createRadialGradient !== 'function') {
    planetSpritesCache = null
    return null
  }
  const baseTarget = createOffscreenCanvas2D(PLANET_SPRITE_SIZE)
  const bandedTarget = createOffscreenCanvas2D(PLANET_SPRITE_SIZE)
  if (!baseTarget || !bandedTarget) {
    planetSpritesCache = null
    return null
  }

  const r = PLANET_SPRITE_SIZE * 0.5
  const cx = r
  const cy = r

  try {
    // 1) 球面立体明暗（角度 0 基准，绘制时旋转 lightAngle 对齐宿主恒星）
    {
      const offCtx = shadeTarget.ctx
      offCtx.beginPath()
      offCtx.arc(cx, cy, r, 0, Math.PI * 2)
      offCtx.clip()
      const shade = offCtx.createRadialGradient(cx + r * 0.42, cy, r * 0.08, cx, cy, r * 1.04)
      shade.addColorStop(0, 'rgba(255, 255, 255, 0.30)')
      shade.addColorStop(0.44, 'rgba(255, 255, 255, 0.03)')
      shade.addColorStop(0.76, 'rgba(0, 0, 0, 0.18)')
      shade.addColorStop(1, 'rgba(0, 0, 0, 0.46)')
      offCtx.fillStyle = shade
      offCtx.beginPath()
      offCtx.arc(cx, cy, r, 0, Math.PI * 2)
      offCtx.fill()
    }

    // 2) 自转表面斑纹（基础版 + 云带版，已预裁至圆形边界）
    const paintSpinSpots = (offCtx: CanvasRenderingContext2D, withBands: boolean) => {
      offCtx.translate(cx, cy)
      offCtx.beginPath()
      offCtx.arc(0, 0, r, 0, Math.PI * 2)
      offCtx.clip()

      offCtx.fillStyle = 'rgba(255, 255, 255, 0.22)'
      offCtx.beginPath()
      offCtx.arc(r * 0.32, -r * 0.24, r * 0.2, 0, Math.PI * 2)
      offCtx.fill()

      offCtx.fillStyle = 'rgba(0, 0, 0, 0.15)'
      offCtx.beginPath()
      offCtx.arc(-r * 0.28, r * 0.26, r * 0.16, 0, Math.PI * 2)
      offCtx.fill()

      if (withBands) {
        offCtx.strokeStyle = 'rgba(255, 255, 255, 0.22)'
        offCtx.lineWidth = r * 0.12
        offCtx.lineCap = 'round'
        offCtx.beginPath()
        offCtx.moveTo(-r * 0.76, -r * 0.14)
        offCtx.quadraticCurveTo(0, r * 0.05, r * 0.76, -r * 0.14)
        offCtx.stroke()

        offCtx.strokeStyle = 'rgba(255, 255, 255, 0.12)'
        offCtx.lineWidth = r * 0.08
        offCtx.beginPath()
        offCtx.moveTo(-r * 0.7, r * 0.22)
        offCtx.quadraticCurveTo(0, r * 0.32, r * 0.7, r * 0.22)
        offCtx.stroke()
      }
    }
    paintSpinSpots(baseTarget.ctx, false)
    paintSpinSpots(bandedTarget.ctx, true)

    planetSpritesCache = {
      shade: shadeTarget.canvas,
      spinBase: baseTarget.canvas,
      spinBanded: bandedTarget.canvas
    }
    return planetSpritesCache
  } catch {
    planetSpritesCache = null
    return null
  }
}

const circularThumbCache = new WeakMap<HTMLImageElement, HTMLCanvasElement>()
const circularThumbFailed = new WeakSet<HTMLImageElement>()

function getCircularThumbnailSprite(img: HTMLImageElement): HTMLCanvasElement | null {
  const cached = circularThumbCache.get(img)
  if (cached) return cached
  if (circularThumbFailed.has(img)) return null
  const iw = img.naturalWidth
  const ih = img.naturalHeight
  if (!(iw > 0 && ih > 0)) return null
  const size = Math.min(512, Math.max(32, Math.min(iw, ih)))
  const target = createOffscreenCanvas2D(size)
  if (!target || typeof target.ctx.drawImage !== 'function') {
    circularThumbFailed.add(img)
    return null
  }
  try {
    const offCtx = target.ctx
    const half = size * 0.5
    offCtx.beginPath()
    offCtx.arc(half, half, half, 0, Math.PI * 2)
    offCtx.clip()
    const scale = Math.max(size / iw, size / ih)
    const dw = iw * scale
    const dh = ih * scale
    offCtx.drawImage(img, (size - dw) * 0.5, (size - dh) * 0.5, dw, dh)
    circularThumbCache.set(img, target.canvas)
    return target.canvas
  } catch {
    circularThumbFailed.add(img)
    return null
  }
}

interface UniverseEntityLookup {
  planetCount: number
  cometCount: number
  linkCount: number
  topologyHash: string
  planetById: Map<string, RenderPlanet>
  cometById: Map<string, RenderComet>
  gravityLinkById: Map<string, RenderUniverse['gravityLinks'][number]>
}

const universeEntityLookupCache = new WeakMap<RenderUniverse, UniverseEntityLookup>()

function getUniverseEntityLookup(universe: RenderUniverse): UniverseEntityLookup {
  const cached = universeEntityLookupCache.get(universe)
  if (
    cached &&
    cached.planetCount === universe.planets.length &&
    cached.cometCount === universe.comets.length &&
    cached.linkCount === universe.gravityLinks.length &&
    cached.topologyHash === universe.topologyHash
  ) {
    return cached
  }
  const planetById = new Map<string, RenderPlanet>()
  for (let i = 0; i < universe.planets.length; i++) {
    const pl = universe.planets[i]!
    planetById.set(pl.id, pl)
  }
  const cometById = new Map<string, RenderComet>()
  for (let i = 0; i < universe.comets.length; i++) {
    const cm = universe.comets[i]!
    cometById.set(cm.id, cm)
  }
  const gravityLinkById = new Map<string, RenderUniverse['gravityLinks'][number]>()
  for (let i = 0; i < universe.gravityLinks.length; i++) {
    const link = universe.gravityLinks[i]!
    gravityLinkById.set(link.id, link)
  }
  const next: UniverseEntityLookup = {
    planetCount: universe.planets.length,
    cometCount: universe.comets.length,
    linkCount: universe.gravityLinks.length,
    topologyHash: universe.topologyHash,
    planetById,
    cometById,
    gravityLinkById
  }
  universeEntityLookupCache.set(universe, next)
  return next
}

function drawPlanetShadingOverlay(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  zoom: number,
  lightAngle = -Math.PI * 0.75,
  atmosphereColor?: string
): void {
  if (r * zoom < 4.5 || typeof ctx.createRadialGradient !== 'function') return
  const sprites = typeof ctx.drawImage === 'function' ? getPlanetSprites() : null
  if (sprites) {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(lightAngle)
    ctx.drawImage(sprites.shade, -r, -r, r * 2, r * 2)
    ctx.strokeStyle = atmosphereColor ? hexToRgba(atmosphereColor, 0.55) : 'rgba(255, 255, 255, 0.42)'
    ctx.lineWidth = Math.max(0.75, r * 0.07)
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.arc(0, 0, r - ctx.lineWidth * 0.5, -0.95, 0.95)
    ctx.stroke()
    ctx.restore()
    return
  }

  // 回退路径（无离屏 Canvas 环境如 jsdom / mock）
  const lx = x + Math.cos(lightAngle) * r * 0.42
  const ly = y + Math.sin(lightAngle) * r * 0.42
  const shade = ctx.createRadialGradient(lx, ly, r * 0.08, x, y, r * 1.04)
  shade.addColorStop(0, 'rgba(255, 255, 255, 0.30)')
  shade.addColorStop(0.44, 'rgba(255, 255, 255, 0.03)')
  shade.addColorStop(0.76, 'rgba(0, 0, 0, 0.18)')
  shade.addColorStop(1, 'rgba(0, 0, 0, 0.46)')
  ctx.fillStyle = shade
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()

  ctx.save()
  ctx.strokeStyle = atmosphereColor ? hexToRgba(atmosphereColor, 0.55) : 'rgba(255, 255, 255, 0.42)'
  ctx.lineWidth = Math.max(0.75, r * 0.07)
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.arc(x, y, r - ctx.lineWidth * 0.5, lightAngle - 0.95, lightAngle + 0.95)
  ctx.stroke()
  ctx.restore()
}

function drawSpinSurfaceDetail(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  spinAngle: number,
  zoom: number,
  bodyId = ''
): void {
  if (r * zoom < 4) return
  const h = bodyId ? hashString32(bodyId) : 0
  const useBands = (h & 3) === 1 && r * zoom >= 6.5
  const sprites = typeof ctx.drawImage === 'function' ? getPlanetSprites() : null
  if (sprites) {
    ctx.save()
    ctx.translate(x, y)
    if (spinAngle !== 0) ctx.rotate(spinAngle)
    ctx.drawImage(useBands ? sprites.spinBanded : sprites.spinBase, -r, -r, r * 2, r * 2)
    ctx.restore()
    return
  }

  ctx.save()
  ctx.translate(x, y)
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.clip()
  ctx.rotate(spinAngle)

  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)'
  ctx.beginPath()
  ctx.arc(r * 0.32, -r * 0.24, r * 0.2, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = 'rgba(0, 0, 0, 0.15)'
  ctx.beginPath()
  ctx.arc(-r * 0.28, r * 0.26, r * 0.16, 0, Math.PI * 2)
  ctx.fill()

  if (useBands) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)'
    ctx.lineWidth = Math.max(0.9, r * 0.12)
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(-r * 0.76, -r * 0.14)
    ctx.quadraticCurveTo(0, r * 0.05, r * 0.76, -r * 0.14)
    ctx.stroke()

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)'
    ctx.lineWidth = Math.max(0.7, r * 0.08)
    ctx.beginPath()
    ctx.moveTo(-r * 0.7, r * 0.22)
    ctx.quadraticCurveTo(0, r * 0.32, r * 0.7, r * 0.22)
    ctx.stroke()
  }
  ctx.restore()
}

function drawPlanetPieDisc(
  ctx: CanvasRenderingContext2D,
  theme: MapTheme,
  x: number,
  y: number,
  r: number,
  starIds: readonly string[],
  starById: ReadonlyMap<string, RenderStar>,
  zoom: number,
  spinAngle = 0,
  showShading = true,
  planetId = '',
  lightAngle = -Math.PI * 0.75
): void {
  if (starIds.length <= 1) {
    const st = starIds[0] ? starById.get(starIds[0]) : undefined
    const spec = getNodeColorSpec(theme, st?.color)
    ctx.fillStyle = spec.fill
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
    if (showShading) {
      drawSpinSurfaceDetail(ctx, x, y, r, spinAngle, zoom, planetId)
      drawPlanetShadingOverlay(ctx, x, y, r, zoom, lightAngle, spec.ring)
    }
    return
  }

  const stepA = (Math.PI * 2) / starIds.length
  const overlap = 0.014
  for (let i = 0; i < starIds.length; i++) {
    const st = starById.get(starIds[i])
    const spec = getNodeColorSpec(theme, st?.color)
    const startA = -Math.PI * 0.5 + spinAngle + i * stepA
    const endA = startA + stepA + overlap
    ctx.fillStyle = spec.fill
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.arc(x, y, r, startA, endA)
    ctx.closePath()
    ctx.fill()
  }

  if (showShading) {
    drawPlanetShadingOverlay(ctx, x, y, r, zoom, lightAngle)
  }
}

function drawResourceDisc(
  ctx: CanvasRenderingContext2D,
  theme: MapTheme,
  palette: CanvasThemePalette,
  x: number,
  y: number,
  r: number,
  kind: string,
  thumbnailUrl: string,
  available: boolean,
  lod: LodTier,
  zoom: number,
  getOrRequestThumbnail: ThumbnailLoader,
  cutoutRadius = r + 2.0,
  spinAngle = 0,
  drawOuterCutout = true,
  overrideColor?: { fill: string; fg: string }
): void {
  if (drawOuterCutout && cutoutRadius > r) {
    ctx.fillStyle = palette.rimCutout
    ctx.beginPath()
    ctx.arc(x, y, cutoutRadius, 0, Math.PI * 2)
    ctx.fill()
  }

  const thumb = lod === 'micro' && thumbnailUrl ? getOrRequestThumbnail(thumbnailUrl, r * 2 * zoom) : null
  if (thumb && thumb.naturalWidth > 0 && thumb.naturalHeight > 0) {
    const dpr = typeof window !== 'undefined' ? Math.max(1, Math.min(3, window.devicePixelRatio || 1)) : 1
    const maxSpriteDim = Math.min(512, Math.max(32, Math.min(thumb.naturalWidth, thumb.naturalHeight)))
    const sprite =
      typeof ctx.drawImage === 'function' && r * 2 * zoom * dpr <= maxSpriteDim
        ? getCircularThumbnailSprite(thumb)
        : null
    if (sprite) {
      ctx.save()
      ctx.translate(x, y)
      if (spinAngle !== 0) ctx.rotate(spinAngle)
      ctx.drawImage(sprite, -r, -r, r * 2, r * 2)
      if (!available) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.42)'
        ctx.beginPath()
        ctx.arc(0, 0, r, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.restore()
      return
    }
    ctx.save()
    ctx.translate(x, y)
    ctx.beginPath()
    ctx.arc(0, 0, r, 0, Math.PI * 2)
    ctx.clip()
    if (spinAngle !== 0) ctx.rotate(spinAngle)
    const iw = thumb.naturalWidth
    const ih = thumb.naturalHeight
    const scale = Math.max((r * 2) / iw, (r * 2) / ih)
    const dw = iw * scale
    const dh = ih * scale
    ctx.drawImage(thumb, -dw * 0.5, -dh * 0.5, dw, dh)
    if (!available) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.42)'
      ctx.fillRect(-r, -r, r * 2, r * 2)
    }
    ctx.restore()
    return
  }

  const kindSpec = overrideColor ?? getKindColorSpec(theme, kind)
  ctx.fillStyle = kindSpec.fill
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()

  if (lod === 'micro' || r * zoom >= 10) {
    ctx.save()
    ctx.translate(x, y)
    if (spinAngle !== 0) ctx.rotate(spinAngle)
    drawKindGlyph(ctx, kind, 0, 0, r, kindSpec.fg)
    ctx.restore()
  } else {
    drawSpinSurfaceDetail(ctx, x, y, r, spinAngle, zoom)
  }
}

function computeViewPolarRadiusRange(viewBounds: ViewWorldBounds): { minR: number; maxR: number } {
  const { minX, maxX, minY, maxY } = viewBounds
  const clampedX = Math.max(minX, Math.min(0, maxX))
  const clampedY = Math.max(minY, Math.min(0, maxY))
  const minR = Math.hypot(clampedX, clampedY)
  const maxR = Math.max(Math.hypot(minX, minY), Math.hypot(maxX, minY), Math.hypot(minX, maxY), Math.hypot(maxX, maxY))
  return { minR, maxR }
}

/**
 * 1. 扁平抽象银河系：与恒星排布共享同一混合对数-阿基米德大螺线，
 *    保持克制扁平双层星云带（零光污染），悬臂更宽阔且所有恒星紧邻悬臂分布，支持无限扩展。
 */
export function drawSpiralBackground(
  ctx: CanvasRenderingContext2D,
  theme: MapTheme,
  palette: CanvasThemePalette,
  universe: RenderUniverse,
  zoom: number,
  masterTime: number,
  galacticPauseOffset: number,
  viewBounds: ViewWorldBounds
): void {
  if (universe.systems.length === 0) return

  const safeZoom = Math.max(0.02, zoom)
  const rot = (masterTime - galacticPauseOffset) * universe.galacticAngularSpeed
  const targetOuterR = Math.max(
    universe.systemsEnvelopeRadius * 1.18,
    universe.systemsEnvelopeRadius + 380,
    SPIRAL_R0 * 2.2
  )
  const maxRenderT = spiralTForRadius(targetOuterR)
  const spiralMetrics = computeSpiralStrokeMetrics(targetOuterR)
  const { minR: viewMinR, maxR: viewMaxR } = computeViewPolarRadiusRange(viewBounds)
  const bandPad = spiralMetrics.bandWorldWidth * 1.35

  ctx.save()

  // 银心克制扁平微光核（沿用 palette.swirlBand 极低透明度，无光污染）
  const coreGlowR = SPIRAL_R0 * 1.35
  if (typeof ctx.createRadialGradient === 'function' && viewMinR <= coreGlowR + 40) {
    const coreGlow = ctx.createRadialGradient(0, 0, 0, 0, 0, coreGlowR)
    coreGlow.addColorStop(0, palette.swirlBand)
    coreGlow.addColorStop(0.45, palette.swirlBand)
    coreGlow.addColorStop(1, 'rgba(255, 255, 255, 0)')
    ctx.fillStyle = coreGlow
    ctx.beginPath()
    ctx.arc(0, 0, coreGlowR, 0, Math.PI * 2)
    ctx.fill()
  }

  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const startR = spiralRadius(spiralMetrics.minT)
  const endR = spiralRadius(maxRenderT)
  const swirlFade = theme === 'dark' ? 'rgba(148, 168, 232, 0)' : 'rgba(112, 126, 168, 0)'
  let armStroke: string | CanvasGradient = palette.swirlBand
  if (typeof ctx.createRadialGradient === 'function' && endR > startR) {
    const grad = ctx.createRadialGradient(0, 0, startR, 0, 0, endR)
    grad.addColorStop(0, swirlFade)
    grad.addColorStop(0.14, palette.swirlBand)
    grad.addColorStop(0.74, palette.swirlBand)
    grad.addColorStop(1, swirlFade)
    armStroke = grad
  }

  // 极半径裁剪 + 自适应步长，无限星系规模下保持 O(1) 绘制
  const tStart = Math.max(
    spiralMetrics.minT,
    viewMinR > bandPad ? spiralTForRadius(viewMinR - bandPad) : spiralMetrics.minT
  )
  const tEnd = Math.min(maxRenderT, spiralTForRadius(viewMaxR + bandPad))
  const visibleTSpan = tEnd - tStart

  if (visibleTSpan > 1e-4) {
    const minStep = visibleTSpan / 360
    for (let arm = 0; arm < SPIRAL_ARMS; arm++) {
      const baseAng = (arm * 2 * Math.PI) / SPIRAL_ARMS + rot
      ctx.beginPath()
      let t = tStart
      let first = true
      while (t <= tEnd) {
        const r = spiralRadius(t)
        const ang = baseAng + t
        const x = Math.cos(ang) * r
        const y = Math.sin(ang) * r
        if (first) {
          ctx.moveTo(x, y)
          first = false
        } else {
          ctx.lineTo(x, y)
        }
        if (t >= tEnd) break
        const adaptiveDt = Math.max(0.002, Math.min(0.05, 18 / (Math.max(r, 1) * safeZoom)))
        const step = Math.max(minStep, adaptiveDt)
        t = Math.min(tEnd, t + step)
      }
      // 保持原有扁平抽象双层星云带，但悬臂明显更宽阔、与恒星星系紧密呼应
      ctx.strokeStyle = armStroke
      ctx.lineWidth = spiralMetrics.bandWorldWidth * 2.2
      ctx.stroke()

      ctx.lineWidth = spiralMetrics.bandWorldWidth * 0.9
      ctx.stroke()
    }
  }

  ctx.restore()
}

/**
 * 1.5 高亮彗星大椭圆轨道（仅 hover/focus 彗星时在全 LOD 显现；单路径精密微辉+锐利虚线）。
 */
export function drawHighlightedCometOrbits(
  ctx: CanvasRenderingContext2D,
  palette: CanvasThemePalette,
  universe: RenderUniverse,
  zoom: number,
  focusAlpha: number,
  highlightedCometOrbits: ReadonlySet<string>
): void {
  if (highlightedCometOrbits.size === 0) return

  ctx.save()
  const zoomScale = Math.max(0.25, zoom)
  const baseAlpha = 0.55 + 0.45 * focusAlpha
  const coreWidth = 1.35 / zoomScale
  ctx.lineCap = 'round'

  const { cometById } = getUniverseEntityLookup(universe)
  for (const cometId of highlightedCometOrbits) {
    const cm = cometById.get(cometId)
    if (!cm) continue
    if (cm.orbit.semiMajor <= 0 || cm.orbit.semiMinor <= 0) continue
    const cosR = Math.cos(cm.orbit.rotation)
    const sinR = Math.sin(cm.orbit.rotation)
    const cx = cm.orbit.focusShift * cosR
    const cy = cm.orbit.focusShift * sinR

    // 保持每个高亮彗星轨道仅调用 1 次 ctx.ellipse（以 orbitHighlight 记录路径）
    ctx.strokeStyle = palette.orbitHighlight
    ctx.beginPath()
    ctx.ellipse(cx, cy, cm.orbit.semiMajor, cm.orbit.semiMinor, cm.orbit.rotation, 0, Math.PI * 2)

    // Pass 1: 极克制紧贴外辉光
    ctx.setLineDash([])
    ctx.strokeStyle = palette.cometOrbitGlow
    ctx.globalAlpha = baseAlpha * 0.35
    ctx.lineWidth = coreWidth * 2.2
    ctx.stroke()

    // Pass 2: 精密天文虚线主轨
    ctx.setLineDash([6.5 / zoomScale, 5.5 / zoomScale])
    ctx.strokeStyle = palette.orbitHighlight
    ctx.globalAlpha = baseAlpha
    ctx.lineWidth = coreWidth
    ctx.stroke()
  }
  ctx.setLineDash([])
  ctx.restore()
}

/**
 * 2. 行星公转轨道（仅在 hover 对应节点或轨道自身时于中观/微观下展示，重合轨道去重；
 *    精密单路径微辉 + 随宿主恒星调和的方向渐隐细轨）。
 */
export function drawHighlightedPlanetOrbits(
  ctx: CanvasRenderingContext2D,
  theme: MapTheme,
  palette: CanvasThemePalette,
  universe: RenderUniverse,
  positions: EvaluatedUniversePositions,
  starById: ReadonlyMap<string, RenderStar>,
  zoom: number,
  lod: LodTier,
  focusAlpha: number,
  hl: HighlightSets,
  hoveredOrbitPlanetId: string | null | undefined,
  sysClockKeyById: ReadonlyMap<number, string>
): void {
  if (lod === 'macro' || hl.highlightedOrbits.size === 0) return

  const orbitGeomKey = (pl: RenderPlanet): string => planetOrbitKey(pl, sysClockKeyById.get(pl.systemId))

  ctx.save()
  const baseAlpha = hoveredOrbitPlanetId && !hl.hasActive ? 0.78 : 0.58 + 0.42 * focusAlpha
  const coreWidth = 1.35 / Math.max(0.45, Math.sqrt(zoom))
  const zoomScale = Math.max(0.25, zoom)
  ctx.lineCap = 'round'

  const drawnHlOrbits = new Set<string>()
  const lcaReferenceAnchors = new Set<string>()
  const { planetById } = getUniverseEntityLookup(universe)
  for (const planetId of hl.highlightedOrbits) {
    const pl = planetById.get(planetId)
    if (!pl) continue
    const key = orbitGeomKey(pl)
    if (drawnHlOrbits.has(key)) continue
    drawnHlOrbits.add(key)
    if (pl.shared && pl.anchorNodeId) lcaReferenceAnchors.add(pl.anchorNodeId)

    const cosR = Math.cos(pl.orbit.rotation)
    const sinR = Math.sin(pl.orbit.rotation)
    let cx = 0
    let cy = 0
    if (pl.shared) {
      const sp =
        (pl.anchorNodeId ? positions.nodes?.get(pl.anchorNodeId) : undefined) ?? positions.systems.get(pl.systemId)
      if (!sp) continue
      cx = sp.x
      cy = sp.y
    } else {
      const starId = pl.starIds[0]
      const sp = starId ? positions.stars.get(starId) : undefined
      if (!sp) continue
      cx = sp.x + pl.orbit.focusShift * cosR
      cy = sp.y + pl.orbit.focusShift * sinR
    }

    const hostStar = pl.starIds[0] ? starById.get(pl.starIds[0]) : undefined
    const hostSpec = hostStar ? getNodeColorSpec(theme, hostStar.color) : null
    const glowStroke = hostSpec ? hexToRgba(hostSpec.fill, theme === 'dark' ? 0.14 : 0.11) : palette.orbitGlow

    const plPos = positions.planets.get(pl.id)
    let coreStroke: string | CanvasGradient = hostSpec
      ? hexToRgba(theme === 'dark' ? hostSpec.ring : hostSpec.stroke, theme === 'dark' ? 0.78 : 0.68)
      : palette.orbitHighlight
    if (plPos && typeof ctx.createLinearGradient === 'function') {
      const oppositeX = cx * 2 - plPos.x
      const oppositeY = cy * 2 - plPos.y
      const grad = ctx.createLinearGradient(plPos.x, plPos.y, oppositeX, oppositeY)
      const brightColor = hostSpec
        ? hexToRgba(theme === 'dark' ? hostSpec.ring : hostSpec.stroke, theme === 'dark' ? 0.9 : 0.8)
        : palette.orbitHighlight
      const midColor = hostSpec ? hexToRgba(hostSpec.fill, theme === 'dark' ? 0.5 : 0.42) : palette.orbitHighlight
      const farColor = hostSpec
        ? hexToRgba(hostSpec.fill, theme === 'dark' ? 0.18 : 0.15)
        : hexToRgba(theme === 'dark' ? '#8abaff' : '#3b71e8', 0.18)
      grad.addColorStop(0, brightColor)
      grad.addColorStop(0.42, midColor)
      grad.addColorStop(1, farColor)
      coreStroke = grad
    }

    // 保持每条去重轨道仅调用 1 次 ctx.ellipse（以 orbitHighlight 记录路径）
    ctx.strokeStyle = palette.orbitHighlight
    ctx.beginPath()
    ctx.ellipse(cx, cy, pl.orbit.semiMajor, pl.orbit.semiMinor, pl.orbit.rotation, 0, Math.PI * 2)

    // Pass 1: 紧贴克制的微辉光
    ctx.setLineDash([])
    ctx.strokeStyle = glowStroke
    ctx.globalAlpha = baseAlpha * 0.42
    ctx.lineWidth = coreWidth * 2.2
    ctx.stroke()

    // Pass 2: 锐利核心轨道线
    const orbitDash = 5 / zoomScale
    ctx.setLineDash(pl.shared ? [orbitDash, orbitDash] : [])
    ctx.strokeStyle = coreStroke
    ctx.globalAlpha = baseAlpha
    ctx.lineWidth = coreWidth
    ctx.stroke()
  }
  ctx.setLineDash([])

  if (lcaReferenceAnchors.size > 0) {
    const nodeById = getHierarchyNodeIndex(universe.nodes)?.byId
    const nodePositions = positions.nodes
    if (nodeById && nodePositions) {
      ctx.setLineDash([5 / zoomScale, 5 / zoomScale])
      ctx.strokeStyle = palette.hierarchyOrbitActive
      ctx.lineWidth = 1.05 / Math.max(0.45, Math.sqrt(zoom))
      ctx.globalAlpha = baseAlpha * 0.42
      ctx.beginPath()
      let refCount = 0
      for (const anchorId of lcaReferenceAnchors) {
        const anchorNode = nodeById.get(anchorId)
        const center = nodePositions.get(anchorId)
        if (!anchorNode || anchorNode.kind !== 'cluster' || !center) continue
        const radius = anchorNode.envelopeRadius
        if (!(radius > 0) || radius * zoom < 12) continue
        ctx.moveTo(center.x + radius, center.y)
        ctx.arc(center.x, center.y, radius, 0, Math.PI * 2)
        refCount++
      }
      if (refCount > 0) ctx.stroke()
      ctx.setLineDash([])
    }
  }
  ctx.restore()
}

/**
 * 4. 共现连线（GravityLinks）：按需展示——常态隐藏，仅在悬停 / 聚焦恒星、行星或连线时
 *    以克制微光晕 + 双端星色细桥呈现，避免多恒星星系内部始终被连线切割。
 */
export function drawGravityLinks(
  ctx: CanvasRenderingContext2D,
  theme: MapTheme,
  palette: CanvasThemePalette,
  universe: RenderUniverse,
  positions: EvaluatedUniversePositions,
  starById: ReadonlyMap<string, RenderStar>,
  zoom: number,
  lod: LodTier,
  focusAlpha: number,
  hl: HighlightSets
): void {
  if (hl.highlightedLinks.size === 0) return
  ctx.save()
  ctx.lineCap = 'round'
  const idleLinkWidth =
    (lod === 'macro' ? 1.0 : 0.8) / (lod === 'macro' ? Math.max(0.22, zoom) : Math.max(0.6, Math.sqrt(zoom)))
  const hlAlpha = 0.65 + 0.35 * focusAlpha
  const coreW = idleLinkWidth * 1.45
  const { gravityLinkById } = getUniverseEntityLookup(universe)
  for (const linkId of hl.highlightedLinks) {
    const link = gravityLinkById.get(linkId)
    if (!link) continue
    const a = positions.stars.get(link.sourceId)
    const b = positions.stars.get(link.targetId)
    if (!a || !b) continue

    const starA = starById.get(link.sourceId)
    const starB = starById.get(link.targetId)
    const specA = getNodeColorSpec(theme, starA?.color)
    const specB = getNodeColorSpec(theme, starB?.color)

    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)

    // Pass 1: 极克制微光晕
    if (typeof ctx.createLinearGradient === 'function') {
      const glowGrad = ctx.createLinearGradient(a.x, a.y, b.x, b.y)
      glowGrad.addColorStop(0, hexToRgba(specA.fill, theme === 'dark' ? 0.18 : 0.14))
      glowGrad.addColorStop(0.5, palette.orbitGlow)
      glowGrad.addColorStop(1, hexToRgba(specB.fill, theme === 'dark' ? 0.18 : 0.14))
      ctx.strokeStyle = glowGrad
    } else {
      ctx.strokeStyle = palette.orbitGlow
    }
    ctx.lineWidth = coreW * 2.2
    ctx.globalAlpha = hlAlpha * 0.45
    ctx.stroke()

    // Pass 2: 锐利清晰星色细桥
    if (typeof ctx.createLinearGradient === 'function') {
      const coreGrad = ctx.createLinearGradient(a.x, a.y, b.x, b.y)
      coreGrad.addColorStop(0, theme === 'dark' ? specA.ring : specA.stroke)
      coreGrad.addColorStop(0.5, theme === 'dark' ? '#e8ebf4' : palette.orbitHighlight)
      coreGrad.addColorStop(1, theme === 'dark' ? specB.ring : specB.stroke)
      ctx.strokeStyle = coreGrad
    } else {
      ctx.strokeStyle = palette.orbitHighlight
    }
    ctx.lineWidth = coreW
    ctx.globalAlpha = hlAlpha
    ctx.stroke()
  }
  ctx.globalAlpha = 1
  ctx.restore()
}

function computeCometActivity(cm: RenderComet, x: number, y: number): { lenFactor: number; alphaFactor: number } {
  const { semiMajor, focusShift } = cm.orbit
  if (semiMajor <= 0 || Math.abs(focusShift) <= 1e-6) {
    return { lenFactor: 1, alphaFactor: 1 }
  }
  const f = Math.abs(focusShift)
  const rPeri = Math.max(1, semiMajor - f)
  const rApo = Math.max(rPeri + 1, semiMajor + f)
  const rCurr = Math.hypot(x, y)
  const prox = Math.max(0, Math.min(1, (rApo - rCurr) / (rApo - rPeri)))
  return {
    lenFactor: 0.35 + 0.85 * Math.pow(prox, 1.3),
    alphaFactor: 0.42 + 0.58 * prox
  }
}

/**
 * 5. 彗星与行星绘制（三档 LOD 统一层级：普通彗星 → 行星 → 悬停/聚焦提权彗星）。
 */
export function drawCometsAndPlanets(
  ctx: CanvasRenderingContext2D,
  theme: MapTheme,
  palette: CanvasThemePalette,
  zoom: number,
  lod: LodTier,
  masterTime: number,
  visiblePlanets: readonly RenderPlanet[],
  visibleComets: readonly RenderComet[],
  starById: ReadonlyMap<string, RenderStar>,
  positions: EvaluatedUniversePositions,
  hl: HighlightSets,
  searchPreviewIds: ReadonlySet<string>,
  getOrRequestThumbnail: ThumbnailLoader
): void {
  const normalComets: RenderComet[] = []
  const promotedComets: RenderComet[] = []
  for (const cm of visibleComets) {
    if (hl.highlightedComets.has(cm.id)) promotedComets.push(cm)
    else normalComets.push(cm)
  }

  if (lod === 'macro') {
    const drawMacroCometBatch = (comets: readonly RenderComet[]) => {
      if (comets.length === 0) return
      const activeCometsByColor = new Map<string, Array<{ x: number; y: number; r: number }>>()
      const dimmedCometsByColor = new Map<string, Array<{ x: number; y: number; r: number }>>()
      const activeTails: Array<{ x1: number; y1: number; x2: number; y2: number; w: number }> = []
      const dimmedTails: Array<{ x1: number; y1: number; x2: number; y2: number; w: number }> = []
      const pushCometDot = (
        map: Map<string, Array<{ x: number; y: number; r: number }>>,
        fill: string,
        x: number,
        y: number,
        r: number
      ) => {
        let bucket = map.get(fill)
        if (!bucket) {
          bucket = []
          map.set(fill, bucket)
        }
        bucket.push({ x, y, r })
      }
      for (const cm of comets) {
        const isHl = hl.highlightedComets.has(cm.id)
        const isSearch = searchPreviewIds.has(cm.id)
        if (cm.radius * 2 * zoom < 1.5 && !isHl && !isSearch) continue
        const p = positions.comets.get(cm.id)
        if (!p) continue
        const drawR = cm.radius
        const isDimmed = hl.hasActive && !isHl && !isSearch
        const targetMap = isDimmed ? dimmedCometsByColor : activeCometsByColor
        pushCometDot(targetMap, palette.cometBody, p.x, p.y, drawR)

        const { lenFactor } = computeCometActivity(cm, p.x, p.y)
        const tailLen = drawR * 5.8 * lenFactor
        const tailSeg = {
          x1: p.x,
          y1: p.y,
          x2: p.x + Math.cos(p.tailAngle) * tailLen,
          y2: p.y + Math.sin(p.tailAngle) * tailLen,
          w: drawR * 0.85
        }
        if (isDimmed) dimmedTails.push(tailSeg)
        else activeTails.push(tailSeg)
      }
      const flushCometTails = (
        tails: ReadonlyArray<{ x1: number; y1: number; x2: number; y2: number; w: number }>,
        alpha: number
      ) => {
        if (tails.length === 0) return
        ctx.save()
        ctx.globalAlpha = alpha
        const fadeEnd = theme === 'dark' ? 'rgba(180, 224, 255, 0)' : 'rgba(140, 200, 252, 0)'
        for (const t of tails) {
          const dx = t.x2 - t.x1
          const dy = t.y2 - t.y1
          const len = Math.hypot(dx, dy)
          if (len <= 1e-4) continue
          const nx = (-dy / len) * t.w * 0.68
          const ny = (dx / len) * t.w * 0.68
          if (typeof ctx.createLinearGradient === 'function') {
            const g = ctx.createLinearGradient(t.x1, t.y1, t.x2, t.y2)
            g.addColorStop(0, palette.cometIon)
            g.addColorStop(0.35, palette.cometTail)
            g.addColorStop(1, fadeEnd)
            ctx.fillStyle = g
          } else {
            ctx.fillStyle = palette.cometTail
          }
          ctx.beginPath()
          ctx.moveTo(t.x1 + nx, t.y1 + ny)
          ctx.lineTo(t.x2, t.y2)
          ctx.lineTo(t.x1 - nx, t.y1 - ny)
          ctx.closePath()
          ctx.fill()
        }
        ctx.restore()
      }
      const flushCometDots = (map: Map<string, Array<{ x: number; y: number; r: number }>>, alpha: number) => {
        if (map.size === 0) return
        ctx.save()
        ctx.globalAlpha = alpha
        for (const [fill, pts] of map) {
          ctx.fillStyle = fill
          ctx.beginPath()
          for (const pt of pts) {
            ctx.moveTo(pt.x + pt.r, pt.y)
            ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2)
          }
          ctx.fill()
        }
        ctx.restore()
      }
      flushCometTails(dimmedTails, FOCUS_DIM_ALPHAS.body)
      flushCometDots(dimmedCometsByColor, FOCUS_DIM_ALPHAS.body)
      flushCometTails(activeTails, 0.85)
      flushCometDots(activeCometsByColor, 0.92)
    }

    drawMacroCometBatch(normalComets)

    // 宏观 LOD：普通单星行星及极小共享行星按色分桶单次 beginPath/fill 合批，消除万级节点独立 draw call
    const activePlanetDots = new Map<string, Array<{ x: number; y: number; r: number }>>()
    const dimmedPlanetDots = new Map<string, Array<{ x: number; y: number; r: number }>>()
    const pushPlanetDot = (
      map: Map<string, Array<{ x: number; y: number; r: number }>>,
      fill: string,
      x: number,
      y: number,
      r: number
    ) => {
      let bucket = map.get(fill)
      if (!bucket) {
        bucket = []
        map.set(fill, bucket)
      }
      bucket.push({ x, y, r })
    }
    const searchRingPlanets: Array<{ x: number; y: number; r: number }> = []

    for (const pl of visiblePlanets) {
      const isHl = hl.highlightedPlanets.has(pl.id)
      const isSearch = searchPreviewIds.has(pl.id)
      if (pl.radius * 2 * zoom < MACRO_PLANET_CULL_MIN_DIAMETER_PX && !isHl && !isSearch) continue
      const p = positions.planets.get(pl.id)
      if (!p) continue
      const isDimmed = hl.hasActive && !isHl && !isSearch
      if (isSearch) {
        searchRingPlanets.push({ x: p.x, y: p.y, r: pl.radius })
      }
      const st = pl.starIds[0] ? starById.get(pl.starIds[0]) : undefined
      const fill = getNodeColorSpec(theme, st?.color).fill
      pushPlanetDot(isDimmed ? dimmedPlanetDots : activePlanetDots, fill, p.x, p.y, pl.radius)
    }

    const flushPlanetDots = (map: Map<string, Array<{ x: number; y: number; r: number }>>, alpha: number) => {
      if (map.size === 0) return
      ctx.save()
      ctx.globalAlpha = alpha
      for (const [fill, pts] of map) {
        ctx.fillStyle = fill
        ctx.beginPath()
        for (const pt of pts) {
          ctx.moveTo(pt.x + pt.r, pt.y)
          ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2)
        }
        ctx.fill()
      }
      ctx.restore()
    }

    flushPlanetDots(dimmedPlanetDots, FOCUS_DIM_ALPHAS.body)
    flushPlanetDots(activePlanetDots, 0.94)

    if (searchRingPlanets.length > 0) {
      ctx.save()
      ctx.strokeStyle = palette.searchRing
      ctx.lineWidth = 2.2 / Math.max(0.25, zoom)
      const pad = 4 / Math.max(0.25, zoom)
      ctx.beginPath()
      for (const pt of searchRingPlanets) {
        const rr = pt.r + pad
        ctx.moveTo(pt.x + rr, pt.y)
        ctx.arc(pt.x, pt.y, rr, 0, Math.PI * 2)
      }
      ctx.stroke()
      ctx.restore()
    }

    drawMacroCometBatch(promotedComets)
    return
  }

  const drawMesoMicroComet = (cm: RenderComet) => {
    const p = positions.comets.get(cm.id)
    if (!p) return
    const isHl = hl.highlightedComets.has(cm.id)
    const isSearch = searchPreviewIds.has(cm.id)
    const h = hashString32(cm.id)
    ctx.save()
    ctx.globalAlpha = hl.hasActive && !isHl && !isSearch ? FOCUS_DIM_ALPHAS.body : 1

    // 双尾流光彗尾（柔和微弧尘埃羽尾 + 笔直细锐离子脊）
    ctx.save()
    ctx.translate(p.x, p.y)
    ctx.rotate(p.tailAngle)
    const { lenFactor, alphaFactor } = computeCometActivity(cm, p.x, p.y)
    const dustLen = cm.radius * 8.8 * lenFactor
    const headHalfW = cm.radius * 0.92
    const midHalfW = cm.radius * 1.75
    // 尘埃尾严格向公转反方向（滞后侧）弯曲：在 tailAngle 径向坐标系下，+angularSpeed 向 +y 运动，故滞后侧为 -y
    const curveSign = cm.orbit.angularSpeed > 0 ? -1 : cm.orbit.angularSpeed < 0 ? 1 : 0
    const tailFade = theme === 'dark' ? 'rgba(186, 226, 255, 0)' : 'rgba(154, 210, 255, 0)'
    ctx.globalAlpha *= alphaFactor

    // 1) 宽而微弯的尘埃尾（相对较短，向轨道滞后侧偏转）
    if (typeof ctx.createLinearGradient === 'function') {
      const dustGrad = ctx.createLinearGradient(0, 0, dustLen, curveSign * cm.radius * 0.55)
      dustGrad.addColorStop(0, palette.cometTail)
      dustGrad.addColorStop(0.28, palette.cometTailSub)
      dustGrad.addColorStop(0.7, hexToRgba(palette.cometBody, 0.08))
      dustGrad.addColorStop(1, tailFade)
      ctx.fillStyle = dustGrad
    } else {
      ctx.fillStyle = palette.cometTail
    }
    ctx.beginPath()
    ctx.moveTo(0, -headHalfW)
    ctx.quadraticCurveTo(
      dustLen * 0.36,
      -midHalfW + curveSign * cm.radius * 0.3,
      dustLen,
      curveSign * cm.radius * 0.72 * lenFactor
    )
    ctx.quadraticCurveTo(dustLen * 0.36, midHalfW + curveSign * cm.radius * 0.3, 0, headHalfW)
    ctx.closePath()
    ctx.fill()

    // 2) 细直且更长的离子尾（沿背离中心径向吹开，长度为尘埃尾 1.25×）
    const ionLen = dustLen * 1.25
    const ionHeadW = cm.radius * 0.34
    if (typeof ctx.createLinearGradient === 'function') {
      const ionGrad = ctx.createLinearGradient(0, 0, ionLen, 0)
      ionGrad.addColorStop(0, palette.cometIon)
      ionGrad.addColorStop(0.38, palette.cometTail)
      ionGrad.addColorStop(1, tailFade)
      ctx.fillStyle = ionGrad
    } else {
      ctx.fillStyle = palette.cometIon
    }
    ctx.beginPath()
    ctx.moveTo(0, -ionHeadW)
    ctx.lineTo(ionLen, 0)
    ctx.lineTo(0, ionHeadW)
    ctx.closePath()
    ctx.fill()

    if (cm.radius * zoom >= 5) {
      ctx.fillStyle = palette.cometIon
      for (let d = 0; d < 4; d++) {
        const frac = 0.2 + (d / 4) * 0.55 + hashUnitByte(h, (d * 5) % 24) * 0.08
        const sx = dustLen * frac
        const sy =
          (hashUnitByte(h, (d * 7 + 3) % 24) - 0.5) * cm.radius * (1.0 + frac * 1.2) +
          curveSign * frac * cm.radius * 0.45 * lenFactor
        const sr = Math.max(0.65, cm.radius * (0.095 - frac * 0.05))
        ctx.globalAlpha = (1 - frac) * 0.5 * alphaFactor
        ctx.fillRect(sx - sr, sy - sr, sr * 2, sr * 2)
      }
    }
    ctx.restore()

    // 紧致克制的彗发
    if (typeof ctx.createRadialGradient === 'function') {
      const comaR = cm.radius * 1.55
      const comaGrad = ctx.createRadialGradient(p.x, p.y, cm.radius * 0.4, p.x, p.y, comaR)
      comaGrad.addColorStop(0, palette.cometTail)
      comaGrad.addColorStop(0.5, palette.cometTailSub)
      comaGrad.addColorStop(1, tailFade)
      ctx.fillStyle = comaGrad
      ctx.beginPath()
      ctx.arc(p.x, p.y, comaR, 0, Math.PI * 2)
      ctx.fill()
    }

    drawResourceDisc(
      ctx,
      theme,
      palette,
      p.x,
      p.y,
      cm.radius,
      cm.kind,
      cm.thumbnailUrl,
      cm.available,
      lod,
      zoom,
      getOrRequestThumbnail,
      cm.radius + 1.2,
      p.spinAngle,
      true,
      { fill: palette.cometBody, fg: palette.cometBodyFg }
    )

    ctx.strokeStyle = isSearch ? palette.searchRing : palette.cometRim
    ctx.lineWidth = isHl || isSearch ? 2.2 : 1.6
    ctx.beginPath()
    ctx.arc(p.x, p.y, cm.radius + 0.5, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }

  for (const cm of normalComets) {
    drawMesoMicroComet(cm)
  }

  for (const pl of visiblePlanets) {
    const p = positions.planets.get(pl.id)
    if (!p) continue
    const isHl = hl.highlightedPlanets.has(pl.id)
    const isSearch = searchPreviewIds.has(pl.id)
    ctx.save()
    ctx.globalAlpha = hl.hasActive && !isHl && !isSearch ? FOCUS_DIM_ALPHAS.body : 1

    const firstStar = pl.starIds[0] ? starById.get(pl.starIds[0]) : undefined
    const primarySpec = getNodeColorSpec(theme, firstStar?.color)
    const decorVisualR =
      lod === 'micro'
        ? computeMicroPlanetRingMetrics(pl.radius, pl.shared && pl.starIds.length >= 2, isHl || isSearch).outerRadius
        : pl.radius

    drawPlanetDecorBack(ctx, p.x, p.y, decorVisualR, pl.id, primarySpec.stroke, primarySpec.fillSoft, masterTime, zoom)

    if (lod !== 'micro') {
      const lightOrigin = pl.shared
        ? ((pl.anchorNodeId ? positions.nodes?.get(pl.anchorNodeId) : undefined) ?? positions.systems.get(pl.systemId))
        : pl.starIds[0]
          ? positions.stars.get(pl.starIds[0])
          : undefined
      const lightAngle = lightOrigin ? Math.atan2(lightOrigin.y - p.y, lightOrigin.x - p.x) : -Math.PI * 0.75
      drawPlanetPieDisc(
        ctx,
        theme,
        p.x,
        p.y,
        pl.radius,
        pl.starIds,
        starById,
        zoom,
        p.spinAngle,
        true,
        pl.id,
        lightAngle
      )

      if (isSearch) {
        ctx.strokeStyle = palette.searchRing
        ctx.lineWidth = 2.2 / Math.max(0.5, zoom)
        ctx.beginPath()
        ctx.arc(p.x, p.y, pl.radius + 5 / Math.max(0.5, zoom), 0, Math.PI * 2)
        ctx.stroke()
      }
    } else {
      const ring = computeMicroPlanetRingMetrics(pl.radius, pl.shared && pl.starIds.length >= 2, isHl || isSearch)
      drawResourceDisc(
        ctx,
        theme,
        palette,
        p.x,
        p.y,
        ring.thumbnailRadius + 0.45,
        pl.kind,
        pl.thumbnailUrl,
        pl.available,
        lod,
        zoom,
        getOrRequestThumbnail,
        ring.outerRadius,
        p.spinAngle,
        false
      )

      if (pl.shared && pl.starIds.length >= 2) {
        const stepA = (Math.PI * 2) / pl.starIds.length
        const seamOverlap = 0.008
        ctx.lineWidth = ring.ringWidth
        ctx.lineCap = 'butt'
        for (let i = 0; i < pl.starIds.length; i++) {
          const st = starById.get(pl.starIds[i])
          const spec = getNodeColorSpec(theme, st?.color)
          const startA = -Math.PI * 0.5 + p.spinAngle + i * stepA
          const endA = -Math.PI * 0.5 + p.spinAngle + (i + 1) * stepA + seamOverlap
          ctx.strokeStyle = spec.fill
          ctx.beginPath()
          ctx.arc(p.x, p.y, ring.ringRadius, startA, endA)
          ctx.stroke()
        }
      } else {
        const st = pl.starIds[0] ? starById.get(pl.starIds[0]) : undefined
        const spec = getNodeColorSpec(theme, st?.color)
        ctx.strokeStyle = isSearch ? palette.searchRing : spec.fill
        ctx.lineWidth = ring.ringWidth
        ctx.beginPath()
        ctx.arc(p.x, p.y, ring.ringRadius, 0, Math.PI * 2)
        ctx.stroke()
      }

      if (isSearch) {
        ctx.strokeStyle = palette.searchRing
        ctx.lineWidth = 2.2 / Math.max(0.5, zoom)
        ctx.beginPath()
        ctx.arc(p.x, p.y, ring.outerRadius + 3.5 / Math.max(0.5, zoom), 0, Math.PI * 2)
        ctx.stroke()
      }
    }

    drawPlanetDecorFront(ctx, p.x, p.y, decorVisualR, pl.id, primarySpec.stroke, primarySpec.fillSoft, masterTime, zoom)
    ctx.restore()
  }

  // 悬停或聚焦的彗星提权至行星之上（仍低于恒星）
  for (const cm of promotedComets) {
    drawMesoMicroComet(cm)
  }
}

/**
 * 6. 恒星绘制（对齐多恒星原型：单层外光晕 + 平涂核心 + 白色细描边 + 干净单细环聚焦态；
 *    恒星不绘制任何拖尾/轨迹）。
 */
export function drawStars(
  ctx: CanvasRenderingContext2D,
  theme: MapTheme,
  palette: CanvasThemePalette,
  zoom: number,
  lod: LodTier,
  visibleStars: readonly RenderStar[],
  positions: EvaluatedUniversePositions,
  hl: HighlightSets,
  searchPreviewIds: ReadonlySet<string>
): void {
  const isDark = theme === 'dark'
  const safeZoom = Math.max(1e-4, zoom)
  const haloPad = 3 / safeZoom
  const coreStrokeWidth = 0.7 / safeZoom
  const coreStrokeColor = isDark ? 'rgba(255, 255, 255, 0.72)' : 'rgba(255, 255, 255, 0.82)'
  const haloAlpha = (highlighted: boolean) => (isDark ? (highlighted ? 0.22 : 0.17) : highlighted ? 0.19 : 0.15)

  const drawDetailedStar = (s: RenderStar) => {
    const p = positions.stars.get(s.id)
    if (!p) return
    const spec = getNodeColorSpec(theme, s.color)
    const isHl = hl.highlightedStars.has(s.id)
    const isSearch = searchPreviewIds.has(s.id)
    const r = s.radius

    ctx.save()
    ctx.globalAlpha = hl.hasActive && !isHl && !isSearch ? FOCUS_DIM_ALPHAS.body : 1

    // 1) 单层外光晕（原型：r * 2.1 + 3 CSS px，统一星色半透明，无双层阶梯与径向渐变）
    const haloR = r * 2.1 + haloPad
    ctx.fillStyle = hexToRgba(spec.fill, haloAlpha(isHl || isSearch))
    ctx.beginPath()
    ctx.arc(p.x, p.y, haloR, 0, Math.PI * 2)
    ctx.fill()

    // 2) 平涂核心 + 白色细描边（原型 core）
    ctx.fillStyle = spec.fill
    ctx.beginPath()
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2)
    ctx.fill()

    if (r * zoom >= 3.5) {
      ctx.strokeStyle = coreStrokeColor
      ctx.lineWidth = coreStrokeWidth
      ctx.beginPath()
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2)
      ctx.stroke()
    }

    // 3) 聚焦 / 搜索命中：外扩单层锐利细环（包裹外光晕，无十字准星）
    if (isHl || isSearch) {
      const invZ = 1 / safeZoom
      const ringR = Math.max(haloR + 2.6 * invZ, r + 5.5 * invZ)
      ctx.strokeStyle = isSearch ? palette.searchRing : spec.ring
      ctx.lineWidth = 1.5 / safeZoom
      ctx.beginPath()
      ctx.arc(p.x, p.y, ringR, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.restore()
  }

  if (lod !== 'micro') {
    // macro/meso：同色号、同强调态与同描边档位的恒星合批成单条 path，避免万级 save/restore 与逐颗渐变；
    // 单层光晕 + 平涂核心 + 可选白色细描边，与原型一致且只需 2 次 fill + 至多 1 次 stroke。
    const buckets = new Map<
      string,
      {
        fill: string
        haloFill: string
        strokeFill: string | null
        dim: boolean
        pts: number[]
      }
    >()
    const detailed: RenderStar[] = []
    for (const s of visibleStars) {
      const p = positions.stars.get(s.id)
      if (!p) continue
      const isHl = hl.highlightedStars.has(s.id)
      const isSearch = searchPreviewIds.has(s.id)
      if (isHl || isSearch) {
        detailed.push(s)
        continue
      }
      const spec = getNodeColorSpec(theme, s.color)
      const dim = hl.hasActive
      const outline = s.radius * zoom >= 3.5
      const key = `${s.color}|${dim ? 1 : 0}|${outline ? 1 : 0}`
      let bucket = buckets.get(key)
      if (!bucket) {
        bucket = {
          fill: spec.fill,
          haloFill: hexToRgba(spec.fill, haloAlpha(false)),
          strokeFill: outline ? coreStrokeColor : null,
          dim,
          pts: []
        }
        buckets.set(key, bucket)
      }
      bucket.pts.push(p.x, p.y, s.radius)
    }

    for (const bucket of buckets.values()) {
      ctx.save()
      ctx.globalAlpha = bucket.dim ? FOCUS_DIM_ALPHAS.body : 1

      ctx.fillStyle = bucket.haloFill
      ctx.beginPath()
      for (let i = 0; i < bucket.pts.length; i += 3) {
        const x = bucket.pts[i]!
        const y = bucket.pts[i + 1]!
        const rr = bucket.pts[i + 2]! * 2.1 + haloPad
        ctx.moveTo(x + rr, y)
        ctx.arc(x, y, rr, 0, Math.PI * 2)
      }
      ctx.fill()

      ctx.fillStyle = bucket.fill
      ctx.beginPath()
      for (let i = 0; i < bucket.pts.length; i += 3) {
        const x = bucket.pts[i]!
        const y = bucket.pts[i + 1]!
        const rr = bucket.pts[i + 2]!
        ctx.moveTo(x + rr, y)
        ctx.arc(x, y, rr, 0, Math.PI * 2)
      }
      ctx.fill()

      if (bucket.strokeFill) {
        ctx.strokeStyle = bucket.strokeFill
        ctx.lineWidth = coreStrokeWidth
        ctx.beginPath()
        for (let i = 0; i < bucket.pts.length; i += 3) {
          const x = bucket.pts[i]!
          const y = bucket.pts[i + 1]!
          const rr = bucket.pts[i + 2]!
          ctx.moveTo(x + rr, y)
          ctx.arc(x, y, rr, 0, Math.PI * 2)
        }
        ctx.stroke()
      }
      ctx.restore()
    }
    for (const s of detailed) drawDetailedStar(s)
    return
  }

  for (const s of visibleStars) drawDetailedStar(s)
}

/**
 * 宏观（macro）LOD 恒星星尘与能量晕：
 * 在不逐颗求值或绘制数万颗行星的前提下，按恒星 resourceCount 绘制确定性星尘粒子与柔和能量晕，
 * 直观传达各主题的资源体量与星系密度。
 */
export function drawMacroStarDustAndHalos(
  ctx: CanvasRenderingContext2D,
  theme: MapTheme,
  z: number,
  visibleStars: readonly RenderStar[],
  positions: EvaluatedUniversePositions,
  hl: HighlightSets
): void {
  if (visibleStars.length === 0) return
  const dotRadius = Math.max(1.2 / z, 2.2)
  const haloAlphaBase = theme === 'dark' ? 0.14 : 0.11
  const dustAlphaBase = theme === 'dark' ? 0.42 : 0.34

  ctx.save()
  for (let i = 0; i < visibleStars.length; i++) {
    const s = visibleStars[i]!
    if (s.resourceCount <= 0) continue
    const pos = positions.stars.get(s.id)
    if (!pos) continue
    const dimmed = hl.hasActive && !hl.highlightedStars.has(s.id)
    const spec = getNodeColorSpec(theme, s.color)
    const scaleFactor = Math.log1p(s.resourceCount)
    const outerR = Math.min(Math.max(s.envelopeRadius * 0.72, s.radius * 3.4), s.radius * 2.4 + scaleFactor * 26)

    // 柔和能量晕（单次径向填充）
    const haloAlpha = dimmed ? haloAlphaBase * 0.25 : haloAlphaBase * Math.min(1.6, 0.65 + scaleFactor * 0.12)
    ctx.fillStyle = hexToRgba(spec.glow, haloAlpha)
    ctx.beginPath()
    ctx.arc(pos.x, pos.y, outerR, 0, Math.PI * 2)
    ctx.fill()

    // 确定性星尘点云（按 resourceCount 对数缩放粒子数，上限 18 颗/星）
    const dustCount = Math.min(18, Math.max(3, Math.round(scaleFactor * 2.4)))
    const innerR = s.radius * 2.1
    const spanR = Math.max(12, outerR - innerR)
    const seedBase = hashString32(s.id)
    ctx.fillStyle = hexToRgba(spec.fill, dimmed ? dustAlphaBase * 0.22 : dustAlphaBase)
    ctx.beginPath()
    for (let k = 0; k < dustCount; k++) {
      const h1 = hashUnitByte(seedBase, k * 3 + 1)
      const h2 = hashUnitByte(seedBase, k * 3 + 2)
      const angle = ((k + h1 * 0.75) / dustCount) * Math.PI * 2 + s.tiltAngle
      const dist = innerR + (0.18 + 0.82 * Math.sqrt(h2)) * spanR
      const px = pos.x + Math.cos(angle) * dist
      const py = pos.y + Math.sin(angle) * dist
      ctx.moveTo(px + dotRadius, py)
      ctx.arc(px, py, dotRadius, 0, Math.PI * 2)
    }
    ctx.fill()
  }
  ctx.restore()
}

/**
 * 静态外环未分类星尘带：
 * 骨架模式下后端不下发数千颗独立无标签彗星，仅返回 totalCometCount；
 * 前端在银河系外缘渲染一层轻量、缓慢旋转的星尘环带作为“未分类资源带”视觉入口。
 */
export function drawOuterCometDustBand(
  ctx: CanvasRenderingContext2D,
  theme: MapTheme,
  palette: CanvasThemePalette,
  uni: RenderUniverse,
  z: number,
  masterTime: number,
  galacticPauseOffset: number,
  viewBounds: ViewWorldBounds
): void {
  const totalComets = uni.totalCometCount ?? 0
  if (totalComets <= 0 || uni.comets.length > 0) return

  const baseEnv = Math.max(uni.systemsEnvelopeRadius, 620)
  const bandRadius = baseEnv + 180
  const bandHalfWidth = 85
  const outerBound = bandRadius + bandHalfWidth + 20
  if (
    viewBounds.maxX < -outerBound ||
    viewBounds.minX > outerBound ||
    viewBounds.maxY < -outerBound ||
    viewBounds.minY > outerBound
  ) {
    return
  }

  const galacticTime = masterTime - galacticPauseOffset
  const rotOffset = galacticTime * uni.galacticAngularSpeed * 0.45
  const particleCount = Math.min(220, Math.max(32, Math.round(Math.log1p(totalComets) * 24)))
  const dotRadius = Math.max(1.1 / z, 2.0)

  ctx.save()
  ctx.strokeStyle = hexToRgba(palette.cometBody, theme === 'dark' ? 0.12 : 0.15)
  ctx.lineWidth = Math.max(1.0 / z, 1.4)
  ctx.setLineDash([12 / z, 10 / z])
  ctx.beginPath()
  ctx.arc(0, 0, bandRadius, 0, Math.PI * 2)
  ctx.stroke()
  ctx.setLineDash([])

  const seed = hashString32(uni.topologyHash || 'outer-comet-band')
  ctx.fillStyle = hexToRgba(palette.cometBody, theme === 'dark' ? 0.36 : 0.3)
  ctx.beginPath()
  for (let i = 0; i < particleCount; i++) {
    const u1 = hashUnitByte(seed, i * 2 + 1)
    const u2 = hashUnitByte(seed, i * 2 + 2)
    const angle = ((i + u1 * 0.8) / particleCount) * Math.PI * 2 + rotOffset
    const r = bandRadius + (u2 - 0.5) * 2 * bandHalfWidth
    const x = Math.cos(angle) * r
    const y = Math.sin(angle) * r
    if (
      x + dotRadius < viewBounds.minX ||
      x - dotRadius > viewBounds.maxX ||
      y + dotRadius < viewBounds.minY ||
      y - dotRadius > viewBounds.maxY
    ) {
      continue
    }
    ctx.moveTo(x + dotRadius, y)
    ctx.arc(x, y, dotRadius, 0, Math.PI * 2)
  }
  ctx.fill()
  ctx.restore()
}
