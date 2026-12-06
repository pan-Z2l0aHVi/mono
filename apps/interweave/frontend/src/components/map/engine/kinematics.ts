import type {
  EvaluatedCometPos,
  EvaluatedSystemPos,
  EvaluatedUniversePositions,
  RenderComet,
  RenderPlanet,
  RenderStar,
  RenderStarSystem,
  RenderUniverse,
  UniverseFocusTarget,
  WorldPoint
} from './types'

/**
 * 纯三角函数求值单个星系中心在公转时钟 t（秒）下的世界坐标。
 * 以静态中心 (centerX, centerY) 为唯一权威，推导极坐标半径与起始角以保证 t=0 与 t>0 连续无跳变。
 */
export function evaluateSystemPosition(sys: RenderStarSystem, t: number): EvaluatedSystemPos {
  if (sys.angularSpeed === 0) {
    return { x: sys.centerX, y: sys.centerY }
  }
  const radius = Math.hypot(sys.centerX, sys.centerY)
  if (radius === 0) {
    return { x: sys.centerX, y: sys.centerY }
  }
  const angle = Math.atan2(sys.centerY, sys.centerX) + sys.angularSpeed * t
  return {
    x: Math.cos(angle) * radius,
    y: Math.sin(angle) * radius
  }
}

/**
 * 恒星随所属星系中心刚体平移，保持多星核零重叠几何关系不变。
 */
export function evaluateStarPosition(star: RenderStar, systemPos: EvaluatedSystemPos | undefined): WorldPoint {
  if (!systemPos) return { x: star.x, y: star.y }
  return {
    x: systemPos.x + star.localX,
    y: systemPos.y + star.localY
  }
}

/**
 * 纯三角函数求值单颗行星（S 型专属或 P 型环多星）在公转时钟 t 下的世界坐标。
 */
export function evaluatePlanetPosition(
  planet: RenderPlanet,
  t: number,
  starPosMap: ReadonlyMap<string, WorldPoint>,
  systemPosMap: ReadonlyMap<number, EvaluatedSystemPos>
): WorldPoint {
  const { orbit } = planet
  const theta = orbit.initialPhase + orbit.angularSpeed * t
  const cosR = Math.cos(orbit.rotation)
  const sinR = Math.sin(orbit.rotation)

  if (orbit.kind === 'shared') {
    const center = systemPosMap.get(planet.systemId)
    if (!center) return { x: planet.x, y: planet.y }
    const ex = Math.cos(theta) * orbit.semiMajor
    const ey = Math.sin(theta) * orbit.semiMinor
    return {
      x: center.x + ex * cosR - ey * sinR,
      y: center.y + ex * sinR + ey * cosR
    }
  }

  const parentStarId = planet.starIds[0]
  const anchor = parentStarId ? starPosMap.get(parentStarId) : undefined
  if (!anchor) return { x: planet.x, y: planet.y }

  const ex = orbit.focusShift + Math.cos(theta) * orbit.semiMajor
  const ey = Math.sin(theta) * orbit.semiMinor
  return {
    x: anchor.x + ex * cosR - ey * sinR,
    y: anchor.y + ex * sinR + ey * cosR
  }
}

/**
 * 纯三角函数求值单颗深空外环彗星在公转时钟 t 下的世界坐标与速度线彗尾角度。
 * 同样以静态坐标 (x, y) 与初始 tailAngle 为权威，按角位移增量连续旋转。
 */
export function evaluateCometPosition(comet: RenderComet, t: number): EvaluatedCometPos {
  const radius = Math.hypot(comet.x, comet.y)
  if (comet.angularSpeed === 0 || radius === 0) {
    return { x: comet.x, y: comet.y, tailAngle: comet.tailAngle }
  }
  const delta = comet.angularSpeed * t
  const ang = Math.atan2(comet.y, comet.x) + delta
  return {
    x: Math.cos(ang) * radius,
    y: Math.sin(ang) * radius,
    tailAngle: comet.tailAngle + delta
  }
}

/**
 * 一次性求值当前帧全宇宙全部星系、恒星、行星与彗星的实时世界坐标。
 * 可传入过渡位移映射（~400ms 拓扑变更衰减弹簧）叠加到目标实体上。
 */
export function evaluateUniversePositions(
  universe: RenderUniverse,
  t: number,
  transitionOffsets?: ReadonlyMap<string, WorldPoint>
): EvaluatedUniversePositions {
  const systems = new Map<number, EvaluatedSystemPos>()
  for (const sys of universe.systems) {
    systems.set(sys.id, evaluateSystemPosition(sys, t))
  }

  const stars = new Map<string, WorldPoint>()
  for (const star of universe.stars) {
    const pos = evaluateStarPosition(star, systems.get(star.systemId))
    const off = transitionOffsets?.get(`star:${star.id}`)
    stars.set(star.id, off ? { x: pos.x + off.x, y: pos.y + off.y } : pos)
  }

  const planets = new Map<string, WorldPoint>()
  for (const planet of universe.planets) {
    const pos = evaluatePlanetPosition(planet, t, stars, systems)
    const off = transitionOffsets?.get(`res:${planet.id}`)
    planets.set(planet.id, off ? { x: pos.x + off.x, y: pos.y + off.y } : pos)
  }

  const comets = new Map<string, EvaluatedCometPos>()
  for (const comet of universe.comets) {
    const pos = evaluateCometPosition(comet, t)
    const off = transitionOffsets?.get(`res:${comet.id}`)
    comets.set(comet.id, off ? { x: pos.x + off.x, y: pos.y + off.y, tailAngle: pos.tailAngle } : pos)
  }

  return { systems, stars, planets, comets }
}

/**
 * 读取任意聚焦/命中目标在当前帧的世界锚点坐标。
 */
export function resolveTargetWorldPosition(
  target: UniverseFocusTarget,
  positions: EvaluatedUniversePositions
): WorldPoint | null {
  if (target.kind === 'star') {
    return positions.stars.get(target.id) ?? null
  }
  if (target.kind === 'planet') {
    return positions.planets.get(target.id) ?? null
  }
  if (target.kind === 'comet') {
    const pos = positions.comets.get(target.id)
    return pos ? { x: pos.x, y: pos.y } : null
  }
  const src = positions.stars.get(target.sourceId)
  const dst = positions.stars.get(target.targetId)
  if (!src || !dst) return null
  return {
    x: (src.x + dst.x) * 0.5,
    y: (src.y + dst.y) * 0.5
  }
}
