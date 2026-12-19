import { describe, expect, it } from 'vite-plus/test'

import { toRenderUniverse } from '../../../../interweave/frontend/src/pages/map/-utils/map-session'
import { computeFitViewCamera } from '../../../../interweave/frontend/src/utils/map-engine/camera'
import { evaluateUniversePositions } from '../../../../interweave/frontend/src/utils/map-engine/kinematics'
import { buildBridgeResources, buildLocalMapPage, buildUniverseDTO } from '../map-layout'
import { createInitialDemoResources } from '../resources'

describe('map-layout', () => {
  it('satisfies all map-engine geometric and topological invariants', () => {
    const resources = createInitialDemoResources()
    const dto = buildUniverseDTO(resources)

    expect(dto.total_resource_count).toBe(resources.length)
    expect(dto.systems.length).toBeGreaterThan(0)
    expect(dto.stars.length).toBeGreaterThan(0)
    expect(dto.planets.length).toBeGreaterThan(0)
    expect(dto.comets.length).toBeGreaterThan(0)
    expect(dto.systems_envelope_radius + 180).toBeGreaterThan(320)
    expect(dto.topology_hash.length).toBeGreaterThan(0)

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
