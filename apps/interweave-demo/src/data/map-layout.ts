import type {
  BridgeResourcesDTO,
  CooccurringTagDTO,
  CometDTO,
  GravityLinkDTO,
  LocalMapDTO,
  PlanetDTO,
  ResourceDTO,
  StarDTO,
  StarNodeDTO,
  StarSystemDTO,
  TagDTO,
  UniverseDTO
} from '../../../interweave/frontend/bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'
import {
  ResourceKind,
  TagColor
} from '../../../interweave/frontend/bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'

import { computeUniverseLayout } from './maplayout-wasm'

function primaryThumbnailUrl(resource: ResourceDTO): string | undefined {
  const preferred = resource.sources.find(s => s.is_preferred) ?? resource.sources[0]
  return preferred?.thumbnail_url || undefined
}

function isResourceAvailable(resource: ResourceDTO): boolean {
  const preferred = resource.sources.find(s => s.is_preferred) ?? resource.sources[0]
  return preferred ? preferred.available : false
}

/**
 * 与桌面端共用 Go maplayout：通过 WASM 调同一份 ComputeUniverse，再把布局几何与 demo 资源元数据合并成 DTO。
 * 布局算法不再在 TS 侧重复实现，避免与 apps/interweave 漂移。
 */
export async function buildUniverseDTO(resources: ResourceDTO[]): Promise<UniverseDTO> {
  const tagById = new Map<string, TagDTO>()
  const resourceById = new Map<string, ResourceDTO>()
  for (const res of resources) {
    resourceById.set(res.id, res)
    for (const tag of res.tags) {
      if (!tagById.has(tag.id)) tagById.set(tag.id, tag)
    }
  }

  const layout = await computeUniverseLayout({
    resources: resources.map(res => ({
      resource_id: res.id,
      created_at: res.created_at ?? 0,
      tag_ids: [...new Set(res.tags.map(tag => tag.id))].sort()
    }))
  })

  const systems: StarSystemDTO[] = layout.Systems.map(sys => ({
    id: sys.ID,
    multi_star: sys.MultiStar,
    arm_index: sys.ArmIndex,
    spiral_t: sys.SpiralT,
    center_x: sys.CenterX,
    center_y: sys.CenterY,
    orbit_radius: sys.OrbitRadius,
    initial_angle: sys.InitialAngle,
    angular_speed: sys.AngularSpeed,
    core_angular_speed: sys.CoreAngularSpeed,
    bounding_radius: sys.BoundingRadius,
    star_ids: sys.StarIDs
  }))

  const stars: StarDTO[] = layout.Stars.map(star => {
    const tag = tagById.get(star.TagID)
    return {
      tag_id: star.TagID,
      node_id: star.NodeID,
      name: tag?.name ?? star.TagID,
      color: tag?.color || TagColor.TagColorBlue,
      system_id: star.SystemID,
      x: star.X,
      y: star.Y,
      local_x: star.LocalX,
      local_y: star.LocalY,
      radius: star.Radius,
      envelope_radius: star.EnvelopeRadius,
      tilt_angle: star.TiltAngle,
      degree: star.Degree,
      resource_count: star.ResourceCount,
      top_priority: star.TopPriority
    }
  })

  const nodes: StarNodeDTO[] = layout.Nodes.map(node => ({
    id: node.ID,
    system_id: node.SystemID,
    parent_id: node.ParentID,
    kind: node.Kind,
    star_id: node.StarID,
    left_id: node.LeftID,
    right_id: node.RightID,
    mass: node.Mass,
    envelope_radius: node.EnvelopeRadius,
    local_x: node.LocalX,
    local_y: node.LocalY,
    angular_speed: node.AngularSpeed,
    x: node.X,
    y: node.Y
  }))

  const planets: PlanetDTO[] = layout.Planets.map(planet => {
    const res = resourceById.get(planet.ResourceID)
    return {
      resource_id: planet.ResourceID,
      title: res?.title ?? planet.ResourceID,
      kind: res?.kind ?? ResourceKind.ResourceKindFile,
      thumbnail_url: res ? primaryThumbnailUrl(res) : undefined,
      available: res ? isResourceAvailable(res) : false,
      system_id: planet.SystemID,
      anchor_node_id: planet.AnchorNodeID,
      star_ids: planet.StarIDs,
      shared: planet.Shared,
      x: planet.X,
      y: planet.Y,
      radius: planet.Radius,
      orbit: {
        kind: planet.Orbit.Kind === 'shared' ? 'shared' : 'exclusive',
        semi_major: planet.Orbit.SemiMajor,
        semi_minor: planet.Orbit.SemiMinor,
        focus_shift: planet.Orbit.FocusShift,
        rotation: planet.Orbit.Rotation,
        initial_phase: planet.Orbit.InitialPhase,
        angular_speed: planet.Orbit.AngularSpeed
      }
    }
  })

  const comets: CometDTO[] = layout.Comets.map(comet => {
    const res = resourceById.get(comet.ResourceID)
    return {
      resource_id: comet.ResourceID,
      title: res?.title ?? comet.ResourceID,
      kind: res?.kind ?? ResourceKind.ResourceKindFile,
      thumbnail_url: res ? primaryThumbnailUrl(res) : undefined,
      available: res ? isResourceAvailable(res) : false,
      x: comet.X,
      y: comet.Y,
      radius: comet.Radius,
      tail_angle: comet.TailAngle,
      orbit: {
        kind: 'comet',
        semi_major: comet.Orbit.SemiMajor,
        semi_minor: comet.Orbit.SemiMinor,
        focus_shift: comet.Orbit.FocusShift,
        rotation: comet.Orbit.Rotation,
        initial_phase: comet.Orbit.InitialPhase,
        angular_speed: comet.Orbit.AngularSpeed
      }
    }
  })

  const gravityLinks: GravityLinkDTO[] = layout.GravityLinks.map(link => ({
    source_tag_id: link.SourceTagID,
    target_tag_id: link.TargetTagID,
    system_id: link.SystemID,
    weight: link.Weight
  }))

  return {
    systems,
    stars,
    nodes,
    planets,
    comets,
    gravity_links: gravityLinks,
    systems_envelope_radius: layout.SystemsEnvelopeRadius,
    max_spiral_t: layout.MaxSpiralT,
    galactic_angular_speed: layout.GalacticAngularSpeed,
    total_resource_count: resources.length,
    bounds: {
      min_x: layout.Bounds.MinX,
      max_x: layout.Bounds.MaxX,
      min_y: layout.Bounds.MinY,
      max_y: layout.Bounds.MaxY
    },
    topology_hash: layout.TopologyHash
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
