import { describe, expect, it } from 'vite-plus/test'

import type { TagColor } from '@/stores/library'

import { computeEdgeControlPoint, computeNodeRadius, evalQuadraticBezier, hitTestMap } from '../hitTest'
import type { RenderTagEdge, RenderTagNode } from '../types'

function makeNode(overrides: Partial<RenderTagNode> & { id: string }): RenderTagNode {
  return {
    name: overrides.id,
    color: 'blue' as TagColor,
    resourceCount: 3,
    x: 0,
    y: 0,
    baseX: 0,
    baseY: 0,
    radius: 18,
    degree: 1,
    componentId: 0,
    componentHash: 'h0',
    isolated: false,
    ...overrides
  }
}

describe('map/engine/hitTest', () => {
  it('computeNodeRadius 单调递增且落在合理半径区间', () => {
    const small = computeNodeRadius(1, 100)
    const mid = computeNodeRadius(10, 100)
    const big = computeNodeRadius(100, 100)
    expect(small).toBeLessThan(mid)
    expect(mid).toBeLessThan(big)
    expect(small).toBeGreaterThanOrEqual(13)
    expect(big).toBeLessThanOrEqual(30)
  })

  it('节点严格优先于连线，且忽略被隐藏的孤立节点', () => {
    const a = makeNode({ id: 'a', x: 0, y: 0, radius: 20 })
    const b = makeNode({ id: 'b', x: 200, y: 0, radius: 20 })
    const iso = makeNode({ id: 'iso', x: 0, y: 120, radius: 18, isolated: true })
    const edges: RenderTagEdge[] = [{ id: 'a::b', sourceId: 'a', targetId: 'b', weight: 2 }]

    expect(hitTestMap({ x: 5, y: 0 }, [a, b, iso], edges, 1, true)).toEqual({ kind: 'node', nodeId: 'a' })
    expect(hitTestMap({ x: 0, y: 120 }, [a, b, iso], edges, 1, true)).toEqual({ kind: 'node', nodeId: 'iso' })
    expect(hitTestMap({ x: 0, y: 120 }, [a, b, iso], edges, 1, false)).toBeNull()
  })

  it('能够命中二次贝塞尔曲线中段', () => {
    const a = makeNode({ id: 'a', x: 0, y: 0, radius: 16 })
    const b = makeNode({ id: 'b', x: 240, y: 0, radius: 16 })
    const edges: RenderTagEdge[] = [{ id: 'a::b', sourceId: 'a', targetId: 'b', weight: 4 }]

    const cp = computeEdgeControlPoint(a.x, a.y, b.x, b.y)
    const mid = evalQuadraticBezier(a, cp, b, 0.5)

    const hit = hitTestMap(mid, [a, b], edges, 1, true)
    expect(hit).toEqual({ kind: 'edge', edgeId: 'a::b', sourceId: 'a', targetId: 'b' })
    expect(hitTestMap({ x: 120, y: 180 }, [a, b], edges, 1, true)).toBeNull()
  })
})
