import type { ResourceKind, TagColor } from '@/stores/library'

export type MapTheme = 'light' | 'dark'

export type LodTier = 'macro' | 'meso' | 'micro'

export type CelestialBodyKind = 'star' | 'planet' | 'comet'

export type PlanetOrbitKind = 'exclusive' | 'shared'

export type OrbitKind = PlanetOrbitKind | 'comet'

export interface UniverseBounds {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

export interface CameraState {
  x: number
  y: number
  zoom: number
}

export interface ViewportSize {
  width: number
  height: number
}

export interface RenderOrbit<K extends OrbitKind = OrbitKind> {
  kind: K
  semiMajor: number
  semiMinor: number
  focusShift: number
  rotation: number
  initialPhase: number
  angularSpeed: number
}

export interface RenderStarSystem {
  id: number
  multiStar: boolean
  armIndex: number
  spiralT: number
  centerX: number
  centerY: number
  orbitRadius: number
  initialAngle: number
  angularSpeed: number
  coreAngularSpeed: number
  boundingRadius: number
  starIds: readonly string[]
}

export interface RenderStar {
  id: string
  nodeId?: string
  name: string
  color: TagColor
  systemId: number
  x: number
  y: number
  localX: number
  localY: number
  radius: number
  envelopeRadius: number
  tiltAngle: number
  degree: number
  resourceCount: number
  topPriority: boolean
}

export interface RenderPlanet {
  id: string
  title: string
  kind: ResourceKind
  thumbnailUrl: string
  available: boolean
  systemId: number
  anchorNodeId?: string
  starIds: readonly string[]
  shared: boolean
  x: number
  y: number
  radius: number
  orbit: RenderOrbit<PlanetOrbitKind>
}

export interface RenderComet {
  id: string
  title: string
  kind: ResourceKind
  thumbnailUrl: string
  available: boolean
  x: number
  y: number
  radius: number
  tailAngle: number
  orbit: RenderOrbit<'comet'>
}

export interface RenderGravityLink {
  id: string
  sourceId: string
  targetId: string
  systemId: number
  weight: number
}

export interface RenderStarNode {
  id: string
  systemId: number
  parentId: string
  kind: 'leaf' | 'cluster'
  starId: string
  leftId: string
  rightId: string
  mass: number
  envelopeRadius: number
  localX: number
  localY: number
  angularSpeed: number
  x: number
  y: number
}

export interface RenderUniverse {
  systems: readonly RenderStarSystem[]
  stars: readonly RenderStar[]
  nodes?: readonly RenderStarNode[]
  planets: readonly RenderPlanet[]
  comets: readonly RenderComet[]
  gravityLinks: readonly RenderGravityLink[]
  systemsEnvelopeRadius: number
  maxSpiralT: number
  galacticAngularSpeed: number
  totalResourceCount: number
  totalCometCount?: number
  bounds: UniverseBounds
  topologyHash: string
}

export type UniverseFocusTarget =
  | { kind: 'star'; id: string }
  | { kind: 'planet'; id: string }
  | { kind: 'comet'; id: string }
  | { kind: 'gravityLink'; id: string; sourceId: string; targetId: string }

export type UniverseHitTarget = UniverseFocusTarget

export interface UniverseVisualState {
  universe: RenderUniverse
  focusedTarget: UniverseFocusTarget | null
  hoveredTarget: UniverseHitTarget | null
  hoveredOrbitPlanetId?: string | null
  searchPreviewIds: ReadonlySet<string>
  motionEnabled: boolean
  pausedByOverlay: boolean
  thumbVersion: number
}

export interface WorldPoint {
  x: number
  y: number
}

export interface EvaluatedSystemPos {
  x: number
  y: number
  coreAngle: number
}

export interface EvaluatedPlanetPos extends WorldPoint {
  spinAngle: number
}

export interface EvaluatedCometPos extends WorldPoint {
  tailAngle: number
  spinAngle: number
}

export interface EvaluatedUniversePositions {
  systems: Map<number, EvaluatedSystemPos>
  stars: Map<string, WorldPoint>
  nodes?: Map<string, WorldPoint>
  planets: Map<string, EvaluatedPlanetPos>
  comets: Map<string, EvaluatedCometPos>
}

export interface UniverseClockState {
  masterTime: number
  galacticPauseOffset: number
  systemCorePauseOffsets?: ReadonlyMap<string, number>
  nodePauseOffsets?: ReadonlyMap<string, number>
  planetOrbitPauseOffsets?: ReadonlyMap<string, number>
  cometPauseOffsets?: ReadonlyMap<string, number>
}
