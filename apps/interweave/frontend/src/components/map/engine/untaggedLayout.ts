import type { TagColor } from '@/stores/library'

import type { RenderTagNode } from './types'

export const UNTAGGED_NODE_PREFIX = 'untagged:'
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))
const MAX_UNTAGGED_VISUAL_NODES = 300

export interface UntaggedNodeDescriptor {
  id: string
  name: string
}

function hashUnit(seed: number): number {
  let x = (seed ^ 0x9e3779b9) >>> 0
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0
  x = (x ^ (x >>> 16)) >>> 0
  return x / 0xffffffff
}

/**
 * 为未标记资源生成零散排布在画布主体内容旁边的灰色节点：
 * - 无连线（degree = 0）、纯色灰小球（半径 7.5~9.5px）；
 * - 主体存在标签节点时，在主体包围盒右侧外围以黄金角 + 确定性微扰自然散开，不压住主体；
 * - 主体无标签节点时，在原点附近以黄金角自然散开。
 */
export function buildUntaggedNodes(
  tagNodes: readonly Pick<RenderTagNode, 'baseX' | 'baseY' | 'radius'>[],
  unconnectedCount: number,
  descriptors: readonly UntaggedNodeDescriptor[],
  offsets: ReadonlyMap<string, { dx: number; dy: number }>
): RenderTagNode[] {
  const count = Math.min(Math.max(0, Math.floor(unconnectedCount)), MAX_UNTAGGED_VISUAL_NODES)
  if (count === 0) return []

  let anchorX = 0
  let anchorY = 0

  if (tagNodes.length > 0) {
    let minX = Number.POSITIVE_INFINITY
    let maxX = Number.NEGATIVE_INFINITY
    let minY = Number.POSITIVE_INFINITY
    let maxY = Number.NEGATIVE_INFINITY
    for (const n of tagNodes) {
      if (n.baseX - n.radius < minX) minX = n.baseX - n.radius
      if (n.baseX + n.radius > maxX) maxX = n.baseX + n.radius
      if (n.baseY - n.radius < minY) minY = n.baseY - n.radius
      if (n.baseY + n.radius > maxY) maxY = n.baseY + n.radius
    }
    const cloudRadius = 22 * Math.sqrt(count)
    anchorX = maxX + 100 + cloudRadius * 0.82
    anchorY = (minY + maxY) / 2
  }

  const spacing = 23
  const result: RenderTagNode[] = []

  for (let i = 0; i < count; i++) {
    const desc = descriptors[i]
    const id = desc ? `${UNTAGGED_NODE_PREFIX}${desc.id}` : `${UNTAGGED_NODE_PREFIX}#${i}`
    const name = desc?.name || `未标记资源 #${i + 1}`

    const angle = i * GOLDEN_ANGLE + (hashUnit(i * 3 + 1) - 0.5) * 0.28
    const dist = i === 0 ? 0 : spacing * Math.sqrt(i + 0.35) * (0.92 + hashUnit(i * 3 + 2) * 0.2)
    // 略微纵向拉伸，使散点云在主体右侧视觉更自然
    const baseX = Math.round((anchorX + Math.cos(angle) * dist * 0.88) * 10) / 10
    const baseY = Math.round((anchorY + Math.sin(angle) * dist * 1.15) * 10) / 10
    const off = offsets.get(id)
    const radius = 7.5 + hashUnit(i * 3 + 3) * 2

    result.push({
      id,
      name,
      color: 'gray' as TagColor,
      resourceCount: 1,
      baseX,
      baseY,
      x: baseX + (off?.dx ?? 0),
      y: baseY + (off?.dy ?? 0),
      radius,
      degree: 0,
      componentId: -1,
      componentHash: 'untagged',
      isolated: false,
      kind: 'untagged'
    })
  }

  return result
}
