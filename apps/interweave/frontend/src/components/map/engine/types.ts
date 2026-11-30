import type { TagColor } from '@/stores/library'

export type MapTheme = 'light' | 'dark'

export interface WorldPoint {
  x: number
  y: number
}

export interface ScreenPoint {
  x: number
  y: number
}

export interface MapBounds {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

export type MapNodeKind = 'tag' | 'untagged'

/** 渲染层节点视图：坐标为后端基线 + 本地偏移叠加后的世界坐标。 */
export interface RenderTagNode {
  id: string
  name: string
  color: TagColor
  resourceCount: number
  /** 当前渲染用的世界坐标（含拖拽偏移或出生插值）。 */
  x: number
  y: number
  /** 后端返回的基线世界坐标。 */
  baseX: number
  baseY: number
  radius: number
  degree: number
  componentId: number
  componentHash: string
  isolated: boolean
  /** 节点类型：默认 'tag'，未标记资源为 'untagged'（灰色无连线零散节点）。 */
  kind?: MapNodeKind
  /** 节点出现过渡（0 -> 1）。 */
  appear?: number
}

export interface RenderTagEdge {
  id: string
  sourceId: string
  targetId: string
  weight: number
}

export interface CameraState {
  /** 画布中心对应的世界坐标 X。 */
  x: number
  /** 画布中心对应的世界坐标 Y。 */
  y: number
  /** 缩放倍率（1 = 100%）。 */
  zoom: number
}

export interface ViewportSize {
  width: number
  height: number
}

export type MapHitTarget =
  | { kind: 'node'; nodeId: string }
  | { kind: 'edge'; edgeId: string; sourceId: string; targetId: string }

export interface MapVisualState {
  nodes: RenderTagNode[]
  edges: RenderTagEdge[]
  focusedNodeId: string | null
  focusedEdgeId: string | null
  hoveredNodeId: string | null
  hoveredEdgeId: string | null
  draggingNodeId: string | null
  /** 搜索预览命中的节点 ID 集合（不改变正式焦点）。 */
  searchPreviewIds: ReadonlySet<string>
  isolatedVisible: boolean
}
