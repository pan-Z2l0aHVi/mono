import type {
  BridgeResourcesDTO,
  CometDTO,
  CooccurringTagDTO,
  GravityLinkDTO,
  LocalMapDTO,
  PlanetDTO,
  ResourceDTO,
  StarDTO,
  StarSystemDTO,
  TagDTO,
  UniverseDTO
} from '../../../interweave/frontend/bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'
import {
  ResourceKind,
  TagColor
} from '../../../interweave/frontend/bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import { solveKeplerEccentricAnomaly } from '../../../interweave/frontend/src/utils/map-engine/kinematics'
import {
  SPIRAL_ARMS,
  SPIRAL_R0,
  spiralRadius,
  spiralTForRadius
} from '../../../interweave/frontend/src/utils/map-engine/metrics'

const PLANET_RADIUS = 7.5
const SHARED_PLANET_RADIUS = 8.0
const STAR_MIN_RADIUS = PLANET_RADIUS * 2.0
const STAR_MAX_RADIUS = PLANET_RADIUS * 4.0
const STAR_VISUAL_HALO_FACTOR = 1.74
const PLANET_VISUAL_RADIUS = 25.5
const SHARED_PLANET_VISUAL_RADIUS = 28.0
const COMET_RADIUS = 5.2
const MIN_BODY_CLEARANCE = 14.0
const S_ORBIT_NEAR_GAP = 58.0
const S_ORBIT_FAR_GAP = 26.0
const P_ORBIT_NEAR_GAP = 62.0
const P_ORBIT_FAR_GAP = 29.0
const ORBIT_GAP_DECAY = 3.5
const LABEL_SAFE_BAND = 28.0
const INNER_CORRIDOR = 240.0
const SYSTEM_GAP = 340.0
const SINGLE_STAR_GAP = 460.0
const GALACTIC_CORE_VOID = 280.0
const GALACTIC_ANGULAR_SPEED = -0.025
const CORE_MIN_ANGULAR_SPEED = 0.036
const CORE_MAX_ANGULAR_SPEED = 0.14
const COMET_BASE_PURE_ENV_R = 620.0
const COMET_PURE_MIN_PERI = 140.0
const COMET_MIN_ECC = 0.48
const COMET_MAX_ECC = 0.72
const COMET_FLOOR_ECC = 0.2
const COMET_MAX_EXTRA_MARGIN = 1800.0
const COMET_MAX_COUNT_EXTRA_MARGIN = 600.0
const COMET_MAX_PERI_LINEAR_V = 130.0
const COMET_MIN_ANGULAR_SPEED = 0.01
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))
const TWO_PI = Math.PI * 2

const S_TYPE_SPEED = { refA: 170.0, baseSpeed: 0.62, minBaseSpeed: 0.006, maxOmega: 1.8, maxLinearV: 260.0 }
const P_TYPE_SPEED = { refA: 460.0, baseSpeed: 0.36, minBaseSpeed: 0.006, maxOmega: 0.65, maxLinearV: 210.0 }

function orbitRingGap(ringIdx: number, nearGap: number, farGap: number, decay: number): number {
  if (ringIdx <= 0 || decay <= 0) return nearGap
  return farGap + (nearGap - farGap) * Math.exp(-ringIdx / decay)
}

function orbitTiltJitter(
  unit: number,
  approxA: number,
  ringGap: number,
  baseAspect: number,
  ecc: number,
  maxHalfSpan: number
): number {
  const geomScale = Math.max(approxA * (1.0 - baseAspect + Math.abs(ecc) + 0.02), 1.0)
  const halfSpan = Math.min(maxHalfSpan, (0.28 * ringGap) / geomScale)
  return (unit - 0.5) * 2.0 * halfSpan
}

function fnv32a(input: string): number {
  let h = 2166136261
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function unitHash(seed: string): number {
  return fnv32a(seed) / 0xffffffff
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

function spinDirection(seed: string): number {
  return fnv32a(seed) % 2 === 0 ? 1 : -1
}

function planetAngularSpeed(
  semiMajor: number,
  profile: typeof S_TYPE_SPEED,
  resourceId: string,
  mainSpin: number
): number {
  const raw = semiMajor <= 0 ? profile.minBaseSpeed : profile.baseSpeed * Math.pow(profile.refA / semiMajor, 1.5)
  const base = Math.max(raw, profile.minBaseSpeed)
  const upper = semiMajor > 0 ? Math.min(profile.maxOmega, profile.maxLinearV / semiMajor) : profile.maxOmega
  const jitter = 0.8 + unitHash(`${resourceId}:orbit-speed`) * 0.45
  const speed = Math.max(1e-4, Math.min(base * jitter, upper))
  const retrograde = unitHash(`${resourceId}:orbit-retrograde`) < 0.1
  return speed * (retrograde ? -mainSpin : mainSpin)
}

function coreMutualAngularSpeed(innerCoreR: number, systemSpin: number): number {
  if (innerCoreR <= 0) return CORE_MIN_ANGULAR_SPEED * systemSpin
  const speed = clamp(0.11 * Math.pow(320.0 / innerCoreR, 1.15), CORE_MIN_ANGULAR_SPEED, CORE_MAX_ANGULAR_SPEED)
  return speed * systemSpin
}

function spiralPoint(armIdx: number, t: number): { x: number; y: number; r: number; ang: number } {
  const r = spiralRadius(t)
  const ang = (armIdx * TWO_PI) / SPIRAL_ARMS + t
  return { x: Math.cos(ang) * r, y: Math.sin(ang) * r, r, ang }
}

/**
 * 焦心位于原点、中心在 (a*ecc, 0)、短半轴为 a*aspect 的椭圆最小焦距精确闭式比值。
 */
function ellipseFocusMinFactor(ecc: number, aspect: number): number {
  const e = Math.abs(ecc)
  if (aspect < 1.0) {
    const denom = 1.0 - aspect * aspect
    if (e < denom) {
      const radicand = 1.0 - (e * e) / denom
      if (radicand > 0) return aspect * Math.sqrt(radicand)
    }
  }
  return Math.max(1e-6, 1.0 - e)
}

function pointToSegDistSq(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const abx = bx - ax
  const aby = by - ay
  const lenSq = abx * abx + aby * aby
  if (lenSq <= 1e-18) {
    const dx = px - ax
    const dy = py - ay
    return dx * dx + dy * dy
  }
  const t = clamp(((px - ax) * abx + (py - ay) * aby) / lenSq, 0, 1)
  const dx = px - (ax + t * abx)
  const dy = py - (ay + t * aby)
  return dx * dx + dy * dy
}

function orient2D(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
}

function segmentsIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): boolean {
  const o1 = orient2D(ax, ay, bx, by, cx, cy)
  const o2 = orient2D(ax, ay, bx, by, dx, dy)
  const o3 = orient2D(cx, cy, dx, dy, ax, ay)
  const o4 = orient2D(cx, cy, dx, dy, bx, by)
  return ((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))
}

function segToSegDistSq(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): number {
  if (segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy)) return 0
  return Math.min(
    pointToSegDistSq(ax, ay, cx, cy, dx, dy),
    pointToSegDistSq(bx, by, cx, cy, dx, dy),
    pointToSegDistSq(cx, cy, ax, ay, bx, by),
    pointToSegDistSq(dx, dy, ax, ay, bx, by)
  )
}

function minEllipsePairDistance(
  a1: number,
  b1: number,
  f1: number,
  rot1: number,
  a2: number,
  b2: number,
  f2: number,
  rot2: number
): number {
  const coarseN = 48
  const refineN = 12
  const step = TWO_PI / coarseN
  const cos1 = Math.cos(rot1)
  const sin1 = Math.sin(rot1)
  const cos2 = Math.cos(rot2)
  const sin2 = Math.sin(rot2)

  const p1x = new Float64Array(coarseN)
  const p1y = new Float64Array(coarseN)
  const p2x = new Float64Array(coarseN)
  const p2y = new Float64Array(coarseN)

  for (let i = 0; i < coarseN; i += 1) {
    const th = i * step
    const ct = Math.cos(th)
    const st = Math.sin(th)
    const ex1 = f1 + ct * a1
    const ey1 = st * b1
    p1x[i] = ex1 * cos1 - ey1 * sin1
    p1y[i] = ex1 * sin1 + ey1 * cos1

    const ex2 = f2 + ct * a2
    const ey2 = st * b2
    p2x[i] = ex2 * cos2 - ey2 * sin2
    p2y[i] = ex2 * sin2 + ey2 * cos2
  }

  let best1DistSq = Number.POSITIVE_INFINITY
  let best2DistSq = Number.POSITIVE_INFINITY
  let best1I = 0
  let best1J = 0
  let best2I = 0
  let best2J = 0

  for (let i = 0; i < coarseN; i += 1) {
    const x1 = p1x[i]!
    const y1 = p1y[i]!
    for (let j = 0; j < coarseN; j += 1) {
      const dx = x1 - p2x[j]!
      const dy = y1 - p2y[j]!
      const dSq = dx * dx + dy * dy
      if (dSq < best1DistSq) {
        best2DistSq = best1DistSq
        best2I = best1I
        best2J = best1J
        best1DistSq = dSq
        best1I = i
        best1J = j
      } else if (dSq < best2DistSq && (i !== best1I || j !== best1J)) {
        best2DistSq = dSq
        best2I = i
        best2J = j
      }
    }
  }

  let minDistSq = best1DistSq
  const candidates: [number, number][] = [
    [best1I, best1J],
    [best2I, best2J]
  ]
  const s1x = new Float64Array(refineN + 1)
  const s1y = new Float64Array(refineN + 1)
  const s2x = new Float64Array(refineN + 1)
  const s2y = new Float64Array(refineN + 1)

  for (const [ci, cj] of candidates) {
    const t1Start = (ci - 1) * step
    const t2Start = (cj - 1) * step
    const subStep = (2 * step) / refineN
    for (let k = 0; k <= refineN; k += 1) {
      const th1 = t1Start + k * subStep
      const ex1 = f1 + Math.cos(th1) * a1
      const ey1 = Math.sin(th1) * b1
      s1x[k] = ex1 * cos1 - ey1 * sin1
      s1y[k] = ex1 * sin1 + ey1 * cos1

      const th2 = t2Start + k * subStep
      const ex2 = f2 + Math.cos(th2) * a2
      const ey2 = Math.sin(th2) * b2
      s2x[k] = ex2 * cos2 - ey2 * sin2
      s2y[k] = ex2 * sin2 + ey2 * cos2
    }

    for (let k = 0; k < refineN; k += 1) {
      const ax = s1x[k]!
      const ay = s1y[k]!
      const bx = s1x[k + 1]!
      const by = s1y[k + 1]!
      for (let m = 0; m < refineN; m += 1) {
        const dSq = segToSegDistSq(ax, ay, bx, by, s2x[m]!, s2y[m]!, s2x[m + 1]!, s2y[m + 1]!)
        if (dSq < minDistSq) {
          minDistSq = dSq
          if (minDistSq === 0) return 0
        }
      }
    }
  }

  return Math.sqrt(minDistSq)
}

function projectOrbitPoint(
  semiMajor: number,
  semiMinor: number,
  focusShift: number,
  rotation: number,
  phase: number,
  cx = 0,
  cy = 0
): { x: number; y: number } {
  // 与 Go systems.go:90 及前端 kinematics.ts:232 保持严格一致（+focusShift）
  const lx = focusShift + semiMajor * Math.cos(phase)
  const ly = semiMinor * Math.sin(phase)
  const cosR = Math.cos(rotation)
  const sinR = Math.sin(rotation)
  return {
    x: cx + lx * cosR - ly * sinR,
    y: cy + lx * sinR + ly * cosR
  }
}

function primaryThumbnailUrl(resource: ResourceDTO): string | undefined {
  const preferred = resource.sources.find(s => s.is_preferred) ?? resource.sources[0]
  return preferred?.thumbnail_url || undefined
}

function isResourceAvailable(resource: ResourceDTO): boolean {
  const preferred = resource.sources.find(s => s.is_preferred) ?? resource.sources[0]
  return preferred ? preferred.available : false
}

function compareResourceOrder(a: ResourceDTO, b: ResourceDTO): number {
  const ca = a.created_at ?? 0
  const cb = b.created_at ?? 0
  if (ca !== cb) return ca - cb
  return a.id.localeCompare(b.id)
}

/**
 * 与 Go UniverseTopologyHash 对齐：仅纳入稳定结构字段（id、created_at、排序后的 tag_ids），
 * 排除 title 等元数据变更导致的无意义星图重排。
 */
function computeTopologyHash(resources: ResourceDTO[]): string {
  const parts = resources
    .map(
      r =>
        `${r.id}:${r.created_at ?? 0}:${r.tags
          .map(t => t.id)
          .sort()
          .join(',')}`
    )
    .sort()
  return `demo-${fnv32a(parts.join('|')).toString(16)}`
}

interface StarWork {
  tag: TagDTO
  tagId: string
  resourceCount: number
  exclusiveResources: ResourceDTO[]
  radius: number
  envRadius: number
  tiltAngle: number
  localX: number
  localY: number
  worldX: number
  worldY: number
  systemId: number
  degree: number
  topPriority: boolean
  sPlanets: PlanetDTO[]
}

interface SystemWork {
  id: number
  minTagId: string
  multiStar: boolean
  stars: StarWork[]
  sharedResources: ResourceDTO[]
  pPlanets: PlanetDTO[]
  links: GravityLinkDTO[]
  armIndex: number
  spiralT: number
  centerX: number
  centerY: number
  coreAngularSpeed: number
  boundingR: number
}

export function buildUniverseDTO(resources: ResourceDTO[]): UniverseDTO {
  const tagMap = new Map<string, TagDTO>()
  const starWorkById = new Map<string, StarWork>()
  const pairWeights = new Map<string, number>()
  const sharedResourcesAll: { res: ResourceDTO; tagIds: string[] }[] = []
  const cometResources: ResourceDTO[] = []

  const sortedResources = [...resources].sort(compareResourceOrder)

  for (const res of sortedResources) {
    const uniqueTags = new Map<string, TagDTO>()
    for (const tag of res.tags) {
      uniqueTags.set(tag.id, tag)
      if (!tagMap.has(tag.id)) tagMap.set(tag.id, tag)
    }
    const ids = [...uniqueTags.keys()].sort()
    if (ids.length === 0) {
      cometResources.push(res)
      continue
    }
    for (const id of ids) {
      let sw = starWorkById.get(id)
      if (!sw) {
        sw = {
          tag: tagMap.get(id)!,
          tagId: id,
          resourceCount: 0,
          exclusiveResources: [],
          radius: STAR_MIN_RADIUS,
          envRadius: 0,
          tiltAngle: (unitHash(`tilt:${id}`) - 0.5) * 0.4,
          localX: 0,
          localY: 0,
          worldX: 0,
          worldY: 0,
          systemId: 0,
          degree: 0,
          topPriority: false,
          sPlanets: []
        }
        starWorkById.set(id, sw)
      }
      sw.resourceCount += 1
    }

    if (ids.length === 1) {
      starWorkById.get(ids[0]!)!.exclusiveResources.push(res)
    } else {
      sharedResourcesAll.push({ res, tagIds: ids })
      for (let i = 0; i < ids.length; i += 1) {
        for (let j = i + 1; j < ids.length; j += 1) {
          const key = `${ids[i]}::${ids[j]}`
          pairWeights.set(key, (pairWeights.get(key) ?? 0) + 1)
        }
      }
    }
  }

  const allStars = [...starWorkById.values()].sort((a, b) => a.tagId.localeCompare(b.tagId))

  // 1. Scale star radii (log1p, clamped [STAR_MIN_RADIUS, STAR_MAX_RADIUS])
  let minStarLog = Number.POSITIVE_INFINITY
  let maxStarLog = Number.NEGATIVE_INFINITY
  for (const sw of allStars) {
    const lv = Math.log1p(sw.resourceCount)
    if (lv < minStarLog) minStarLog = lv
    if (lv > maxStarLog) maxStarLog = lv
  }
  const starLogSpan = maxStarLog - minStarLog
  for (const sw of allStars) {
    sw.radius =
      starLogSpan <= 1e-9
        ? STAR_MIN_RADIUS
        : STAR_MIN_RADIUS +
          ((Math.log1p(sw.resourceCount) - minStarLog) / starLogSpan) * (STAR_MAX_RADIUS - STAR_MIN_RADIUS)
  }

  // 2. Layout S-type exclusive orbits per star (aligned with Go systems.go: independent + variable gap)
  for (const sw of allStars) {
    sw.exclusiveResources.sort(compareResourceOrder)
    const starVisR = sw.radius * STAR_VISUAL_HALO_FACTOR
    const minEnv = starVisR + LABEL_SAFE_BAND + 20.0
    if (sw.exclusiveResources.length === 0) {
      sw.envRadius = minEnv
      continue
    }
    const baseClearR = starVisR + LABEL_SAFE_BAND + PLANET_VISUAL_RADIUS + MIN_BODY_CLEARANCE
    let maxExtent = minEnv
    const starSpin = spinDirection(`${sw.tagId}:star-spin`)
    const starBaseAspect = 0.87 + unitHash(`${sw.tagId}:star-aspect`) * 0.06
    const recent: { a: number; b: number; f: number; rot: number }[] = []
    let prevA = 0
    let prevMaxExtent = 0

    sw.exclusiveResources.forEach((res, idx) => {
      const hTilt = unitHash(`${res.id}:orbit-tilt`)
      const hEcc = unitHash(`${res.id}:orbit-ecc`)
      const hGap = unitHash(`${res.id}:orbit-gap`)

      const sMinGap = orbitRingGap(idx, S_ORBIT_NEAR_GAP, S_ORBIT_FAR_GAP, ORBIT_GAP_DECAY)
      const approxA = idx === 0 ? baseClearR / starBaseAspect : prevA + sMinGap / starBaseAspect
      const eccSpread = Math.min(0.05, (0.2 * sMinGap) / Math.max(approxA, 1.0))
      const ecc = 0.04 + hEcc * eccSpread
      const aspectSpread = Math.min(0.04, (0.18 * sMinGap) / Math.max(approxA, 1.0))
      const aspect = clamp(starBaseAspect + (hEcc - 0.5) * aspectSpread, 0.84, Math.sqrt(1 - ecc * ecc))
      const minFactor = ellipseFocusMinFactor(ecc, aspect)
      const orbitRot = sw.tiltAngle + orbitTiltJitter(hTilt, approxA, sMinGap, aspect, ecc, 0.2)

      let a: number
      if (idx === 0) {
        a = baseClearR / minFactor
      } else {
        a = prevA + sMinGap / minFactor + hGap * 10.0
        if (a * minFactor <= prevMaxExtent + sMinGap + 1.0) {
          let safe = false
          for (let pass = 0; pass < 16; pass += 1) {
            const bTry = a * aspect
            const fTry = a * ecc
            let minD = Number.POSITIVE_INFINITY
            for (const prev of recent) {
              const d = minEllipsePairDistance(prev.a, prev.b, prev.f, prev.rot, a, bTry, fTry, orbitRot)
              if (d < minD) minD = d
            }
            if (minD >= sMinGap + 1.0) {
              safe = true
              break
            }
            a += (sMinGap + 2.0 - minD) / minFactor
            if (a * minFactor > prevMaxExtent + sMinGap + 1.0) {
              safe = true
              break
            }
          }
          if (!safe) {
            a = Math.max(a, (prevMaxExtent + sMinGap + 2.0) / minFactor)
          }
        }
      }

      const b = a * aspect
      const fShift = a * ecc
      prevA = a
      prevMaxExtent = Math.max(prevMaxExtent, a * (1 + ecc))
      recent.push({ a, b, f: fShift, rot: orbitRot })
      if (recent.length > 3) recent.shift()

      const ringSpeed = planetAngularSpeed(a, S_TYPE_SPEED, res.id, starSpin)
      const m0 = -Math.PI * 0.35 + idx * GOLDEN_ANGLE * 1.15
      const theta = solveKeplerEccentricAnomaly(m0, ecc)
      const localPt = projectOrbitPoint(a, b, fShift, orbitRot, theta, 0, 0)

      sw.sPlanets.push({
        resource_id: res.id,
        title: res.title,
        kind: res.kind ?? ResourceKind.ResourceKindFile,
        thumbnail_url: primaryThumbnailUrl(res),
        available: isResourceAvailable(res),
        system_id: 0,
        anchor_node_id: '',
        star_ids: [sw.tagId],
        shared: false,
        x: localPt.x,
        y: localPt.y,
        radius: PLANET_RADIUS,
        orbit: {
          kind: 'exclusive',
          semi_major: a,
          semi_minor: b,
          focus_shift: fShift,
          rotation: orbitRot,
          initial_phase: theta,
          angular_speed: ringSpeed
        }
      })

      const ext = a * (1 + ecc) + PLANET_VISUAL_RADIUS + 24.0
      if (ext > maxExtent) maxExtent = ext
    })
    sw.envRadius = maxExtent
  }

  // 3. Build connected components (StarSystems)
  const adjacency = new Map<string, Set<string>>()
  for (const sw of allStars) adjacency.set(sw.tagId, new Set())
  for (const key of pairWeights.keys()) {
    const [a, b] = key.split('::')
    if (a && b && adjacency.has(a) && adjacency.has(b)) {
      adjacency.get(a)!.add(b)
      adjacency.get(b)!.add(a)
      starWorkById.get(a)!.degree += 1
      starWorkById.get(b)!.degree += 1
    }
  }

  const visited = new Set<string>()
  const sysWorks: SystemWork[] = []
  const sysByTagId = new Map<string, SystemWork>()

  for (const sw of allStars) {
    if (visited.has(sw.tagId)) continue
    const queue = [sw.tagId]
    visited.add(sw.tagId)
    const compStars: StarWork[] = []
    while (queue.length > 0) {
      const currId = queue.shift()!
      compStars.push(starWorkById.get(currId)!)
      const neighbors = [...(adjacency.get(currId) ?? [])].sort()
      for (const nextId of neighbors) {
        if (!visited.has(nextId)) {
          visited.add(nextId)
          queue.push(nextId)
        }
      }
    }
    compStars.sort((a, b) => b.resourceCount - a.resourceCount || a.tagId.localeCompare(b.tagId))
    compStars[0]!.topPriority = true
    const minTagId = compStars.reduce((acc, s) => (s.tagId < acc ? s.tagId : acc), compStars[0]!.tagId)
    const sysWork: SystemWork = {
      id: 0,
      minTagId,
      multiStar: compStars.length >= 2,
      stars: compStars,
      sharedResources: [],
      pPlanets: [],
      links: [],
      armIndex: 0,
      spiralT: 0,
      centerX: 0,
      centerY: 0,
      coreAngularSpeed: 0,
      boundingR: 0
    }
    sysWorks.push(sysWork)
    for (const st of compStars) sysByTagId.set(st.tagId, sysWork)
  }

  for (const item of sharedResourcesAll) {
    const sys = sysByTagId.get(item.tagIds[0]!)
    if (sys) sys.sharedResources.push(item.res)
  }
  for (const [key, weight] of [...pairWeights.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const [a, b] = key.split('::')
    const sys = a ? sysByTagId.get(a) : undefined
    if (sys && a && b && sys === sysByTagId.get(b)) {
      sys.links.push({ source_tag_id: a, target_tag_id: b, system_id: 0, weight })
    }
  }

  // 4. Layout system internals (FR + hard separation + P-type independent variable-gap orbits)
  for (const sys of sysWorks) {
    if (!sys.multiStar) {
      sys.stars[0]!.localX = 0
      sys.stars[0]!.localY = 0
      sys.boundingR = sys.stars[0]!.envRadius
      continue
    }

    const m = sys.stars.length
    const avgEnv = sys.stars.reduce((acc, s) => acc + s.envRadius, 0) / m
    for (let i = 0; i < m; i += 1) {
      let ang = (i * TWO_PI) / m
      if (m !== 2) ang -= Math.PI / 2
      const initR = avgEnv * 1.55 + 120.0
      sys.stars[i]!.localX = Math.cos(ang) * initR
      sys.stars[i]!.localY = Math.sin(ang) * initR
    }

    for (let iter = 0; iter < 140; iter += 1) {
      for (const l of sys.links) {
        const sa = starWorkById.get(l.source_tag_id)!
        const sb = starWorkById.get(l.target_tag_id)!
        let dx = sb.localX - sa.localX
        let dy = sb.localY - sa.localY
        let dist = Math.hypot(dx, dy)
        if (dist < 1e-6) {
          dist = 1
          dx = 1
          dy = 0
        }
        const target = sa.envRadius + sb.envRadius + INNER_CORRIDOR
        const diff = (dist - target) * 0.14
        const ux = dx / dist
        const uy = dy / dist
        sa.localX += ux * diff * 0.5
        sa.localY += uy * diff * 0.5
        sb.localX -= ux * diff * 0.5
        sb.localY -= uy * diff * 0.5
      }
      for (let i = 0; i < m; i += 1) {
        for (let j = i + 1; j < m; j += 1) {
          const sa = sys.stars[i]!
          const sb = sys.stars[j]!
          let dx = sb.localX - sa.localX
          let dy = sb.localY - sa.localY
          let dist = Math.hypot(dx, dy)
          if (dist < 1e-4) {
            dx = 0.1 * ((i % 3) - 1) || 0.1
            dy = 0.1 * ((j % 3) - 1)
            dist = Math.hypot(dx, dy)
          }
          const minD = sa.envRadius + sb.envRadius + INNER_CORRIDOR
          if (dist < minD) {
            const push = (minD - dist) * 0.55
            const ux = dx / dist
            const uy = dy / dist
            sa.localX -= ux * push
            sa.localY -= uy * push
            sb.localX += ux * push
            sb.localY += uy * push
          }
        }
      }
    }

    for (let pass = 0; pass < 40; pass += 1) {
      let moved = false
      for (let i = 0; i < m; i += 1) {
        for (let j = i + 1; j < m; j += 1) {
          const sa = sys.stars[i]!
          const sb = sys.stars[j]!
          let dx = sb.localX - sa.localX
          let dy = sb.localY - sa.localY
          let dist = Math.hypot(dx, dy)
          if (dist < 1e-4) {
            dx = 1
            dy = 0
            dist = 1
          }
          const minD = sa.envRadius + sb.envRadius + INNER_CORRIDOR
          if (dist < minD - 1e-3) {
            const push = (minD - dist) * 0.5 + 0.5
            const ux = dx / dist
            const uy = dy / dist
            sa.localX -= ux * push
            sa.localY -= uy * push
            sb.localX += ux * push
            sb.localY += uy * push
            moved = true
          }
        }
      }
      if (!moved) break
    }

    const meanX = sys.stars.reduce((acc, s) => acc + s.localX, 0) / m
    const meanY = sys.stars.reduce((acc, s) => acc + s.localY, 0) / m
    let innerCoreR = 0
    for (const sw of sys.stars) {
      sw.localX -= meanX
      sw.localY -= meanY
      const ext = Math.hypot(sw.localX, sw.localY) + sw.envRadius
      if (ext > innerCoreR) innerCoreR = ext
    }
    if (m >= 3) innerCoreR += 108.0

    sys.sharedResources.sort((a, b) => a.tags.length - b.tags.length || compareResourceOrder(a, b))
    const majorTilt =
      m === 2
        ? Math.atan2(sys.stars[1]!.localY - sys.stars[0]!.localY, sys.stars[1]!.localX - sys.stars[0]!.localX)
        : -0.14
    const minB = innerCoreR + SHARED_PLANET_VISUAL_RADIUS + MIN_BODY_CLEARANCE + 18.0
    let maxExtent = innerCoreR
    const systemSpin = spinDirection(`${sys.minTagId}:system-spin`)
    sys.coreAngularSpeed = coreMutualAngularSpeed(innerCoreR, systemSpin)
    const sysBaseAspect = 0.86 + unitHash(`${sys.minTagId}:p-base-aspect`) * 0.07

    const recentP: { a: number; b: number; rot: number }[] = []
    let prevPA = 0
    let prevPMaxExtent = 0

    sys.sharedResources.forEach((res, idx) => {
      const hTilt = unitHash(`${res.id}:p-tilt`)
      const hAspect = unitHash(`${res.id}:p-aspect`)
      const hGap = unitHash(`${res.id}:p-gap`)

      const pMinGap = orbitRingGap(idx, P_ORBIT_NEAR_GAP, P_ORBIT_FAR_GAP, ORBIT_GAP_DECAY)
      const approxA = idx === 0 ? minB / sysBaseAspect : prevPA + pMinGap / sysBaseAspect
      const aspectSpread = Math.min(0.06, (0.2 * pMinGap) / Math.max(approxA, 1.0))
      const aspect = clamp(sysBaseAspect + (hAspect - 0.5) * aspectSpread, 0.84, 0.94)
      const orbitRot = majorTilt + orbitTiltJitter(hTilt, approxA, pMinGap, aspect, 0, 0.18)

      let a: number
      if (idx === 0) {
        a = minB / aspect
      } else {
        a = prevPA + pMinGap / aspect + hGap * 10.0
        if (a * aspect <= prevPMaxExtent + pMinGap + 1.0) {
          let safe = false
          for (let pass = 0; pass < 16; pass += 1) {
            const bTry = a * aspect
            let minD = Number.POSITIVE_INFINITY
            for (const prev of recentP) {
              const d = minEllipsePairDistance(prev.a, prev.b, 0, prev.rot, a, bTry, 0, orbitRot)
              if (d < minD) minD = d
            }
            if (minD >= pMinGap + 1.0) {
              safe = true
              break
            }
            a += (pMinGap + 2.0 - minD) / aspect
            if (a * aspect > prevPMaxExtent + pMinGap + 1.0) {
              safe = true
              break
            }
          }
          if (!safe) {
            a = Math.max(a, (prevPMaxExtent + pMinGap + 2.0) / aspect)
          }
        }
      }

      const b = a * aspect
      prevPA = a
      prevPMaxExtent = Math.max(prevPMaxExtent, a)
      recentP.push({ a, b, rot: orbitRot })
      if (recentP.length > 3) recentP.shift()

      const ringSpeed = planetAngularSpeed(a, P_TYPE_SPEED, res.id, systemSpin)
      const theta = -Math.PI * 0.42 + idx * GOLDEN_ANGLE * 1.18
      const pt = projectOrbitPoint(a, b, 0, orbitRot, theta, 0, 0)
      const tagIds = [...new Set(res.tags.map(t => t.id))].filter(id => starWorkById.has(id)).sort()

      sys.pPlanets.push({
        resource_id: res.id,
        title: res.title,
        kind: res.kind ?? ResourceKind.ResourceKindFile,
        thumbnail_url: primaryThumbnailUrl(res),
        available: isResourceAvailable(res),
        system_id: 0,
        anchor_node_id: '',
        star_ids: tagIds,
        shared: true,
        x: pt.x,
        y: pt.y,
        radius: SHARED_PLANET_RADIUS,
        orbit: {
          kind: 'shared',
          semi_major: a,
          semi_minor: b,
          focus_shift: 0,
          rotation: orbitRot,
          initial_phase: theta,
          angular_speed: ringSpeed
        }
      })

      const ext = a + SHARED_PLANET_VISUAL_RADIUS + 24.0
      if (ext > maxExtent) maxExtent = ext
    })
    sys.boundingR = maxExtent
  }

  // 5. Place systems on hybrid log-Archimedean spiral arms
  sysWorks.sort((a, b) => {
    if (a.multiStar !== b.multiStar) return a.multiStar ? -1 : 1
    if (Math.abs(a.boundingR - b.boundingR) > 1e-6) return b.boundingR - a.boundingR
    return a.minTagId.localeCompare(b.minTagId)
  })

  const armCursors = [0.45, 0.45, 0.45]
  const placed: SystemWork[] = []
  let maxSpiralT = 4.2

  sysWorks.forEach((sys, idx) => {
    sys.id = idx + 1
    const gap = sys.multiStar ? SYSTEM_GAP : SINGLE_STAR_GAP
    const minT = sys.multiStar ? 0.45 : 1.6

    let bestArm = 0
    for (let a = 1; a < SPIRAL_ARMS; a += 1) {
      if (armCursors[a]! < armCursors[bestArm]!) bestArm = a
    }

    let t = Math.max(armCursors[bestArm]!, minT)
    for (;;) {
      const { x: px, y: py, r: pr } = spiralPoint(bestArm, t)
      let ok = pr >= GALACTIC_CORE_VOID + sys.boundingR
      if (ok) {
        for (const other of placed) {
          const otherGap = other.multiStar ? SYSTEM_GAP : SINGLE_STAR_GAP
          const needed = sys.boundingR + other.boundingR + Math.max(gap, otherGap)
          if (Math.hypot(px - other.centerX, py - other.centerY) < needed) {
            ok = false
            break
          }
        }
      }
      if (ok) {
        sys.armIndex = bestArm
        sys.spiralT = t
        sys.centerX = px
        sys.centerY = py
        placed.push(sys)
        const dt = clamp((sys.boundingR * 2.0 + gap) / Math.max(pr, SPIRAL_R0), 0.35, 0.92)
        armCursors[bestArm] = t + dt
        if (t + 1.15 > maxSpiralT) maxSpiralT = t + 1.15
        break
      }
      t += 0.04
    }
  })

  // 6. Assemble world-space systems, stars, planets, gravity links
  const systems: StarSystemDTO[] = []
  const stars: StarDTO[] = []
  const planets: PlanetDTO[] = []
  const gravityLinks: GravityLinkDTO[] = []
  let systemsEnvelopeRadius = 260

  let minX = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  const expandBounds = (x: number, y: number, r: number) => {
    if (x - r < minX) minX = x - r
    if (x + r > maxX) maxX = x + r
    if (y - r < minY) minY = y - r
    if (y + r > maxY) maxY = y + r
  }

  for (const sys of placed) {
    const orbitRadius = Math.hypot(sys.centerX, sys.centerY)
    const envDist = orbitRadius + sys.boundingR
    if (envDist > systemsEnvelopeRadius) systemsEnvelopeRadius = envDist
    expandBounds(sys.centerX, sys.centerY, sys.boundingR)

    const starIds: string[] = []
    for (const sw of sys.stars) {
      sw.systemId = sys.id
      sw.worldX = sys.centerX + sw.localX
      sw.worldY = sys.centerY + sw.localY
      starIds.push(sw.tagId)
      stars.push({
        tag_id: sw.tagId,
        node_id: `star:${sw.tagId}`,
        name: sw.tag.name,
        color: sw.tag.color || TagColor.TagColorBlue,
        system_id: sys.id,
        x: sw.worldX,
        y: sw.worldY,
        local_x: sw.localX,
        local_y: sw.localY,
        radius: sw.radius,
        envelope_radius: sw.envRadius,
        tilt_angle: sw.tiltAngle,
        degree: sw.degree,
        resource_count: sw.resourceCount,
        top_priority: sw.topPriority
      })
      for (const pl of sw.sPlanets) {
        pl.system_id = sys.id
        pl.x = sw.worldX + pl.x
        pl.y = sw.worldY + pl.y
        planets.push(pl)
      }
    }
    for (const pl of sys.pPlanets) {
      pl.system_id = sys.id
      pl.x = sys.centerX + pl.x
      pl.y = sys.centerY + pl.y
      planets.push(pl)
    }
    for (const gl of sys.links) {
      gl.system_id = sys.id
      gravityLinks.push(gl)
    }
    systems.push({
      id: sys.id,
      multi_star: sys.multiStar,
      arm_index: sys.armIndex,
      spiral_t: sys.spiralT,
      center_x: sys.centerX,
      center_y: sys.centerY,
      orbit_radius: orbitRadius,
      initial_angle: Math.atan2(sys.centerY, sys.centerX),
      angular_speed: GALACTIC_ANGULAR_SPEED,
      core_angular_speed: sys.coreAngularSpeed,
      bounding_radius: sys.boundingR,
      star_ids: starIds
    })
  }

  systemsEnvelopeRadius = Math.max(systemsEnvelopeRadius, SPIRAL_R0 + 160)
  maxSpiralT = Math.max(maxSpiralT, spiralTForRadius(systemsEnvelopeRadius * 1.32))

  // 7. Layout comets aligned with Go comets.go proportions
  const comets: CometDTO[] = []
  const baseEnvR = stars.length === 0 ? Math.max(systemsEnvelopeRadius, COMET_BASE_PURE_ENV_R) : systemsEnvelopeRadius
  const minPeri = stars.length === 0 ? COMET_PURE_MIN_PERI : GALACTIC_CORE_VOID * 0.85

  cometResources.forEach((res, idx) => {
    const hApo = unitHash(`${res.id}:comet-apo`)
    const hEcc = unitHash(`${res.id}:comet-ecc`)
    const hRot = unitHash(`${res.id}:comet-rot`)
    const hPhase = unitHash(`${res.id}:comet-phase`)
    const hSpeed = unitHash(`${res.id}:comet-speed`)

    const ratio = 0.12 + hApo * 0.43
    const baseExtra = Math.min(baseEnvR * ratio, COMET_MAX_EXTRA_MARGIN)
    const countExtra = Math.min(idx * 6.0, COMET_MAX_COUNT_EXTRA_MARGIN)
    const rApo = Math.max(baseEnvR + baseExtra + countExtra, minPeri + 260.0)

    let e = COMET_MIN_ECC + hEcc * (COMET_MAX_ECC - COMET_MIN_ECC)
    if ((rApo * (1 - e)) / (1 + e) < minPeri) {
      e = clamp((rApo - minPeri) / (rApo + minPeri), COMET_FLOOR_ECC, COMET_MAX_ECC)
    }
    const a = rApo / (1 + e)
    const b = a * Math.sqrt(Math.max(1e-6, 1 - e * e))
    const fShift = a * e
    const rotation = (((idx * GOLDEN_ANGLE + (hRot - 0.5) * 0.65) % TWO_PI) + TWO_PI) % TWO_PI

    const dir = spinDirection(`${res.id}:comet-spin`)
    const periFactor = Math.sqrt((1 + e) / (1 - e))
    const upperOmega = Math.max(1e-4, COMET_MAX_PERI_LINEAR_V / (a * periFactor))
    const effectiveMinOmega = Math.min(COMET_MIN_ANGULAR_SPEED, upperOmega)
    const rawOmega = (0.018 + hSpeed * (0.056 - 0.018)) * Math.pow(900.0 / Math.max(a, 300.0), 0.55)
    const angularSpeed = clamp(rawOmega, effectiveMinOmega, upperOmega) * dir

    const seedM = (idx * GOLDEN_ANGLE * 1.37 + hPhase * TWO_PI) % TWO_PI
    const initialPhase = solveKeplerEccentricAnomaly(seedM, e)
    const pt = projectOrbitPoint(a, b, fShift, rotation, initialPhase, 0, 0)
    const tailAngle = Math.atan2(pt.y, pt.x)

    expandBounds(0, 0, rApo + 60)

    comets.push({
      resource_id: res.id,
      title: res.title,
      kind: res.kind ?? ResourceKind.ResourceKindFile,
      thumbnail_url: primaryThumbnailUrl(res),
      available: isResourceAvailable(res),
      x: pt.x,
      y: pt.y,
      radius: COMET_RADIUS,
      tail_angle: tailAngle,
      orbit: {
        kind: 'comet',
        semi_major: a,
        semi_minor: b,
        focus_shift: fShift,
        rotation,
        initial_phase: initialPhase,
        angular_speed: angularSpeed
      }
    })
  })

  if (!Number.isFinite(minX)) {
    minX = -480
    maxX = 480
    minY = -480
    maxY = 480
  }

  return {
    systems,
    stars,
    nodes: [],
    planets,
    comets,
    gravity_links: gravityLinks,
    systems_envelope_radius: systemsEnvelopeRadius,
    max_spiral_t: maxSpiralT,
    galactic_angular_speed: GALACTIC_ANGULAR_SPEED,
    total_resource_count: resources.length,
    bounds: {
      min_x: minX,
      max_x: maxX,
      min_y: minY,
      max_y: maxY
    },
    topology_hash: computeTopologyHash(resources)
  }
}

export function buildLocalMapPage(resources: ResourceDTO[], tagId: string, limit: number, offset: number): LocalMapDTO {
  let focusedTag: TagDTO | null = null
  const matched: ResourceDTO[] = []
  const coMap = new Map<string, { tag: TagDTO; count: number }>()

  for (const res of resources) {
    const found = res.tags.find(t => t.id === tagId)
    if (!found) continue
    if (!focusedTag) focusedTag = found
    matched.push(res)
    for (const other of res.tags) {
      if (other.id === tagId) continue
      const entry = coMap.get(other.id)
      if (entry) entry.count += 1
      else coMap.set(other.id, { tag: other, count: 1 })
    }
  }

  const total = matched.length
  const page = limit > 0 ? matched.slice(offset, offset + limit) : matched.slice(offset)
  const hasMore = limit > 0 && offset + page.length < total

  const cooccurring: CooccurringTagDTO[] = [...coMap.values()]
    .sort((a, b) => b.count - a.count || a.tag.name.localeCompare(b.tag.name))
    .map(({ tag, count }) => ({
      tag_id: tag.id,
      name: tag.name,
      color: tag.color,
      resource_count: count
    }))

  return {
    focused_tag: focusedTag ?? {
      id: tagId,
      name: tagId,
      created_at: 0,
      color: TagColor.TagColorGray,
      protected: false
    },
    resources: page,
    total,
    has_more: hasMore,
    cooccurring_tags: cooccurring
  }
}

export function buildBridgeResources(
  resources: ResourceDTO[],
  tagAId: string,
  tagBId: string,
  limit: number,
  offset: number
): BridgeResourcesDTO {
  let tagA: TagDTO | null = null
  let tagB: TagDTO | null = null
  const matched: ResourceDTO[] = []

  for (const res of resources) {
    const a = res.tags.find(t => t.id === tagAId)
    const b = res.tags.find(t => t.id === tagBId)
    if (a && !tagA) tagA = a
    if (b && !tagB) tagB = b
    if (a && b) matched.push(res)
  }

  const total = matched.length
  const page = limit > 0 ? matched.slice(offset, offset + limit) : matched.slice(offset)
  const hasMore = limit > 0 && offset + page.length < total

  return {
    tag_a: tagA ?? { id: tagAId, name: tagAId, created_at: 0, color: TagColor.TagColorGray, protected: false },
    tag_b: tagB ?? { id: tagBId, name: tagBId, created_at: 0, color: TagColor.TagColorGray, protected: false },
    resources: page,
    total,
    has_more: hasMore
  }
}
