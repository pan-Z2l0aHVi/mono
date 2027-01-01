import { describe, expect, it } from 'vite-plus/test'

import { toRenderUniverse } from '../../../../interweave/frontend/src/pages/map/-utils/map-session'
import { computeFitViewCamera } from '../../../../interweave/frontend/src/utils/map-engine/camera'
import {
  evaluateUniversePositions,
  STAR_HIERARCHY_WOBBLE_MAX_OFFSET
} from '../../../../interweave/frontend/src/utils/map-engine/kinematics'
import { buildBridgeResources, buildLocalMapPage, buildUniverseDTO } from '../map-layout'
import { createInitialDemoResources } from '../resources'

describe('map-layout', () => {
  it('satisfies all map-engine geometric and topological invariants', async () => {
    const resources = createInitialDemoResources()
    const dto = await buildUniverseDTO(resources)

    expect(dto.systems.length).toBeGreaterThan(0)
    expect(dto.stars.length).toBeGreaterThan(0)
    expect(dto.planets.length).toBeGreaterThan(0)
    expect(dto.comets.length).toBeGreaterThan(0)
    expect(dto.planets.length + dto.comets.length).toBe(resources.length)

    // Envelope radius must encompass every star system's outer orbital reach.
    const maxSystemReach = Math.max(...dto.systems.map(sys => sys.orbit_radius + sys.bounding_radius))
    expect(dto.systems_envelope_radius).toBeGreaterThanOrEqual(maxSystemReach)

    // Topology hash must be deterministic for identical input and change when tag topology changes.
    const repeatedDto = await buildUniverseDTO(createInitialDemoResources())
    expect(dto.topology_hash).toBe(repeatedDto.topology_hash)
    const mutatedResources = createInitialDemoResources().map((res, idx) =>
      idx === 0 ? Object.assign({}, res, { tags: [] }) : res
    )
    const mutatedDto = await buildUniverseDTO(mutatedResources)
    expect(mutatedDto.topology_hash).not.toBe(dto.topology_hash)

    const starMap = new Map(dto.stars.map(s => [s.tag_id, s]))
    for (const sys of dto.systems) {
      for (const starId of sys.star_ids) {
        expect(starMap.get(starId)?.system_id).toBe(sys.id)
      }
    }

    for (const planet of dto.planets) {
      expect(planet.orbit.semi_major).toBeGreaterThan(0)
      expect(planet.orbit.semi_minor).toBeGreaterThan(0)
      expect(planet.orbit.semi_major).toBeGreaterThanOrEqual(planet.orbit.semi_minor)
      expect(planet.orbit.focus_shift).toBeGreaterThanOrEqual(0)
      expect(planet.orbit.focus_shift).toBeLessThan(0.72 * planet.orbit.semi_major)
    }

    const renderUniverse = toRenderUniverse(dto)
    const positions = evaluateUniversePositions(renderUniverse, 12.5)
    expect(positions.stars.size).toBe(dto.stars.length)
    expect(positions.planets.size).toBe(dto.planets.length)
    expect(positions.comets.size).toBe(dto.comets.length)

    for (const pos of positions.planets.values()) {
      expect(Number.isFinite(pos.x)).toBe(true)
      expect(Number.isFinite(pos.y)).toBe(true)
    }

    const camera = computeFitViewCamera(renderUniverse.bounds, { width: 1280, height: 800 })
    expect(Number.isFinite(camera.x)).toBe(true)
    expect(Number.isFinite(camera.y)).toBe(true)
    expect(camera.zoom).toBeGreaterThan(0)
  })

  it('builds local map page and bridge resources accurately', () => {
    const resources = createInitialDemoResources()
    const local = buildLocalMapPage(resources, 'tag-design', 0, 0)
    expect(local.focused_tag.id).toBe('tag-design')
    expect(local.total).toBeGreaterThan(0)
    expect(local.cooccurring_tags.length).toBeGreaterThan(0)

    const bridge = buildBridgeResources(resources, 'tag-design', 'tag-visual', 0, 0)
    expect(bridge.tag_a.id).toBe('tag-design')
    expect(bridge.tag_b.id).toBe('tag-visual')
    expect(bridge.total).toBeGreaterThan(0)
  })
})

type NodeDTO = Awaited<ReturnType<typeof buildUniverseDTO>>['nodes'][number]

function nodeAncestorPath(byId: Map<string, NodeDTO>, nodeId: string): string[] {
  const path: string[] = []
  let cursor: string | undefined = nodeId
  while (cursor) {
    const node = byId.get(cursor)
    if (!node) break
    path.push(node.id)
    cursor = node.parent_id || undefined
  }
  return path
}

function lcaOfNodes(byId: Map<string, NodeDTO>, a: string, b: string): string {
  const pa = nodeAncestorPath(byId, a).reverse()
  const pb = nodeAncestorPath(byId, b).reverse()
  let lca = ''
  for (let i = 0; i < pa.length && i < pb.length; i += 1) {
    if (pa[i] !== pb[i]) break
    lca = pa[i]!
  }
  return lca
}

describe('map-layout hierarchy parity with Go maplayout', () => {
  it('emits a balanced mass-weighted hierarchy with LCA-anchored planets for every multi-star system', async () => {
    const resources = createInitialDemoResources()
    const dto = await buildUniverseDTO(resources)
    const multiStarSystems = dto.systems.filter(sys => sys.multi_star)
    expect(multiStarSystems.length).toBeGreaterThan(0)
    expect(dto.nodes.length).toBeGreaterThan(0)

    const starById = new Map(dto.stars.map(star => [star.tag_id, star]))
    const nodesBySystem = new Map<number, Map<string, NodeDTO>>()
    for (const sys of dto.systems) {
      const nodes = dto.nodes.filter(node => node.system_id === sys.id)
      nodesBySystem.set(sys.id, new Map(nodes.map(node => [node.id, node])))
      expect(nodes.length).toBe(sys.multi_star ? 2 * sys.star_ids.length - 1 : 1)
    }

    for (const sys of multiStarSystems) {
      const byId = nodesBySystem.get(sys.id)!
      const roots = [...byId.values()].filter(node => node.parent_id === '')
      expect(roots.length).toBe(1)
      const root = roots[0]!
      expect(root.kind).toBe('cluster')
      expect(Math.abs(root.angular_speed)).toBeGreaterThan(0)
      expect(Math.abs(root.angular_speed)).toBeLessThanOrEqual(0.34 + 1e-9)
      expect(root.angular_speed).toBeCloseTo(sys.core_angular_speed, 9)

      const leafDepths: number[] = []
      const depthById = new Map<string, number>()
      const heightById = new Map<string, number>()
      const walk = (node: NodeDTO, depth: number): number => {
        depthById.set(node.id, depth)
        if (node.kind === 'leaf') {
          leafDepths.push(depth)
          heightById.set(node.id, 0)
          return 0
        }
        const left = byId.get(node.left_id)
        const right = byId.get(node.right_id)
        expect(left).toBeDefined()
        expect(right).toBeDefined()
        expect(left!.parent_id).toBe(node.id)
        expect(right!.parent_id).toBe(node.id)
        const h = 1 + Math.max(walk(left!, depth + 1), walk(right!, depth + 1))
        heightById.set(node.id, h)
        return h
      }
      walk(root, 0)
      expect(leafDepths.length).toBe(sys.star_ids.length)
      expect(Math.max(...leafDepths) - Math.min(...leafDepths)).toBeLessThanOrEqual(1)

      const nodes = [...byId.values()]
      for (const node of nodes.filter(node => node.kind === 'leaf')) {
        const star = starById.get(node.star_id)!
        expect(star).toBeDefined()
        expect(star.node_id).toBe(node.id)
        expect(star.x).toBeCloseTo(node.x, 6)
        expect(star.y).toBeCloseTo(node.y, 6)
        expect(star.local_x).toBeCloseTo(node.x - sys.center_x, 6)
        expect(star.local_y).toBeCloseTo(node.y - sys.center_y, 6)
      }

      const leaves = nodes.filter(node => node.kind === 'leaf')
      for (const node of nodes.filter(node => node.kind !== 'leaf')) {
        const left = byId.get(node.left_id)!
        const right = byId.get(node.right_id)!
        expect(Math.abs(left.mass * left.local_x + right.mass * right.local_x)).toBeLessThan(1e-6)
        expect(Math.abs(left.mass * left.local_y + right.mass * right.local_y)).toBeLessThan(1e-6)
        const distance = Math.hypot(left.local_x - right.local_x, left.local_y - right.local_y)
        expect(distance).toBeCloseTo(left.envelope_radius + right.envelope_radius + 32, 6)
        expect(Math.abs(node.angular_speed)).toBeLessThanOrEqual(0.34 + 1e-9)
        expect(Math.abs(node.angular_speed)).toBeGreaterThan(0)
        expect(Math.abs(node.angular_speed) / 60).toBeLessThanOrEqual(0.105)
      }
      // Height-anchored convergent caps mirror Go maplayout/types.go
      // (node omega <= 0.34 rad/s, per-level linearV <= 110 * 0.42^(h-1) wu/s,
      // cumulative omega <= 0.5862 rad/s, peak collinear linearV <= 189.66 wu/s, RMS <= 121.21 wu/s)
      expect(dto.galactic_angular_speed).toBeCloseTo(-0.0125, 9)
      const innerClusters = nodes.filter(node => node.kind !== 'leaf' && node.parent_id !== '')
      for (const cluster of innerClusters) {
        const parent = byId.get(cluster.parent_id)!
        expect(Math.abs(cluster.angular_speed)).toBeGreaterThan(Math.abs(parent.angular_speed))
      }
      expect(innerClusters.length < 2 || new Set(innerClusters.map(c => c.angular_speed)).size > 1).toBe(true)
      for (const leaf of leaves) {
        let cumOmega = 0
        let leafLinearV = 0
        let sumSqV = 0
        let pathDist = 0
        for (let cur = leaf; cur.parent_id; cur = byId.get(cur.parent_id)!) {
          pathDist += Math.hypot(cur.local_x, cur.local_y)
          const anc = byId.get(cur.parent_id)!
          const aw = Math.abs(anc.angular_speed)
          const v = aw * pathDist
          expect(heightById.has(anc.id)).toBe(true)
          const levelCap = 110 * 0.42 ** (heightById.get(anc.id)! - 1)
          expect(v).toBeLessThanOrEqual(levelCap + 1e-6)
          cumOmega += aw
          leafLinearV += v
          sumSqV += v * v
        }
        expect(cumOmega).toBeLessThanOrEqual(0.34 / (1 - 0.42) + 1e-9)
        expect(leafLinearV).toBeLessThanOrEqual(110 / (1 - 0.42) + 1e-6)
        expect(Math.sqrt(sumSqV)).toBeLessThanOrEqual(110 / Math.sqrt(1 - 0.42 * 0.42) + 1e-6)
      }
    }

    for (const planet of dto.planets.filter(planet => !planet.shared)) {
      const byId = nodesBySystem.get(planet.system_id)!
      expect(planet.anchor_node_id).toBe(`star:${planet.star_ids[0]}`)
      expect(byId.get(planet.anchor_node_id)?.kind).toBe('leaf')
    }
    for (const planet of dto.planets.filter(planet => planet.shared)) {
      const byId = nodesBySystem.get(planet.system_id)!
      let expectedAnchor = `star:${planet.star_ids[0]}`
      for (const starId of planet.star_ids.slice(1)) {
        expectedAnchor = lcaOfNodes(byId, expectedAnchor, `star:${starId}`)
      }
      expect(planet.anchor_node_id).toBe(expectedAnchor)
      expect(byId.get(planet.anchor_node_id)?.kind).toBe('cluster')
    }

    const repeated = await buildUniverseDTO(createInitialDemoResources())
    expect(repeated.nodes).toEqual(dto.nodes)
  })

  it('rotates multi-star systems along hierarchy nodes instead of freezing stars', async () => {
    const dto = await buildUniverseDTO(createInitialDemoResources())
    const renderUniverse = toRenderUniverse(dto)
    const dt = 0.5
    const atZero = evaluateUniversePositions(renderUniverse, 0)
    const atLater = evaluateUniversePositions(renderUniverse, dt)
    const zeroNodes = atZero.nodes
    const laterNodes = atLater.nodes
    expect(zeroNodes).toBeDefined()
    expect(laterNodes).toBeDefined()
    if (!zeroNodes || !laterNodes) throw new Error('expected evaluated hierarchy nodes')

    for (const star of dto.stars) {
      const pos = atZero.stars.get(star.tag_id)!
      expect(pos.x).toBeCloseTo(star.x, 6)
      expect(pos.y).toBeCloseTo(star.y, 6)
    }

    const multiStarSystems = dto.systems.filter(sys => sys.multi_star)
    const distinctDeltaSystems: number[] = []
    let rigidRotationChecks = 0
    for (const sys of multiStarSystems) {
      const byId = new Map(dto.nodes.filter(node => node.system_id === sys.id).map(node => [node.id, node] as const))
      const root = [...byId.values()].find(node => node.parent_id === '')!
      const sysZero = atZero.systems.get(sys.id)!
      const sysLater = atLater.systems.get(sys.id)!
      const angularDeltas: number[] = []
      const rootChildDeltas: Array<{ delta: number; leafRadius: number }> = []
      for (const starId of sys.star_ids) {
        const p0 = atZero.stars.get(starId)!
        const p1 = atLater.stars.get(starId)!
        const v0x = p0.x - sysZero.x
        const v0y = p0.y - sysZero.y
        const v1x = p1.x - sysLater.x
        const v1y = p1.y - sysLater.y
        expect(Math.hypot(v1x - v0x, v1y - v0y)).toBeGreaterThan(0.5)
        let delta = Math.atan2(v1y, v1x) - Math.atan2(v0y, v0x)
        while (delta > Math.PI) delta -= 2 * Math.PI
        while (delta < -Math.PI) delta += 2 * Math.PI
        angularDeltas.push(delta)
        const leaf = byId.get(`star:${starId}`)!
        if (leaf.parent_id === root.id) {
          rootChildDeltas.push({ delta, leafRadius: Math.hypot(leaf.local_x, leaf.local_y) })
        }
      }
      for (const { delta, leafRadius } of rootChildDeltas) {
        const maxWobbleAngle =
          leafRadius <= STAR_HIERARCHY_WOBBLE_MAX_OFFSET
            ? Math.PI
            : Math.asin(STAR_HIERARCHY_WOBBLE_MAX_OFFSET / leafRadius)
        expect(Math.abs(delta - root.angular_speed * dt)).toBeLessThanOrEqual(maxWobbleAngle + 1e-6)
      }
      // 非叶 cluster 子节点没有微扰，必须严格保持父节点角速度的刚体旋转，
      // 避免叶节点较大的微扰上界掩盖旋转项丢失或角速度错误。
      for (const node of byId.values()) {
        if (node.kind === 'leaf' || node.parent_id === '') continue
        const parent = byId.get(node.parent_id)!
        const p0 = zeroNodes.get(parent.id)!
        const p1 = laterNodes.get(parent.id)!
        const n0 = zeroNodes.get(node.id)!
        const n1 = laterNodes.get(node.id)!
        const v0x = n0.x - p0.x
        const v0y = n0.y - p0.y
        const v1x = n1.x - p1.x
        const v1y = n1.y - p1.y
        expect(Math.hypot(v1x, v1y)).toBeCloseTo(Math.hypot(v0x, v0y), 6)
        let delta = Math.atan2(v1y, v1x) - Math.atan2(v0y, v0x)
        while (delta > Math.PI) delta -= 2 * Math.PI
        while (delta < -Math.PI) delta += 2 * Math.PI
        let diff = delta - parent.angular_speed * dt
        while (diff > Math.PI) diff -= 2 * Math.PI
        while (diff < -Math.PI) diff += 2 * Math.PI
        expect(Math.abs(diff)).toBeLessThan(1e-5)
        rigidRotationChecks += 1
      }
      if (sys.star_ids.length >= 3) {
        const spread = Math.max(...angularDeltas) - Math.min(...angularDeltas)
        if (spread > 1e-4) distinctDeltaSystems.push(sys.id)
      }
    }
    expect(distinctDeltaSystems.length).toBeGreaterThan(0)
    expect(rigidRotationChecks).toBeGreaterThan(0)
  })

  it('spreads same-system planet angular speeds across a 20x dynamic range', async () => {
    const dto = await buildUniverseDTO(createInitialDemoResources())
    let checkedSystems = 0
    for (const sys of dto.systems) {
      const speeds = dto.planets
        .filter(planet => planet.system_id === sys.id)
        .map(planet => Math.abs(planet.orbit.angular_speed))
      if (speeds.length < 2) continue
      checkedSystems += 1
      expect(Math.max(...speeds) / Math.min(...speeds)).toBeCloseTo(20, 5)
    }
    expect(checkedSystems).toBeGreaterThan(0)
  })
})
