import type { MapHitTarget, RenderTagEdge, RenderTagNode, WorldPoint } from './types'

const MIN_NODE_RADIUS = 13
const MAX_NODE_RADIUS = 30
const NODE_HIT_EXTRA_PX = 6
const EDGE_HIT_TOLERANCE_PX = 11
const BEZIER_HIT_SEGMENTS = 12

export interface CubicControlPoints {
  cp1: WorldPoint
  cp2: WorldPoint
}

/** 按资源数量的对数缩放计算节点视觉半径，大集群不过大、小标签可点中。 */
export function computeNodeRadius(resourceCount: number, maxResourceCount: number): number {
  const count = Math.max(1, resourceCount)
  const max = Math.max(1, maxResourceCount)
  if (max <= 1) return 17
  const ratio = Math.log1p(count) / Math.log1p(max)
  return MIN_NODE_RADIUS + ratio * (MAX_NODE_RADIUS - MIN_NODE_RADIUS)
}

/**
 * 为一条无向边生成确定性的 S 形三次贝塞尔控制点：
 * 在 35% 与 65% 处沿法向量反向偏移，形成柔和流畅的 S 形曲线，
 * 且天然满足端点对调对称性（交换 A/B 后曲线轨迹完全一致）。
 */
export function computeEdgeCubicControlPoints(ax: number, ay: number, bx: number, by: number): CubicControlPoints {
  const dx = bx - ax
  const dy = by - ay
  const dist = Math.hypot(dx, dy)
  if (dist < 1e-3) {
    return { cp1: { x: ax, y: ay }, cp2: { x: bx, y: by } }
  }

  const nx = -dy / dist
  const ny = dx / dist
  const offset = Math.min(56, Math.max(18, dist * 0.22))

  return {
    cp1: {
      x: ax + dx * 0.35 + nx * offset,
      y: ay + dy * 0.35 + ny * offset
    },
    cp2: {
      x: ax + dx * 0.65 - nx * offset,
      y: ay + dy * 0.65 - ny * offset
    }
  }
}

/** 三次贝塞尔曲线在参数 t ∈ [0, 1] 处的采样点。 */
export function evalCubicBezier(
  p0: WorldPoint,
  cp1: WorldPoint,
  cp2: WorldPoint,
  p1: WorldPoint,
  t: number
): WorldPoint {
  const u = 1 - t
  const u2 = u * u
  const t2 = t * t
  return {
    x: u2 * u * p0.x + 3 * u2 * t * cp1.x + 3 * u * t2 * cp2.x + t2 * t * p1.x,
    y: u2 * u * p0.y + 3 * u2 * t * cp1.y + 3 * u * t2 * cp2.y + t2 * t * p1.y
  }
}

function pointToSegmentDistSq(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const abx = bx - ax
  const aby = by - ay
  const lenSq = abx * abx + aby * aby
  if (lenSq < 1e-9) {
    const dx = px - ax
    const dy = py - ay
    return dx * dx + dy * dy
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq))
  const projX = ax + t * abx
  const projY = ay + t * aby
  const dx = px - projX
  const dy = py - projY
  return dx * dx + dy * dy
}

/**
 * 命中检测：节点严格优先于连线（逆绘制序扫描，最上层节点胜出）；
 * 连线先做包围盒快筛，再用 12 段折线近似 S 形三次贝塞尔距离。
 */
export function hitTestMap(
  world: WorldPoint,
  nodes: readonly RenderTagNode[],
  edges: readonly RenderTagEdge[],
  zoom: number,
  isolatedVisible: boolean
): MapHitTarget | null {
  const safeZoom = Math.max(0.15, zoom)
  const nodePad = NODE_HIT_EXTRA_PX / safeZoom

  // 1. 节点优先（逆序对应视觉上层）
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i]!
    if (!isolatedVisible && node.isolated && node.kind !== 'untagged') continue
    const hitR = node.radius + nodePad
    const dx = world.x - node.x
    const dy = world.y - node.y
    if (dx * dx + dy * dy <= hitR * hitR) {
      return { kind: 'node', nodeId: node.id }
    }
  }

  // 2. 边命中（仅对两端均可见的边）
  if (edges.length === 0) return null
  const nodeById = new Map<string, RenderTagNode>()
  for (const node of nodes) {
    if (!isolatedVisible && node.isolated && node.kind !== 'untagged') continue
    nodeById.set(node.id, node)
  }

  const edgeTol = EDGE_HIT_TOLERANCE_PX / safeZoom
  const edgeTolSq = edgeTol * edgeTol
  let bestEdge: RenderTagEdge | null = null
  let bestDistSq = edgeTolSq

  for (const edge of edges) {
    const src = nodeById.get(edge.sourceId)
    const dst = nodeById.get(edge.targetId)
    if (!src || !dst) continue

    const { cp1, cp2 } = computeEdgeCubicControlPoints(src.x, src.y, dst.x, dst.y)
    const minX = Math.min(src.x, dst.x, cp1.x, cp2.x) - edgeTol
    const maxX = Math.max(src.x, dst.x, cp1.x, cp2.x) + edgeTol
    if (world.x < minX || world.x > maxX) continue
    const minY = Math.min(src.y, dst.y, cp1.y, cp2.y) - edgeTol
    const maxY = Math.max(src.y, dst.y, cp1.y, cp2.y) + edgeTol
    if (world.y < minY || world.y > maxY) continue

    let prev: WorldPoint = { x: src.x, y: src.y }
    for (let s = 1; s <= BEZIER_HIT_SEGMENTS; s++) {
      const next = evalCubicBezier(src, cp1, cp2, dst, s / BEZIER_HIT_SEGMENTS)
      const dSq = pointToSegmentDistSq(world.x, world.y, prev.x, prev.y, next.x, next.y)
      if (dSq <= bestDistSq) {
        bestDistSq = dSq
        bestEdge = edge
      }
      prev = next
    }
  }

  if (bestEdge) {
    return {
      kind: 'edge',
      edgeId: bestEdge.id,
      sourceId: bestEdge.sourceId,
      targetId: bestEdge.targetId
    }
  }
  return null
}
