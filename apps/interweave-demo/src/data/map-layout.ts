import { ResourceKind, TagColor } from '../stubs/bindings'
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
} from '../stubs/bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'

const SPIRAL_R0 = 320
const SPIRAL_K = 0.34
const ARM_COUNT = 3
const GALACTIC_ANGULAR_SPEED = -0.008
const DEMO_PLANET_RADIUS = 6.5
const DEMO_SHARED_PLANET_RADIUS = 7.0
const DEMO_STAR_MIN_RADIUS = DEMO_PLANET_RADIUS * 2
const DEMO_STAR_MAX_RADIUS = DEMO_PLANET_RADIUS * 4

function hashString(input: string): number {
  let h = 2166136261
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function deterministicUnit(seed: string): number {
  return (hashString(seed) % 10000) / 10000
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
  const lx = semiMajor * Math.cos(phase) - focusShift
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

function computeTopologyHash(resources: ResourceDTO[]): string {
  const parts = resources
    .map(
      r =>
        `${r.id}:${r.title}:${r.tags
          .map(t => t.id)
          .sort()
          .join(',')}`
    )
    .sort()
  return `demo-${hashString(parts.join('|')).toString(16)}`
}

export function buildUniverseDTO(resources: ResourceDTO[]): UniverseDTO {
  const tagMap = new Map<string, TagDTO>()
  const tagResourceCounts = new Map<string, number>()
  const pairWeights = new Map<string, number>()

  for (const res of resources) {
    const uniqueTags = new Map<string, TagDTO>()
    for (const tag of res.tags) {
      uniqueTags.set(tag.id, tag)
      if (!tagMap.has(tag.id)) tagMap.set(tag.id, tag)
    }
    const ids = [...uniqueTags.keys()].sort()
    for (const id of ids) {
      tagResourceCounts.set(id, (tagResourceCounts.get(id) ?? 0) + 1)
    }
    for (let i = 0; i < ids.length; i += 1) {
      for (let j = i + 1; j < ids.length; j += 1) {
        const key = `${ids[i]}::${ids[j]}`
        pairWeights.set(key, (pairWeights.get(key) ?? 0) + 1)
      }
    }
  }

  // Build adjacency and connected components (star systems)
  const adjacency = new Map<string, Set<string>>()
  for (const tagId of tagMap.keys()) {
    adjacency.set(tagId, new Set())
  }
  for (const key of pairWeights.keys()) {
    const [a, b] = key.split('::')
    adjacency.get(a)?.add(b)
    adjacency.get(b)?.add(a)
  }

  const visited = new Set<string>()
  const components: string[][] = []
  const sortedTagIds = [...tagMap.keys()].sort((a, b) => {
    const diff = (tagResourceCounts.get(b) ?? 0) - (tagResourceCounts.get(a) ?? 0)
    return diff !== 0 ? diff : a.localeCompare(b)
  })

  for (const startId of sortedTagIds) {
    if (visited.has(startId)) continue
    const queue = [startId]
    visited.add(startId)
    const comp: string[] = []
    while (queue.length > 0) {
      const curr = queue.shift()!
      comp.push(curr)
      const neighbors = [...(adjacency.get(curr) ?? [])].sort()
      for (const next of neighbors) {
        if (!visited.has(next)) {
          visited.add(next)
          queue.push(next)
        }
      }
    }
    comp.sort((a, b) => {
      const diff = (tagResourceCounts.get(b) ?? 0) - (tagResourceCounts.get(a) ?? 0)
      return diff !== 0 ? diff : a.localeCompare(b)
    })
    components.push(comp)
  }

  // Sort components by size descending so largest multi-star systems anchor the inner arms
  components.sort((a, b) => b.length - a.length || a[0].localeCompare(b[0]))

  const systems: StarSystemDTO[] = []
  const stars: StarDTO[] = []
  const starById = new Map<string, StarDTO>()
  const starSystemIdMap = new Map<string, number>()

  let maxSpiralT = 1.6
  let systemsEnvelopeRadius = 260

  let minX = -480
  let maxX = 480
  let minY = -480
  let maxY = 480

  const expandBounds = (x: number, y: number, r: number) => {
    if (x - r < minX) minX = x - r
    if (x + r > maxX) maxX = x + r
    if (y - r < minY) minY = y - r
    if (y + r > maxY) maxY = y + r
  }

  let minStarLog = Number.POSITIVE_INFINITY
  let maxStarLog = Number.NEGATIVE_INFINITY
  for (const tagId of tagMap.keys()) {
    const logValue = Math.log1p(tagResourceCounts.get(tagId) ?? 1)
    if (logValue < minStarLog) minStarLog = logValue
    if (logValue > maxStarLog) maxStarLog = logValue
  }
  const starLogSpan = maxStarLog - minStarLog

  components.forEach((comp, idx) => {
    const systemId = idx + 1
    const multiStar = comp.length > 1
    const armIndex = idx % ARM_COUNT
    const spiralT = 0.85 + Math.floor(idx / ARM_COUNT) * 0.95 + armIndex * 0.22
    if (spiralT > maxSpiralT) maxSpiralT = spiralT

    const orbitRadius = SPIRAL_R0 * Math.exp(SPIRAL_K * spiralT)
    const initialAngle = (armIndex * 2 * Math.PI) / ARM_COUNT + spiralT
    const centerX = Math.cos(initialAngle) * orbitRadius
    const centerY = Math.sin(initialAngle) * orbitRadius

    const starRingRadius = multiStar ? 110 + comp.length * 18 : 0
    const systemStars: StarDTO[] = []

    comp.forEach((tagId, starIdx) => {
      const tag = tagMap.get(tagId)!
      const count = tagResourceCounts.get(tagId) ?? 1
      const degree = adjacency.get(tagId)?.size ?? 0
      const radius =
        starLogSpan <= 1e-9
          ? DEMO_STAR_MIN_RADIUS
          : DEMO_STAR_MIN_RADIUS +
            ((Math.log1p(count) - minStarLog) / starLogSpan) * (DEMO_STAR_MAX_RADIUS - DEMO_STAR_MIN_RADIUS)
      const envelopeRadius = radius + 48 + Math.min(48, count * 10)
      const angle = multiStar ? (starIdx * 2 * Math.PI) / comp.length : 0
      const localX = multiStar ? Math.cos(angle) * starRingRadius : 0
      const localY = multiStar ? Math.sin(angle) * starRingRadius : 0
      const x = centerX + localX
      const y = centerY + localY

      const star: StarDTO = {
        tag_id: tagId,
        name: tag.name,
        color: tag.color || TagColor.TagColorBlue,
        system_id: systemId,
        x,
        y,
        local_x: localX,
        local_y: localY,
        radius,
        envelope_radius: envelopeRadius,
        tilt_angle: (deterministicUnit(`tilt:${tagId}`) - 0.5) * 0.4,
        degree,
        resource_count: count,
        top_priority: starIdx < 2 || count >= 3
      }
      stars.push(star)
      systemStars.push(star)
      starById.set(tagId, star)
      starSystemIdMap.set(tagId, systemId)
    })

    const maxStarReach = systemStars.reduce(
      (acc, st) => Math.max(acc, Math.hypot(st.local_x, st.local_y) + st.envelope_radius),
      110
    )
    const boundingRadius = Math.max(120, maxStarReach + 36)
    const sysOuter = orbitRadius + boundingRadius
    if (sysOuter > systemsEnvelopeRadius) systemsEnvelopeRadius = sysOuter
    expandBounds(centerX, centerY, boundingRadius)

    systems.push({
      id: systemId,
      multi_star: multiStar,
      arm_index: armIndex,
      spiral_t: spiralT,
      center_x: centerX,
      center_y: centerY,
      orbit_radius: orbitRadius,
      initial_angle: initialAngle,
      angular_speed: GALACTIC_ANGULAR_SPEED,
      core_angular_speed: multiStar ? 0.045 / Math.sqrt(comp.length) : 0,
      bounding_radius: boundingRadius,
      star_ids: [...comp]
    })
  })

  // Guarantee draw-bodies spiral invariant: systems_envelope_radius + 180 > SPIRAL_R0 (320)
  systemsEnvelopeRadius = Math.max(systemsEnvelopeRadius, SPIRAL_R0 + 160)
  maxSpiralT = Math.max(maxSpiralT + 0.6, Math.log((systemsEnvelopeRadius + 180) / SPIRAL_R0) / SPIRAL_K)

  // Gravity links within each connected component
  const gravityLinks: GravityLinkDTO[] = []
  for (const [key, weight] of pairWeights.entries()) {
    const [a, b] = key.split('::')
    const sysId = starSystemIdMap.get(a)
    if (sysId !== undefined && sysId === starSystemIdMap.get(b)) {
      gravityLinks.push({
        source_tag_id: a,
        target_tag_id: b,
        system_id: sysId,
        weight
      })
    }
  }

  // Planets (tagged resources) & Comets (untagged resources)
  const planets: PlanetDTO[] = []
  const comets: CometDTO[] = []
  const starOrbitIndex = new Map<string, number>()
  const systemSharedOrbitIndex = new Map<number, number>()

  for (const res of resources) {
    const tagIds = [...new Set(res.tags.map(t => t.id))].filter(id => starById.has(id))
    const kind = res.kind ?? ResourceKind.ResourceKindFile
    const available = isResourceAvailable(res)
    const thumbnailUrl = primaryThumbnailUrl(res)

    if (tagIds.length === 0) {
      const cometIdx = comets.length
      const semiMajor = systemsEnvelopeRadius + 240 + cometIdx * 95
      const semiMinor = semiMajor * 0.72
      const focusShift = semiMajor * 0.25
      const rotation = (cometIdx * 1.15 + deterministicUnit(`comet-rot:${res.id}`) * 0.8) % (Math.PI * 2)
      const initialPhase = deterministicUnit(`comet-phase:${res.id}`) * Math.PI * 2
      const angularSpeed = 0.035 + (cometIdx % 3) * 0.008

      const { x, y } = projectOrbitPoint(semiMajor, semiMinor, focusShift, rotation, initialPhase)
      const tailAngle = Math.atan2(y, x)

      expandBounds(0, 0, semiMajor + focusShift + 60)

      comets.push({
        resource_id: res.id,
        title: res.title,
        kind,
        thumbnail_url: thumbnailUrl,
        available,
        x,
        y,
        radius: 9,
        tail_angle: tailAngle,
        orbit: {
          kind: 'comet',
          semi_major: semiMajor,
          semi_minor: semiMinor,
          focus_shift: focusShift,
          rotation,
          initial_phase: initialPhase,
          angular_speed: angularSpeed
        }
      })
      continue
    }

    const anchorStar = starById.get(tagIds[0])!
    const systemId = anchorStar.system_id
    const shared = tagIds.length > 1
    const sys = systems.find(s => s.id === systemId)!

    if (!shared) {
      const slot = starOrbitIndex.get(anchorStar.tag_id) ?? 0
      starOrbitIndex.set(anchorStar.tag_id, slot + 1)

      const semiMajor = anchorStar.radius + 26 + slot * 16
      const semiMinor = semiMajor * 0.84
      const focusShift = semiMajor * 0.14
      const rotation = anchorStar.tilt_angle + slot * 0.45
      const initialPhase = deterministicUnit(`planet:${res.id}`) * Math.PI * 2
      const angularSpeed = 0.16 / (1 + slot * 0.25)

      const { x, y } = projectOrbitPoint(
        semiMajor,
        semiMinor,
        focusShift,
        rotation,
        initialPhase,
        anchorStar.x,
        anchorStar.y
      )

      expandBounds(anchorStar.x, anchorStar.y, semiMajor + focusShift + 24)

      planets.push({
        resource_id: res.id,
        title: res.title,
        kind,
        thumbnail_url: thumbnailUrl,
        available,
        system_id: systemId,
        star_ids: tagIds,
        shared: false,
        x,
        y,
        radius: DEMO_PLANET_RADIUS,
        orbit: {
          kind: 'exclusive',
          semi_major: semiMajor,
          semi_minor: semiMinor,
          focus_shift: focusShift,
          rotation,
          initial_phase: initialPhase,
          angular_speed: angularSpeed
        }
      })
    } else {
      const slot = systemSharedOrbitIndex.get(systemId) ?? 0
      systemSharedOrbitIndex.set(systemId, slot + 1)

      const semiMajor = Math.max(sys.bounding_radius * 0.72, 115) + slot * 20
      const semiMinor = semiMajor * 0.8
      const focusShift = semiMajor * 0.12
      const rotation = (slot * 0.7 + deterministicUnit(`shared-rot:${res.id}`) * 0.5) % (Math.PI * 2)
      const initialPhase = deterministicUnit(`shared-phase:${res.id}`) * Math.PI * 2
      const angularSpeed = 0.09 / (1 + slot * 0.2)

      const { x, y } = projectOrbitPoint(
        semiMajor,
        semiMinor,
        focusShift,
        rotation,
        initialPhase,
        sys.center_x,
        sys.center_y
      )

      expandBounds(sys.center_x, sys.center_y, semiMajor + focusShift + 32)

      planets.push({
        resource_id: res.id,
        title: res.title,
        kind,
        thumbnail_url: thumbnailUrl,
        available,
        system_id: systemId,
        star_ids: tagIds,
        shared: true,
        x,
        y,
        radius: DEMO_SHARED_PLANET_RADIUS,
        orbit: {
          kind: 'shared',
          semi_major: semiMajor,
          semi_minor: semiMinor,
          focus_shift: focusShift,
          rotation,
          initial_phase: initialPhase,
          angular_speed: angularSpeed
        }
      })
    }
  }

  return {
    systems,
    stars,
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
      color: TagColor.TagColorGray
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
    tag_a: tagA ?? { id: tagAId, name: tagAId, created_at: 0, color: TagColor.TagColorGray },
    tag_b: tagB ?? { id: tagBId, name: tagBId, created_at: 0, color: TagColor.TagColorGray },
    resources: page,
    total,
    has_more: hasMore
  }
}
