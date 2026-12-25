import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vite-plus/test'

import { drawUniverseLabels, type DrawLabelsParams } from '../draw-labels'
import type { HighlightSets } from '../metrics'
import { MAP_PALETTES } from '../palette'
import type {
  EvaluatedUniversePositions,
  RenderPlanet,
  RenderStar,
  RenderUniverse,
  UniverseVisualState
} from '../types'

interface DrawnText {
  text: string
  x: number
  y: number
}

function createMockCtx(): { ctx: CanvasRenderingContext2D; drawn: DrawnText[] } {
  const drawn: DrawnText[] = []
  const ctx = fromPartial<CanvasRenderingContext2D>({
    textAlign: 'center',
    textBaseline: 'middle',
    font: '',
    fillStyle: '',
    globalAlpha: 1,
    measureText: vi.fn<(text: string) => TextMetrics>((text: string) =>
      fromPartial<TextMetrics>({ width: text.length * 10 })
    ),
    fillText: vi.fn<(text: string, x: number, y: number) => void>((text: string, x: number, y: number) => {
      drawn.push({ text, x, y })
    }),
    save: vi.fn<() => void>(),
    restore: vi.fn<() => void>()
  })
  return { ctx, drawn }
}

function makeVisualState(overrides: Partial<UniverseVisualState> = {}): UniverseVisualState {
  return fromPartial<UniverseVisualState>({
    universe: fromPartial<RenderUniverse>({}),
    hoveredTarget: null,
    focusedTarget: null,
    searchPreviewIds: new Set<string>(),
    motionEnabled: false,
    pausedByOverlay: false,
    thumbVersion: 0,
    ...overrides
  })
}

describe('drawUniverseLabels forced label collision avoidance', () => {
  it('places overlapping search-matched star and planet labels without text overlap', () => {
    const { ctx, drawn } = createMockCtx()
    const star = fromPartial<RenderStar>({
      id: 'tag-mcp',
      name: 'MCP 生态',
      color: 'sky' as RenderStar['color'],
      resourceCount: 2,
      radius: 24
    })
    const planet = fromPartial<RenderPlanet>({
      id: 'res-mcp-guide',
      title: '本地 MCP 服务接入与工具清单',
      kind: 'document' as RenderPlanet['kind'],
      starIds: ['tag-mcp'],
      shared: false,
      radius: 8
    })
    const positions = fromPartial<EvaluatedUniversePositions>({
      stars: new Map([['tag-mcp', { x: 0, y: 0 }]]),
      planets: new Map([['res-mcp-guide', { x: 0, y: 12, spinAngle: 0 }]]),
      comets: new Map(),
      systems: new Map()
    })
    const hl: HighlightSets = {
      hasActive: true,
      highlightedStars: new Set(['tag-mcp']),
      highlightedPlanets: new Set(['res-mcp-guide']),
      highlightedComets: new Set(),
      highlightedLinks: new Set(),
      highlightedOrbits: new Set(),
      highlightedCometOrbits: new Set(),
      forcedLabelIds: new Set(['tag-mcp', 'res-mcp-guide'])
    }
    const params: DrawLabelsParams = {
      theme: 'dark',
      palette: MAP_PALETTES.dark,
      camera: { x: 0, y: 0, zoom: 1 },
      viewport: { width: 800, height: 600 },
      lod: 'meso',
      state: makeVisualState({
        searchPreviewIds: new Set(['tag-mcp', 'res-mcp-guide'])
      }),
      visibleStars: [star],
      visiblePlanets: [planet],
      visibleComets: [],
      positions,
      hl
    }

    drawUniverseLabels(ctx, params)

    expect(drawn).toHaveLength(2)
    const starDraw = drawn.find(d => d.text === 'MCP 生态 (2)')
    const planetDraw = drawn.find(d => d.text === '本地 MCP 服务接入与工具清单')
    expect(starDraw).toBeDefined()
    expect(planetDraw).toBeDefined()
    expect(Math.abs(starDraw!.y - planetDraw!.y)).toBeGreaterThanOrEqual(24)
  })

  it('reserves meso DOM hover box so forced canvas labels avoid drawing under it', () => {
    const { ctx, drawn } = createMockCtx()
    const star = fromPartial<RenderStar>({
      id: 'tag-mcp',
      name: 'MCP 生态',
      color: 'sky' as RenderStar['color'],
      resourceCount: 2,
      radius: 20
    })
    const planet = fromPartial<RenderPlanet>({
      id: 'res-mcp-guide',
      title: '本地 MCP 服务接入与工具清单',
      kind: 'document' as RenderPlanet['kind'],
      starIds: ['tag-mcp'],
      shared: false,
      radius: 8
    })
    const positions = fromPartial<EvaluatedUniversePositions>({
      stars: new Map([['tag-mcp', { x: 0, y: 0 }]]),
      planets: new Map([['res-mcp-guide', { x: 0, y: 12, spinAngle: 0 }]]),
      comets: new Map(),
      systems: new Map()
    })
    const hl: HighlightSets = {
      hasActive: true,
      highlightedStars: new Set(['tag-mcp']),
      highlightedPlanets: new Set(['res-mcp-guide']),
      highlightedComets: new Set(),
      highlightedLinks: new Set(),
      highlightedOrbits: new Set(),
      highlightedCometOrbits: new Set(),
      forcedLabelIds: new Set(['tag-mcp', 'res-mcp-guide'])
    }
    const params: DrawLabelsParams = {
      theme: 'dark',
      palette: MAP_PALETTES.dark,
      camera: { x: 0, y: 0, zoom: 1 },
      viewport: { width: 800, height: 600 },
      lod: 'meso',
      state: makeVisualState({
        hoveredTarget: { kind: 'planet', id: 'res-mcp-guide' },
        searchPreviewIds: new Set(['tag-mcp', 'res-mcp-guide'])
      }),
      visibleStars: [star],
      visiblePlanets: [planet],
      visibleComets: [],
      positions,
      hl
    }

    drawUniverseLabels(ctx, params)

    expect(drawn).toHaveLength(1)
    expect(drawn[0].text).toBe('MCP 生态 (2)')
    expect(drawn[0].y).toBeLessThan(300)
  })
})
