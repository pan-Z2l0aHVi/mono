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
  font: string
  textAlign: CanvasTextAlign
}

interface MeasuredText {
  text: string
  font: string
}

function createMockCtx(): { ctx: CanvasRenderingContext2D; drawn: DrawnText[]; measured: MeasuredText[] } {
  const drawn: DrawnText[] = []
  const measured: MeasuredText[] = []
  const ctx = fromPartial<CanvasRenderingContext2D>({
    textAlign: 'center',
    textBaseline: 'middle',
    font: '',
    fillStyle: '',
    globalAlpha: 1,
    save: vi.fn<() => void>(),
    restore: vi.fn<() => void>()
  })
  ctx.measureText = vi.fn<(text: string) => TextMetrics>((text: string) => {
    measured.push({ text, font: ctx.font })
    return fromPartial<TextMetrics>({ width: text.length * (ctx.font.includes('ui-monospace') ? 12 : 10) })
  })
  ctx.fillText = vi.fn<(text: string, x: number, y: number) => void>((text: string, x: number, y: number) => {
    drawn.push({ text, x, y, font: ctx.font, textAlign: ctx.textAlign })
  })
  return { ctx, drawn, measured }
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
    const { ctx, drawn, measured } = createMockCtx()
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

    expect(drawn).toHaveLength(3)
    const starName = drawn.find(d => d.text === 'MCP 生态')
    const starCount = drawn.find(d => d.text === ' (2)')
    const planetDraw = drawn.find(d => d.text === '本地 MCP 服务接入与工具清单')
    expect(starName).toBeDefined()
    expect(starCount).toBeDefined()
    expect(planetDraw).toBeDefined()
    expect(drawn.find(d => d.text === 'MCP 生态 (2)')).toBeUndefined()
    expect(starName!.font).toContain('-apple-system')
    expect(starName!.font).not.toContain('ui-monospace')
    expect(starName!.font).not.toContain('${')
    expect(starCount!.font).toMatch(/^700 13px ui-monospace/)
    expect(starCount!.font).not.toContain('${')
    expect(starName!.y).toBe(starCount!.y)
    expect(starName!.textAlign).toBe('left')
    expect(starCount!.textAlign).toBe('left')
    // 绘制定位按各自字体测量宽度居中：name 6×10=60，count 4×12=48，合计 108
    expect(starName!.x).toBeCloseTo(400 - (6 * 10 + 4 * 12) / 2, 5)
    expect(starCount!.x).toBeCloseTo(starName!.x + 6 * 10, 5)
    expect(measured).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ text: 'MCP 生态', font: expect.stringContaining('-apple-system') }),
        expect.objectContaining({ text: ' (2)', font: expect.stringMatching(/^700 13px ui-monospace/) })
      ])
    )
    expect(measured.find(m => m.text === ' (2)')?.font).not.toContain('${')
    expect(ctx.textAlign).toBe('center')
    expect(Math.abs(starName!.y - planetDraw!.y)).toBeGreaterThanOrEqual(24)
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

    expect(drawn).toHaveLength(2)
    expect(drawn.map(d => d.text)).toEqual(['MCP 生态', ' (2)'])
    expect(drawn[0]!.y).toBe(drawn[1]!.y)
    expect(drawn[0]!.y).toBeLessThan(300)
    expect(drawn.every(d => d.textAlign === 'left')).toBe(true)
  })

  it('uses 12px monospace font for star counts in macro LOD', () => {
    const { ctx, drawn } = createMockCtx()
    const star = fromPartial<RenderStar>({
      id: 'tag-a',
      name: '标签',
      color: 'sky' as RenderStar['color'],
      resourceCount: 3,
      radius: 12
    })
    const positions = fromPartial<EvaluatedUniversePositions>({
      stars: new Map([['tag-a', { x: 0, y: 0 }]]),
      planets: new Map(),
      comets: new Map(),
      systems: new Map()
    })
    const hl: HighlightSets = {
      hasActive: true,
      highlightedStars: new Set(['tag-a']),
      highlightedPlanets: new Set(),
      highlightedComets: new Set(),
      highlightedLinks: new Set(),
      highlightedOrbits: new Set(),
      highlightedCometOrbits: new Set(),
      forcedLabelIds: new Set(['tag-a'])
    }
    const params: DrawLabelsParams = {
      theme: 'dark',
      palette: MAP_PALETTES.dark,
      camera: { x: 0, y: 0, zoom: 1 },
      viewport: { width: 800, height: 600 },
      lod: 'macro',
      state: makeVisualState({ searchPreviewIds: new Set(['tag-a']) }),
      visibleStars: [star],
      visiblePlanets: [],
      visibleComets: [],
      positions,
      hl
    }

    drawUniverseLabels(ctx, params)

    const count = drawn.find(d => d.text === ' (3)')
    expect(count).toBeDefined()
    expect(count?.font).toMatch(/^700 12px ui-monospace/)
    expect(count?.font).not.toContain('${')
    expect(ctx.textAlign).toBe('center')
  })
})
