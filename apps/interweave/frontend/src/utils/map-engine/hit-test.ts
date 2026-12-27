import { ABSOLUTE_MIN_ZOOM, resolveLodTier } from './camera'
import { computeMicroPlanetRingMetrics } from './metrics'
import type {
  EvaluatedUniversePositions,
  LodTier,
  RenderComet,
  RenderPlanet,
  RenderUniverse,
  UniverseHitTarget,
  WorldPoint
} from './types'

export interface HitTestOptions {
  lod?: LodTier
  promotedCometIds?: ReadonlySet<string>
}

function pointToSegmentDistance(p: WorldPoint, a: WorldPoint, b: WorldPoint): number {
  const abx = b.x - a.x
  const aby = b.y - a.y
  const lenSq = abx * abx + aby * aby
  if (lenSq <= 1e-6) {
    return Math.hypot(p.x - a.x, p.y - a.y)
  }
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / lenSq))
  const cx = a.x + t * abx
  const cy = a.y + t * aby
  return Math.hypot(p.x - cx, p.y - cy)
}

function planetHitRadius(planet: RenderPlanet, safeZoom: number, lod: LodTier): number {
  const visualRadius =
    lod === 'micro'
      ? computeMicroPlanetRingMetrics(planet.radius, planet.shared && planet.starIds.length >= 2, false).outerRadius
      : planet.radius
  if (lod === 'macro') {
    return Math.max(visualRadius + 10 / safeZoom, 22 / safeZoom)
  }
  if (lod === 'meso') {
    return Math.max(visualRadius + 6 / safeZoom, 14 / safeZoom)
  }
  return Math.max(visualRadius + 3 / safeZoom, 8 / safeZoom)
}

function cometHitRadius(comet: RenderComet, safeZoom: number, lod: LodTier): number {
  if (lod === 'macro') {
    return Math.max(comet.radius + 10 / safeZoom, 22 / safeZoom)
  }
  if (lod === 'meso') {
    return Math.max(comet.radius + 6 / safeZoom, 14 / safeZoom)
  }
  return Math.max(comet.radius + 3 / safeZoom, 8 / safeZoom)
}

function findBestStar(
  worldPoint: WorldPoint,
  universe: RenderUniverse,
  positions: EvaluatedUniversePositions,
  safeZoom: number,
  lod: LodTier
): UniverseHitTarget | null {
  let bestStar: { id: string; dist: number } | null = null
  for (const star of universe.stars) {
    const pos = positions.stars.get(star.id)
    if (!pos) continue
    const hitRadius =
      lod === 'macro'
        ? Math.max(star.radius + 6 / safeZoom, 14 / safeZoom)
        : Math.max(star.radius + 4 / safeZoom, 12 / safeZoom)
    const dist = Math.hypot(worldPoint.x - pos.x, worldPoint.y - pos.y)
    if (dist <= hitRadius && (!bestStar || dist < bestStar.dist)) {
      bestStar = { id: star.id, dist }
    }
  }
  return bestStar ? { kind: 'star', id: bestStar.id } : null
}

function collectNearbySystemIds(
  worldPoint: WorldPoint,
  universe: RenderUniverse,
  positions: EvaluatedUniversePositions,
  margin: number
): Set<number> | null {
  if (universe.systems.length === 0) return null
  const nearby = new Set<number>()
  for (const sys of universe.systems) {
    const sp = positions.systems.get(sys.id)
    if (!sp) continue
    const reach = sys.boundingRadius + margin
    const dx = worldPoint.x - sp.x
    const dy = worldPoint.y - sp.y
    if (dx * dx + dy * dy <= reach * reach) {
      nearby.add(sys.id)
    }
  }
  return nearby
}

function findBestPlanet(
  worldPoint: WorldPoint,
  universe: RenderUniverse,
  positions: EvaluatedUniversePositions,
  safeZoom: number,
  lod: LodTier
): UniverseHitTarget | null {
  const nearbySystems = collectNearbySystemIds(worldPoint, universe, positions, Math.max(80, 32 / safeZoom))
  let bestPlanet: { id: string; dist: number } | null = null
  for (const planet of universe.planets) {
    if (nearbySystems !== null && !nearbySystems.has(planet.systemId)) continue
    const pos = positions.planets.get(planet.id)
    if (!pos) continue
    const hitRadius = planetHitRadius(planet, safeZoom, lod)
    const dist = Math.hypot(worldPoint.x - pos.x, worldPoint.y - pos.y)
    if (dist <= hitRadius && (!bestPlanet || dist < bestPlanet.dist)) {
      bestPlanet = { id: planet.id, dist }
    }
  }
  return bestPlanet ? { kind: 'planet', id: bestPlanet.id } : null
}

function findBestComet(
  worldPoint: WorldPoint,
  universe: RenderUniverse,
  positions: EvaluatedUniversePositions,
  safeZoom: number,
  lod: LodTier
): UniverseHitTarget | null {
  let bestComet: { id: string; dist: number } | null = null
  for (const comet of universe.comets) {
    const pos = positions.comets.get(comet.id)
    if (!pos) continue
    const hitRadius = cometHitRadius(comet, safeZoom, lod)
    const dist = Math.hypot(worldPoint.x - pos.x, worldPoint.y - pos.y)
    if (dist <= hitRadius && (!bestComet || dist < bestComet.dist)) {
      bestComet = { id: comet.id, dist }
    }
  }
  return bestComet ? { kind: 'comet', id: bestComet.id } : null
}

/**
 * 星系图命中检测（与渲染原子层级及 LOD 严格同步）：
 * - 置顶彗星（悬停/聚焦提升）在全 LOD 下防抢占优先；
 * - meso / micro：`promotedComet > planet > comet > star > gravityLink`（与行星整体压盖恒星光晕的视觉层级一致）；
 * - macro：`promotedComet > star > planet > comet > gravityLink > 恒星系区域兜底`（避免宏观密集星团误点行星）；
 * - 轨道（Orbit）为纯视觉引导元素，不参与本函数命中检测。
 */
export function hitTestUniverse(
  worldPoint: WorldPoint,
  universe: RenderUniverse,
  positions: EvaluatedUniversePositions,
  zoom: number,
  preferredTarget?: UniverseHitTarget | null,
  options?: HitTestOptions
): UniverseHitTarget | null {
  const safeZoom = Math.max(ABSOLUTE_MIN_ZOOM, zoom)
  const lod = options?.lod ?? resolveLodTier(safeZoom, null)

  // 0. 置顶彗星防抢占（兼容 promotedCometIds 与旧参数 preferredTarget）
  const promotedIds = options?.promotedCometIds
  let bestPromotedComet: { id: string; dist: number } | null = null
  if (promotedIds && promotedIds.size > 0) {
    for (const comet of universe.comets) {
      if (!promotedIds.has(comet.id)) continue
      const pos = positions.comets.get(comet.id)
      if (!pos) continue
      const dist = Math.hypot(worldPoint.x - pos.x, worldPoint.y - pos.y)
      if (dist <= cometHitRadius(comet, safeZoom, lod) && (!bestPromotedComet || dist < bestPromotedComet.dist)) {
        bestPromotedComet = { id: comet.id, dist }
      }
    }
  }
  if (!bestPromotedComet && preferredTarget?.kind === 'comet') {
    const comet = universe.comets.find(c => c.id === preferredTarget.id)
    const pos = positions.comets.get(preferredTarget.id)
    if (
      comet &&
      pos &&
      Math.hypot(worldPoint.x - pos.x, worldPoint.y - pos.y) <= cometHitRadius(comet, safeZoom, lod)
    ) {
      return preferredTarget
    }
  }
  if (bestPromotedComet) {
    return { kind: 'comet', id: bestPromotedComet.id }
  }

  if (lod === 'macro') {
    // 宏观：保留恒星优先，避免密集星团误点行星
    const starHit = findBestStar(worldPoint, universe, positions, safeZoom, lod)
    if (starHit) return starHit

    const planetHit = findBestPlanet(worldPoint, universe, positions, safeZoom, lod)
    if (planetHit) return planetHit

    const cometHit = findBestComet(worldPoint, universe, positions, safeZoom, lod)
    if (cometHit) return cometHit
  } else {
    // 中观 / 微观：与视觉层级一致（行星/彗星原子层在恒星及光晕之上）
    const planetHit = findBestPlanet(worldPoint, universe, positions, safeZoom, lod)
    if (planetHit) return planetHit

    const cometHit = findBestComet(worldPoint, universe, positions, safeZoom, lod)
    if (cometHit) return cometHit

    const starHit = findBestStar(worldPoint, universe, positions, safeZoom, lod)
    if (starHit) return starHit
  }

  // 引力线（仅在未命中任何天体时判定）
  const edgeTolerance = Math.max(7 / safeZoom, 6)
  let bestLink: { id: string; sourceId: string; targetId: string; dist: number } | null = null
  for (const link of universe.gravityLinks) {
    const src = positions.stars.get(link.sourceId)
    const dst = positions.stars.get(link.targetId)
    if (!src || !dst) continue
    const dist = pointToSegmentDistance(worldPoint, src, dst)
    if (dist <= edgeTolerance && (!bestLink || dist < bestLink.dist)) {
      bestLink = { id: link.id, sourceId: link.sourceId, targetId: link.targetId, dist }
    }
  }
  if (bestLink) {
    return {
      kind: 'gravityLink',
      id: bestLink.id,
      sourceId: bestLink.sourceId,
      targetId: bestLink.targetId
    }
  }

  // 缩小 LOD 区域兜底：鼠标落入恒星系包络区域内即可选中对应恒星
  if (lod === 'macro') {
    let regionStar: { id: string; dist: number } | null = null
    for (const star of universe.stars) {
      const pos = positions.stars.get(star.id)
      if (!pos) continue
      const regionRadius = Math.max(star.radius + 10 / safeZoom, Math.min(star.envelopeRadius * 0.85, 34 / safeZoom))
      const dist = Math.hypot(worldPoint.x - pos.x, worldPoint.y - pos.y)
      if (dist <= regionRadius && (!regionStar || dist < regionStar.dist)) {
        regionStar = { id: star.id, dist }
      }
    }
    if (regionStar) {
      return { kind: 'star', id: regionStar.id }
    }
  }

  return null
}

/** 允许触发行星轨道线独立悬停点亮的最小缩放倍率（低于此值时轨道间距过密且常显标签已渐隐）。 */
export const ORBIT_HOVER_MIN_ZOOM = 0.36

/** 单条行星轨道允许独立悬停点亮的最小屏幕短半轴像素半径，避免紧贴恒星光晕的微缩轨道误触。 */
export const MIN_ORBIT_HOVER_SCREEN_RADIUS = 28

export function canHoverPlanetOrbits(zoom: number, lod: LodTier): boolean {
  return lod !== 'macro' && zoom >= ORBIT_HOVER_MIN_ZOOM
}

/**
 * 行星公转轨道悬停检测（仅在非 macro LOD 且缩放与轨道屏幕半径清晰可辨时生效，用于鼠标悬停在轨道线附近时点亮对应轨道）。
 */
export function hitTestPlanetOrbit(
  worldPoint: WorldPoint,
  universe: RenderUniverse,
  positions: EvaluatedUniversePositions,
  zoom: number,
  lodOverride?: LodTier
): string | null {
  const safeZoom = Math.max(ABSOLUTE_MIN_ZOOM, zoom)
  const lod = lodOverride ?? resolveLodTier(safeZoom, null)
  if (!canHoverPlanetOrbits(safeZoom, lod)) return null

  const tolerance = Math.max(7 / safeZoom, 5)
  const nearbySystems = collectNearbySystemIds(worldPoint, universe, positions, tolerance + 60)
  let best: { id: string; dist: number } | null = null

  for (const pl of universe.planets) {
    if (nearbySystems !== null && !nearbySystems.has(pl.systemId)) continue
    const a = pl.orbit.semiMajor
    const b = pl.orbit.semiMinor
    if (a <= 0 || b <= 0 || b * safeZoom < MIN_ORBIT_HOVER_SCREEN_RADIUS) continue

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

    const dx = worldPoint.x - cx
    const dy = worldPoint.y - cy
    const lx = dx * cosR + dy * sinR
    const ly = -dx * sinR + dy * cosR

    const nx = lx / (a * a)
    const ny = ly / (b * b)
    const grad = Math.hypot(nx, ny)
    if (grad <= 1e-12) continue
    const dist = Math.abs(lx * nx + ly * ny - 1) / (2 * grad)
    if (dist <= tolerance && (!best || dist < best.dist)) {
      best = { id: pl.id, dist }
    }
  }

  return best?.id ?? null
}
