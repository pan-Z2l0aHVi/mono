import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it } from 'vite-plus/test'

import {
  ABSOLUTE_MIN_ZOOM,
  applyLeftInsetToCameraX,
  BASE_MIN_ZOOM,
  clampZoom,
  computeContextualFitCamera,
  computeSystemsFocusBounds,
  computeFitViewCamera,
  computeMinZoom,
  computeTieredFlyToCamera,
  DEFAULT_FIT_PADDING,
  MAX_ZOOM,
  normalizeLeftInset,
  resolveLodTier,
  screenToWorld,
  worldToScreen,
  zoomAtScreenPoint
} from '../camera'
import type { EvaluatedUniversePositions, RenderUniverse } from '../types'

describe('map/engine/camera', () => {
  it('worldToScreen 与 screenToWorld 互逆', () => {
    const cam = { x: 120, y: -80, zoom: 1.4 }
    const vp = { width: 1200, height: 800 }
    const world = { x: 245, y: 30 }
    const screen = worldToScreen(world, cam, vp)
    const back = screenToWorld(screen, cam, vp)
    expect(back.x).toBeCloseTo(world.x, 6)
    expect(back.y).toBeCloseTo(world.y, 6)
  })

  it('zoomAtScreenPoint 保持光标下的世界坐标不变', () => {
    const cam = { x: 40, y: 20, zoom: 1 }
    const vp = { width: 1000, height: 600 }
    const anchor = { x: 740, y: 180 }
    const before = screenToWorld(anchor, cam, vp)
    const nextCam = zoomAtScreenPoint(cam, vp, anchor, 1.5)
    const after = screenToWorld(anchor, nextCam, vp)
    expect(nextCam.zoom).toBeCloseTo(1.5, 6)
    expect(after.x).toBeCloseTo(before.x, 5)
    expect(after.y).toBeCloseTo(before.y, 5)
  })

  it('clampZoom 遵守动态下界与安全底线', () => {
    expect(clampZoom(0.001, 0.15)).toBe(0.15)
    expect(clampZoom(0.00001, 0.00002)).toBe(ABSOLUTE_MIN_ZOOM)
    expect(clampZoom(0.00003, 0.00004)).toBe(0.00004)
    expect(clampZoom(100, 0.15)).toBe(MAX_ZOOM)
  })

  it('computeMinZoom 随全宇宙包围盒动态下降并保证任意规模缩到底均可进入 macro LOD', () => {
    const smallBounds = { minX: -200, maxX: 200, minY: -200, maxY: 200 }
    const hugeBounds = { minX: -6000, maxX: 6000, minY: -6000, maxY: 6000 }
    const vp = { width: 1200, height: 800 }

    const smallMin = computeMinZoom(smallBounds, vp)
    expect(smallMin).toBe(BASE_MIN_ZOOM)
    expect(resolveLodTier(smallMin, 'meso')).toBe('macro')
    const hugeMin = computeMinZoom(hugeBounds, vp)
    expect(hugeMin).toBeLessThan(BASE_MIN_ZOOM)
    expect(hugeMin).toBeGreaterThanOrEqual(ABSOLUTE_MIN_ZOOM)
    expect(resolveLodTier(hugeMin, 'meso')).toBe('macro')
  })

  it('computeFitViewCamera 完整框住全宇宙包围盒并置中', () => {
    const bounds = { minX: -1200, maxX: 1200, minY: -1200, maxY: 1200 }
    const cam = computeFitViewCamera(bounds, { width: 1200, height: 800 })
    expect(cam.x).toBeCloseTo(0, 5)
    expect(cam.y).toBeCloseTo(0, 5)
    expect(cam.zoom).toBeGreaterThan(ABSOLUTE_MIN_ZOOM)
    expect(cam.zoom).toBeLessThan(0.5)
  })

  it('computeFitViewCamera 在超大包围盒下自适应缩小至 0.02 以下而不截断', () => {
    const huge = { minX: -100000, maxX: 100000, minY: -100000, maxY: 100000 }
    const cam = computeFitViewCamera(huge, { width: 1200, height: 800 })
    expect(cam.zoom).toBeLessThan(0.02)
    expect(cam.zoom).toBeGreaterThanOrEqual(ABSOLUTE_MIN_ZOOM)
  })

  it('resolveLodTier 在 0.22 与 0.72 附带 ±0.02 迟滞防抖动', () => {
    expect(resolveLodTier(0.15, null)).toBe('macro')
    expect(resolveLodTier(0.45, null)).toBe('meso')
    expect(resolveLodTier(0.9, null)).toBe('micro')

    // 从 macro 向上穿过 0.22 时需超过 0.24 才切入 meso
    expect(resolveLodTier(0.23, 'macro')).toBe('macro')
    expect(resolveLodTier(0.245, 'macro')).toBe('meso')

    // 从 meso 向下需低于 0.20 才回到 macro
    expect(resolveLodTier(0.21, 'meso')).toBe('meso')
    expect(resolveLodTier(0.195, 'meso')).toBe('macro')

    // 从 meso 向上需超过 0.74 才切入 micro，回落需低于 0.70
    expect(resolveLodTier(0.73, 'meso')).toBe('meso')
    expect(resolveLodTier(0.745, 'meso')).toBe('micro')
    expect(resolveLodTier(0.71, 'micro')).toBe('micro')
    expect(resolveLodTier(0.695, 'micro')).toBe('meso')
  })

  it('computeTieredFlyToCamera 按天体层级分级缩放（恒星中观、行星/彗星微观）', () => {
    const starCam = computeTieredFlyToCamera({ x: 300, y: -150 }, 'star', 0.12)
    expect(starCam.x).toBe(300)
    expect(starCam.y).toBe(-150)
    expect(starCam.zoom).toBeGreaterThanOrEqual(0.36)
    expect(starCam.zoom).toBeLessThan(0.72)

    const planetCam = computeTieredFlyToCamera({ x: 340, y: -120 }, 'planet', 0.3)
    expect(planetCam.zoom).toBeGreaterThanOrEqual(0.72)

    const cometCam = computeTieredFlyToCamera({ x: 1800, y: 0 }, 'comet', 0.15)
    expect(cometCam.zoom).toBeGreaterThanOrEqual(0.72)
  })

  it('normalizeLeftInset 与 applyLeftInsetToCameraX 将目标投影到未遮挡区域水平中心', () => {
    expect(normalizeLeftInset(undefined)).toBe(0)
    expect(normalizeLeftInset(-40)).toBe(0)
    expect(normalizeLeftInset(Number.NaN)).toBe(0)
    expect(normalizeLeftInset(240)).toBe(240)

    const vp = { width: 1200, height: 800 }
    const leftInset = 240
    const worldTarget = { x: 180, y: -60 }
    const zoom = 0.8
    const cam = { x: applyLeftInsetToCameraX(worldTarget.x, zoom, leftInset), y: worldTarget.y, zoom }
    const screen = worldToScreen(worldTarget, cam, vp)
    expect(screen.x).toBeCloseTo(leftInset + (vp.width - leftInset) * 0.5, 5)
    expect(screen.y).toBeCloseTo(vp.height * 0.5, 5)
  })

  it('computeFitViewCamera 与 computeMinZoom 在 leftInset > 0 时将星系框在未遮挡区域内并保持 0 值等价', () => {
    const bounds = { minX: -1200, maxX: 1200, minY: -400, maxY: 400 }
    const vp = { width: 1200, height: 800 }
    const camDefault = computeFitViewCamera(bounds, vp)
    const camZero = computeFitViewCamera(bounds, vp, DEFAULT_FIT_PADDING, 0)
    expect(camZero).toEqual(camDefault)

    const leftInset = 240
    const camInset = computeFitViewCamera(bounds, vp, DEFAULT_FIT_PADDING, leftInset)
    expect(camInset.zoom).toBeLessThan(camDefault.zoom)

    const centerScreen = worldToScreen({ x: 0, y: 0 }, camInset, vp)
    expect(centerScreen.x).toBeCloseTo(leftInset + (vp.width - leftInset) * 0.5, 5)
    expect(computeMinZoom(bounds, vp, DEFAULT_FIT_PADDING, leftInset)).toBeLessThanOrEqual(
      computeMinZoom(bounds, vp, DEFAULT_FIT_PADDING, 0)
    )
  })

  it('computeTieredFlyToCamera 在 leftInset > 0 时将目标对齐到未遮挡区域水平中心', () => {
    const vp = { width: 1200, height: 800 }
    const leftInset = 240
    const target = { x: 300, y: -150 }

    const starCam = computeTieredFlyToCamera(target, 'star', 0.12, ABSOLUTE_MIN_ZOOM, leftInset)
    const starScreen = worldToScreen(target, starCam, vp)
    expect(starScreen.x).toBeCloseTo(leftInset + (vp.width - leftInset) * 0.5, 5)

    const planetCam = computeTieredFlyToCamera(target, 'planet', 0.3, ABSOLUTE_MIN_ZOOM, leftInset)
    const planetScreen = worldToScreen(target, planetCam, vp)
    expect(planetScreen.x).toBeCloseTo(leftInset + (vp.width - leftInset) * 0.5, 5)
  })

  describe('computeContextualFitCamera', () => {
    const vp = { width: 1200, height: 800 }
    const bounds = { minX: -1200, maxX: 1200, minY: -900, maxY: 900 }

    const universe = fromPartial<RenderUniverse>({
      bounds,
      systems: [
        { id: 1, boundingRadius: 320 },
        { id: 2, boundingRadius: 120 }
      ],
      stars: [
        { id: 'star-small', envelopeRadius: 80 },
        { id: 'star-huge', envelopeRadius: 1400 }
      ],
      gravityLinks: [
        { id: 'link-1', systemId: 1, sourceId: 'star-small', targetId: 'star-huge' },
        { id: 'link-small', systemId: 2, sourceId: 'star-small', targetId: 'star-huge' }
      ],
      planets: [{ id: 'planet-1' }],
      comets: [{ id: 'comet-1' }]
    })

    const positions: EvaluatedUniversePositions = {
      systems: new Map([
        [1, { x: 400, y: -200, coreAngle: 0 }],
        [2, { x: -300, y: 150, coreAngle: 0 }]
      ]),
      stars: new Map([
        ['star-small', { x: 100, y: 50 }],
        ['star-huge', { x: -500, y: 200 }]
      ]),
      planets: new Map([['planet-1', { x: 220, y: -90, angle: 0, radius: 14, spinAngle: 0 }]]),
      comets: new Map([['comet-1', { x: 900, y: 400, angle: 0, radius: 12, spinAngle: 0, tailAngle: 0 }]])
    }

    it('无聚焦目标时聚焦星系主体 AABB（不含外围彗星，含 leftInset），0 恒星库回退全宇宙包围盒', () => {
      // systems[1]: (400, -200) ± 320 -> x:[80, 720], y:[-520, 120]
      // systems[2]: (-300, 150) ± 120 -> x:[-420, -180], y:[30, 270]
      // 合并后外扩 SYSTEMS_FOCUS_MARGIN(40) -> [-460, 760] × [-560, 310]，不含位于 (900, 400) 的外围彗星
      const expectedSystemsBounds = { minX: -460, maxX: 760, minY: -560, maxY: 310 }
      expect(computeSystemsFocusBounds(universe, positions)).toEqual(expectedSystemsBounds)
      expect(computeContextualFitCamera(universe, null, positions, vp, ABSOLUTE_MIN_ZOOM, 0)).toEqual(
        computeFitViewCamera(expectedSystemsBounds, vp, DEFAULT_FIT_PADDING, 0)
      )
      expect(computeContextualFitCamera(universe, null, positions, vp, ABSOLUTE_MIN_ZOOM, 240)).toEqual(
        computeFitViewCamera(expectedSystemsBounds, vp, DEFAULT_FIT_PADDING, 240)
      )

      const cometsOnlyUniverse = { ...universe, systems: [], stars: [] }
      expect(computeSystemsFocusBounds(cometsOnlyUniverse, positions)).toEqual(bounds)
      expect(computeContextualFitCamera(cometsOnlyUniverse, null, positions, vp, ABSOLUTE_MIN_ZOOM, 0)).toEqual(
        computeFitViewCamera(bounds, vp, DEFAULT_FIT_PADDING, 0)
      )
    })

    it('聚焦恒星时按包络半径（下限 190）框选并将 zoom 钳制在 [0.45, 0.88]', () => {
      // 小包络恒星触发 190 半径下限与 0.88 缩放上限
      const smallCam = computeContextualFitCamera(
        universe,
        { kind: 'star', id: 'star-small' },
        positions,
        vp,
        ABSOLUTE_MIN_ZOOM,
        0
      )
      expect(smallCam.x).toBeCloseTo(100, 5)
      expect(smallCam.y).toBeCloseTo(50, 5)
      expect(smallCam.zoom).toBe(0.88)

      // 极大包络恒星触发 0.45 缩放下限
      const hugeCam = computeContextualFitCamera(
        universe,
        { kind: 'star', id: 'star-huge' },
        positions,
        vp,
        ABSOLUTE_MIN_ZOOM,
        0
      )
      expect(hugeCam.x).toBeCloseTo(-500, 5)
      expect(hugeCam.y).toBeCloseTo(200, 5)
      expect(hugeCam.zoom).toBe(0.45)
    })

    it('聚焦引力线时框选所属星系包围圆并将 zoom 上限钳制在 0.72', () => {
      const smallSysCam = computeContextualFitCamera(
        universe,
        { kind: 'gravityLink', id: 'link-small', sourceId: 'star-small', targetId: 'star-huge' },
        positions,
        vp,
        ABSOLUTE_MIN_ZOOM,
        0
      )
      expect(smallSysCam.x).toBeCloseTo(-300, 5)
      expect(smallSysCam.y).toBeCloseTo(150, 5)
      expect(smallSysCam.zoom).toBe(0.72)

      const normalSysCam = computeContextualFitCamera(
        universe,
        { kind: 'gravityLink', id: 'link-1', sourceId: 'star-small', targetId: 'star-huge' },
        positions,
        { width: 600, height: 500 },
        ABSOLUTE_MIN_ZOOM,
        0
      )
      expect(normalSysCam.x).toBeCloseTo(400, 5)
      expect(normalSysCam.y).toBeCloseTo(-200, 5)
      expect(normalSysCam.zoom).toBeLessThan(0.72)
    })

    it('聚焦恒星或引力线在 leftInset > 0 且 zoom 被钳制时仍将目标对齐到未遮挡区域水平中心', () => {
      const leftInset = 240
      const expectedScreenX = leftInset + (vp.width - leftInset) * 0.5

      const smallStarCam = computeContextualFitCamera(
        universe,
        { kind: 'star', id: 'star-small' },
        positions,
        vp,
        ABSOLUTE_MIN_ZOOM,
        leftInset
      )
      expect(smallStarCam.zoom).toBe(0.88)
      expect(worldToScreen({ x: 100, y: 50 }, smallStarCam, vp).x).toBeCloseTo(expectedScreenX, 5)

      const hugeStarCam = computeContextualFitCamera(
        universe,
        { kind: 'star', id: 'star-huge' },
        positions,
        vp,
        ABSOLUTE_MIN_ZOOM,
        leftInset
      )
      expect(hugeStarCam.zoom).toBe(0.45)
      expect(worldToScreen({ x: -500, y: 200 }, hugeStarCam, vp).x).toBeCloseTo(expectedScreenX, 5)

      const smallSysCam = computeContextualFitCamera(
        universe,
        { kind: 'gravityLink', id: 'link-small', sourceId: 'star-small', targetId: 'star-huge' },
        positions,
        vp,
        ABSOLUTE_MIN_ZOOM,
        leftInset
      )
      expect(smallSysCam.zoom).toBe(0.72)
      expect(worldToScreen({ x: -300, y: 150 }, smallSysCam, vp).x).toBeCloseTo(expectedScreenX, 5)
    })

    it('聚焦行星或彗星时走分级飞镜并尊重 leftInset', () => {
      const planetCam = computeContextualFitCamera(
        universe,
        { kind: 'planet', id: 'planet-1' },
        positions,
        vp,
        ABSOLUTE_MIN_ZOOM,
        240
      )
      expect(planetCam).toEqual(computeTieredFlyToCamera({ x: 220, y: -90 }, 'planet', 0.96, ABSOLUTE_MIN_ZOOM, 240))

      const cometCam = computeContextualFitCamera(
        universe,
        { kind: 'comet', id: 'comet-1' },
        positions,
        vp,
        ABSOLUTE_MIN_ZOOM,
        0
      )
      expect(cometCam).toEqual(computeTieredFlyToCamera({ x: 900, y: 400 }, 'comet', 0.96, ABSOLUTE_MIN_ZOOM, 0))
    })

    it('聚焦目标在当前宇宙或坐标中缺失时兜底回到星系主体视野', () => {
      const systemsBounds = computeSystemsFocusBounds(universe, positions)
      const fallbackCam = computeContextualFitCamera(
        universe,
        { kind: 'planet', id: 'missing-planet' },
        positions,
        vp,
        ABSOLUTE_MIN_ZOOM,
        120
      )
      expect(fallbackCam).toEqual(computeFitViewCamera(systemsBounds, vp, DEFAULT_FIT_PADDING, 120))
    })
  })
})
