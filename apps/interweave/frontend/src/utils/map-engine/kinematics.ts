import { hashString32, hashUnit16 } from './hash'
import type {
  EvaluatedCometPos,
  EvaluatedPlanetPos,
  EvaluatedSystemPos,
  EvaluatedUniversePositions,
  RenderComet,
  RenderPlanet,
  RenderStar,
  RenderStarSystem,
  RenderUniverse,
  UniverseClockState,
  UniverseFocusTarget,
  WorldPoint
} from './types'

const TWO_PI = Math.PI * 2
const MAX_KEPLER_ECCENTRICITY = 0.95
const MAX_KEPLER_ITERATIONS = 8
const KEPLER_TOLERANCE = 1e-12
const PLANET_SPIN_SPEED_MIN = 0.28
const PLANET_SPIN_SPEED_MAX = 0.82
const COMET_SPIN_SPEED_MIN = 0.42
const COMET_SPIN_SPEED_MAX = 1.05

/**
 * 基于天体类型与稳定 ID 派生确定性自转角速度（rad/s）：
 * - 每颗行星与彗星均具有非零自转速度，且在区间内平滑分布；
 * - 正负号对应顺时针 / 逆时针两个自转方向。
 */
export function computeBodySpinAngularSpeed(id: string, kind: 'planet' | 'comet'): number {
  const unsigned = hashString32(`${kind}:${id}`)
  const dir = (unsigned & 1) === 0 ? 1 : -1
  const ratio = ((unsigned >>> 1) & 0xffff) / 0xffff
  const min = kind === 'comet' ? COMET_SPIN_SPEED_MIN : PLANET_SPIN_SPEED_MIN
  const max = kind === 'comet' ? COMET_SPIN_SPEED_MAX : PLANET_SPIN_SPEED_MAX
  return dir * (min + ratio * (max - min))
}

/**
 * 求值行星或彗星在自转时钟 t（秒）下的当前自转角度（rad）；t=0 时保持 0（端正姿态）。
 */
export function evaluateBodySpinAngle(id: string, kind: 'planet' | 'comet', t: number): number {
  if (t === 0) return 0
  return computeBodySpinAngularSpeed(id, kind) * t
}

/**
 * 最多 8 步 Newton 迭代（|f| < 1e-12 早停）求解偏心椭圆开普勒方程（宿主恒星或银心位于焦点原点、椭圆中心偏移 +focusShift）：
 * 满足 M = E + e·sin(E)（等价于以近星点 E=π 为零点的标准开普勒方程 M' = E' - e·sin(E')）。
 * 在近星点（E=π）加速、远星点（E=0）减速，确保高达 e=0.72 的高偏心彗星与 renderer 椭圆严格贴合。
 */
export function solveKeplerEccentricAnomaly(meanAnomaly: number, eccentricity: number): number {
  if (eccentricity === 0) return meanAnomaly
  const e = Math.max(-MAX_KEPLER_ECCENTRICITY, Math.min(MAX_KEPLER_ECCENTRICITY, eccentricity))
  const m = meanAnomaly - TWO_PI * Math.round(meanAnomaly / TWO_PI)
  // 低偏心率使用一阶谐波初值加速 Newton 收敛（2-3 步达 <1e-12）
  let E = Math.abs(e) <= 0.25 ? m - e * Math.sin(m) : m
  for (let i = 0; i < MAX_KEPLER_ITERATIONS; i++) {
    const f = E + e * Math.sin(E) - m
    if (Math.abs(f) < KEPLER_TOLERANCE) break
    const fp = 1 + e * Math.cos(E)
    E -= f / fp
  }
  return E
}

interface PrecomputedPlanetOrbit {
  cosR: number
  sinR: number
  ecc: number
  m0: number
  spinSpeed: number
  orbitKey: string
}

interface PrecomputedCometOrbit {
  cosR: number
  sinR: number
  ecc: number
  m0: number
  spinSpeed: number
}

interface PrecomputedUniverseKinematics {
  sysClockKeyById: Map<number, string>
  planets: PrecomputedPlanetOrbit[]
  comets: PrecomputedCometOrbit[]
  nodeCount: number
  nodeIds: string[]
  nodeSystemId: Int32Array
  nodeParentIdx: Int32Array
  nodeLocalX: Float64Array
  nodeLocalY: Float64Array
  nodeAngularSpeed: Float64Array
  nodePauseKey: string[]
  nodeWobbleAlong1: Float64Array
  nodeWobbleAlong2: Float64Array
  nodeWobbleAlongFreq1: Float64Array
  nodeWobbleAlongFreq2: Float64Array
  nodeWobbleRadialAmp: Float64Array
  nodeWobbleRadialFreq: Float64Array
  nodeWobbleInvR: Float64Array
  nodeHasChildren: Uint8Array
  nodeRotActive: Uint8Array
  nodeRotCos: Float64Array
  nodeRotSin: Float64Array
  nodeIndexById: Map<string, number>
  nodeRootIdxBySystem: Map<number, number>
  nodeStarIndices: Int32Array
  nodeStars: string[]
  starNodeIdx: Map<string, number>
  nodeScratchX: Float64Array
  nodeScratchY: Float64Array
  planetIndicesBySystem: Map<number, number[]>
  planetIndexById: Map<string, number>
  systemCount: number
  nodeLength: number
  planetCount: number
  cometCount: number
  topologyHash: string
  pool: UniversePositionPool
}

interface UniversePositionPool {
  systems: Map<number, EvaluatedSystemPos>
  stars: Map<string, WorldPoint>
  nodes: Map<string, WorldPoint>
  planets: Map<string, EvaluatedPlanetPos>
  comets: Map<string, EvaluatedCometPos>
  systemObjs: EvaluatedSystemPos[]
  starObjs: WorldPoint[]
  nodeObjs: WorldPoint[]
  planetObjs: EvaluatedPlanetPos[]
  cometObjs: EvaluatedCometPos[]
}

const precomputedCache = new WeakMap<RenderUniverse, PrecomputedUniverseKinematics>()

function getPrecomputedKinematics(universe: RenderUniverse): PrecomputedUniverseKinematics {
  const cached = precomputedCache.get(universe)
  if (
    cached &&
    cached.systemCount === universe.systems.length &&
    cached.nodeLength === (universe.nodes?.length ?? 0) &&
    cached.planetCount === universe.planets.length &&
    cached.cometCount === universe.comets.length &&
    cached.topologyHash === universe.topologyHash
  ) {
    return cached
  }
  const sysClockKeyById = new Map<number, string>()
  for (const sys of universe.systems) {
    sysClockKeyById.set(sys.id, systemClockKey(sys))
  }
  const rawNodes = universe.nodes ?? []
  const nodeById = new Map<string, (typeof rawNodes)[number]>()
  for (const node of rawNodes) nodeById.set(node.id, node)
  const orderedNodes: (typeof rawNodes)[number][] = []
  const seenNodes = new Set<string>()
  const appendNode = (node: (typeof rawNodes)[number]) => {
    if (seenNodes.has(node.id)) return
    seenNodes.add(node.id)
    orderedNodes.push(node)
    if (node.leftId) {
      const left = nodeById.get(node.leftId)
      if (left) appendNode(left)
    }
    if (node.rightId) {
      const right = nodeById.get(node.rightId)
      if (right) appendNode(right)
    }
  }
  for (const node of rawNodes) {
    if (!node.parentId || !nodeById.has(node.parentId)) appendNode(node)
  }
  for (const node of rawNodes) {
    if (!seenNodes.has(node.id)) appendNode(node)
  }
  const nodeCount = orderedNodes.length
  const nodeIds = Array.from({ length: nodeCount }, () => '')
  const nodeSystemId = new Int32Array(nodeCount)
  const nodeParentIdx = new Int32Array(nodeCount)
  const nodeLocalX = new Float64Array(nodeCount)
  const nodeLocalY = new Float64Array(nodeCount)
  const nodeAngularSpeed = new Float64Array(nodeCount)
  const nodePauseKey = Array.from({ length: nodeCount }, () => '')
  const nodeWobbleAlong1 = new Float64Array(nodeCount)
  const nodeWobbleAlong2 = new Float64Array(nodeCount)
  const nodeWobbleAlongFreq1 = new Float64Array(nodeCount)
  const nodeWobbleAlongFreq2 = new Float64Array(nodeCount)
  const nodeWobbleRadialAmp = new Float64Array(nodeCount)
  const nodeWobbleRadialFreq = new Float64Array(nodeCount)
  const nodeWobbleInvR = new Float64Array(nodeCount)
  const nodeHasChildren = new Uint8Array(nodeCount)
  const nodeRotActive = new Uint8Array(nodeCount)
  const nodeRotCos = new Float64Array(nodeCount)
  const nodeRotSin = new Float64Array(nodeCount)
  const nodeIndexById = new Map<string, number>()
  const nodeRootIdxBySystem = new Map<number, number>()
  const nodeStarIndices = new Int32Array(nodeCount).fill(-1)
  const nodeStars = Array.from({ length: nodeCount }, () => '')
  const starNodeIdx = new Map<string, number>()
  for (let i = 0; i < nodeCount; i++) {
    const node = orderedNodes[i]!
    nodeIds[i] = node.id
    nodeSystemId[i] = node.systemId
    nodeParentIdx[i] = node.parentId ? (nodeIndexById.get(node.parentId) ?? -1) : -1
    if (nodeParentIdx[i] >= 0) nodeHasChildren[nodeParentIdx[i]!] = 1
    nodeLocalX[i] = node.localX
    nodeLocalY[i] = node.localY
    nodeAngularSpeed[i] = node.angularSpeed
    const rootKey = sysClockKeyById.get(node.systemId) ?? `sys:${node.systemId}`
    nodePauseKey[i] = nodeParentIdx[i] < 0 ? rootKey : node.id
    nodeIndexById.set(node.id, i)
    if (nodeParentIdx[i] < 0) nodeRootIdxBySystem.set(node.systemId, i)
    if (node.kind === 'leaf' && node.starId) {
      nodeStars[i] = node.starId
      starNodeIdx.set(node.starId, i)
    }
  }
  // 层级路径下为每颗非单星叶恒星预计算有界独立微扰参数（按稳定 node id 哈希，t=0 恒为 0）。
  // 参数只依赖拓扑，随 PrecomputedUniverseKinematics 一次性缓存，帧循环热路径零对象分配。
  for (let i = 0; i < nodeCount; i++) {
    if (!nodeStars[i]) continue
    const parentIdx = nodeParentIdx[i]!
    if (parentIdx < 0) continue
    const parentNode = orderedNodes[parentIdx]!
    if (parentNode.kind !== 'cluster' || parentNode.angularSpeed === 0) continue
    const lx = nodeLocalX[i]!
    const ly = nodeLocalY[i]!
    const r = Math.hypot(lx, ly)
    if (!(r > 1e-6)) continue
    const seed = nodeIds[i]!
    const alongBudget = Math.min(
      HIERARCHY_WOBBLE_ALONG_MIN + hashUnit16(seed, 101) * (HIERARCHY_WOBBLE_ALONG_MAX - HIERARCHY_WOBBLE_ALONG_MIN),
      r * 0.3
    )
    const radialBudget = Math.min(
      HIERARCHY_WOBBLE_RADIAL_MIN + hashUnit16(seed, 107) * (HIERARCHY_WOBBLE_RADIAL_MAX - HIERARCHY_WOBBLE_RADIAL_MIN),
      r * 0.12
    )
    const alongFreq = HIERARCHY_WOBBLE_ALONG_FREQ_MIN + hashUnit16(seed, 109) * HIERARCHY_WOBBLE_FREQ_SPAN
    const radialFreq = HIERARCHY_WOBBLE_RADIAL_FREQ_MIN + hashUnit16(seed, 113) * HIERARCHY_WOBBLE_FREQ_SPAN
    const alongDir1 = hashUnit16(seed, 127) >= 0.5 ? 1 : -1
    const alongDir2 = hashUnit16(seed, 131) >= 0.5 ? 1 : -1
    const radialDir = hashUnit16(seed, 137) >= 0.5 ? 1 : -1
    nodeWobbleAlong1[i] = alongBudget * 0.62 * alongDir1
    nodeWobbleAlongFreq1[i] = alongFreq
    nodeWobbleAlong2[i] = alongBudget * 0.38 * alongDir2
    nodeWobbleAlongFreq2[i] = alongFreq * 1.618
    nodeWobbleRadialAmp[i] = radialBudget * radialDir
    nodeWobbleRadialFreq[i] = radialFreq
    nodeWobbleInvR[i] = 1 / r
  }
  const planetIndicesBySystem = new Map<number, number[]>()
  const planetIndexById = new Map<string, number>()
  for (let i = 0; i < universe.planets.length; i++) {
    const pl = universe.planets[i]!
    planetIndexById.set(pl.id, i)
    let bucket = planetIndicesBySystem.get(pl.systemId)
    if (!bucket) {
      bucket = []
      planetIndicesBySystem.set(pl.systemId, bucket)
    }
    bucket.push(i)
  }
  const planets: PrecomputedPlanetOrbit[] = universe.planets.map(pl => {
    const ecc = pl.orbit.semiMajor > 0 ? pl.orbit.focusShift / pl.orbit.semiMajor : 0
    return {
      cosR: Math.cos(pl.orbit.rotation),
      sinR: Math.sin(pl.orbit.rotation),
      ecc,
      m0: pl.orbit.initialPhase + ecc * Math.sin(pl.orbit.initialPhase),
      spinSpeed: computeBodySpinAngularSpeed(pl.id, 'planet'),
      orbitKey: planetOrbitKey(pl, sysClockKeyById.get(pl.systemId))
    }
  })
  const comets: PrecomputedCometOrbit[] = universe.comets.map(cm => {
    const ecc = cm.orbit.semiMajor > 0 ? cm.orbit.focusShift / cm.orbit.semiMajor : 0
    return {
      cosR: Math.cos(cm.orbit.rotation),
      sinR: Math.sin(cm.orbit.rotation),
      ecc,
      m0: cm.orbit.initialPhase + ecc * Math.sin(cm.orbit.initialPhase),
      spinSpeed: computeBodySpinAngularSpeed(cm.id, 'comet')
    }
  })
  const next: PrecomputedUniverseKinematics = {
    sysClockKeyById,
    planets,
    comets,
    nodeCount,
    nodeIds,
    nodeSystemId,
    nodeParentIdx,
    nodeLocalX,
    nodeLocalY,
    nodeAngularSpeed,
    nodePauseKey,
    nodeWobbleAlong1,
    nodeWobbleAlong2,
    nodeWobbleAlongFreq1,
    nodeWobbleAlongFreq2,
    nodeWobbleRadialAmp,
    nodeWobbleRadialFreq,
    nodeWobbleInvR,
    nodeHasChildren,
    nodeRotActive,
    nodeRotCos,
    nodeRotSin,
    nodeIndexById,
    nodeRootIdxBySystem,
    nodeStarIndices,
    nodeStars,
    starNodeIdx,
    nodeScratchX: new Float64Array(nodeCount),
    nodeScratchY: new Float64Array(nodeCount),
    planetIndicesBySystem,
    planetIndexById,
    systemCount: universe.systems.length,
    nodeLength: rawNodes.length,
    planetCount: universe.planets.length,
    cometCount: universe.comets.length,
    topologyHash: universe.topologyHash,
    pool: {
      systems: new Map(),
      stars: new Map(),
      nodes: new Map(),
      planets: new Map(),
      comets: new Map(),
      systemObjs: Array.from({ length: universe.systems.length }, () => ({ x: 0, y: 0, coreAngle: 0 })),
      starObjs: Array.from({ length: universe.stars.length }, () => ({ x: 0, y: 0 })),
      nodeObjs: Array.from({ length: nodeCount }, () => ({ x: 0, y: 0 })),
      planetObjs: Array.from({ length: universe.planets.length }, () => ({ x: 0, y: 0, spinAngle: 0 })),
      cometObjs: Array.from({ length: universe.comets.length }, () => ({
        x: 0,
        y: 0,
        tailAngle: 0,
        spinAngle: 0
      }))
    }
  }
  precomputedCache.set(universe, next)
  return next
}

/**
 * 稳定星系拓扑时钟键：取星系内字典序最小 starId，免疫拓扑变更后整数 system.id 重排。
 */
export function systemClockKey(sys: RenderStarSystem): string {
  if (sys.starIds.length === 0) return `sys:${sys.id}`
  let minId = sys.starIds[0]!
  for (let i = 1; i < sys.starIds.length; i++) {
    const candidate = sys.starIds[i]!
    if (candidate < minId) minId = candidate
  }
  return minId
}

/**
 * 行星同轨唯一键（单一真源）：供 renderer 轨道去重与局部悬停防追尾时钟槽位共同复用。
 * S 型按父恒星 + 轨道几何生成；P 型按星系稳定时钟键 + 轨道几何生成。
 */
export function planetOrbitKey(planet: RenderPlanet, sysClockKey?: string): string {
  if (planet.shared) {
    const owner = planet.anchorNodeId ?? sysClockKey ?? `sys:${planet.systemId}`
    return `P:${owner}:${planet.orbit.semiMajor.toFixed(2)}:${planet.orbit.semiMinor.toFixed(2)}:${planet.orbit.rotation.toFixed(4)}`
  }
  return `S:${planet.starIds[0] ?? ''}:${planet.orbit.semiMajor.toFixed(2)}:${planet.orbit.semiMinor.toFixed(2)}:${planet.orbit.focusShift.toFixed(2)}:${planet.orbit.rotation.toFixed(4)}`
}

/**
 * 纯三角函数求值单个星系中心在银河公转时钟 galacticTime（秒）下的世界坐标及多星核质心互绕角（coreTime）。
 * 以静态中心 (centerX, centerY) 为唯一权威，推导极坐标半径与起始角以保证 t=0 与 t>0 连续无跳变。
 */
export function evaluateSystemPosition(
  sys: RenderStarSystem,
  galacticTime: number,
  coreTime: number = galacticTime
): EvaluatedSystemPos {
  const coreAngle = sys.coreAngularSpeed * coreTime
  if (sys.angularSpeed === 0) {
    return { x: sys.centerX, y: sys.centerY, coreAngle }
  }
  const radius = Math.hypot(sys.centerX, sys.centerY)
  if (radius === 0) {
    return { x: sys.centerX, y: sys.centerY, coreAngle }
  }
  const angle = Math.atan2(sys.centerY, sys.centerX) + sys.angularSpeed * galacticTime
  return {
    x: Math.cos(angle) * radius,
    y: Math.sin(angle) * radius,
    coreAngle
  }
}

const STAR_WOBBLE_MIN_AMP = 36
const STAR_WOBBLE_MAX_AMP = 68
export const STAR_N_BODY_MAX_OFFSET = 88
// 层级路径叶恒星切向/径向微扰：沿轨道切向双谐波 + 径向单谐波，逐星按稳定 node id 哈希；
// 切向（≤ 18px）与径向（≤ 7px）严格正交，欧氏合成上界 hypot(18, 7) ≈ 19.31px < STAR_HIERARCHY_WOBBLE_MAX_OFFSET (20)，且 t=0 各 sin 项为 0。
const HIERARCHY_WOBBLE_ALONG_MIN = 11
const HIERARCHY_WOBBLE_ALONG_MAX = 18
const HIERARCHY_WOBBLE_RADIAL_MIN = 3
const HIERARCHY_WOBBLE_RADIAL_MAX = 7
const HIERARCHY_WOBBLE_ALONG_FREQ_MIN = 0.42
const HIERARCHY_WOBBLE_RADIAL_FREQ_MIN = 0.34
const HIERARCHY_WOBBLE_FREQ_SPAN = 0.48
export const STAR_HIERARCHY_WOBBLE_MAX_OFFSET = 20

// 层级路径正弦查找表（2048 段，周期性闭包）：
// - 微扰用线性插值，最大绝对误差约 1.2e-6，乘 ≤19px 位移幅度后 < 3e-5px，视觉与 Math.sin 无差别；
// - 父节点旋转用三次 Hermite 插值（表值 + 导数），最大绝对误差约 2.3e-12，远低于亚像素阈值；
// - 负角/大角通过 floor + 位掩码按周期自然回绕，表尾多留 1 点免分支。
const SIN_LUT_SIZE = 2048
const SIN_LUT_MASK = SIN_LUT_SIZE - 1
const SIN_LUT_QUARTER = SIN_LUT_SIZE / 4
const SIN_LUT_SCALE = SIN_LUT_SIZE / TWO_PI
const SIN_LUT_STEP = TWO_PI / SIN_LUT_SIZE
const SIN_LUT = new Float64Array(SIN_LUT_SIZE + 1)
const SIN_LUT_DERIV = new Float64Array(SIN_LUT_SIZE + 1)
for (let i = 0; i <= SIN_LUT_SIZE; i++) {
  const angle = (i & SIN_LUT_MASK) * SIN_LUT_STEP
  SIN_LUT[i] = Math.sin(angle)
  SIN_LUT_DERIV[i] = Math.cos(angle) * SIN_LUT_STEP
}

function fastSin(angle: number): number {
  const scaled = angle * SIN_LUT_SCALE
  const index = Math.floor(scaled)
  const frac = scaled - index
  const base = index & SIN_LUT_MASK
  const y0 = SIN_LUT[base]!
  return y0 + (SIN_LUT[base + 1]! - y0) * frac
}

function fastSinHermiteScaled(scaled: number): number {
  const index = Math.floor(scaled)
  const frac = scaled - index
  const frac2 = frac * frac
  const frac3 = frac2 * frac
  const base = index & SIN_LUT_MASK
  const y0 = SIN_LUT[base]!
  const y1 = SIN_LUT[base + 1]!
  const m0 = SIN_LUT_DERIV[base]!
  const m1 = SIN_LUT_DERIV[base + 1]!
  return (
    (2 * frac3 - 3 * frac2 + 1) * y0 +
    (frac3 - 2 * frac2 + frac) * m0 +
    (3 * frac2 - 2 * frac3) * y1 +
    (frac3 - frac2) * m1
  )
}

function fastCosHermiteScaled(scaled: number): number {
  return fastSinHermiteScaled(scaled + SIN_LUT_QUARTER)
}

/**
 * 为 3 颗及以上恒星组成的多星星团计算单颗恒星在自身引力势阱内的独立有界混沌多体扰动：
 * 叠加较大径向呼吸、独立切向角相位差速漂移与三谐波无理频率比利萨如位移，并对相对静态坐标的
 * 总位移施加 C∞ 平滑饱和（88 * tanh(d / 88)），确保位移严格小于 88px（低于后端 108px 内核缓冲）；
 * t=0 时恒与静态布局严格一致。
 */
function evaluateStarNBodyOffset(star: RenderStar, coreTime: number): WorldPoint {
  if (coreTime === 0) return { x: star.localX, y: star.localY }
  const baseR = Math.hypot(star.localX, star.localY)
  const scale = Math.min(1.2, Math.max(0.75, baseR / 260))

  // 1) 相对星系质心的明显径向呼吸（±10%~18%）与独立角相位差速摆动（±0.16~0.34 rad）
  const radialAmp = 0.1 + hashUnit16(star.id, 7) * 0.08
  const radialFreq = 0.38 + hashUnit16(star.id, 13) * 0.48
  const radialDir = hashUnit16(star.id, 17) >= 0.5 ? 1 : -1
  const radialScale = 1 + radialAmp * Math.sin(radialDir * radialFreq * coreTime)

  const driftAmp = 0.16 + hashUnit16(star.id, 19) * 0.18
  const driftFreq = 0.32 + hashUnit16(star.id, 29) * 0.46
  const driftDir = hashUnit16(star.id, 31) >= 0.5 ? 1 : -1
  const deltaAngle = driftAmp * Math.sin(driftDir * driftFreq * coreTime)

  const cosD = Math.cos(deltaAngle)
  const sinD = Math.sin(deltaAngle)
  const rx = (star.localX * cosD - star.localY * sinD) * radialScale
  const ry = (star.localX * sinD + star.localY * cosD) * radialScale

  // 2) 独立三谐波无理频率比利萨如混沌扰动（避免刚体铁板一块与明显周期重复）
  const amp = (STAR_WOBBLE_MIN_AMP + hashUnit16(star.id, 11) * (STAR_WOBBLE_MAX_AMP - STAR_WOBBLE_MIN_AMP)) * scale
  const fx = 0.42 + hashUnit16(star.id, 23) * 0.46
  const fy = 0.36 + hashUnit16(star.id, 37) * 0.48
  const dirX = hashUnit16(star.id, 53) >= 0.5 ? 1 : -1
  const dirY = hashUnit16(star.id, 71) >= 0.5 ? 1 : -1
  const tilt = hashUnit16(star.id, 89) * Math.PI
  const lx =
    amp *
    (0.56 * Math.sin(dirX * fx * coreTime) +
      0.28 * Math.sin(dirY * (fx * 1.618) * coreTime) +
      0.16 * Math.sin(-dirX * (fx * 2.414) * coreTime))
  const ly =
    amp *
    0.85 *
    (0.54 * Math.sin(dirY * fy * coreTime) +
      0.3 * Math.sin(dirX * (fy * 1.732) * coreTime) +
      0.16 * Math.sin(-dirY * (fy * 2.236) * coreTime))
  const cosT = Math.cos(tilt)
  const sinT = Math.sin(tilt)

  const rawX = rx + lx * cosT - ly * sinT
  const rawY = ry + lx * sinT + ly * cosT
  const dx = rawX - star.localX
  const dy = rawY - star.localY
  const dist = Math.hypot(dx, dy)
  if (dist <= 1e-6) {
    return { x: star.localX, y: star.localY }
  }
  const satScale = (STAR_N_BODY_MAX_OFFSET * Math.tanh(dist / STAR_N_BODY_MAX_OFFSET)) / dist
  return {
    x: star.localX + dx * satScale,
    y: star.localY + dy * satScale
  }
}

/**
 * 恒星随所属星系中心刚体平移，并在多星系统中绕星系质心按 coreAngle 互绕；
 * 3 颗及以上恒星组成的星团叠加各自独立的有界多体引力扰动运动。
 */
export function evaluateStarPosition(
  star: RenderStar,
  systemPos: EvaluatedSystemPos | undefined,
  coreTime = 0,
  enableNBodyWobble = false
): WorldPoint {
  if (!systemPos) return { x: star.x, y: star.y }
  const local = enableNBodyWobble ? evaluateStarNBodyOffset(star, coreTime) : { x: star.localX, y: star.localY }
  const lx = local.x
  const ly = local.y
  if (systemPos.coreAngle === 0 || (lx === 0 && ly === 0)) {
    return {
      x: systemPos.x + lx,
      y: systemPos.y + ly
    }
  }
  const cosC = Math.cos(systemPos.coreAngle)
  const sinC = Math.sin(systemPos.coreAngle)
  return {
    x: systemPos.x + lx * cosC - ly * sinC,
    y: systemPos.y + lx * sinC + ly * cosC
  }
}

/**
 * 求值单颗行星（S 型专属或 P 型环多星）在公转时钟 t 下的世界坐标。
 * S 型偏心椭圆轨道使用开普勒方程求值（近星点加速、远星点减速，t=0 初始相位严格一致）；
 * P 型环多星轨道保持匀速公转。
 */
export function evaluatePlanetPosition(
  planet: RenderPlanet,
  t: number,
  starPosMap: ReadonlyMap<string, WorldPoint>,
  systemPosMap: ReadonlyMap<number, EvaluatedSystemPos>,
  nodePosMap?: ReadonlyMap<string, WorldPoint>
): WorldPoint {
  const { orbit } = planet
  const cosR = Math.cos(orbit.rotation)
  const sinR = Math.sin(orbit.rotation)

  if (orbit.kind === 'shared') {
    const center =
      (planet.anchorNodeId ? nodePosMap?.get(planet.anchorNodeId) : undefined) ?? systemPosMap.get(planet.systemId)
    if (!center) return { x: planet.x, y: planet.y }
    const theta = orbit.initialPhase + orbit.angularSpeed * t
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

  let theta: number
  if (t !== 0 && orbit.semiMajor > 0 && Math.abs(orbit.focusShift) > 1e-6) {
    const ecc = orbit.focusShift / orbit.semiMajor
    const m0 = orbit.initialPhase + ecc * Math.sin(orbit.initialPhase)
    theta = solveKeplerEccentricAnomaly(m0 + orbit.angularSpeed * t, ecc)
  } else {
    theta = orbit.initialPhase + orbit.angularSpeed * t
  }

  const ex = orbit.focusShift + Math.cos(theta) * orbit.semiMajor
  const ey = Math.sin(theta) * orbit.semiMinor
  return {
    x: anchor.x + ex * cosR - ey * sinR,
    y: anchor.y + ex * sinR + ey * cosR
  }
}

/**
 * 求值单颗跨星系高偏心彗星在公转时钟 t 下的世界坐标与实时速度反切线彗尾角度。
 * 以中心黑洞 (0,0) 为焦点；orbit.semiMajor <= 0 时回退静态坐标防 NaN。
 */
export function evaluateCometPosition(comet: RenderComet, t: number): EvaluatedCometPos {
  const spinAngle = evaluateBodySpinAngle(comet.id, 'comet', t)
  const { orbit } = comet
  if (orbit.semiMajor <= 0 || orbit.semiMinor <= 0) {
    return {
      x: comet.x,
      y: comet.y,
      tailAngle: comet.tailAngle,
      spinAngle
    }
  }

  const ecc = orbit.focusShift / orbit.semiMajor
  let theta: number
  if (t !== 0 && orbit.angularSpeed !== 0 && Math.abs(ecc) > 1e-6) {
    const m0 = orbit.initialPhase + ecc * Math.sin(orbit.initialPhase)
    theta = solveKeplerEccentricAnomaly(m0 + orbit.angularSpeed * t, ecc)
  } else {
    theta = orbit.initialPhase + orbit.angularSpeed * t
  }

  const cosR = Math.cos(orbit.rotation)
  const sinR = Math.sin(orbit.rotation)
  const ex = orbit.focusShift + Math.cos(theta) * orbit.semiMajor
  const ey = Math.sin(theta) * orbit.semiMinor
  const x = ex * cosR - ey * sinR
  const y = ex * sinR + ey * cosR

  if (x !== 0 || y !== 0) {
    return {
      x,
      y,
      tailAngle: Math.atan2(y, x),
      spinAngle
    }
  }

  if (orbit.angularSpeed === 0) {
    return { x, y, tailAngle: comet.tailAngle, spinAngle }
  }

  const dir = orbit.angularSpeed > 0 ? 1 : -1
  const vxLocal = -orbit.semiMajor * Math.sin(theta) * dir
  const vyLocal = orbit.semiMinor * Math.cos(theta) * dir
  const vxWorld = vxLocal * cosR - vyLocal * sinR
  const vyWorld = vxLocal * sinR + vyLocal * cosR

  return {
    x,
    y,
    tailAngle: Math.atan2(-vyWorld, -vxWorld),
    spinAngle
  }
}

/**
 * 一次性求值当前帧全宇宙全部星系、恒星、行星与彗星的实时世界坐标。
 * 兼容标量时间 t 或分层局部暂停时钟 UniverseClockState，并可叠加拓扑变更过渡位移。
 */
export interface EvaluateUniverseOptions {
  /** 为 true 时跳过普通行星运动学求值，仅求值 includedPlanetIds 中的聚焦/悬停/搜索行星（宏观 LOD 优化） */
  skipPlanets?: boolean
  /** 为 true 时跳过普通彗星开普勒求值，仅求值 includedCometIds 中的聚焦/悬停/搜索彗星 */
  skipComets?: boolean
  /** 仅求值该星系集合内的行星（与 includedPlanetIds 取并集），实现视锥前移剔除 */
  visibleSystemIds?: ReadonlySet<number>
  includedPlanetIds?: ReadonlySet<string>
  includedCometIds?: ReadonlySet<string>
  /** 若提供，则仅求值星系与恒星（用于先算出视口 visibleSystemIds 再二次筛选行星） */
  systemsAndStarsOnly?: boolean
  /** 复用已求值的星系与恒星坐标，避免视锥裁剪二次求值 */
  precomputedSystems?: Map<number, EvaluatedSystemPos>
  precomputedStars?: Map<string, WorldPoint>
  precomputedNodes?: Map<string, WorldPoint>
  /** 复用按 universe 池化的 Map 与坐标对象（渲染器逐帧热路径使用；快照语义调用方勿开） */
  reuseBuffers?: boolean
}

export function evaluateUniversePositions(
  universe: RenderUniverse,
  clocks: number | UniverseClockState,
  transitionOffsets?: ReadonlyMap<string, WorldPoint>,
  options?: EvaluateUniverseOptions
): EvaluatedUniversePositions {
  const isScalar = typeof clocks === 'number'
  const masterTime = isScalar ? clocks : clocks.masterTime
  const galacticTime = isScalar ? clocks : masterTime - clocks.galacticPauseOffset
  const hasCoreOffsets = !isScalar && (clocks.systemCorePauseOffsets?.size ?? 0) > 0
  const hasNodeOffsets = !isScalar && (clocks.nodePauseOffsets?.size ?? 0) > 0
  const hasPlanetOffsets = !isScalar && (clocks.planetOrbitPauseOffsets?.size ?? 0) > 0
  const hasCometOffsets = !isScalar && (clocks.cometPauseOffsets?.size ?? 0) > 0
  const pre = getPrecomputedKinematics(universe)
  const hierarchy = pre.nodeCount > 0
  const reuse = options?.reuseBuffers === true
  const pool = pre.pool
  const precomputedSystems = options?.precomputedSystems
  const precomputedStars = options?.precomputedStars

  let systems: Map<number, EvaluatedSystemPos>
  let stars: Map<string, WorldPoint>
  let nodes: Map<string, WorldPoint>
  if (precomputedSystems && precomputedStars) {
    systems = precomputedSystems
    stars = precomputedStars
    nodes = options.precomputedNodes ?? (reuse ? pool.nodes : new Map<string, WorldPoint>())
    if (reuse) {
      pool.planets.clear()
      pool.comets.clear()
    }
  } else if (hierarchy) {
    if (reuse) {
      pool.systems.clear()
      pool.stars.clear()
      pool.nodes.clear()
      pool.planets.clear()
      pool.comets.clear()
      systems = pool.systems
      stars = pool.stars
      nodes = pool.nodes
    } else {
      systems = new Map<number, EvaluatedSystemPos>()
      stars = new Map<string, WorldPoint>()
      nodes = new Map<string, WorldPoint>()
    }
    const sysCoreTimeById = new Map<number, number>()
    for (let sysIdx = 0; sysIdx < universe.systems.length; sysIdx++) {
      const sys = universe.systems[sysIdx]!
      let coreTime = masterTime
      if (hasNodeOffsets) {
        const key = pre.sysClockKeyById.get(sys.id) ?? systemClockKey(sys)
        coreTime = masterTime - (clocks.nodePauseOffsets!.get(key) ?? 0)
      } else if (hasCoreOffsets) {
        const key = pre.sysClockKeyById.get(sys.id) ?? systemClockKey(sys)
        coreTime = masterTime - (clocks.systemCorePauseOffsets!.get(key) ?? 0)
      }
      sysCoreTimeById.set(sys.id, coreTime)
      const sysPos = evaluateSystemPosition(sys, galacticTime, coreTime)
      if (reuse) {
        const obj = pool.systemObjs[sysIdx]!
        obj.x = sysPos.x
        obj.y = sysPos.y
        obj.coreAngle = sysPos.coreAngle
        systems.set(sys.id, obj)
      } else {
        systems.set(sys.id, sysPos)
      }
    }

    const rawX = pre.nodeScratchX
    const rawY = pre.nodeScratchY
    const rotActive = pre.nodeRotActive
    const rotCos = pre.nodeRotCos
    const rotSin = pre.nodeRotSin
    for (let i = 0; i < pre.nodeCount; i++) {
      const parentIdx = pre.nodeParentIdx[i]!
      let x: number
      let y: number
      if (parentIdx < 0) {
        const sysPos = systems.get(pre.nodeSystemId[i]!)
        x = sysPos?.x ?? 0
        y = sysPos?.y ?? 0
      } else {
        let lx = pre.nodeLocalX[i]!
        let ly = pre.nodeLocalY[i]!
        const invR = pre.nodeWobbleInvR[i]!
        if (invR !== 0) {
          let coreTime = masterTime
          if (hasNodeOffsets) {
            coreTime = masterTime - (clocks.nodePauseOffsets!.get(pre.nodePauseKey[parentIdx]!) ?? 0)
          }
          if (coreTime !== 0) {
            // 拓扑变向迁移相位时 coreTime 可能变号，取绝对值避免奇函数 fastSin 瞬时反相翻转。
            const wobbleTime = coreTime < 0 ? -coreTime : coreTime
            const along =
              pre.nodeWobbleAlong1[i]! * fastSin(pre.nodeWobbleAlongFreq1[i]! * wobbleTime) +
              pre.nodeWobbleAlong2[i]! * fastSin(pre.nodeWobbleAlongFreq2[i]! * wobbleTime)
            const radial = pre.nodeWobbleRadialAmp[i]! * fastSin(pre.nodeWobbleRadialFreq[i]! * wobbleTime)
            const ox = lx * invR
            const oy = ly * invR
            lx += radial * ox - along * oy
            ly += radial * oy + along * ox
          }
        }
        if (rotActive[parentIdx] === 0) {
          x = rawX[parentIdx]! + lx
          y = rawY[parentIdx]! + ly
        } else {
          const cos = rotCos[parentIdx]!
          const sin = rotSin[parentIdx]!
          x = rawX[parentIdx]! + lx * cos - ly * sin
          y = rawY[parentIdx]! + lx * sin + ly * cos
        }
      }
      rawX[i] = x
      rawY[i] = y
      // 预序保证父节点先于子节点处理：每个有子节点的父节点每帧只算一次旋转，供所有直接子节点共享。
      if (pre.nodeHasChildren[i] === 1) {
        const angularSpeed = pre.nodeAngularSpeed[i]!
        let angle = 0
        if (angularSpeed !== 0) {
          let coreTime = masterTime
          if (hasNodeOffsets) {
            coreTime = masterTime - (clocks.nodePauseOffsets!.get(pre.nodePauseKey[i]!) ?? 0)
          }
          angle = angularSpeed * coreTime
        }
        if (angle === 0) {
          rotActive[i] = 0
        } else {
          const scaled = angle * SIN_LUT_SCALE
          rotCos[i] = fastCosHermiteScaled(scaled)
          rotSin[i] = fastSinHermiteScaled(scaled)
          rotActive[i] = 1
        }
      }
      const off = transitionOffsets?.get(`node:${pre.nodeIds[i]!}`)
      const finalX = off ? x + off.x : x
      const finalY = off ? y + off.y : y
      let nodePos: WorldPoint
      if (reuse) {
        nodePos = pool.nodeObjs[i]!
        nodePos.x = finalX
        nodePos.y = finalY
      } else {
        nodePos = { x: finalX, y: finalY }
      }
      nodes.set(pre.nodeIds[i]!, nodePos)
      const starId = pre.nodeStars[i]!
      if (starId) stars.set(starId, nodePos)
    }
  } else {
    if (reuse) {
      pool.systems.clear()
      pool.stars.clear()
      pool.nodes.clear()
      pool.planets.clear()
      pool.comets.clear()
      systems = pool.systems
      stars = pool.stars
      nodes = pool.nodes
    } else {
      systems = new Map<number, EvaluatedSystemPos>()
      nodes = new Map<string, WorldPoint>()
      stars = new Map<string, WorldPoint>()
    }
    const sysCoreTimeById = new Map<number, number>()
    const sysStarCountById = new Map<number, number>()
    for (let sysIdx = 0; sysIdx < universe.systems.length; sysIdx++) {
      const sys = universe.systems[sysIdx]!
      let coreTime = masterTime
      if (hasCoreOffsets) {
        const sk = pre.sysClockKeyById.get(sys.id) ?? systemClockKey(sys)
        coreTime = masterTime - (clocks.systemCorePauseOffsets!.get(sk) ?? 0)
      }
      sysCoreTimeById.set(sys.id, coreTime)
      sysStarCountById.set(sys.id, sys.starIds.length)
      const sysPos = evaluateSystemPosition(sys, galacticTime, coreTime)
      if (reuse) {
        const obj = pool.systemObjs[sysIdx]!
        obj.x = sysPos.x
        obj.y = sysPos.y
        obj.coreAngle = sysPos.coreAngle
        systems.set(sys.id, obj)
      } else {
        systems.set(sys.id, sysPos)
      }
    }

    for (let starIdx = 0; starIdx < universe.stars.length; starIdx++) {
      const star = universe.stars[starIdx]!
      const pos = evaluateStarPosition(
        star,
        systems.get(star.systemId),
        sysCoreTimeById.get(star.systemId) ?? masterTime,
        (sysStarCountById.get(star.systemId) ?? 0) >= 3
      )
      const off = transitionOffsets?.get(`star:${star.id}`)
      if (reuse) {
        const obj = pool.starObjs[starIdx]!
        obj.x = off ? pos.x + off.x : pos.x
        obj.y = off ? pos.y + off.y : pos.y
        stars.set(star.id, obj)
      } else {
        stars.set(star.id, off ? { x: pos.x + off.x, y: pos.y + off.y } : pos)
      }
    }
  }

  let planets: Map<string, EvaluatedPlanetPos>
  let comets: Map<string, EvaluatedCometPos>
  if (reuse) {
    planets = pool.planets
    comets = pool.comets
  } else {
    planets = new Map<string, EvaluatedPlanetPos>()
    comets = new Map<string, EvaluatedCometPos>()
  }
  if (options?.systemsAndStarsOnly) {
    return { systems, stars, nodes, planets, comets }
  }

  const skipPlanets = options?.skipPlanets === true
  const visibleSystemIds = options?.visibleSystemIds
  const includedPlanetIds = options?.includedPlanetIds
  const planetList = universe.planets
  const prePlanets = pre.planets

  const evaluatePlanetAt = (i: number): void => {
    const planet = planetList[i]!
    const pk = prePlanets[i]!
    const pTime = hasPlanetOffsets ? masterTime - (clocks.planetOrbitPauseOffsets!.get(pk.orbitKey) ?? 0) : masterTime

    const { orbit } = planet
    let px: number
    let py: number
    if (orbit.kind === 'shared') {
      const center = (planet.anchorNodeId ? nodes.get(planet.anchorNodeId) : undefined) ?? systems.get(planet.systemId)
      if (!center) {
        px = planet.x
        py = planet.y
      } else {
        const theta = orbit.initialPhase + orbit.angularSpeed * pTime
        const ex = Math.cos(theta) * orbit.semiMajor
        const ey = Math.sin(theta) * orbit.semiMinor
        px = center.x + ex * pk.cosR - ey * pk.sinR
        py = center.y + ex * pk.sinR + ey * pk.cosR
      }
    } else {
      const parentStarId = planet.starIds[0]
      const anchor = parentStarId ? stars.get(parentStarId) : undefined
      if (!anchor) {
        px = planet.x
        py = planet.y
      } else {
        const theta =
          pTime !== 0 && orbit.semiMajor > 0 && Math.abs(orbit.focusShift) > 1e-6
            ? solveKeplerEccentricAnomaly(pk.m0 + orbit.angularSpeed * pTime, pk.ecc)
            : orbit.initialPhase + orbit.angularSpeed * pTime
        const ex = orbit.focusShift + Math.cos(theta) * orbit.semiMajor
        const ey = Math.sin(theta) * orbit.semiMinor
        px = anchor.x + ex * pk.cosR - ey * pk.sinR
        py = anchor.y + ex * pk.sinR + ey * pk.cosR
      }
    }

    const spinAngle = pTime === 0 ? 0 : pk.spinSpeed * pTime
    const off = transitionOffsets?.get(`res:${planet.id}`)
    if (reuse) {
      const obj = pool.planetObjs[i]!
      obj.x = off ? px + off.x : px
      obj.y = off ? py + off.y : py
      obj.spinAngle = spinAngle
      planets.set(planet.id, obj)
    } else {
      planets.set(planet.id, off ? { x: px + off.x, y: py + off.y, spinAngle } : { x: px, y: py, spinAngle })
    }
  }

  if (skipPlanets) {
    if (includedPlanetIds && includedPlanetIds.size > 0) {
      for (const id of includedPlanetIds) {
        const idx = pre.planetIndexById.get(id)
        if (idx !== undefined) evaluatePlanetAt(idx)
      }
    }
  } else if (visibleSystemIds !== undefined) {
    for (const sysId of visibleSystemIds) {
      const indices = pre.planetIndicesBySystem.get(sysId)
      if (!indices) continue
      for (let k = 0; k < indices.length; k++) {
        evaluatePlanetAt(indices[k]!)
      }
    }
    if (includedPlanetIds && includedPlanetIds.size > 0) {
      for (const id of includedPlanetIds) {
        const idx = pre.planetIndexById.get(id)
        if (idx === undefined) continue
        if (!visibleSystemIds.has(planetList[idx]!.systemId)) {
          evaluatePlanetAt(idx)
        }
      }
    }
  } else {
    for (let i = 0; i < planetList.length; i++) {
      evaluatePlanetAt(i)
    }
  }

  const skipComets = options?.skipComets === true
  const includedCometIds = options?.includedCometIds
  const cometList = universe.comets
  const preComets = pre.comets
  for (let i = 0; i < cometList.length; i++) {
    if (skipComets && !includedCometIds?.has(cometList[i]!.id)) continue
    const comet = cometList[i]!
    const ck = preComets[i]!
    const cTime = hasCometOffsets ? masterTime - (clocks.cometPauseOffsets!.get(comet.id) ?? 0) : masterTime
    const spinAngle = cTime === 0 ? 0 : ck.spinSpeed * cTime
    const { orbit } = comet
    let cx: number
    let cy: number
    let tailAngle: number

    if (orbit.semiMajor <= 0 || orbit.semiMinor <= 0) {
      cx = comet.x
      cy = comet.y
      tailAngle = comet.tailAngle
    } else {
      const theta =
        cTime !== 0 && orbit.angularSpeed !== 0 && Math.abs(ck.ecc) > 1e-6
          ? solveKeplerEccentricAnomaly(ck.m0 + orbit.angularSpeed * cTime, ck.ecc)
          : orbit.initialPhase + orbit.angularSpeed * cTime
      const ex = orbit.focusShift + Math.cos(theta) * orbit.semiMajor
      const ey = Math.sin(theta) * orbit.semiMinor
      cx = ex * ck.cosR - ey * ck.sinR
      cy = ex * ck.sinR + ey * ck.cosR

      if (cx !== 0 || cy !== 0) {
        tailAngle = Math.atan2(cy, cx)
      } else if (orbit.angularSpeed === 0) {
        tailAngle = comet.tailAngle
      } else {
        const dir = orbit.angularSpeed > 0 ? 1 : -1
        const vxLocal = -orbit.semiMajor * Math.sin(theta) * dir
        const vyLocal = orbit.semiMinor * Math.cos(theta) * dir
        const vxWorld = vxLocal * ck.cosR - vyLocal * ck.sinR
        const vyWorld = vxLocal * ck.sinR + vyLocal * ck.cosR
        tailAngle = Math.atan2(-vyWorld, -vxWorld)
      }
    }

    const off = transitionOffsets?.get(`res:${comet.id}`)
    if (reuse) {
      const obj = pool.cometObjs[i]!
      obj.x = off ? cx + off.x : cx
      obj.y = off ? cy + off.y : cy
      obj.tailAngle = tailAngle
      obj.spinAngle = spinAngle
      comets.set(comet.id, obj)
    } else {
      comets.set(
        comet.id,
        off ? { x: cx + off.x, y: cy + off.y, tailAngle, spinAngle } : { x: cx, y: cy, tailAngle, spinAngle }
      )
    }
  }

  return { systems, stars, nodes, planets, comets }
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
