import { planetOrbitKey, systemClockKey } from './kinematics'
import type { RenderUniverse, UniverseFocusTarget, UniverseHitTarget } from './types'

export interface MotionPauseScope {
  pauseGalactic: boolean
  pausedSystemCoreKeys: Set<string>
  pausedNodeKeys: Set<string>
  pausedPlanetOrbitKeys: Set<string>
  pausedCometIds: Set<string>
}

export interface PauseOffsetMaps {
  systemCore: Map<string, number>
  node: Map<string, number>
  planetOrbit: Map<string, number>
  comet: Map<string, number>
}

export function createEmptyPauseScope(): MotionPauseScope {
  return {
    pauseGalactic: false,
    pausedSystemCoreKeys: new Set(),
    pausedNodeKeys: new Set(),
    pausedPlanetOrbitKeys: new Set(),
    pausedCometIds: new Set()
  }
}

export function buildSystemClockKeyMap(universe: RenderUniverse): Map<number, string> {
  const map = new Map<number, string>()
  for (const sys of universe.systems) {
    map.set(sys.id, systemClockKey(sys))
  }
  return map
}

export function nodePauseKey(
  node: { id: string; parentId: string; systemId: number },
  sysClockKeyById: ReadonlyMap<number, string>
): string {
  if (node.parentId) return node.id
  return sysClockKeyById.get(node.systemId) ?? `sys:${node.systemId}`
}

function collectNodeAncestors(
  universe: RenderUniverse,
  sysClockKeyById: ReadonlyMap<number, string>,
  startNodeId: string,
  scope: MotionPauseScope
): void {
  const nodes = universe.nodes
  if (!nodes || nodes.length === 0) return
  const byId = new Map(nodes.map(node => [node.id, node]))
  let cursor = byId.get(startNodeId)
  let guard = 0
  while (cursor && guard++ < 128) {
    scope.pausedNodeKeys.add(nodePauseKey(cursor, sysClockKeyById))
    if (!cursor.parentId) break
    cursor = byId.get(cursor.parentId)
  }
}

function collectStarAncestors(
  universe: RenderUniverse,
  sysClockKeyById: ReadonlyMap<number, string>,
  starId: string,
  scope: MotionPauseScope
): void {
  const star = universe.stars.find(s => s.id === starId)
  if (!star) return
  scope.pauseGalactic = true
  const sysKey = sysClockKeyById.get(star.systemId)
  if (sysKey) scope.pausedSystemCoreKeys.add(sysKey)
  const nodes = universe.nodes
  if (!nodes || nodes.length === 0) return
  const leaf = nodes.find(n => n.starId === starId || n.id === star.nodeId)
  if (leaf) collectNodeAncestors(universe, sysClockKeyById, leaf.id, scope)
}

function collectTargetPauseScope(
  universe: RenderUniverse,
  sysClockKeyById: ReadonlyMap<number, string>,
  target: UniverseHitTarget | null,
  scope: MotionPauseScope
): void {
  if (!target) return
  if (target.kind === 'star') {
    collectStarAncestors(universe, sysClockKeyById, target.id, scope)
    return
  }
  if (target.kind === 'gravityLink') {
    const link = universe.gravityLinks.find(l => l.id === target.id)
    if (link) {
      collectStarAncestors(universe, sysClockKeyById, link.sourceId, scope)
      collectStarAncestors(universe, sysClockKeyById, link.targetId, scope)
    } else {
      collectStarAncestors(universe, sysClockKeyById, target.sourceId, scope)
      collectStarAncestors(universe, sysClockKeyById, target.targetId, scope)
    }
    return
  }
  if (target.kind === 'planet') {
    const pl = universe.planets.find(p => p.id === target.id)
    if (!pl) return
    const sysKey = sysClockKeyById.get(pl.systemId) ?? null
    scope.pauseGalactic = true
    if (sysKey) scope.pausedSystemCoreKeys.add(sysKey)
    if (universe.nodes && universe.nodes.length > 0) {
      if (pl.shared) {
        if (pl.anchorNodeId) collectNodeAncestors(universe, sysClockKeyById, pl.anchorNodeId, scope)
      } else if (pl.starIds[0]) {
        collectStarAncestors(universe, sysClockKeyById, pl.starIds[0], scope)
      }
    }
    scope.pausedPlanetOrbitKeys.add(planetOrbitKey(pl, sysKey ?? undefined))
    return
  }
  if (universe.comets.some(c => c.id === target.id)) {
    scope.pausedCometIds.add(target.id)
  }
}

/**
 * 计算悬停与聚焦目标需要向上暂停的公转作用域（银河公转 / 星核互绕 / 行星同轨 / 彗星轨道）。
 */
export function resolveMotionPauseScope(
  universe: RenderUniverse,
  sysClockKeyById: ReadonlyMap<number, string>,
  hovered: UniverseHitTarget | null,
  focused: UniverseFocusTarget | null
): MotionPauseScope {
  const scope = createEmptyPauseScope()
  collectTargetPauseScope(universe, sysClockKeyById, hovered, scope)
  collectTargetPauseScope(universe, sysClockKeyById, focused, scope)
  return scope
}

/**
 * 判断在当前暂停作用域下，宇宙中是否仍有未暂停的公转运动需要驱动 rAF。
 */
export function computeHasUnpausedMotion(
  universe: RenderUniverse,
  sysClockKeyById: ReadonlyMap<number, string>,
  scope: MotionPauseScope
): boolean {
  if (
    !scope.pauseGalactic &&
    universe.systems.length > 0 &&
    (universe.galacticAngularSpeed !== 0 || universe.systems.some(s => s.angularSpeed !== 0))
  ) {
    return true
  }
  for (const sys of universe.systems) {
    const key = sysClockKeyById.get(sys.id) ?? systemClockKey(sys)
    if (sys.coreAngularSpeed !== 0 && !scope.pausedSystemCoreKeys.has(key)) {
      if (!universe.nodes || universe.nodes.length === 0) return true
    }
  }
  if (universe.nodes && universe.nodes.length > 0) {
    for (const node of universe.nodes) {
      if (node.angularSpeed === 0) continue
      const key = nodePauseKey(node, sysClockKeyById)
      if (!scope.pausedNodeKeys.has(key)) return true
    }
  }
  for (const pl of universe.planets) {
    if (!scope.pausedPlanetOrbitKeys.has(planetOrbitKey(pl, sysClockKeyById.get(pl.systemId)))) {
      return true
    }
  }
  for (const cm of universe.comets) {
    if (!scope.pausedCometIds.has(cm.id)) {
      return true
    }
  }
  return false
}

/**
 * 拓扑更新后清理已不存在星系/行星/彗星对应的稀疏 pauseOffsets 槽位。
 */
export function prunePauseOffsets(
  universe: RenderUniverse,
  nextSysKeyById: ReadonlyMap<number, string>,
  offsets: PauseOffsetMaps
): void {
  const validSysKeys = new Set<string>(nextSysKeyById.values())
  for (const key of offsets.systemCore.keys()) {
    if (!validSysKeys.has(key)) offsets.systemCore.delete(key)
  }
  const validNodeKeys = new Set<string>()
  if (universe.nodes) {
    for (const sys of universe.systems) {
      const sysKey = nextSysKeyById.get(sys.id)
      if (sysKey) validNodeKeys.add(sysKey)
    }
    for (const node of universe.nodes) {
      if (node.parentId) validNodeKeys.add(node.id)
    }
  }
  for (const key of offsets.node.keys()) {
    if (!validNodeKeys.has(key)) offsets.node.delete(key)
  }

  const validOrbitKeys = new Set<string>()
  for (const pl of universe.planets) {
    validOrbitKeys.add(planetOrbitKey(pl, nextSysKeyById.get(pl.systemId)))
  }
  for (const key of offsets.planetOrbit.keys()) {
    if (!validOrbitKeys.has(key)) offsets.planetOrbit.delete(key)
  }

  const validCometIds = new Set<string>()
  for (const cm of universe.comets) {
    validCometIds.add(cm.id)
  }
  for (const id of offsets.comet.keys()) {
    if (!validCometIds.has(id)) offsets.comet.delete(id)
  }
}
