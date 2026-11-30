import { describe, expect, it } from 'vite-plus/test'

import type { TagColor } from '@/stores/library'

import { computeEdgeCubicControlPoints, computeNodeRadius, evalCubicBezier, hitTestMap } from '../hitTest'
import type { RenderTagEdge, RenderTagNode } from '../types'
import { buildUntaggedNodes } from '../untaggedLayout'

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

  it('能够命中 S 形三次贝塞尔曲线中段与弯曲处，且端点对调对称', () => {
    const a = makeNode({ id: 'a', x: 0, y: 0, radius: 16 })
    const b = makeNode({ id: 'b', x: 240, y: 0, radius: 16 })
    const edges: RenderTagEdge[] = [{ id: 'a::b', sourceId: 'a', targetId: 'b', weight: 4 }]

    const ab = computeEdgeCubicControlPoints(a.x, a.y, b.x, b.y)
    const ba = computeEdgeCubicControlPoints(b.x, b.y, a.x, a.y)
    expect(ab.cp1.x).toBeCloseTo(ba.cp2.x, 5)
    expect(ab.cp1.y).toBeCloseTo(ba.cp2.y, 5)
    expect(ab.cp2.x).toBeCloseTo(ba.cp1.x, 5)
    expect(ab.cp2.y).toBeCloseTo(ba.cp1.y, 5)

    // S 形曲线两处控制点位于中轴两侧
    expect(ab.cp1.y).toBeGreaterThan(0)
    expect(ab.cp2.y).toBeLessThan(0)

    const q1 = evalCubicBezier(a, ab.cp1, ab.cp2, b, 0.25)
    const mid = evalCubicBezier(a, ab.cp1, ab.cp2, b, 0.5)
    expect(hitTestMap(q1, [a, b], edges, 1, true)).toEqual({
      kind: 'edge',
      edgeId: 'a::b',
      sourceId: 'a',
      targetId: 'b'
    })
    expect(hitTestMap(mid, [a, b], edges, 1, true)).toEqual({
      kind: 'edge',
      edgeId: 'a::b',
      sourceId: 'a',
      targetId: 'b'
    })
    expect(hitTestMap({ x: 120, y: 180 }, [a, b], edges, 1, true)).toBeNull()
  })

  it('buildUntaggedNodes 在主体右侧生成零散灰色节点', () => {
    const main = [makeNode({ id: 'a', baseX: 0, baseY: 0, radius: 20 })]
    const untagged = buildUntaggedNodes(
      main,
      5,
      [
        { id: 'r1', name: 'Doc 1' },
        { id: 'r2', name: 'Doc 2' }
      ],
      new Map()
    )
    expect(untagged).toHaveLength(5)
    for (const node of untagged) {
      expect(node.kind).toBe('untagged')
      expect(node.color).toBe('gray')
      expect(node.degree).toBe(0)
      expect(node.x).toBeGreaterThan(20)
    }
    expect(untagged[0]!.name).toBe('Doc 1')
    expect(untagged[2]!.name).toBe('未标记资源 #3')
  })
})
