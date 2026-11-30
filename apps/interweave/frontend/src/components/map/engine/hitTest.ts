import type { MapHitTarget, RenderTagEdge, RenderTagNode, WorldPoint } from './types'

const MIN_NODE_RADIUS = 13
const MAX_NODE_RADIUS = 30
const NODE_HIT_EXTRA_PX = 6
const EDGE_HIT_TOLERANCE_PX = 9
const BEZIER_HIT_SEGMENTS = 6

/** 按资源数量的对数缩放计算节点视觉半径，大集群不过大、小标签可点中。 */
export function computeNodeRadius(resourceCount: number, maxResourceCount: number): number {
  const count = Math.max(1, resourceCount)
  const max = Math.max(1, maxResourceCount)
  if (max <= 1) return 17
  const ratio = Math.log1p(count) / Math.log1p(max)
  return MIN_NODE_RADIUS + ratio * (MAX_NODE_RADIUS - MIN_NODE_RADIUS)
}

/**
 * 为一条无向边生成确定性的柔和二次贝塞尔控制点：
 * 法向量轻微弯曲（曲率随长度柔和收敛），保证视觉流动感且命中检测与绘制完全一致。
 */
export function computeEdgeControlPoint(ax: number, ay: number, bx: number, by: number): WorldPoint {
  const mx = (ax + bx) / 2
  const my = (ay + by) / 2
  const dx = bx - ax
  const dy = by - ay
  const dist = Math.hypot(dx, dy)
  if (dist < 1e-3) return { x: mx, y: my }

  // 归一化垂直法向量（按端点字典序固定方向，避免边顺序翻转导致弯曲方向抖动）。
  const flip = ax < bx || (ax === bx && ay <= by) ? 1 : -1
  const nx = (-dy / dist) * flip
  const ny = (dx / dist) * flip
  const offset = Math.min(34, Math.max(8, dist * 0.12))
  return {
    x: mx + nx * offset,
    y: my + ny * offset
  }
}

/** 二次贝塞尔曲线在参数 t ∈ [0, 1] 处的采样点。 */
export function evalQuadraticBezier(p0: WorldPoint, cp: WorldPoint, p1: WorldPoint, t: number): WorldPoint {
  const u = 1 - t
  return {
    x: u * u * p0.x + 2 * u * t * cp.x + t * t * p1.x,
    y: u * u * p0.y + 2 * u * t * cp.y + t * t * p1.y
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
 * 连线先做 AABB 包围盒快筛，再用 6 段折线近似二次贝塞尔距离。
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
    if (!isolatedVisible && node.isolated) continue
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
    if (!isolatedVisible && node.isolated) continue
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

    const cp = computeEdgeControlPoint(src.x, src.y, dst.x, dst.y)
    const minX = Math.min(src.x, dst.x, cp.x) - edgeTol
    const maxX = Math.max(src.x, dst.x, cp.x) + edgeTol
    if (world.x < minX || world.x > maxX) continue
    const minY = Math.min(src.y, dst.y, cp.y) - edgeTol
    const maxY = Math.max(src.y, dst.y, cp.y) + edgeTol
    if (world.y < minY || world.y > maxY) continue

    let prev: WorldPoint = { x: src.x, y: src.y }
    for (let s = 1; s <= BEZIER_HIT_SEGMENTS; s++) {
      const next = evalQuadraticBezier(src, cp, dst, s / BEZIER_HIT_SEGMENTS)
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
