import { describe, expect, it } from 'vite-plus/test'

import {
  ABSOLUTE_MIN_ZOOM,
  applyLeftInsetToCameraX,
  BASE_MIN_ZOOM,
  clampZoom,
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
    expect(clampZoom(0.001, 0.08)).toBe(0.08)
    expect(clampZoom(0.001, 0.005)).toBe(ABSOLUTE_MIN_ZOOM)
    expect(clampZoom(100, 0.08)).toBe(MAX_ZOOM)
  })

  it('computeMinZoom 随全宇宙包围盒动态下降并保持安全底线', () => {
    const smallBounds = { minX: -200, maxX: 200, minY: -200, maxY: 200 }
    const hugeBounds = { minX: -6000, maxX: 6000, minY: -6000, maxY: 6000 }
    const vp = { width: 1200, height: 800 }

    expect(computeMinZoom(smallBounds, vp)).toBe(BASE_MIN_ZOOM)
    const hugeMin = computeMinZoom(hugeBounds, vp)
    expect(hugeMin).toBeLessThan(BASE_MIN_ZOOM)
    expect(hugeMin).toBeGreaterThanOrEqual(ABSOLUTE_MIN_ZOOM)
  })

  it('computeFitViewCamera 完整框住全宇宙包围盒并置中', () => {
    const bounds = { minX: -1200, maxX: 1200, minY: -1200, maxY: 1200 }
    const cam = computeFitViewCamera(bounds, { width: 1200, height: 800 })
    expect(cam.x).toBeCloseTo(0, 5)
    expect(cam.y).toBeCloseTo(0, 5)
    expect(cam.zoom).toBeGreaterThan(ABSOLUTE_MIN_ZOOM)
    expect(cam.zoom).toBeLessThan(0.5)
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
})
