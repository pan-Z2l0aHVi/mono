import { resolveLodTier } from './camera'
import { computeMicroPlanetRingMetrics } from './renderer'
import type {
  EvaluatedUniversePositions,
  LodTier,
  RenderComet,
  RenderPlanet,
  RenderUniverse,
  UniverseHitTarget,
  WorldPoint
} from './types'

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
      ? (() => {
          const ring = computeMicroPlanetRingMetrics(planet.radius, planet.shared && planet.starIds.length >= 2, false)
          return ring.thumbnailRadius + ring.ringWidth
        })()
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

/**
 * 星系图命中检测：
 * 1. 天体（CelestialBody）严格优先于引力线（GravityLink）：恒星 > 行星 > 彗星 > 引力线；
 * 2. 可选传入 preferredTarget（当前已悬停目标）：当指针仍处于其自身热区内时，仅允许更高视觉层级（如恒星）
 *    抢占，禁止视觉在其下的普通行星抢占已置顶悬停的彗星，避免局部暂停下高速行星掠过劫持交互；
 * 3. 轨道（Orbit）为纯视觉引导元素，不参与命中检测；
 * 4. 超远景下为恒星保留最小屏幕点击热区保底（12px）。
 */
export function hitTestUniverse(
  worldPoint: WorldPoint,
  universe: RenderUniverse,
  positions: EvaluatedUniversePositions,
  zoom: number,
  preferredTarget?: UniverseHitTarget | null
): UniverseHitTarget | null {
  const safeZoom = Math.max(0.025, zoom)
  const lod = resolveLodTier(safeZoom, null)

  // 1. 恒星（最高视觉层，含超远景最小点击热区保底）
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
  if (bestStar) {
    return { kind: 'star', id: bestStar.id }
  }

  // 1.5 防抢占锁定：悬停彗星在渲染层置顶于普通行星之上，指针仍在其热区内时禁止路过行星抢占
  if (preferredTarget?.kind === 'comet') {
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

  // 2. 行星（专属与共享；微观缩放下复用渲染外环度量，宏观/中观扩大区域热区）
  let bestPlanet: { id: string; dist: number } | null = null
  for (const planet of universe.planets) {
    const pos = positions.planets.get(planet.id)
    if (!pos) continue
    const hitRadius = planetHitRadius(planet, safeZoom, lod)
    const dist = Math.hypot(worldPoint.x - pos.x, worldPoint.y - pos.y)
    if (dist <= hitRadius && (!bestPlanet || dist < bestPlanet.dist)) {
      bestPlanet = { id: planet.id, dist }
    }
  }
  if (bestPlanet) {
    return { kind: 'planet', id: bestPlanet.id }
  }

  // 3. 彗星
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
  if (bestComet) {
    return { kind: 'comet', id: bestComet.id }
  }

  // 4. 引力线（仅在未命中任何天体时判定）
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

  // 5. 缩小 LOD 区域兜底：鼠标落入恒星系包络区域内即可选中对应恒星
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

/**
 * 行星公转轨道悬停检测（仅在非 macro LOD 下生效，用于鼠标悬停在轨道线附近时点亮对应轨道）。
 */
export function hitTestPlanetOrbit(
  worldPoint: WorldPoint,
  universe: RenderUniverse,
  positions: EvaluatedUniversePositions,
  zoom: number
): string | null {
  const safeZoom = Math.max(0.025, zoom)
  const lod = resolveLodTier(safeZoom, null)
  if (lod === 'macro') return null

  const tolerance = Math.max(8 / safeZoom, 6)
  let best: { id: string; dist: number } | null = null

  for (const pl of universe.planets) {
    const a = pl.orbit.semiMajor
    const b = pl.orbit.semiMinor
    if (a <= 0 || b <= 0) continue

    const cosR = Math.cos(pl.orbit.rotation)
    const sinR = Math.sin(pl.orbit.rotation)
    let cx = 0
    let cy = 0
    if (pl.shared) {
      const sp = positions.systems.get(pl.systemId)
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
