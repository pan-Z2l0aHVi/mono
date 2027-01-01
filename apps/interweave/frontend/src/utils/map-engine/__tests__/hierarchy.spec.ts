import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it } from 'vite-plus/test'

import type { ResourceKind, TagColor } from '@/stores/library'

import {
  buildHierarchyRenderStructure,
  drawCometsAndPlanets,
  drawGravityLinks,
  drawHierarchyStructure,
  drawHighlightedPlanetOrbits,
  drawStars,
  getHierarchyNodeIndex
} from '../draw-bodies'
import { __labelCollisionInternals } from '../draw-labels'
import {
  evaluateUniversePositions,
  planetOrbitKey,
  STAR_HIERARCHY_WOBBLE_MAX_OFFSET,
  systemClockKey
} from '../kinematics'
import type { HighlightSets } from '../metrics'
import { MAP_PALETTES } from '../palette'
import { buildSystemClockKeyMap, computeHasUnpausedMotion, resolveMotionPauseScope } from '../pause-scope'
import { __highlightInternals, __transitionInternals } from '../renderer'
import type {
  EvaluatedUniversePositions,
  RenderPlanet,
  RenderStar,
  RenderStarNode,
  RenderUniverse,
  UniverseClockState,
  UniverseVisualState
} from '../types'

function rotate(x: number, y: number, angle: number): { x: number; y: number } {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  return { x: x * c - y * s, y: x * s + y * c }
}

function makeHierarchyUniverse(): RenderUniverse {
  const systemId = 1
  const centerX = 10
  const centerY = 20
  const nodes: RenderStarNode[] = [
    {
      id: 'root',
      systemId,
      parentId: '',
      kind: 'cluster',
      starId: '',
      leftId: 'left',
      rightId: 'right',
      mass: 4,
      envelopeRadius: 300,
      localX: 0,
      localY: 0,
      angularSpeed: 0.5,
      x: centerX,
      y: centerY
    },
    {
      id: 'left',
      systemId,
      parentId: 'root',
      kind: 'cluster',
      starId: '',
      leftId: 'la',
      rightId: 'lb',
      mass: 2,
      envelopeRadius: 120,
      localX: -100,
      localY: 0,
      angularSpeed: 1.0,
      x: centerX - 100,
      y: centerY
    },
    {
      id: 'right',
      systemId,
      parentId: 'root',
      kind: 'cluster',
      starId: '',
      leftId: 'lc',
      rightId: 'ld',
      mass: 2,
      envelopeRadius: 120,
      localX: 100,
      localY: 0,
      angularSpeed: 0.4,
      x: centerX + 100,
      y: centerY
    },
    ...[
      ['la', 'left', 'a', -30, 0],
      ['lb', 'left', 'b', 30, 0],
      ['lc', 'right', 'c', -40, 0],
      ['ld', 'right', 'd', 40, 0]
    ].map(([id, parentId, starId, localX, localY]) => ({
      id: id as string,
      systemId,
      parentId: parentId as string,
      kind: 'leaf' as const,
      starId: starId as string,
      leftId: '',
      rightId: '',
      mass: 1,
      envelopeRadius: 40,
      localX: localX as number,
      localY: localY as number,
      angularSpeed: 0,
      x: centerX + (id === 'la' || id === 'lb' ? -100 : 100) + (localX as number),
      y: centerY + (localY as number)
    }))
  ]

  const makeStar = (id: string, nodeId: string): RenderStar => {
    const node = nodes.find(n => n.id === nodeId)!
    return {
      id,
      nodeId,
      name: id.toUpperCase(),
      color: 'blue' as TagColor,
      systemId,
      x: node.x,
      y: node.y,
      localX: node.x - centerX,
      localY: node.y - centerY,
      radius: 20,
      envelopeRadius: 40,
      tiltAngle: 0,
      degree: 1,
      resourceCount: 2,
      topPriority: true
    }
  }
  const stars = [makeStar('a', 'la'), makeStar('b', 'lb'), makeStar('c', 'lc'), makeStar('d', 'ld')]

  const makeShared = (id: string, anchorNodeId: string, starIds: string[]): RenderPlanet => {
    const node = nodes.find(n => n.id === anchorNodeId)!
    const orbit = {
      kind: 'shared' as const,
      semiMajor: anchorNodeId === 'root' ? 200 : 80,
      semiMinor: anchorNodeId === 'root' ? 150 : 60,
      focusShift: 0,
      rotation: 0.2,
      initialPhase: 1.1,
      angularSpeed: anchorNodeId === 'root' ? 0.3 : 0.5
    }
    const ex = Math.cos(orbit.initialPhase) * orbit.semiMajor
    const ey = Math.sin(orbit.initialPhase) * orbit.semiMinor
    const off = rotate(ex, ey, orbit.rotation)
    return {
      id,
      title: id,
      kind: 'document' as ResourceKind,
      thumbnailUrl: '',
      available: true,
      systemId,
      anchorNodeId,
      starIds,
      shared: true,
      x: node.x + off.x,
      y: node.y + off.y,
      radius: 8,
      orbit
    }
  }

  const makeExclusive = (id: string, starId: string, starNodeId: string): RenderPlanet => {
    const node = nodes.find(n => n.id === starNodeId)!
    const orbit = {
      kind: 'exclusive' as const,
      semiMajor: 60,
      semiMinor: 45,
      focusShift: 0,
      rotation: -0.3,
      initialPhase: 0.6,
      angularSpeed: 0.7
    }
    const ex = Math.cos(orbit.initialPhase) * orbit.semiMajor
    const ey = Math.sin(orbit.initialPhase) * orbit.semiMinor
    const off = rotate(ex, ey, orbit.rotation)
    return {
      id,
      title: id,
      kind: 'image' as ResourceKind,
      thumbnailUrl: '',
      available: true,
      systemId,
      anchorNodeId: starNodeId,
      starIds: [starId],
      shared: false,
      x: node.x + off.x,
      y: node.y + off.y,
      radius: 8,
      orbit
    }
  }

  const planets = [
    makeShared('p-root', 'root', ['a', 'c']),
    makeShared('p-right', 'right', ['c', 'd']),
    makeExclusive('s-a', 'a', 'la'),
    makeExclusive('s-c', 'c', 'lc')
  ]

  return {
    systems: [
      {
        id: systemId,
        multiStar: true,
        armIndex: 0,
        spiralT: 1,
        centerX,
        centerY,
        orbitRadius: Math.hypot(centerX, centerY),
        initialAngle: Math.atan2(centerY, centerX),
        angularSpeed: 0,
        coreAngularSpeed: 0.5,
        boundingRadius: 300,
        starIds: ['a', 'b', 'c', 'd']
      }
    ],
    stars,
    nodes,
    planets,
    comets: [],
    gravityLinks: [],
    systemsEnvelopeRadius: 300,
    maxSpiralT: 4.2,
    galacticAngularSpeed: 0,
    totalResourceCount: 12,
    bounds: { minX: -300, maxX: 320, minY: -280, maxY: 320 },
    topologyHash: 'hierarchy-spec'
  }
}

describe('map/engine 层级多恒星运动学', () => {
  function createRecordingStrokeContext() {
    const strokes: Array<{
      style: string
      alpha: number
      lineWidth: number
      arcs: number
      moveTos: number
      lineTos: number
      dash: number[]
    }> = []
    let arcs = 0
    let moveTos = 0
    let lineTos = 0
    let dash: number[] = []
    const ctx = fromPartial<CanvasRenderingContext2D>({
      strokeStyle: '',
      fillStyle: '',
      lineWidth: 1,
      lineCap: 'butt',
      globalAlpha: 1,
      save: () => {},
      restore: () => {},
      setLineDash: (segments: number[]) => {
        dash = [...segments]
      },
      fill: () => {},
      beginPath: () => {
        arcs = 0
        moveTos = 0
        lineTos = 0
      },
      moveTo: () => {
        moveTos += 1
      },
      lineTo: () => {
        lineTos += 1
      },
      arc: () => {
        arcs += 1
      },
      stroke: () => {
        strokes.push({
          style: typeof ctx.strokeStyle === 'string' ? ctx.strokeStyle : 'gradient',
          alpha: ctx.globalAlpha,
          lineWidth: ctx.lineWidth,
          arcs,
          moveTos,
          lineTos,
          dash
        })
      },
      createLinearGradient: () => ({ addColorStop: () => {} })
    })
    return { ctx, strokes }
  }

  function makeState(
    universe: RenderUniverse,
    focusedTarget: UniverseVisualState['focusedTarget'] = null
  ): UniverseVisualState {
    return {
      universe,
      focusedTarget,
      hoveredTarget: null,
      searchPreviewIds: new Set(),
      motionEnabled: false,
      pausedByOverlay: false,
      thumbVersion: 0
    }
  }

  it('层级渲染结构合并等半径兄弟轨道并保留全部子节点，质心仅覆盖内部 cluster', () => {
    const uni = makeHierarchyUniverse()
    const structure = buildHierarchyRenderStructure(uni)

    // root -> left/right 等半径合并为 1 环；left -> la/lb 与 right -> lc/ld 各 1 环。
    expect(structure.rings).toHaveLength(3)
    const rootRing = structure.rings.find(ring => ring.parentId === 'root')!
    expect(rootRing.childIds.sort()).toEqual(['left', 'right'])
    expect(rootRing.radius).toBeCloseTo(100, 9)
    expect(structure.rings.find(ring => ring.parentId === 'left')!.childIds.sort()).toEqual(['la', 'lb'])
    expect(structure.rings.find(ring => ring.parentId === 'right')!.childIds.sort()).toEqual(['lc', 'ld'])
    expect(structure.barycenters.map(marker => marker.id).sort()).toEqual(['left', 'right', 'root'])
    expect(structure.barycenters.find(marker => marker.id === 'root')!.isRoot).toBe(true)
    expect(structure.barycenters.find(marker => marker.id === 'left')!.isRoot).toBe(false)
    expect(structure.links.map(link => link.parentId).sort()).toEqual(['left', 'right', 'root'])
    expect(structure.links.find(link => link.parentId === 'root')).toMatchObject({
      leftId: 'left',
      rightId: 'right',
      isRoot: true
    })
    expect(structure.links.find(link => link.parentId === 'left')).toMatchObject({
      leftId: 'la',
      rightId: 'lb',
      isRoot: false
    })

    const indexA = getHierarchyNodeIndex(uni.nodes)
    const indexB = getHierarchyNodeIndex(uni.nodes)
    expect(indexA).toBe(indexB)
    expect(indexA?.leafIdByStarId.get('a')).toBe('la')
    expect(__highlightInternals.buildHighlightSets(makeState(uni), 'meso', 1).highlightedNodeIds).toBeUndefined()
  })

  it('常态只低调绘制轨道环与分级质心十字（不显示子树连线），macro 隐藏；聚焦时显示祖先路径连线', () => {
    const uni = makeHierarchyUniverse()
    const pos = evaluateUniversePositions(uni, 0)
    const structure = buildHierarchyRenderStructure(uni)
    const viewBounds = { minX: -1000, maxX: 1000, minY: -1000, maxY: 1000 }
    const visibleSystemIds = new Set([1])

    const idle = createRecordingStrokeContext()
    const idleHl = __highlightInternals.buildHighlightSets(makeState(uni), 'meso', 1)
    drawHierarchyStructure(idle.ctx, MAP_PALETTES.dark, pos, 1, 'meso', idleHl, viewBounds, visibleSystemIds, structure)
    expect(idle.strokes).toHaveLength(3)
    expect(idle.strokes.every(stroke => !stroke.style.includes('Link'))).toBe(true)
    expect(idle.strokes[0]).toMatchObject({
      style: MAP_PALETTES.dark.hierarchyOrbit,
      arcs: 3,
      lineTos: 0,
      alpha: 0.55
    })
    expect(idle.strokes[1]).toMatchObject({
      style: MAP_PALETTES.dark.hierarchyBarycenter,
      moveTos: 4,
      lineTos: 4,
      alpha: 0.55
    })
    expect(idle.strokes[2]).toMatchObject({
      style: MAP_PALETTES.dark.hierarchyBarycenterRoot,
      moveTos: 2,
      lineTos: 2,
      alpha: 0.55
    })

    const macro = createRecordingStrokeContext()
    drawHierarchyStructure(
      macro.ctx,
      MAP_PALETTES.dark,
      pos,
      0.1,
      'macro',
      idleHl,
      viewBounds,
      visibleSystemIds,
      structure
    )
    expect(macro.strokes).toHaveLength(0)

    const focusedState = makeState(uni, { kind: 'star', id: 'a' })
    const focusedHl = __highlightInternals.buildHighlightSets(focusedState, 'meso', 1)
    expect(focusedHl.highlightedNodeIds?.has('la')).toBe(true)
    expect(focusedHl.highlightedNodeIds?.has('left')).toBe(true)
    expect(focusedHl.highlightedNodeIds?.has('root')).toBe(true)
    expect(focusedHl.highlightedNodeIds?.has('lb')).toBe(false)
    expect(focusedHl.highlightedNodeIds?.has('right')).toBe(false)

    const focused = createRecordingStrokeContext()
    drawHierarchyStructure(
      focused.ctx,
      MAP_PALETTES.dark,
      pos,
      1,
      'meso',
      focusedHl,
      viewBounds,
      visibleSystemIds,
      structure
    )
    const styles = focused.strokes.map(stroke => stroke.style)
    expect(styles).toEqual([
      MAP_PALETTES.dark.hierarchyLinkActive,
      MAP_PALETTES.dark.hierarchyLinkActive,
      MAP_PALETTES.dark.hierarchyOrbit,
      MAP_PALETTES.dark.hierarchyOrbitActive,
      MAP_PALETTES.dark.hierarchyBarycenter,
      MAP_PALETTES.dark.hierarchyBarycenterActive,
      MAP_PALETTES.dark.hierarchyBarycenterRootActive
    ])
    expect(focused.strokes[0]).toMatchObject({ moveTos: 1, lineTos: 1, dash: [2, 4] })
    expect(focused.strokes[1]).toMatchObject({ moveTos: 1, lineTos: 1, dash: [4, 4] })
    expect(focused.strokes[2]?.arcs).toBe(1)
    expect(focused.strokes[3]?.arcs).toBe(2)
    expect(focused.strokes[4]?.moveTos).toBe(2)
    expect(focused.strokes[5]?.moveTos).toBe(2)
    expect(focused.strokes[6]?.moveTos).toBe(2)
  })

  it('仅搜索预览时补齐层级路径、参考环与共现连线，且不改变其余恒星的常态视觉', () => {
    const uni = makeHierarchyUniverse()
    uni.gravityLinks = [{ id: 'gl-ac', sourceId: 'a', targetId: 'c', systemId: 1, weight: 2 }]
    const pos = evaluateUniversePositions(uni, 0)
    const structure = buildHierarchyRenderStructure(uni)
    const viewBounds = { minX: -1000, maxX: 1000, minY: -1000, maxY: 1000 }
    const visibleSystemIds = new Set([1])

    const starHl = __highlightInternals.buildHighlightSets(
      { ...makeState(uni), searchPreviewIds: new Set(['a']) },
      'meso',
      1
    )
    expect(starHl.hasActive).toBe(false)
    expect(starHl.highlightedStars.size).toBe(0)
    expect([...(starHl.highlightedNodeIds ?? new Set<string>())].sort()).toEqual(['la', 'left', 'root'])
    expect([...starHl.highlightedLinks]).toEqual(['gl-ac'])

    const previewStrokes = createRecordingStrokeContext()
    drawHierarchyStructure(
      previewStrokes.ctx,
      MAP_PALETTES.dark,
      pos,
      1,
      'meso',
      starHl,
      viewBounds,
      visibleSystemIds,
      structure
    )
    const previewStyles = previewStrokes.strokes.map(stroke => stroke.style)
    expect(previewStyles).toContain(MAP_PALETTES.dark.hierarchyLinkActive)
    expect(previewStyles).toContain(MAP_PALETTES.dark.hierarchyOrbitActive)
    expect(previewStyles).toContain(MAP_PALETTES.dark.hierarchyBarycenterRootActive)

    const starById = new Map(uni.stars.map(star => [star.id, star]))
    const previewLinks = createRecordingStrokeContext()
    drawGravityLinks(previewLinks.ctx, 'dark', MAP_PALETTES.dark, uni, pos, starById, 1, 'meso', 1, starHl)
    expect(previewLinks.strokes).toHaveLength(2)

    const planetHl = __highlightInternals.buildHighlightSets(
      { ...makeState(uni), searchPreviewIds: new Set(['p-root']) },
      'meso',
      1
    )
    expect(planetHl.hasActive).toBe(false)
    expect(planetHl.highlightedPlanets.size).toBe(0)
    expect(planetHl.highlightedOrbits.has('p-root')).toBe(true)
    expect(planetHl.highlightedLinks.has('gl-ac')).toBe(true)
    expect([...(planetHl.highlightedNodeIds ?? new Set<string>())].sort()).toEqual(['left', 'right', 'root'])

    const exclusiveHl = __highlightInternals.buildHighlightSets(
      { ...makeState(uni), searchPreviewIds: new Set(['s-a']) },
      'meso',
      1
    )
    expect(exclusiveHl.highlightedOrbits.has('s-a')).toBe(true)
    expect(exclusiveHl.highlightedLinks.size).toBe(0)
    expect([...(exclusiveHl.highlightedNodeIds ?? new Set<string>())].sort()).toEqual(['la', 'left', 'root'])
  })

  it('恒星样式对齐原型：单层外光晕 + 平涂核心 + 白色细描边，无径向渐变与拖尾', () => {
    const uni = makeHierarchyUniverse()
    const pos = evaluateUniversePositions(uni, 0)
    const star = uni.stars[0]!
    const hl = __highlightInternals.buildHighlightSets(makeState(uni), 'micro', 1)
    const arcRadii: number[] = []
    const fills: string[] = []
    const strokes: Array<{ style: string; width: number }> = []
    let radialGradientCalls = 0
    const ctx = fromPartial<CanvasRenderingContext2D>({
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineCap: 'butt',
      globalAlpha: 1,
      save: () => {},
      restore: () => {},
      beginPath: () => {},
      arc: (_x: number, _y: number, radius: number) => {
        arcRadii.push(radius)
      },
      moveTo: () => {},
      lineTo: () => {},
      fill: () => {
        fills.push(typeof ctx.fillStyle === 'string' ? ctx.fillStyle : '')
      },
      stroke: () => {
        strokes.push({
          style: typeof ctx.strokeStyle === 'string' ? ctx.strokeStyle : '',
          width: ctx.lineWidth
        })
      },
      createRadialGradient: () => {
        radialGradientCalls++
        return { addColorStop: () => {} }
      },
      setLineDash: () => {}
    })

    drawStars(ctx, 'dark', MAP_PALETTES.dark, 1, 'micro', [star], pos, hl, new Set())

    expect(radialGradientCalls).toBe(0)
    expect(fills).toHaveLength(2)
    expect(strokes).toHaveLength(1)
    expect(strokes[0]).toEqual({ style: 'rgba(255, 255, 255, 0.72)', width: 0.7 })
    expect(arcRadii[0]).toBeCloseTo(star.radius * 2.1 + 3, 9)
    expect(arcRadii[1]).toBeCloseTo(star.radius, 9)
    expect(arcRadii[2]).toBeCloseTo(star.radius, 9)
  })

  it('行星聚焦：S 型实线、P 型虚线，共享行星按 LCA 绘制低对比参考环', () => {
    const uni = makeHierarchyUniverse()
    const pos = evaluateUniversePositions(uni, 0)
    const starById = new Map(uni.stars.map(star => [star.id, star]))
    const sysClockKeyById = buildSystemClockKeyMap(uni)
    const makeRecorder = () => {
      const dashes: number[][] = []
      let ellipses = 0
      let arcs = 0
      let strokes = 0
      let fills = 0
      const ctx = fromPartial<CanvasRenderingContext2D>({
        strokeStyle: '',
        fillStyle: '',
        lineWidth: 1,
        lineCap: 'butt',
        globalAlpha: 1,
        save: () => {},
        restore: () => {},
        setLineDash: (segments: number[]) => {
          dashes.push([...segments])
        },
        beginPath: () => {},
        moveTo: () => {},
        lineTo: () => {},
        ellipse: () => {
          ellipses++
        },
        arc: () => {
          arcs++
        },
        fill: () => {
          fills++
        },
        stroke: () => {
          strokes++
        },
        createLinearGradient: () => ({ addColorStop: () => {} })
      })
      return { ctx, dashes, counts: () => ({ ellipses, arcs, strokes, fills }) }
    }

    const sharedHl = __highlightInternals.buildHighlightSets(
      makeState(uni, { kind: 'planet', id: 'p-root' }),
      'meso',
      1
    )
    const shared = makeRecorder()
    drawHighlightedPlanetOrbits(
      shared.ctx,
      'dark',
      MAP_PALETTES.dark,
      uni,
      pos,
      starById,
      1,
      'meso',
      1,
      sharedHl,
      null,
      sysClockKeyById
    )
    expect(shared.counts().ellipses).toBe(1)
    expect(shared.counts().arcs).toBe(1)
    expect(shared.counts().strokes).toBe(3)
    expect(shared.dashes.some(dash => dash.length === 2 && dash[0] === 5 && dash[1] === 5)).toBe(true)

    const exclusiveHl = __highlightInternals.buildHighlightSets(
      makeState(uni, { kind: 'planet', id: 's-a' }),
      'meso',
      1
    )
    const exclusive = makeRecorder()
    drawHighlightedPlanetOrbits(
      exclusive.ctx,
      'dark',
      MAP_PALETTES.dark,
      uni,
      pos,
      starById,
      1,
      'meso',
      1,
      exclusiveHl,
      null,
      sysClockKeyById
    )
    expect(exclusive.counts().ellipses).toBe(1)
    expect(exclusive.counts().arcs).toBe(0)
    expect(exclusive.counts().strokes).toBe(2)
    expect(exclusive.dashes.every(dash => dash.length === 0)).toBe(true)
  })

  it('共享行星聚焦高亮 LCA 两条子分支轨道，共现连线仅按需绘制', () => {
    const uni = makeHierarchyUniverse()
    uni.gravityLinks = [{ id: 'gl-ac', sourceId: 'a', targetId: 'c', systemId: 1, weight: 2 }]
    const pos = evaluateUniversePositions(uni, 0)
    const starById = new Map(uni.stars.map(star => [star.id, star]))

    const sharedHl = __highlightInternals.buildHighlightSets(
      makeState(uni, { kind: 'planet', id: 'p-root' }),
      'meso',
      1
    )
    expect(sharedHl.highlightedNodeIds?.has('root')).toBe(true)
    expect(sharedHl.highlightedNodeIds?.has('left')).toBe(true)
    expect(sharedHl.highlightedNodeIds?.has('right')).toBe(true)
    expect(sharedHl.highlightedNodeIds?.has('la')).toBe(false)

    const linkHl = __highlightInternals.buildHighlightSets(
      makeState(uni, { kind: 'gravityLink', id: 'gl-ac', sourceId: 'a', targetId: 'c' }),
      'meso',
      1
    )
    expect(linkHl.highlightedLinks.has('gl-ac')).toBe(true)
    expect(linkHl.highlightedNodeIds?.has('la')).toBe(true)
    expect(linkHl.highlightedNodeIds?.has('lc')).toBe(true)
    expect(linkHl.highlightedNodeIds?.has('root')).toBe(true)

    const idle = createRecordingStrokeContext()
    drawGravityLinks(
      idle.ctx,
      'dark',
      MAP_PALETTES.dark,
      uni,
      pos,
      starById,
      1,
      'meso',
      1,
      __highlightInternals.buildHighlightSets(makeState(uni), 'meso', 1)
    )
    expect(idle.strokes).toHaveLength(0)

    const active = createRecordingStrokeContext()
    drawGravityLinks(active.ctx, 'dark', MAP_PALETTES.dark, uni, pos, starById, 1, 'meso', 1, linkHl)
    expect(active.strokes).toHaveLength(2)
    expect(active.strokes.every(stroke => stroke.moveTos === 1 && stroke.lineTos === 1)).toBe(true)
  })

  it('t=0 与后端静态坐标一致，节点/恒星/P 型/S 型锚定关系正确', () => {
    const uni = makeHierarchyUniverse()
    const pos = evaluateUniversePositions(uni, 0)
    for (const node of uni.nodes!) {
      const got = pos.nodes!.get(node.id)!
      expect(got.x).toBeCloseTo(node.x, 9)
      expect(got.y).toBeCloseTo(node.y, 9)
    }
    for (const star of uni.stars) {
      const got = pos.stars.get(star.id)!
      expect(got.x).toBeCloseTo(star.x, 9)
      expect(got.y).toBeCloseTo(star.y, 9)
    }
    for (const pl of uni.planets) {
      const got = pos.planets.get(pl.id)!
      expect(got.x).toBeCloseTo(pl.x, 9)
      expect(got.y).toBeCloseTo(pl.y, 9)
    }
  })

  it('递归父旋转驱动子树，P 型绕 LCA 节点公转并随其平移，S 型跟随叶恒星', () => {
    const uni = makeHierarchyUniverse()
    const t = 1.7
    const pos = evaluateUniversePositions(uni, t)
    const root = uni.nodes!.find(n => n.id === 'root')!
    const left = uni.nodes!.find(n => n.id === 'left')!
    const right = uni.nodes!.find(n => n.id === 'right')!
    const rootPos = pos.nodes!.get('root')!
    expect(rootPos.x).toBeCloseTo(root.x, 9)
    expect(rootPos.y).toBeCloseTo(root.y, 9)

    const leftOff = rotate(left.localX, left.localY, root.angularSpeed * t)
    const rightOff = rotate(right.localX, right.localY, root.angularSpeed * t)
    const leftPos = pos.nodes!.get('left')!
    const rightPos = pos.nodes!.get('right')!
    expect(leftPos.x).toBeCloseTo(rootPos.x + leftOff.x, 9)
    expect(leftPos.y).toBeCloseTo(rootPos.y + leftOff.y, 9)
    expect(rightPos.x).toBeCloseTo(rootPos.x + rightOff.x, 9)
    expect(rightPos.y).toBeCloseTo(rootPos.y + rightOff.y, 9)

    const leafLa = uni.nodes!.find(n => n.id === 'la')!
    const laOff = rotate(leafLa.localX, leafLa.localY, left.angularSpeed * t)
    const laPos = pos.nodes!.get('la')!
    const laRigid = { x: leftPos.x + laOff.x, y: leftPos.y + laOff.y }
    const laWobble = Math.hypot(laPos.x - laRigid.x, laPos.y - laRigid.y)
    expect(laWobble).toBeGreaterThan(0)
    expect(laWobble).toBeLessThanOrEqual(STAR_HIERARCHY_WOBBLE_MAX_OFFSET + 1e-9)
    expect(pos.stars.get('a')!.x).toBeCloseTo(laPos.x, 9)
    expect(pos.stars.get('a')!.y).toBeCloseTo(laPos.y, 9)

    const leafLc = uni.nodes!.find(n => n.id === 'lc')!
    const lcOff = rotate(leafLc.localX, leafLc.localY, right.angularSpeed * t)
    const lcPos = pos.nodes!.get('lc')!
    const lcRigid = { x: rightPos.x + lcOff.x, y: rightPos.y + lcOff.y }
    const lcWobble = Math.hypot(lcPos.x - lcRigid.x, lcPos.y - lcRigid.y)
    expect(lcWobble).toBeGreaterThan(0)
    expect(lcWobble).toBeLessThanOrEqual(STAR_HIERARCHY_WOBBLE_MAX_OFFSET + 1e-9)

    const pRight = uni.planets.find(p => p.id === 'p-right')!
    const pRightPos = pos.planets.get('p-right')!
    const pRightExpected = rotate(
      Math.cos(pRight.orbit.initialPhase + pRight.orbit.angularSpeed * t) * pRight.orbit.semiMajor,
      Math.sin(pRight.orbit.initialPhase + pRight.orbit.angularSpeed * t) * pRight.orbit.semiMinor,
      pRight.orbit.rotation
    )
    expect(pRightPos.x).toBeCloseTo(rightPos.x + pRightExpected.x, 9)
    expect(pRightPos.y).toBeCloseTo(rightPos.y + pRightExpected.y, 9)

    const sA = uni.planets.find(p => p.id === 's-a')!
    const sAPos = pos.planets.get('s-a')!
    const sAExpected = rotate(
      Math.cos(sA.orbit.initialPhase + sA.orbit.angularSpeed * t) * sA.orbit.semiMajor,
      Math.sin(sA.orbit.initialPhase + sA.orbit.angularSpeed * t) * sA.orbit.semiMinor,
      sA.orbit.rotation
    )
    expect(sAPos.x).toBeCloseTo(laPos.x + sAExpected.x, 9)
    expect(sAPos.y).toBeCloseTo(laPos.y + sAExpected.y, 9)
  })

  it('悬停恒星/P 型行星暂停祖先链：旁支内部节点仍继续转动', () => {
    const uni = makeHierarchyUniverse()
    const sysKeys = buildSystemClockKeyMap(uni)
    const sysKey = systemClockKey(uni.systems[0]!)
    expect(sysKey).toBe('a')

    const scope = resolveMotionPauseScope(uni, sysKeys, { kind: 'star', id: 'c' }, null)
    expect(scope.pauseGalactic).toBe(true)
    expect(scope.pausedNodeKeys.has('lc')).toBe(true)
    expect(scope.pausedNodeKeys.has('right')).toBe(true)
    expect(scope.pausedNodeKeys.has(sysKey)).toBe(true)
    expect(scope.pausedNodeKeys.has('left')).toBe(false)
    expect(scope.pausedNodeKeys.has('la')).toBe(false)
    expect(computeHasUnpausedMotion(uni, sysKeys, scope)).toBe(true)

    const pRight = uni.planets.find(p => p.id === 'p-right')!
    const pScope = resolveMotionPauseScope(uni, sysKeys, { kind: 'planet', id: 'p-right' }, null)
    expect(pScope.pausedNodeKeys.has('right')).toBe(true)
    expect(pScope.pausedNodeKeys.has(sysKey)).toBe(true)
    expect(pScope.pausedNodeKeys.has('left')).toBe(false)
    expect(pScope.pausedPlanetOrbitKeys.has(planetOrbitKey(pRight, sysKey))).toBe(true)
  })

  it('暂停偏移冻结祖先节点与目标轨道；未暂停的旁支内部节点独立转动', () => {
    const uni = makeHierarchyUniverse()
    const sysKeys = buildSystemClockKeyMap(uni)
    const t = 2
    const scope = resolveMotionPauseScope(uni, sysKeys, { kind: 'planet', id: 'p-right' }, null)
    const nodePauseOffsets = new Map<string, number>()
    for (const key of scope.pausedNodeKeys) nodePauseOffsets.set(key, t)
    const planetOrbitPauseOffsets = new Map<string, number>()
    for (const key of scope.pausedPlanetOrbitKeys) planetOrbitPauseOffsets.set(key, t)
    const clocks: UniverseClockState = {
      masterTime: t,
      galacticPauseOffset: 0,
      nodePauseOffsets,
      planetOrbitPauseOffsets
    }
    const frozen = evaluateUniversePositions(uni, clocks)
    const base = evaluateUniversePositions(uni, 0)

    expect(frozen.nodes!.get('root')!.x).toBeCloseTo(base.nodes!.get('root')!.x, 9)
    expect(frozen.nodes!.get('right')!.x).toBeCloseTo(base.nodes!.get('right')!.x, 9)
    expect(frozen.nodes!.get('lc')!.x).toBeCloseTo(base.nodes!.get('lc')!.x, 9)
    expect(frozen.planets.get('p-right')!.x).toBeCloseTo(base.planets.get('p-right')!.x, 9)
    expect(frozen.planets.get('p-right')!.y).toBeCloseTo(base.planets.get('p-right')!.y, 9)

    // left 子树未暂停：left 质心因 root 暂停保持不动，但 a/b 仍绕 left 转动。
    expect(frozen.nodes!.get('left')!.x).toBeCloseTo(base.nodes!.get('left')!.x, 9)
    const left = uni.nodes!.find(n => n.id === 'left')!
    const la = uni.nodes!.find(n => n.id === 'la')!
    const expectedLa = rotate(la.localX, la.localY, left.angularSpeed * t)
    const frozenLa = frozen.nodes!.get('la')!
    const rigidLa = {
      x: frozen.nodes!.get('left')!.x + expectedLa.x,
      y: frozen.nodes!.get('left')!.y + expectedLa.y
    }
    const frozenWobble = Math.hypot(frozenLa.x - rigidLa.x, frozenLa.y - rigidLa.y)
    expect(frozenWobble).toBeGreaterThan(0)
    expect(frozenWobble).toBeLessThanOrEqual(STAR_HIERARCHY_WOBBLE_MAX_OFFSET + 1e-9)
    expect(frozenLa.x).not.toBeCloseTo(base.nodes!.get('la')!.x, 2)
  })

  it('拓扑过渡节点位移同时携带 P 型与 S 型，锚定相对偏移保持不变', () => {
    const uni = makeHierarchyUniverse()
    const base = evaluateUniversePositions(uni, 0)
    const offsets = new Map([
      ['node:root', { x: 15, y: -7 }],
      ['node:right', { x: 15, y: -7 }],
      ['node:lc', { x: 15, y: -7 }],
      ['node:ld', { x: 15, y: -7 }]
    ])
    const moved = evaluateUniversePositions(uni, 0, offsets)
    const pBase = base.planets.get('p-right')!
    const pMoved = moved.planets.get('p-right')!
    const rightBase = base.nodes!.get('right')!
    const rightMoved = moved.nodes!.get('right')!
    expect(pMoved.x - rightMoved.x).toBeCloseTo(pBase.x - rightBase.x, 9)
    expect(pMoved.y - rightMoved.y).toBeCloseTo(pBase.y - rightBase.y, 9)
    expect(pMoved.x - pBase.x).toBeCloseTo(15, 9)

    const sBase = base.planets.get('s-c')!
    const sMoved = moved.planets.get('s-c')!
    expect(sMoved.x - sBase.x).toBeCloseTo(15, 9)
    expect(sMoved.y - sBase.y).toBeCloseTo(-7, 9)
  })

  it('层级模式行星轨道几何变化时补齐锚点相对位移，过渡首帧从旧位置平滑出发', () => {
    const prevUniverse = makeHierarchyUniverse()
    const nextUniverse = makeHierarchyUniverse()
    nextUniverse.topologyHash = 'hierarchy-spec-orbits'
    const target = nextUniverse.planets.find(planet => planet.id === 'p-root')!
    target.orbit = { ...target.orbit, semiMajor: 260, semiMinor: 190, initialPhase: 2.2 }
    const prevPos = evaluateUniversePositions(prevUniverse, 0)
    const nextPos = evaluateUniversePositions(nextUniverse, 0)
    const nodeDeltas = __transitionInternals.buildHierarchyNodeTransitionDeltas(nextUniverse, prevPos, nextPos)
    const planetDeltas = __transitionInternals.buildPlanetAnchorRelativeTransitionDeltas(
      nextUniverse,
      prevPos,
      nextPos,
      nodeDeltas
    )
    const resDelta = planetDeltas.get('res:p-root')
    expect(resDelta).toBeDefined()
    const merged = new Map(nodeDeltas)
    for (const [key, delta] of planetDeltas) merged.set(key, delta)
    const bridged = evaluateUniversePositions(nextUniverse, 0, merged)
    expect(bridged.planets.get('p-root')!.x).toBeCloseTo(prevPos.planets.get('p-root')!.x, 6)
    expect(bridged.planets.get('p-root')!.y).toBeCloseTo(prevPos.planets.get('p-root')!.y, 6)
  })

  it('聚焦行星时拓扑刷新改变轨道键会迁移暂停相位，避免被聚焦行星瞬移重启', () => {
    const prevUniverse = makeHierarchyUniverse()
    const nextUniverse = makeHierarchyUniverse()
    const prevPlanet = prevUniverse.planets.find(planet => planet.id === 'p-root')!
    const nextPlanet = nextUniverse.planets.find(planet => planet.id === 'p-root')!
    nextPlanet.anchorNodeId = 'right'
    nextPlanet.orbit = { ...nextPlanet.orbit, semiMajor: 240, semiMinor: 170, initialPhase: 0.3, angularSpeed: 0.6 }
    const masterTime = 12
    const prevSysKeys = buildSystemClockKeyMap(prevUniverse)
    const nextSysKeys = buildSystemClockKeyMap(nextUniverse)
    const oldKey = planetOrbitKey(prevPlanet, prevSysKeys.get(prevPlanet.systemId))
    const newKey = planetOrbitKey(nextPlanet, nextSysKeys.get(nextPlanet.systemId))
    expect(newKey).not.toBe(oldKey)
    const offsets = {
      systemCore: new Map<string, number>(),
      node: new Map<string, number>(),
      planetOrbit: new Map<string, number>([[oldKey, 5]]),
      comet: new Map<string, number>()
    }
    __transitionInternals.migrateTransitionPauseOffsets(
      prevUniverse,
      nextUniverse,
      prevSysKeys,
      nextSysKeys,
      masterTime,
      offsets,
      [null],
      new Set(),
      new Set([newKey])
    )
    expect(offsets.planetOrbit.has(oldKey)).toBe(false)
    const newOffset = offsets.planetOrbit.get(newKey)
    expect(newOffset).toBeDefined()
    const oldPhase = __transitionInternals.planetOrbitPhase(prevPlanet, masterTime - 5)
    const newPhase = __transitionInternals.planetOrbitPhase(nextPlanet, masterTime - newOffset!)
    expect(newPhase).toBeCloseTo(oldPhase, 9)
  })
})

describe('map/engine 10k 性能缓冲复用与标签网格', () => {
  it('10k 天体连续求值复用缓冲且 p95 稳定在交互预算内', () => {
    const starCount = 5000
    const nodes: RenderStarNode[] = []
    const stars: RenderStar[] = []
    let nextCluster = 0
    const build = (from: number, to: number, parentId: string, depth: number): string => {
      if (to - from === 1) {
        const starId = `s-${from}`
        const nodeId = `leaf-${from}`
        nodes.push({
          id: nodeId,
          systemId: 1,
          parentId,
          kind: 'leaf',
          starId,
          leftId: '',
          rightId: '',
          mass: 1,
          envelopeRadius: 60,
          localX: from % 2 === 0 ? -20 : 20,
          localY: 0,
          angularSpeed: 0,
          x: 0,
          y: 0
        })
        stars.push({
          id: starId,
          nodeId,
          name: starId,
          color: 'blue' as TagColor,
          systemId: 1,
          x: 0,
          y: 0,
          localX: 0,
          localY: 0,
          radius: 20,
          envelopeRadius: 60,
          tiltAngle: 0,
          degree: 1,
          resourceCount: 2,
          topPriority: false
        })
        return nodeId
      }
      const mid = (from + to) >> 1
      const leftId = build(from, mid, '', depth + 1)
      const rightId = build(mid, to, '', depth + 1)
      const nodeId = `cluster-${nextCluster++}`
      nodes.push({
        id: nodeId,
        systemId: 1,
        parentId,
        kind: 'cluster',
        starId: '',
        leftId,
        rightId,
        mass: to - from,
        envelopeRadius: 60 * (to - from),
        localX: from < starCount / 2 ? -20 : 20,
        localY: 0,
        angularSpeed: 0.05,
        x: 0,
        y: 0
      })
      const leftNode = nodes.find(n => n.id === leftId)!
      const rightNode = nodes.find(n => n.id === rightId)!
      leftNode.parentId = nodeId
      rightNode.parentId = nodeId
      return nodeId
    }
    const rootId = build(0, starCount, '', 0)
    for (const node of nodes) {
      if (node.id === rootId) node.parentId = ''
      else if (!node.parentId) node.parentId = rootId
    }
    const planets: RenderPlanet[] = []
    for (let i = 0; i < 5000; i++) {
      planets.push({
        id: `p-${i}`,
        title: `p-${i}`,
        kind: 'document' as ResourceKind,
        thumbnailUrl: '',
        available: true,
        systemId: 1,
        anchorNodeId: rootId,
        starIds: ['s-0', 's-1'],
        shared: true,
        x: 0,
        y: 0,
        radius: 8,
        orbit: {
          kind: 'shared',
          semiMajor: 200 + i * 0.05,
          semiMinor: 150 + i * 0.04,
          focusShift: 0,
          rotation: 0.2,
          initialPhase: 0.5,
          angularSpeed: 0.05
        }
      })
    }
    const uni: RenderUniverse = {
      systems: [
        {
          id: 1,
          multiStar: true,
          armIndex: 0,
          spiralT: 1,
          centerX: 0,
          centerY: 0,
          orbitRadius: 1,
          initialAngle: 0,
          angularSpeed: 0,
          coreAngularSpeed: 0.05,
          boundingRadius: 300000,
          starIds: stars.map(s => s.id)
        }
      ],
      stars,
      nodes,
      planets,
      comets: [],
      gravityLinks: [],
      systemsEnvelopeRadius: 300000,
      maxSpiralT: 4.2,
      galacticAngularSpeed: 0,
      totalResourceCount: 15000,
      bounds: { minX: -150000, maxX: 150000, minY: -150000, maxY: 150000 },
      topologyHash: 'perf-hierarchy'
    }

    for (let i = 0; i < 5; i++) evaluateUniversePositions(uni, i * 0.016, undefined, { reuseBuffers: true })
    const samples: number[] = []
    for (let i = 0; i < 24; i++) {
      const t0 = performance.now()
      evaluateUniversePositions(uni, i * 0.016, undefined, { reuseBuffers: true })
      samples.push(performance.now() - t0)
    }
    samples.sort((a, b) => a - b)
    const p50 = samples[Math.floor(samples.length * 0.5)]!
    const p95 = samples[Math.floor(samples.length * 0.95)]!
    console.info(`[perf] hierarchy 10k bodies evaluation p50=${p50.toFixed(2)}ms p95=${p95.toFixed(2)}ms`)
    expect(p95).toBeLessThan(100)
  })

  it('标签碰撞网格与暴力扫描严格等价（含大标签跨格）', () => {
    const { boxesOverlap, insertGridBox, overlapsGrid } = __labelCollisionInternals
    let seed = 0x12345678
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 0xffffffff
    }
    let comparisons = 0
    for (let trial = 0; trial < 8; trial++) {
      const grid = new Map<number, { x: number; y: number; w: number; h: number }[]>()
      const placed: { x: number; y: number; w: number; h: number }[] = []
      for (let i = 0; i < 400; i++) {
        const w = 20 + rand() * (i % 17 === 0 ? 600 : 160)
        const h = 18 + rand() * 12
        const box = { x: rand() * 1600 - 200, y: rand() * 900 - 100, w, h }
        const brute = placed.some(existing => boxesOverlap(box, existing, 4))
        const viaGrid = overlapsGrid(grid, box, 4)
        comparisons++
        if (brute !== viaGrid) {
          throw new Error(`grid mismatch trial=${trial} i=${i} brute=${brute} grid=${viaGrid}`)
        }
        if (!brute) {
          placed.push(box)
          insertGridBox(grid, box, 4)
        }
      }
    }
    expect(comparisons).toBe(3200)
  })

  it('macro 合批将万级恒星与 P 型行星的绘制调用收敛到颜色桶数量级', () => {
    const counts = { fill: 0, stroke: 0, save: 0, restore: 0, arc: 0, moveTo: 0 }
    const ctx = fromPartial<CanvasRenderingContext2D>({
      fillStyle: '',
      strokeStyle: '',
      globalAlpha: 1,
      lineWidth: 1,
      lineCap: 'butt',
      beginPath: () => {},
      moveTo: () => {
        counts.moveTo++
      },
      arc: () => {
        counts.arc++
      },
      fill: () => {
        counts.fill++
      },
      stroke: () => {
        counts.stroke++
      },
      save: () => {
        counts.save++
      },
      restore: () => {
        counts.restore++
      },
      translate: () => {},
      rotate: () => {},
      createRadialGradient: () => ({ addColorStop: () => {} }),
      createLinearGradient: () => ({ addColorStop: () => {} })
    })
    const stars: RenderStar[] = []
    const starPositions = new Map<string, { x: number; y: number }>()
    for (let i = 0; i < 5000; i++) {
      stars.push({
        id: `star-${i}`,
        name: `star-${i}`,
        color: 'blue' as TagColor,
        systemId: 1,
        x: i,
        y: i % 100,
        localX: i,
        localY: i % 100,
        radius: 20,
        envelopeRadius: 60,
        tiltAngle: 0,
        degree: 1,
        resourceCount: 1,
        topPriority: false
      })
      starPositions.set(`star-${i}`, { x: i, y: i % 100 })
    }
    const hl: HighlightSets = {
      hasActive: false,
      highlightedStars: new Set(),
      highlightedPlanets: new Set(),
      highlightedComets: new Set(),
      highlightedLinks: new Set(),
      highlightedOrbits: new Set(),
      highlightedCometOrbits: new Set(),
      forcedLabelIds: new Set()
    }
    const positions = fromPartial<EvaluatedUniversePositions>({
      stars: starPositions,
      systems: new Map(),
      planets: new Map(),
      comets: new Map()
    })
    drawStars(ctx, 'light', MAP_PALETTES.light, 0.05, 'macro', stars, positions, hl, new Set())
    expect(counts.fill).toBe(2)
    expect(counts.stroke).toBe(0)
    expect(counts.save).toBe(1)
    expect(counts.arc).toBe(10000)
    expect(counts.moveTo).toBe(10000)

    const planets: RenderPlanet[] = []
    const planetPositions = new Map<string, { x: number; y: number; spinAngle: number }>()
    for (let i = 0; i < 5000; i++) {
      planets.push({
        id: `p-${i}`,
        title: `p-${i}`,
        kind: 'document' as ResourceKind,
        thumbnailUrl: '',
        available: true,
        systemId: 1,
        anchorNodeId: 'root',
        starIds: ['star-0', 'star-1'],
        shared: true,
        x: i,
        y: 0,
        radius: 8,
        orbit: {
          kind: 'shared',
          semiMajor: 100,
          semiMinor: 80,
          focusShift: 0,
          rotation: 0,
          initialPhase: 0,
          angularSpeed: 0.1
        }
      })
      planetPositions.set(`p-${i}`, { x: i, y: 0, spinAngle: 0 })
    }
    const countBefore = { fill: counts.fill, save: counts.save, arc: counts.arc, moveTo: counts.moveTo }
    const starById = new Map(stars.map(s => [s.id, s]))
    const planetPositionsTyped = fromPartial<EvaluatedUniversePositions>({
      stars: starPositions,
      systems: new Map(),
      planets: planetPositions,
      comets: new Map()
    })
    drawCometsAndPlanets(
      ctx,
      'light',
      MAP_PALETTES.light,
      0.05,
      'macro',
      0,
      planets,
      [],
      starById,
      planetPositionsTyped,
      hl,
      new Set(),
      () => null
    )
    expect(counts.fill - countBefore.fill).toBe(1)
    expect(counts.save - countBefore.save).toBe(1)
    expect(counts.arc - countBefore.arc).toBe(5000)
    expect(counts.moveTo - countBefore.moveTo).toBe(5000)
  })

  it('混向子簇拓扑同速率变向迁移相位时叶恒星无轨道或微扰瞬时跳变', () => {
    const makeUni = (innerOmega: number): RenderUniverse => ({
      systems: [
        {
          id: 1,
          multiStar: true,
          armIndex: 0,
          spiralT: 1,
          centerX: 0,
          centerY: 0,
          orbitRadius: 1,
          initialAngle: 0,
          angularSpeed: -0.0125,
          coreAngularSpeed: 0.12,
          boundingRadius: 400,
          starIds: ['s1', 's2', 's3']
        }
      ],
      stars: [
        {
          id: 's1',
          name: 'S1',
          resourceCount: 2,
          systemId: 1,
          nodeId: 'star:s1',
          x: -100,
          y: 0,
          localX: -100,
          localY: 0,
          radius: 14,
          color: 'blue' as TagColor,
          envelopeRadius: 40,
          tiltAngle: 0,
          degree: 1,
          topPriority: false
        },
        {
          id: 's2',
          name: 'S2',
          resourceCount: 2,
          systemId: 1,
          nodeId: 'star:s2',
          x: 60,
          y: 0,
          localX: 60,
          localY: 0,
          radius: 14,
          color: 'blue' as TagColor,
          envelopeRadius: 40,
          tiltAngle: 0,
          degree: 1,
          topPriority: false
        },
        {
          id: 's3',
          name: 'S3',
          resourceCount: 2,
          systemId: 1,
          nodeId: 'star:s3',
          x: 140,
          y: 0,
          localX: 140,
          localY: 0,
          radius: 14,
          color: 'blue' as TagColor,
          envelopeRadius: 40,
          tiltAngle: 0,
          degree: 1,
          topPriority: false
        }
      ],
      nodes: [
        {
          id: 'cluster:root',
          systemId: 1,
          parentId: '',
          kind: 'cluster',
          starId: '',
          leftId: 'star:s1',
          rightId: 'cluster:sub',
          mass: 6,
          envelopeRadius: 200,
          localX: 0,
          localY: 0,
          angularSpeed: 0.12,
          x: 0,
          y: 0
        },
        {
          id: 'star:s1',
          systemId: 1,
          parentId: 'cluster:root',
          kind: 'leaf',
          starId: 's1',
          leftId: '',
          rightId: '',
          mass: 2,
          envelopeRadius: 40,
          localX: -100,
          localY: 0,
          angularSpeed: 0,
          x: -100,
          y: 0
        },
        {
          id: 'cluster:sub',
          systemId: 1,
          parentId: 'cluster:root',
          kind: 'cluster',
          starId: '',
          leftId: 'star:s2',
          rightId: 'star:s3',
          mass: 4,
          envelopeRadius: 90,
          localX: 100,
          localY: 0,
          angularSpeed: innerOmega,
          x: 100,
          y: 0
        },
        {
          id: 'star:s2',
          systemId: 1,
          parentId: 'cluster:sub',
          kind: 'leaf',
          starId: 's2',
          leftId: '',
          rightId: '',
          mass: 2,
          envelopeRadius: 30,
          localX: -40,
          localY: 0,
          angularSpeed: 0,
          x: 60,
          y: 0
        },
        {
          id: 'star:s3',
          systemId: 1,
          parentId: 'cluster:sub',
          kind: 'leaf',
          starId: 's3',
          leftId: '',
          rightId: '',
          mass: 2,
          envelopeRadius: 30,
          localX: 40,
          localY: 0,
          angularSpeed: 0,
          x: 140,
          y: 0
        }
      ],
      planets: [],
      comets: [],
      gravityLinks: [],
      systemsEnvelopeRadius: 400,
      maxSpiralT: 4.2,
      galacticAngularSpeed: -0.0125,
      totalResourceCount: 6,
      bounds: { minX: -400, maxX: 400, minY: -400, maxY: 400 },
      topologyHash: `spin-${innerOmega}`
    })

    const masterTime = 11.7
    const oldOmega = 0.28
    const newOmega = -0.28
    const oldUni = makeUni(oldOmega)
    const newUni = makeUni(newOmega)
    const pauseKey = 'cluster:sub'
    const oldPhase = oldOmega * masterTime
    const migratedOffset = masterTime - oldPhase / newOmega

    const before = evaluateUniversePositions(oldUni, masterTime)
    const after = evaluateUniversePositions(newUni, {
      masterTime,
      galacticPauseOffset: 0,
      nodePauseOffsets: new Map([[pauseKey, migratedOffset]])
    })

    for (const id of ['s2', 's3']) {
      const p0 = before.stars.get(id)!
      const p1 = after.stars.get(id)!
      expect(Math.hypot(p1.x - p0.x, p1.y - p0.y)).toBeLessThan(1e-9)
    }
  })

  it('深树最坏共线星系在 60Hz 下的单帧叶恒星位移严格可控（<= 4.0 wu/frame）', () => {
    // 构造 4 层满二叉树，每层按上限 0.34 * 0.42^(h-1) 与线速上限 110 * 0.42^(h-1) 共线叠加
    const nodes: RenderStarNode[] = []
    const stars: RenderStar[] = []
    const build = (id: string, parentId: string, height: number, localX: number): void => {
      if (height === 0) {
        nodes.push({
          id: `star:${id}`,
          systemId: 1,
          parentId,
          kind: 'leaf',
          starId: id,
          leftId: '',
          rightId: '',
          mass: 2,
          envelopeRadius: 40,
          localX,
          localY: 0,
          angularSpeed: 0,
          x: 0,
          y: 0
        })
        stars.push({
          id,
          name: id,
          resourceCount: 1,
          systemId: 1,
          nodeId: `star:${id}`,
          x: 0,
          y: 0,
          localX: 0,
          localY: 0,
          radius: 14,
          color: 'blue' as TagColor,
          envelopeRadius: 40,
          tiltAngle: 0,
          degree: 1,
          topPriority: false
        })
        return
      }
      const leftId = height === 1 ? `star:${id}L` : `cluster:${id}L`
      const rightId = height === 1 ? `star:${id}R` : `cluster:${id}R`
      const childOffset = 100 * height
      const levelLinearCap = 110 * 0.42 ** (height - 1)
      const approxLever = childOffset * height
      const omega = Math.min(0.34 * 0.42 ** (height - 1), levelLinearCap / approxLever)
      nodes.push({
        id: `cluster:${id}`,
        systemId: 1,
        parentId,
        kind: 'cluster',
        starId: '',
        leftId,
        rightId,
        mass: 2 ** height,
        envelopeRadius: approxLever,
        localX,
        localY: 0,
        angularSpeed: omega,
        x: 0,
        y: 0
      })
      build(`${id}L`, `cluster:${id}`, height - 1, -childOffset)
      build(`${id}R`, `cluster:${id}`, height - 1, childOffset)
    }
    build('root', '', 4, 0)

    const uni: RenderUniverse = {
      systems: [
        {
          id: 1,
          multiStar: true,
          armIndex: 0,
          spiralT: 1,
          centerX: 0,
          centerY: 0,
          orbitRadius: 1,
          initialAngle: 0,
          angularSpeed: -0.0125,
          coreAngularSpeed: nodes[0]!.angularSpeed,
          boundingRadius: 3000,
          starIds: stars.map(s => s.id)
        }
      ],
      stars,
      nodes,
      planets: [],
      comets: [],
      gravityLinks: [],
      systemsEnvelopeRadius: 3000,
      maxSpiralT: 4.2,
      galacticAngularSpeed: -0.0125,
      totalResourceCount: stars.length,
      bounds: { minX: -3000, maxX: 3000, minY: -3000, maxY: 3000 },
      topologyHash: 'deep-60hz-bound'
    }

    const dt = 1 / 60
    const prev = evaluateUniversePositions(uni, 0)
    const next = evaluateUniversePositions(uni, dt)
    let maxStep = 0
    for (const s of stars) {
      const p0 = prev.stars.get(s.id)!
      const p1 = next.stars.get(s.id)!
      const step = Math.hypot(p1.x - p0.x, p1.y - p0.y)
      if (step > maxStep) maxStep = step
    }
    expect(maxStep).toBeLessThanOrEqual(4.0)
  })
})
