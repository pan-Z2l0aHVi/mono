import { describe, expect, it } from 'vite-plus/test'

import {
  clampZoom,
  computeFitViewCamera,
  computeFlyToCamera,
  computeVisibleBounds,
  MAX_ZOOM,
  MIN_ZOOM,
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

  it('clampZoom 限制缩放区间并兜底 NaN', () => {
    expect(clampZoom(0.01)).toBe(MIN_ZOOM)
    expect(clampZoom(100)).toBe(MAX_ZOOM)
    expect(clampZoom(Number.NaN)).toBe(1)
  })

  it('computeFitViewCamera 仅基于当前可见节点计算视口（忽略被隐藏的孤立节点）', () => {
    const nodes = [
      { x: 0, y: 0, radius: 18, isolated: false },
      { x: 200, y: 0, radius: 18, isolated: false },
      { x: 2000, y: 2000, radius: 15, isolated: true }
    ]
    const withIsolated = computeFitViewCamera(nodes, true, { width: 1000, height: 800 })
    const withoutIsolated = computeFitViewCamera(nodes, false, { width: 1000, height: 800 })

    expect(withoutIsolated.x).toBeCloseTo(100, 1)
    expect(withoutIsolated.y).toBeCloseTo(0, 1)
    expect(withoutIsolated.zoom).toBeGreaterThan(withIsolated.zoom)
    expect(computeVisibleBounds([{ x: 10, y: 10, radius: 12, isolated: true }], false)).toBeNull()
  })

  it('computeFlyToCamera 将目标置中并夹紧缩放倍率', () => {
    const cam = computeFlyToCamera({ x: 300, y: -150 }, 0.3)
    expect(cam.x).toBe(300)
    expect(cam.y).toBe(-150)
    expect(cam.zoom).toBeGreaterThanOrEqual(0.9)
  })
})
