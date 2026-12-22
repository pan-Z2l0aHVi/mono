import { hashString32, hashUnitByte } from './hash'
import { planetOrbitKey } from './kinematics'
import {
  computeMicroPlanetRingMetrics,
  computeSpiralStrokeMetrics,
  FOCUS_DIM_ALPHAS,
  MACRO_PLANET_CULL_MIN_DIAMETER_PX,
  SPIRAL_ARMS,
  SPIRAL_R0,
  spiralRadius,
  spiralTForRadius,
  type HighlightSets,
  type ViewWorldBounds
} from './metrics'
import { getKindColorSpec, getNodeColorSpec, hexToRgba, mixHex, type CanvasThemePalette } from './palette'
import type {
  EvaluatedUniversePositions,
  LodTier,
  MapTheme,
  RenderComet,
  RenderPlanet,
  RenderStar,
  RenderUniverse
} from './types'

export type ThumbnailLoader = (baseUrl: string, screenDiameter: number) => HTMLImageElement | null

function drawKindGlyph(ctx: CanvasRenderingContext2D, kind: string, x: number, y: number, r: number, color: string) {
  const s = r * 0.45
  ctx.save()
  ctx.strokeStyle = color
  ctx.fillStyle = color
  ctx.lineWidth = Math.max(1.2, r * 0.12)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  if (kind === 'image') {
    ctx.strokeRect(x - s, y - s * 0.8, s * 2, s * 1.6)
    ctx.beginPath()
    ctx.moveTo(x - s * 0.75, y + s * 0.55)
    ctx.lineTo(x - s * 0.15, y - s * 0.1)
    ctx.lineTo(x + s * 0.25, y + s * 0.25)
    ctx.lineTo(x + s * 0.75, y - s * 0.25)
    ctx.stroke()
  } else if (kind === 'video') {
    ctx.beginPath()
    ctx.moveTo(x - s * 0.55, y - s * 0.75)
    ctx.lineTo(x + s * 0.75, y)
    ctx.lineTo(x - s * 0.55, y + s * 0.75)
    ctx.closePath()
    ctx.fill()
  } else if (kind === 'audio') {
    ctx.beginPath()
    ctx.moveTo(x - s * 0.2, y + s * 0.5)
    ctx.lineTo(x - s * 0.2, y - s * 0.7)
    ctx.lineTo(x + s * 0.65, y - s * 0.5)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(x - s * 0.45, y + s * 0.5, s * 0.3, 0, Math.PI * 2)
    ctx.fill()
  } else if (kind === 'web') {
    ctx.beginPath()
    ctx.arc(x, y, s * 0.85, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(x - s * 0.85, y)
    ctx.lineTo(x + s * 0.85, y)
    ctx.stroke()
  } else {
    ctx.beginPath()
    ctx.moveTo(x - s * 0.65, y - s * 0.45)
    ctx.lineTo(x + s * 0.65, y - s * 0.45)
    ctx.moveTo(x - s * 0.65, y)
    ctx.lineTo(x + s * 0.65, y)
    ctx.moveTo(x - s * 0.65, y + s * 0.45)
    ctx.lineTo(x + s * 0.3, y + s * 0.45)
    ctx.stroke()
  }
  ctx.restore()
}

function drawPlanetMoonsLayer(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  planetId: string,
  ringColor: string,
  moonColor: string,
  t: number,
  zoom: number,
  layer: 'back' | 'front'
): void {
  if (r * zoom < 6.5) return
  const h = hashString32(planetId)
  // 有环带、0/1/2/3 颗卫星概率严格等分（各 0.2）：0=环带，1=0卫星，2=1卫星，3=2卫星，4=3卫星
  const bucket = h % 5
  const moonCount = bucket >= 2 ? bucket - 1 : 0
  if (moonCount === 0) return

  for (let m = 0; m < moonCount; m++) {
    const rx = r * (1.36 + m * 0.22) + hashUnitByte(h, (m * 8) % 24) * r * 0.1
    const ry = rx * (0.42 + hashUnitByte(h, (m * 7 + 3) % 24) * 0.48)
    const orbitTilt = hashUnitByte(h, (m * 11 + 5) % 24) * Math.PI
    const dir = (h & (1 << (m + 1))) === 0 ? 1 : -1
    const moonSpeed = dir * (0.75 + hashUnitByte(h, (m * 6 + 4) % 24) * 0.9)
    const moonAngle = (m * Math.PI * 2) / moonCount + hashUnitByte(h, 4) * Math.PI + moonSpeed * t
    const isFront = Math.sin(moonAngle) >= 0

    // 轨道按前后半弧分层绘制：背面弧 (π..2π) 在行星之后，正面弧 (0..π) 在行星之前
    ctx.save()
    ctx.strokeStyle = ringColor
    ctx.globalAlpha *= layer === 'front' ? 0.22 : 0.11
    ctx.lineWidth = 0.6
    ctx.setLineDash([2.2, 3.2])
    ctx.beginPath()
    ctx.ellipse(x, y, rx, ry, orbitTilt, layer === 'back' ? Math.PI : 0, layer === 'back' ? Math.PI * 2 : Math.PI)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.restore()

    if ((layer === 'front') !== isFront) continue

    const lx = Math.cos(moonAngle) * rx
    const ly = Math.sin(moonAngle) * ry
    const cosT = Math.cos(orbitTilt)
    const sinT = Math.sin(orbitTilt)
    const mx = x + lx * cosT - ly * sinT
    const my = y + lx * sinT + ly * cosT
    const moonR = Math.max(1.4, r * (0.13 - m * 0.01))

    ctx.save()
    ctx.fillStyle = moonColor
    ctx.beginPath()
    ctx.arc(mx, my, moonR, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = 'rgba(255, 255, 255, 0.42)'
    ctx.beginPath()
    ctx.arc(mx - moonR * 0.26, my - moonR * 0.26, moonR * 0.4, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = ringColor
    ctx.globalAlpha *= 0.68
    ctx.lineWidth = 0.55
    ctx.beginPath()
    ctx.arc(mx, my, moonR, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }
}

function drawPlanetRingHalf(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  h: number,
  ringColor: string,
  layer: 'back' | 'front'
): void {
  // 真实透视倾角土星环：背面半环 (π..2π) 落在行星背后，正面半环 (0..π) 优雅环绕行星前方
  const tilt = (hashUnitByte(h, 8) - 0.5) * Math.PI * 0.65
  const outerR = r * (1.82 + hashUnitByte(h, 16) * 0.14)
  const innerR = r * 1.24
  const aspect = 0.34 + hashUnitByte(h, 24) * 0.14
  const startA = layer === 'back' ? Math.PI : 0
  const endA = layer === 'back' ? Math.PI * 2 : Math.PI

  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(tilt)
  ctx.scale(1, aspect)

  if (typeof ctx.createRadialGradient === 'function') {
    const grad = ctx.createRadialGradient(0, 0, innerR, 0, 0, outerR)
    grad.addColorStop(0, 'rgba(255, 255, 255, 0)')
    grad.addColorStop(0.1, hexToRgba(ringColor, 0.25))
    grad.addColorStop(0.28, hexToRgba(ringColor, 0.72))
    grad.addColorStop(0.48, hexToRgba(ringColor, 0.6))
    // 卡西尼环缝
    grad.addColorStop(0.55, 'rgba(255, 255, 255, 0)')
    grad.addColorStop(0.61, 'rgba(255, 255, 255, 0)')
    // 外 A 环
    grad.addColorStop(0.68, hexToRgba(ringColor, 0.48))
    grad.addColorStop(0.86, hexToRgba(ringColor, 0.3))
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)')

    ctx.globalAlpha *= layer === 'front' ? 0.68 : 0.4
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.arc(0, 0, outerR, startA, endA)
    ctx.arc(0, 0, innerR, endA, startA, true)
    ctx.closePath()
    ctx.fill()

    ctx.globalAlpha *= 0.75
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.36)'
    ctx.lineWidth = Math.max(0.8, (outerR - innerR) * 0.09)
    ctx.beginPath()
    ctx.arc(0, 0, innerR + (outerR - innerR) * 0.32, startA, endA)
    ctx.stroke()
  } else {
    ctx.strokeStyle = ringColor
    ctx.globalAlpha *= layer === 'front' ? 0.5 : 0.3
    ctx.lineWidth = Math.max(1.4, r * 0.15)
    ctx.beginPath()
    ctx.arc(0, 0, (innerR + outerR) * 0.5, startA, endA)
    ctx.stroke()
  }
  ctx.restore()
}

function drawPlanetDecorBack(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  planetId: string,
  ringColor: string,
  moonColor: string,
  t: number,
  zoom: number
): void {
  if (r * zoom < 5) return
  const h = hashString32(planetId)
  if (h % 5 === 0) {
    drawPlanetRingHalf(ctx, x, y, r, h, ringColor, 'back')
    return
  }

  drawPlanetMoonsLayer(ctx, x, y, r, planetId, ringColor, moonColor, t, zoom, 'back')
}

function drawPlanetDecorFront(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  planetId: string,
  ringColor: string,
  moonColor: string,
  t: number,
  zoom: number
): void {
  if (r * zoom < 5) return
  const h = hashString32(planetId)
  if (h % 5 === 0) {
    drawPlanetRingHalf(ctx, x, y, r, h, ringColor, 'front')
    return
  }
  drawPlanetMoonsLayer(ctx, x, y, r, planetId, ringColor, moonColor, t, zoom, 'front')
}

function drawPlanetShadingOverlay(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  zoom: number,
  lightAngle = -Math.PI * 0.75,
  atmosphereColor?: string
): void {
  if (r * zoom < 4.5 || typeof ctx.createRadialGradient !== 'function') return
  // 球面立体明暗（受光面朝向宿主恒星 → 晨昏线深影）+ 克制向光面大气亮弧
  const lx = x + Math.cos(lightAngle) * r * 0.42
  const ly = y + Math.sin(lightAngle) * r * 0.42
  const shade = ctx.createRadialGradient(lx, ly, r * 0.08, x, y, r * 1.04)
  shade.addColorStop(0, 'rgba(255, 255, 255, 0.30)')
  shade.addColorStop(0.44, 'rgba(255, 255, 255, 0.03)')
  shade.addColorStop(0.76, 'rgba(0, 0, 0, 0.18)')
  shade.addColorStop(1, 'rgba(0, 0, 0, 0.46)')
  ctx.fillStyle = shade
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()

  ctx.save()
  ctx.strokeStyle = atmosphereColor ? hexToRgba(atmosphereColor, 0.55) : 'rgba(255, 255, 255, 0.42)'
  ctx.lineWidth = Math.max(0.75, r * 0.07)
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.arc(x, y, r - ctx.lineWidth * 0.5, lightAngle - 0.95, lightAngle + 0.95)
  ctx.stroke()
  ctx.restore()
}

function drawSpinSurfaceDetail(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  spinAngle: number,
  zoom: number,
  bodyId = ''
): void {
  if (r * zoom < 4) return
  const h = bodyId ? hashString32(bodyId) : 0
  ctx.save()
  ctx.translate(x, y)
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.clip()
  ctx.rotate(spinAngle)

  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)'
  ctx.beginPath()
  ctx.arc(r * 0.32, -r * 0.24, r * 0.2, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = 'rgba(0, 0, 0, 0.15)'
  ctx.beginPath()
  ctx.arc(-r * 0.28, r * 0.26, r * 0.16, 0, Math.PI * 2)
  ctx.fill()

  if ((h & 3) === 1 && r * zoom >= 6.5) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)'
    ctx.lineWidth = Math.max(0.9, r * 0.12)
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(-r * 0.76, -r * 0.14)
    ctx.quadraticCurveTo(0, r * 0.05, r * 0.76, -r * 0.14)
    ctx.stroke()

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)'
    ctx.lineWidth = Math.max(0.7, r * 0.08)
    ctx.beginPath()
    ctx.moveTo(-r * 0.7, r * 0.22)
    ctx.quadraticCurveTo(0, r * 0.32, r * 0.7, r * 0.22)
    ctx.stroke()
  }
  ctx.restore()
}

function drawPlanetPieDisc(
  ctx: CanvasRenderingContext2D,
  theme: MapTheme,
  x: number,
  y: number,
  r: number,
  starIds: readonly string[],
  starById: ReadonlyMap<string, RenderStar>,
  zoom: number,
  spinAngle = 0,
  showShading = true,
  planetId = '',
  lightAngle = -Math.PI * 0.75
): void {
  if (starIds.length <= 1) {
    const st = starIds[0] ? starById.get(starIds[0]) : undefined
    const spec = getNodeColorSpec(theme, st?.color)
    ctx.fillStyle = spec.fill
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
    if (showShading) {
      drawSpinSurfaceDetail(ctx, x, y, r, spinAngle, zoom, planetId)
      drawPlanetShadingOverlay(ctx, x, y, r, zoom, lightAngle, spec.ring)
    }
    return
  }

  const stepA = (Math.PI * 2) / starIds.length
  const overlap = 0.014
  for (let i = 0; i < starIds.length; i++) {
    const st = starById.get(starIds[i])
    const spec = getNodeColorSpec(theme, st?.color)
    const startA = -Math.PI * 0.5 + spinAngle + i * stepA
    const endA = startA + stepA + overlap
    ctx.fillStyle = spec.fill
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.arc(x, y, r, startA, endA)
    ctx.closePath()
    ctx.fill()
  }

  if (showShading) {
    drawPlanetShadingOverlay(ctx, x, y, r, zoom, lightAngle)
  }
}

function drawResourceDisc(
  ctx: CanvasRenderingContext2D,
  theme: MapTheme,
  palette: CanvasThemePalette,
  x: number,
  y: number,
  r: number,
  kind: string,
  thumbnailUrl: string,
  available: boolean,
  lod: LodTier,
  zoom: number,
  getOrRequestThumbnail: ThumbnailLoader,
  cutoutRadius = r + 2.0,
  spinAngle = 0,
  drawOuterCutout = true,
  overrideColor?: { fill: string; fg: string }
): void {
  if (drawOuterCutout && cutoutRadius > r) {
    ctx.fillStyle = palette.rimCutout
    ctx.beginPath()
    ctx.arc(x, y, cutoutRadius, 0, Math.PI * 2)
    ctx.fill()
  }

  const thumb = lod === 'micro' && thumbnailUrl ? getOrRequestThumbnail(thumbnailUrl, r * 2 * zoom) : null
  if (thumb && thumb.naturalWidth > 0 && thumb.naturalHeight > 0) {
    ctx.save()
    ctx.translate(x, y)
    ctx.beginPath()
    ctx.arc(0, 0, r, 0, Math.PI * 2)
    ctx.clip()
    if (spinAngle !== 0) ctx.rotate(spinAngle)
    const iw = thumb.naturalWidth
    const ih = thumb.naturalHeight
    const scale = Math.max((r * 2) / iw, (r * 2) / ih)
    const dw = iw * scale
    const dh = ih * scale
    ctx.drawImage(thumb, -dw * 0.5, -dh * 0.5, dw, dh)
    if (!available) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.42)'
      ctx.fillRect(-r, -r, r * 2, r * 2)
    }
    ctx.restore()
    return
  }

  const kindSpec = overrideColor ?? getKindColorSpec(theme, kind)
  ctx.fillStyle = kindSpec.fill
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()

  if (lod === 'micro' || r * zoom >= 10) {
    ctx.save()
    ctx.translate(x, y)
    if (spinAngle !== 0) ctx.rotate(spinAngle)
    drawKindGlyph(ctx, kind, 0, 0, r, kindSpec.fg)
    ctx.restore()
  } else {
    drawSpinSurfaceDetail(ctx, x, y, r, spinAngle, zoom)
  }
}

function mix32(x: number): number {
  let h = x | 0
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return (h ^ (h >>> 16)) >>> 0
}

function computeViewPolarRadiusRange(viewBounds: ViewWorldBounds): { minR: number; maxR: number } {
  const { minX, maxX, minY, maxY } = viewBounds
  const clampedX = Math.max(minX, Math.min(0, maxX))
  const clampedY = Math.max(minY, Math.min(0, maxY))
  const minR = Math.hypot(clampedX, clampedY)
  const maxR = Math.max(Math.hypot(minX, minY), Math.hypot(maxX, minY), Math.hypot(minX, maxY), Math.hypot(maxX, maxY))
  return { minR, maxR }
}

/**
 * 1. 扁平抽象银河系：与恒星排布共享同一混合对数-阿基米德大螺线，
 *    保持克制扁平双层星云带（零光污染），悬臂更宽阔且所有恒星紧邻悬臂分布，支持无限扩展。
 */
export function drawSpiralBackground(
  ctx: CanvasRenderingContext2D,
  theme: MapTheme,
  palette: CanvasThemePalette,
  universe: RenderUniverse,
  zoom: number,
  masterTime: number,
  galacticPauseOffset: number,
  hasActiveHighlight: boolean,
  viewBounds: ViewWorldBounds
): void {
  if (universe.systems.length === 0) return

  const safeZoom = Math.max(0.02, zoom)
  const rot = (masterTime - galacticPauseOffset) * universe.galacticAngularSpeed
  const targetOuterR = Math.max(
    universe.systemsEnvelopeRadius * 1.18,
    universe.systemsEnvelopeRadius + 380,
    SPIRAL_R0 * 2.2
  )
  const maxRenderT = spiralTForRadius(targetOuterR)
  const spiralMetrics = computeSpiralStrokeMetrics(targetOuterR)
  const { minR: viewMinR, maxR: viewMaxR } = computeViewPolarRadiusRange(viewBounds)
  const bandPad = spiralMetrics.bandWorldWidth * 1.35

  ctx.save()
  if (hasActiveHighlight) ctx.globalAlpha = FOCUS_DIM_ALPHAS.spiral

  // 银心克制扁平微光核（沿用 palette.swirlBand 极低透明度，无光污染）
  const coreGlowR = SPIRAL_R0 * 1.35
  if (typeof ctx.createRadialGradient === 'function' && viewMinR <= coreGlowR + 40) {
    const coreGlow = ctx.createRadialGradient(0, 0, 0, 0, 0, coreGlowR)
    coreGlow.addColorStop(0, palette.swirlBand)
    coreGlow.addColorStop(0.45, palette.swirlBand)
    coreGlow.addColorStop(1, 'rgba(255, 255, 255, 0)')
    ctx.fillStyle = coreGlow
    ctx.beginPath()
    ctx.arc(0, 0, coreGlowR, 0, Math.PI * 2)
    ctx.fill()
  }

  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const startR = spiralRadius(spiralMetrics.minT)
  const endR = spiralRadius(maxRenderT)
  const swirlFade = theme === 'dark' ? 'rgba(148, 168, 232, 0)' : 'rgba(112, 126, 168, 0)'
  let armStroke: string | CanvasGradient = palette.swirlBand
  if (typeof ctx.createRadialGradient === 'function' && endR > startR) {
    const grad = ctx.createRadialGradient(0, 0, startR, 0, 0, endR)
    grad.addColorStop(0, swirlFade)
    grad.addColorStop(0.14, palette.swirlBand)
    grad.addColorStop(0.74, palette.swirlBand)
    grad.addColorStop(1, swirlFade)
    armStroke = grad
  }

  // 极半径裁剪 + 自适应步长，无限星系规模下保持 O(1) 绘制
  const tStart = Math.max(
    spiralMetrics.minT,
    viewMinR > bandPad ? spiralTForRadius(viewMinR - bandPad) : spiralMetrics.minT
  )
  const tEnd = Math.min(maxRenderT, spiralTForRadius(viewMaxR + bandPad))
  const visibleTSpan = tEnd - tStart

  if (visibleTSpan > 1e-4) {
    const minStep = visibleTSpan / 360
    for (let arm = 0; arm < SPIRAL_ARMS; arm++) {
      const baseAng = (arm * 2 * Math.PI) / SPIRAL_ARMS + rot
      ctx.beginPath()
      let t = tStart
      let first = true
      while (t <= tEnd) {
        const r = spiralRadius(t)
        const ang = baseAng + t
        const x = Math.cos(ang) * r
        const y = Math.sin(ang) * r
        if (first) {
          ctx.moveTo(x, y)
          first = false
        } else {
          ctx.lineTo(x, y)
        }
        if (t >= tEnd) break
        const adaptiveDt = Math.max(0.002, Math.min(0.05, 18 / (Math.max(r, 1) * safeZoom)))
        const step = Math.max(minStep, adaptiveDt)
        t = Math.min(tEnd, t + step)
      }
      // 保持原有扁平抽象双层星云带，但悬臂明显更宽阔、与恒星星系紧密呼应
      ctx.strokeStyle = armStroke
      ctx.lineWidth = spiralMetrics.bandWorldWidth * 2.2
      ctx.stroke()

      ctx.lineWidth = spiralMetrics.bandWorldWidth * 0.9
      ctx.stroke()
    }
  }

  // 沿宽阔旋臂散布的克制微尘星点（纯整数 mix32 零 GC，径向 + 切向双缩放抽稀）
  const dustAlpha = hasActiveHighlight ? 0.04 : 0.14
  ctx.fillStyle = theme === 'dark' ? `rgba(210, 224, 255, ${dustAlpha})` : `rgba(112, 126, 168, ${dustAlpha})`
  ctx.beginPath()

  const RING_STEP = 220
  const ringStride = Math.max(1, Math.ceil(16 / (RING_STEP * safeZoom)))
  const arcStep = Math.max(200, 16 / safeZoom)
  const dustMinR = Math.max(120, viewMinR - bandPad)
  const dustMaxR = Math.min(targetOuterR * 1.02, viewMaxR + bandPad)
  const startRing = Math.max(1, Math.floor(dustMinR / (RING_STEP * ringStride)) * ringStride)
  const endRing = Math.floor(dustMaxR / RING_STEP)
  const screenDotBase = 1 / safeZoom

  for (let ringIdx = startRing; ringIdx <= endRing; ringIdx += ringStride) {
    const ringR = ringIdx * RING_STEP
    const tAtR = spiralTForRadius(ringR)
    const corridorArc = spiralMetrics.bandWorldWidth * 1.6
    const dotsPerArm = Math.max(1, Math.floor(corridorArc / arcStep))
    const halfAngSpan = Math.min(Math.PI * 0.42, (spiralMetrics.bandWorldWidth * 0.95) / Math.max(ringR, 180))

    for (let arm = 0; arm < SPIRAL_ARMS; arm++) {
      const armCenterAng = (arm * 2 * Math.PI) / SPIRAL_ARMS + rot + tAtR
      for (let k = 0; k < dotsPerArm; k++) {
        const seed = ((ringIdx * 73856093) ^ (arm * 19349663) ^ (k * 83492791)) | 0
        const h = mix32(seed)
        const uRad = ((h & 0xff) / 255 - 0.5) * RING_STEP * 0.85
        const uAng = (((h >>> 8) & 0xff) / 255 - 0.5) * 2 * halfAngSpan
        const r = Math.max(80, ringR + uRad)
        const ang = armCenterAng + uAng
        const dx = Math.cos(ang) * r
        const dy = Math.sin(ang) * r
        if (dx < viewBounds.minX || dx > viewBounds.maxX || dy < viewBounds.minY || dy > viewBounds.maxY) continue
        const screenDotR = Math.max(0.85, Math.min(2.1, 0.95 + (((h >>> 24) & 0xff) / 255) * 1.05))
        const dotR = screenDotR * screenDotBase
        ctx.moveTo(dx + dotR, dy)
        ctx.arc(dx, dy, dotR, 0, Math.PI * 2)
      }
    }
  }
  ctx.fill()
  ctx.restore()
}

/**
 * 1.5 高亮彗星大椭圆轨道（仅 hover/focus 彗星时在全 LOD 显现；单路径精密微辉+锐利虚线）。
 */
export function drawHighlightedCometOrbits(
  ctx: CanvasRenderingContext2D,
  palette: CanvasThemePalette,
  universe: RenderUniverse,
  zoom: number,
  focusAlpha: number,
  highlightedCometOrbits: ReadonlySet<string>
): void {
  if (highlightedCometOrbits.size === 0) return

  ctx.save()
  const zoomScale = Math.max(0.25, zoom)
  const baseAlpha = 0.55 + 0.45 * focusAlpha
  const coreWidth = 1.35 / zoomScale
  ctx.lineCap = 'round'

  for (const cm of universe.comets) {
    if (!highlightedCometOrbits.has(cm.id)) continue
    if (cm.orbit.semiMajor <= 0 || cm.orbit.semiMinor <= 0) continue
    const cosR = Math.cos(cm.orbit.rotation)
    const sinR = Math.sin(cm.orbit.rotation)
    const cx = cm.orbit.focusShift * cosR
    const cy = cm.orbit.focusShift * sinR

    // 保持每个高亮彗星轨道仅调用 1 次 ctx.ellipse（以 orbitHighlight 记录路径）
    ctx.strokeStyle = palette.orbitHighlight
    ctx.beginPath()
    ctx.ellipse(cx, cy, cm.orbit.semiMajor, cm.orbit.semiMinor, cm.orbit.rotation, 0, Math.PI * 2)

    // Pass 1: 极克制紧贴外辉光
    ctx.setLineDash([])
    ctx.strokeStyle = palette.cometOrbitGlow
    ctx.globalAlpha = baseAlpha * 0.35
    ctx.lineWidth = coreWidth * 2.2
    ctx.stroke()

    // Pass 2: 精密天文虚线主轨
    ctx.setLineDash([6.5 / zoomScale, 5.5 / zoomScale])
    ctx.strokeStyle = palette.orbitHighlight
    ctx.globalAlpha = baseAlpha
    ctx.lineWidth = coreWidth
    ctx.stroke()
  }
  ctx.setLineDash([])
  ctx.restore()
}

/**
 * 2. 行星公转轨道（仅在 hover 对应节点或轨道自身时于中观/微观下展示，重合轨道去重；
 *    精密单路径微辉 + 随宿主恒星调和的方向渐隐细轨）。
 */
export function drawHighlightedPlanetOrbits(
  ctx: CanvasRenderingContext2D,
  theme: MapTheme,
  palette: CanvasThemePalette,
  universe: RenderUniverse,
  positions: EvaluatedUniversePositions,
  starById: ReadonlyMap<string, RenderStar>,
  zoom: number,
  lod: LodTier,
  focusAlpha: number,
  hl: HighlightSets,
  hoveredOrbitPlanetId: string | null | undefined,
  sysClockKeyById: ReadonlyMap<number, string>
): void {
  if (lod === 'macro' || hl.highlightedOrbits.size === 0) return

  const orbitGeomKey = (pl: RenderPlanet): string => planetOrbitKey(pl, sysClockKeyById.get(pl.systemId))

  ctx.save()
  const baseAlpha = hoveredOrbitPlanetId && !hl.hasActive ? 0.78 : 0.58 + 0.42 * focusAlpha
  const coreWidth = 1.35 / Math.max(0.45, Math.sqrt(zoom))
  ctx.lineCap = 'round'

  const drawnHlOrbits = new Set<string>()
  for (const pl of universe.planets) {
    if (!hl.highlightedOrbits.has(pl.id)) continue
    const key = orbitGeomKey(pl)
    if (drawnHlOrbits.has(key)) continue
    drawnHlOrbits.add(key)

    const cosR = Math.cos(pl.orbit.rotation)
    const sinR = Math.sin(pl.orbit.rotation)
    let cx = 0
    let cy = 0
    if (pl.shared) {
      const sp = positions.systems.get(pl.systemId)
      if (!sp) continue
      cx = sp.x
      cy = sp.y
    } else {
      const starId = pl.starIds[0]
      const sp = starId ? positions.stars.get(starId) : undefined
      if (!sp) continue
      cx = sp.x + pl.orbit.focusShift * cosR
      cy = sp.y + pl.orbit.focusShift * sinR
    }

    const hostStar = pl.starIds[0] ? starById.get(pl.starIds[0]) : undefined
    const hostSpec = hostStar ? getNodeColorSpec(theme, hostStar.color) : null
    const glowStroke = hostSpec ? hexToRgba(hostSpec.fill, theme === 'dark' ? 0.14 : 0.11) : palette.orbitGlow

    const plPos = positions.planets.get(pl.id)
    let coreStroke: string | CanvasGradient = hostSpec
      ? hexToRgba(theme === 'dark' ? hostSpec.ring : hostSpec.stroke, theme === 'dark' ? 0.78 : 0.68)
      : palette.orbitHighlight
    if (plPos && typeof ctx.createLinearGradient === 'function') {
      const oppositeX = cx * 2 - plPos.x
      const oppositeY = cy * 2 - plPos.y
      const grad = ctx.createLinearGradient(plPos.x, plPos.y, oppositeX, oppositeY)
      const brightColor = hostSpec
        ? hexToRgba(theme === 'dark' ? hostSpec.ring : hostSpec.stroke, theme === 'dark' ? 0.9 : 0.8)
        : palette.orbitHighlight
      const midColor = hostSpec ? hexToRgba(hostSpec.fill, theme === 'dark' ? 0.5 : 0.42) : palette.orbitHighlight
      const farColor = hostSpec
        ? hexToRgba(hostSpec.fill, theme === 'dark' ? 0.18 : 0.15)
        : hexToRgba(theme === 'dark' ? '#8abaff' : '#3b71e8', 0.18)
      grad.addColorStop(0, brightColor)
      grad.addColorStop(0.42, midColor)
      grad.addColorStop(1, farColor)
      coreStroke = grad
    }

    // 保持每条去重轨道仅调用 1 次 ctx.ellipse（以 orbitHighlight 记录路径）
    ctx.strokeStyle = palette.orbitHighlight
    ctx.beginPath()
    ctx.ellipse(cx, cy, pl.orbit.semiMajor, pl.orbit.semiMinor, pl.orbit.rotation, 0, Math.PI * 2)

    // Pass 1: 紧贴克制的微辉光
    ctx.setLineDash([])
    ctx.strokeStyle = glowStroke
    ctx.globalAlpha = baseAlpha * 0.42
    ctx.lineWidth = coreWidth * 2.2
    ctx.stroke()

    // Pass 2: 锐利核心轨道线
    ctx.setLineDash(pl.shared ? [5, 5] : [])
    ctx.strokeStyle = coreStroke
    ctx.globalAlpha = baseAlpha
    ctx.lineWidth = coreWidth
    ctx.stroke()
  }
  ctx.setLineDash([])
  ctx.restore()
}

/**
 * 4. 引力线（GravityLinks）：克制精密的星宿连线，常态低饱和双端星色细丝，高亮态锐利清晰连桥。
 */
export function drawGravityLinks(
  ctx: CanvasRenderingContext2D,
  theme: MapTheme,
  palette: CanvasThemePalette,
  universe: RenderUniverse,
  positions: EvaluatedUniversePositions,
  starById: ReadonlyMap<string, RenderStar>,
  zoom: number,
  lod: LodTier,
  focusAlpha: number,
  hl: HighlightSets,
  visibleSystemIds: ReadonlySet<number>
): void {
  ctx.save()
  ctx.lineCap = 'round'
  const idleLinkWidth =
    (lod === 'macro' ? 1.0 : 0.8) / (lod === 'macro' ? Math.max(0.22, zoom) : Math.max(0.6, Math.sqrt(zoom)))

  const idleLinks = universe.gravityLinks.filter(
    link => visibleSystemIds.has(link.systemId) && !hl.highlightedLinks.has(link.id)
  )

  if (idleLinks.length > 0) {
    if (!hl.hasActive && idleLinks.length <= 96 && typeof ctx.createLinearGradient === 'function') {
      const endAlpha = lod === 'macro' ? (theme === 'dark' ? 0.24 : 0.22) : theme === 'dark' ? 0.19 : 0.18
      const midAlpha = lod === 'macro' ? (theme === 'dark' ? 0.11 : 0.1) : theme === 'dark' ? 0.08 : 0.08
      const midColor = theme === 'dark' ? `rgba(216, 218, 226, ${midAlpha})` : `rgba(116, 120, 134, ${midAlpha})`
      for (const link of idleLinks) {
        const a = positions.stars.get(link.sourceId)
        const b = positions.stars.get(link.targetId)
        if (!a || !b) continue
        const starA = starById.get(link.sourceId)
        const starB = starById.get(link.targetId)
        const specA = getNodeColorSpec(theme, starA?.color)
        const specB = getNodeColorSpec(theme, starB?.color)
        const grad = ctx.createLinearGradient(a.x, a.y, b.x, b.y)
        grad.addColorStop(0, hexToRgba(specA.fill, endAlpha))
        grad.addColorStop(0.5, midColor)
        grad.addColorStop(1, hexToRgba(specB.fill, endAlpha))
        ctx.strokeStyle = grad
        ctx.lineWidth = idleLinkWidth * Math.min(1.35, 0.9 + Math.log1p(link.weight) * 0.18)
        ctx.beginPath()
        ctx.moveTo(a.x, a.y)
        ctx.lineTo(b.x, b.y)
        ctx.stroke()
      }
    } else {
      ctx.strokeStyle = hl.hasActive ? palette.gravityDim : lod === 'macro' ? palette.gravityMacro : palette.gravityMeso
      if (hl.hasActive) ctx.globalAlpha = FOCUS_DIM_ALPHAS.gravity
      ctx.lineWidth = idleLinkWidth
      ctx.beginPath()
      for (const link of idleLinks) {
        const a = positions.stars.get(link.sourceId)
        const b = positions.stars.get(link.targetId)
        if (!a || !b) continue
        ctx.moveTo(a.x, a.y)
        ctx.lineTo(b.x, b.y)
      }
      ctx.stroke()
    }
  }

  if (hl.highlightedLinks.size > 0) {
    const hlAlpha = 0.65 + 0.35 * focusAlpha
    const coreW = idleLinkWidth * 1.45
    for (const link of universe.gravityLinks) {
      if (!hl.highlightedLinks.has(link.id)) continue
      const a = positions.stars.get(link.sourceId)
      const b = positions.stars.get(link.targetId)
      if (!a || !b) continue

      const starA = starById.get(link.sourceId)
      const starB = starById.get(link.targetId)
      const specA = getNodeColorSpec(theme, starA?.color)
      const specB = getNodeColorSpec(theme, starB?.color)

      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)

      // Pass 1: 极克制微光晕
      if (typeof ctx.createLinearGradient === 'function') {
        const glowGrad = ctx.createLinearGradient(a.x, a.y, b.x, b.y)
        glowGrad.addColorStop(0, hexToRgba(specA.fill, theme === 'dark' ? 0.18 : 0.14))
        glowGrad.addColorStop(0.5, palette.orbitGlow)
        glowGrad.addColorStop(1, hexToRgba(specB.fill, theme === 'dark' ? 0.18 : 0.14))
        ctx.strokeStyle = glowGrad
      } else {
        ctx.strokeStyle = palette.orbitGlow
      }
      ctx.lineWidth = coreW * 2.2
      ctx.globalAlpha = hlAlpha * 0.45
      ctx.stroke()

      // Pass 2: 锐利清晰星色细桥
      if (typeof ctx.createLinearGradient === 'function') {
        const coreGrad = ctx.createLinearGradient(a.x, a.y, b.x, b.y)
        coreGrad.addColorStop(0, theme === 'dark' ? specA.ring : specA.stroke)
        coreGrad.addColorStop(0.5, theme === 'dark' ? '#e8ebf4' : palette.orbitHighlight)
        coreGrad.addColorStop(1, theme === 'dark' ? specB.ring : specB.stroke)
        ctx.strokeStyle = coreGrad
      } else {
        ctx.strokeStyle = palette.orbitHighlight
      }
      ctx.lineWidth = coreW
      ctx.globalAlpha = hlAlpha
      ctx.stroke()
    }
    ctx.globalAlpha = 1
  }
  ctx.restore()
}

/**
 * 5. 彗星与行星绘制（三档 LOD 统一层级：普通彗星 → 行星 → 悬停/聚焦提权彗星）。
 */
export function drawCometsAndPlanets(
  ctx: CanvasRenderingContext2D,
  theme: MapTheme,
  palette: CanvasThemePalette,
  zoom: number,
  lod: LodTier,
  masterTime: number,
  visiblePlanets: readonly RenderPlanet[],
  visibleComets: readonly RenderComet[],
  starById: ReadonlyMap<string, RenderStar>,
  positions: EvaluatedUniversePositions,
  hl: HighlightSets,
  searchPreviewIds: ReadonlySet<string>,
  getOrRequestThumbnail: ThumbnailLoader
): void {
  const normalComets: RenderComet[] = []
  const promotedComets: RenderComet[] = []
  for (const cm of visibleComets) {
    if (hl.highlightedComets.has(cm.id)) promotedComets.push(cm)
    else normalComets.push(cm)
  }

  if (lod === 'macro') {
    const drawMacroCometBatch = (comets: readonly RenderComet[]) => {
      if (comets.length === 0) return
      const activeCometsByColor = new Map<string, Array<{ x: number; y: number; r: number }>>()
      const dimmedCometsByColor = new Map<string, Array<{ x: number; y: number; r: number }>>()
      const activeTails: Array<{ x1: number; y1: number; x2: number; y2: number; w: number }> = []
      const dimmedTails: Array<{ x1: number; y1: number; x2: number; y2: number; w: number }> = []
      const pushCometDot = (
        map: Map<string, Array<{ x: number; y: number; r: number }>>,
        fill: string,
        x: number,
        y: number,
        r: number
      ) => {
        let bucket = map.get(fill)
        if (!bucket) {
          bucket = []
          map.set(fill, bucket)
        }
        bucket.push({ x, y, r })
      }
      for (const cm of comets) {
        const isHl = hl.highlightedComets.has(cm.id)
        const isSearch = searchPreviewIds.has(cm.id)
        if (cm.radius * 2 * zoom < 1.5 && !isHl && !isSearch) continue
        const p = positions.comets.get(cm.id)
        if (!p) continue
        const drawR = Math.max(cm.radius, 1.8 / zoom)
        const isDimmed = hl.hasActive && !isHl && !isSearch
        const targetMap = isDimmed ? dimmedCometsByColor : activeCometsByColor
        pushCometDot(targetMap, palette.cometBody, p.x, p.y, drawR)

        const tailLen = Math.max(drawR * 5.2, 14 / zoom)
        const tailSeg = {
          x1: p.x,
          y1: p.y,
          x2: p.x + Math.cos(p.tailAngle) * tailLen,
          y2: p.y + Math.sin(p.tailAngle) * tailLen,
          w: Math.max(drawR * 0.85, 1.6 / zoom)
        }
        if (isDimmed) dimmedTails.push(tailSeg)
        else activeTails.push(tailSeg)
      }
      const flushCometTails = (
        tails: ReadonlyArray<{ x1: number; y1: number; x2: number; y2: number; w: number }>,
        alpha: number
      ) => {
        if (tails.length === 0) return
        ctx.save()
        ctx.globalAlpha = alpha
        const fadeEnd = theme === 'dark' ? 'rgba(180, 224, 255, 0)' : 'rgba(140, 200, 252, 0)'
        for (const t of tails) {
          const dx = t.x2 - t.x1
          const dy = t.y2 - t.y1
          const len = Math.hypot(dx, dy)
          if (len <= 1e-4) continue
          const nx = (-dy / len) * t.w * 0.68
          const ny = (dx / len) * t.w * 0.68
          if (typeof ctx.createLinearGradient === 'function') {
            const g = ctx.createLinearGradient(t.x1, t.y1, t.x2, t.y2)
            g.addColorStop(0, palette.cometIon)
            g.addColorStop(0.35, palette.cometTail)
            g.addColorStop(1, fadeEnd)
            ctx.fillStyle = g
          } else {
            ctx.fillStyle = palette.cometTail
          }
          ctx.beginPath()
          ctx.moveTo(t.x1 + nx, t.y1 + ny)
          ctx.lineTo(t.x2, t.y2)
          ctx.lineTo(t.x1 - nx, t.y1 - ny)
          ctx.closePath()
          ctx.fill()
        }
        ctx.restore()
      }
      const flushCometDots = (map: Map<string, Array<{ x: number; y: number; r: number }>>, alpha: number) => {
        if (map.size === 0) return
        ctx.save()
        ctx.globalAlpha = alpha
        for (const [fill, pts] of map) {
          ctx.fillStyle = fill
          ctx.beginPath()
          for (const pt of pts) {
            ctx.moveTo(pt.x + pt.r, pt.y)
            ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2)
          }
          ctx.fill()
        }
        ctx.restore()
      }
      flushCometTails(dimmedTails, FOCUS_DIM_ALPHAS.body)
      flushCometDots(dimmedCometsByColor, FOCUS_DIM_ALPHAS.body)
      flushCometTails(activeTails, 0.85)
      flushCometDots(activeCometsByColor, 0.92)
    }

    drawMacroCometBatch(normalComets)

    // 宏观 LOD：行星按公转父星绘制蛋糕图切分色盘，子像素普通行星自动跳过以保障大规模帧率
    for (const pl of visiblePlanets) {
      const isHl = hl.highlightedPlanets.has(pl.id)
      const isSearch = searchPreviewIds.has(pl.id)
      if (pl.radius * 2 * zoom < MACRO_PLANET_CULL_MIN_DIAMETER_PX && !isHl && !isSearch) continue
      const p = positions.planets.get(pl.id)
      if (!p) continue
      ctx.save()
      ctx.globalAlpha = hl.hasActive && !isHl && !isSearch ? FOCUS_DIM_ALPHAS.body : 0.94
      const drawR = pl.radius
      drawPlanetPieDisc(ctx, theme, p.x, p.y, drawR, pl.starIds, starById, zoom, p.spinAngle, false)
      if (isSearch) {
        ctx.strokeStyle = palette.searchRing
        ctx.lineWidth = 2.2 / Math.max(0.25, zoom)
        ctx.beginPath()
        ctx.arc(p.x, p.y, drawR + 4 / Math.max(0.25, zoom), 0, Math.PI * 2)
        ctx.stroke()
      }
      ctx.restore()
    }

    drawMacroCometBatch(promotedComets)
    return
  }

  const drawMesoMicroComet = (cm: RenderComet) => {
    const p = positions.comets.get(cm.id)
    if (!p) return
    const isHl = hl.highlightedComets.has(cm.id)
    const isSearch = searchPreviewIds.has(cm.id)
    const h = hashString32(cm.id)
    ctx.save()
    ctx.globalAlpha = hl.hasActive && !isHl && !isSearch ? FOCUS_DIM_ALPHAS.body : 1

    // 双尾流光彗尾（柔和微弧尘埃羽尾 + 笔直细锐离子脊）
    ctx.save()
    ctx.translate(p.x, p.y)
    ctx.rotate(p.tailAngle)
    const tailLen = cm.radius * 10.6
    const headHalfW = cm.radius * 0.92
    const midHalfW = cm.radius * 1.75
    const curveSign = (h & 1) === 0 ? 1 : -1
    const tailFade = theme === 'dark' ? 'rgba(186, 226, 255, 0)' : 'rgba(154, 210, 255, 0)'

    if (typeof ctx.createLinearGradient === 'function') {
      const dustGrad = ctx.createLinearGradient(0, 0, tailLen, 0)
      dustGrad.addColorStop(0, palette.cometTail)
      dustGrad.addColorStop(0.28, palette.cometTailSub)
      dustGrad.addColorStop(0.7, hexToRgba(palette.cometBody, 0.08))
      dustGrad.addColorStop(1, tailFade)
      ctx.fillStyle = dustGrad
    } else {
      ctx.fillStyle = palette.cometTail
    }
    ctx.beginPath()
    ctx.moveTo(0, -headHalfW)
    ctx.quadraticCurveTo(
      tailLen * 0.36,
      -midHalfW + curveSign * cm.radius * 0.25,
      tailLen,
      curveSign * cm.radius * 0.55
    )
    ctx.quadraticCurveTo(tailLen * 0.36, midHalfW + curveSign * cm.radius * 0.25, 0, headHalfW)
    ctx.closePath()
    ctx.fill()

    const ionLen = tailLen * 0.88
    const ionHeadW = cm.radius * 0.36
    const ionOffsetY = -curveSign * cm.radius * 0.3
    if (typeof ctx.createLinearGradient === 'function') {
      const ionGrad = ctx.createLinearGradient(0, 0, ionLen, ionOffsetY)
      ionGrad.addColorStop(0, palette.cometIon)
      ionGrad.addColorStop(0.38, palette.cometTail)
      ionGrad.addColorStop(1, tailFade)
      ctx.fillStyle = ionGrad
    } else {
      ctx.fillStyle = palette.cometIon
    }
    ctx.beginPath()
    ctx.moveTo(0, -ionHeadW)
    ctx.quadraticCurveTo(ionLen * 0.35, -ionHeadW * 0.7 + ionOffsetY * 0.35, ionLen, ionOffsetY)
    ctx.quadraticCurveTo(ionLen * 0.35, ionHeadW * 0.7 + ionOffsetY * 0.35, 0, ionHeadW)
    ctx.closePath()
    ctx.fill()

    if (cm.radius * zoom >= 5) {
      ctx.fillStyle = palette.cometIon
      for (let d = 0; d < 4; d++) {
        const frac = 0.2 + (d / 4) * 0.55 + hashUnitByte(h, (d * 5) % 24) * 0.08
        const sx = tailLen * frac
        const sy =
          (hashUnitByte(h, (d * 7 + 3) % 24) - 0.5) * cm.radius * (1.0 + frac * 1.2) +
          curveSign * frac * cm.radius * 0.35
        const sr = Math.max(0.65, cm.radius * (0.095 - frac * 0.05))
        ctx.globalAlpha = (1 - frac) * 0.5
        ctx.fillRect(sx - sr, sy - sr, sr * 2, sr * 2)
      }
    }
    ctx.restore()

    // 紧致克制的彗发
    if (typeof ctx.createRadialGradient === 'function') {
      const comaR = cm.radius * 1.55
      const comaGrad = ctx.createRadialGradient(p.x, p.y, cm.radius * 0.4, p.x, p.y, comaR)
      comaGrad.addColorStop(0, palette.cometTail)
      comaGrad.addColorStop(0.5, palette.cometTailSub)
      comaGrad.addColorStop(1, tailFade)
      ctx.fillStyle = comaGrad
      ctx.beginPath()
      ctx.arc(p.x, p.y, comaR, 0, Math.PI * 2)
      ctx.fill()
    }

    drawResourceDisc(
      ctx,
      theme,
      palette,
      p.x,
      p.y,
      cm.radius,
      cm.kind,
      cm.thumbnailUrl,
      cm.available,
      lod,
      zoom,
      getOrRequestThumbnail,
      cm.radius + 2.0,
      p.spinAngle,
      true,
      { fill: palette.cometBody, fg: palette.cometBodyFg }
    )

    ctx.strokeStyle = isSearch ? palette.searchRing : palette.cometRim
    ctx.lineWidth = isHl || isSearch ? 2.2 : 1.6
    ctx.beginPath()
    ctx.arc(p.x, p.y, cm.radius + 0.5, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }

  for (const cm of normalComets) {
    drawMesoMicroComet(cm)
  }

  for (const pl of visiblePlanets) {
    const p = positions.planets.get(pl.id)
    if (!p) continue
    const isHl = hl.highlightedPlanets.has(pl.id)
    const isSearch = searchPreviewIds.has(pl.id)
    ctx.save()
    ctx.globalAlpha = hl.hasActive && !isHl && !isSearch ? FOCUS_DIM_ALPHAS.body : 1

    const firstStar = pl.starIds[0] ? starById.get(pl.starIds[0]) : undefined
    const primarySpec = getNodeColorSpec(theme, firstStar?.color)
    const decorVisualR =
      lod === 'micro'
        ? computeMicroPlanetRingMetrics(pl.radius, pl.shared && pl.starIds.length >= 2, isHl || isSearch).outerRadius
        : pl.radius

    drawPlanetDecorBack(ctx, p.x, p.y, decorVisualR, pl.id, primarySpec.stroke, primarySpec.fillSoft, masterTime, zoom)

    if (lod !== 'micro') {
      const lightOrigin = pl.shared
        ? positions.systems.get(pl.systemId)
        : pl.starIds[0]
          ? positions.stars.get(pl.starIds[0])
          : undefined
      const lightAngle = lightOrigin ? Math.atan2(lightOrigin.y - p.y, lightOrigin.x - p.x) : -Math.PI * 0.75
      drawPlanetPieDisc(
        ctx,
        theme,
        p.x,
        p.y,
        pl.radius,
        pl.starIds,
        starById,
        zoom,
        p.spinAngle,
        true,
        pl.id,
        lightAngle
      )

      if (isSearch) {
        ctx.strokeStyle = palette.searchRing
        ctx.lineWidth = 2.2 / Math.max(0.5, zoom)
        ctx.beginPath()
        ctx.arc(p.x, p.y, pl.radius + 5 / Math.max(0.5, zoom), 0, Math.PI * 2)
        ctx.stroke()
      }
    } else {
      const ring = computeMicroPlanetRingMetrics(pl.radius, pl.shared && pl.starIds.length >= 2, isHl || isSearch)
      drawResourceDisc(
        ctx,
        theme,
        palette,
        p.x,
        p.y,
        ring.thumbnailRadius + 0.45,
        pl.kind,
        pl.thumbnailUrl,
        pl.available,
        lod,
        zoom,
        getOrRequestThumbnail,
        ring.outerRadius,
        p.spinAngle,
        false
      )

      if (pl.shared && pl.starIds.length >= 2) {
        const stepA = (Math.PI * 2) / pl.starIds.length
        const seamOverlap = 0.008
        ctx.lineWidth = ring.ringWidth
        ctx.lineCap = 'butt'
        for (let i = 0; i < pl.starIds.length; i++) {
          const st = starById.get(pl.starIds[i])
          const spec = getNodeColorSpec(theme, st?.color)
          const startA = -Math.PI * 0.5 + p.spinAngle + i * stepA
          const endA = -Math.PI * 0.5 + p.spinAngle + (i + 1) * stepA + seamOverlap
          ctx.strokeStyle = spec.fill
          ctx.beginPath()
          ctx.arc(p.x, p.y, ring.ringRadius, startA, endA)
          ctx.stroke()
        }
      } else {
        const st = pl.starIds[0] ? starById.get(pl.starIds[0]) : undefined
        const spec = getNodeColorSpec(theme, st?.color)
        ctx.strokeStyle = isSearch ? palette.searchRing : spec.fill
        ctx.lineWidth = ring.ringWidth
        ctx.beginPath()
        ctx.arc(p.x, p.y, ring.ringRadius, 0, Math.PI * 2)
        ctx.stroke()
      }

      if (isSearch) {
        ctx.strokeStyle = palette.searchRing
        ctx.lineWidth = 2.2 / Math.max(0.5, zoom)
        ctx.beginPath()
        ctx.arc(p.x, p.y, ring.outerRadius + 3.5 / Math.max(0.5, zoom), 0, Math.PI * 2)
        ctx.stroke()
      }
    }

    drawPlanetDecorFront(ctx, p.x, p.y, decorVisualR, pl.id, primarySpec.stroke, primarySpec.fillSoft, masterTime, zoom)
    ctx.restore()
  }

  // 悬停或聚焦的彗星提权至行星之上（仍低于恒星）
  for (const cm of promotedComets) {
    drawMesoMicroComet(cm)
  }
}

/**
 * 6. 恒星绘制（抽象双层同心几何光晕 + 立体自发光光球层 + 内缘细轮廓 + 干净单细环聚焦态）。
 */
export function drawStars(
  ctx: CanvasRenderingContext2D,
  theme: MapTheme,
  palette: CanvasThemePalette,
  zoom: number,
  visibleStars: readonly RenderStar[],
  positions: EvaluatedUniversePositions,
  hl: HighlightSets,
  searchPreviewIds: ReadonlySet<string>
): void {
  const isDark = theme === 'dark'

  for (const s of visibleStars) {
    const p = positions.stars.get(s.id)
    if (!p) continue
    const spec = getNodeColorSpec(theme, s.color)
    const isHl = hl.highlightedStars.has(s.id)
    const isSearch = searchPreviewIds.has(s.id)
    const r = s.radius

    ctx.save()
    ctx.globalAlpha = hl.hasActive && !isHl && !isSearch ? FOCUS_DIM_ALPHAS.body : 1

    // 1) 抽象几何阶梯光晕：两层清晰利落的同心半透明晕环 + 外缘极细轮廓线（无模糊羽化）
    const outerHaloR = r * (isHl ? 1.72 : 1.58)
    const innerHaloR = r * (isHl ? 1.34 : 1.26)

    ctx.fillStyle = hexToRgba(spec.fill, isDark ? (isHl ? 0.15 : 0.1) : isHl ? 0.12 : 0.08)
    ctx.beginPath()
    ctx.arc(p.x, p.y, outerHaloR, 0, Math.PI * 2)
    ctx.fill()

    ctx.fillStyle = hexToRgba(isDark ? spec.ring : spec.fill, isDark ? (isHl ? 0.28 : 0.2) : isHl ? 0.22 : 0.16)
    ctx.beginPath()
    ctx.arc(p.x, p.y, innerHaloR, 0, Math.PI * 2)
    ctx.fill()

    if (r * zoom >= 6) {
      ctx.strokeStyle = hexToRgba(isDark ? spec.ring : spec.stroke, isDark ? (isHl ? 0.38 : 0.24) : isHl ? 0.3 : 0.2)
      ctx.lineWidth = 0.85 / Math.max(0.45, Math.sqrt(zoom))
      ctx.beginPath()
      ctx.arc(p.x, p.y, outerHaloR, 0, Math.PI * 2)
      ctx.stroke()
    }

    // 2) 立体自发光光球层（温润微亮核心 → 饱满色相 → 柔和临边昏暗，无过曝白斑与十字星芒）
    if (typeof ctx.createRadialGradient === 'function' && r * zoom >= 3.5) {
      const hotCenter = mixHex(spec.fill, '#ffffff', isDark ? 0.44 : 0.42)
      const midGlow = mixHex(spec.fill, '#ffffff', isDark ? 0.12 : 0.1)
      const limbEdge = isDark ? mixHex(spec.fill, '#09090d', 0.3) : spec.stroke
      const coreGrad = ctx.createRadialGradient(p.x - r * 0.18, p.y - r * 0.18, r * 0.05, p.x, p.y, r)
      coreGrad.addColorStop(0, hotCenter)
      coreGrad.addColorStop(0.34, midGlow)
      coreGrad.addColorStop(0.76, spec.fill)
      coreGrad.addColorStop(1, limbEdge)
      ctx.fillStyle = coreGrad
    } else {
      ctx.fillStyle = spec.fill
    }
    ctx.beginPath()
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2)
    ctx.fill()

    // 3) 极细光球内缘轮廓
    if (r * zoom >= 7) {
      ctx.strokeStyle = isDark ? hexToRgba(spec.ring, 0.32) : 'rgba(255, 255, 255, 0.38)'
      ctx.lineWidth = Math.max(0.65, r * 0.04)
      ctx.beginPath()
      ctx.arc(p.x, p.y, r - ctx.lineWidth * 0.5, 0, Math.PI * 2)
      ctx.stroke()
    }

    // 4) 聚焦 / 搜索命中：外扩单层锐利细环（包裹抽象光晕，无十字准星）
    if (isHl || isSearch) {
      const invZ = 1 / Math.max(0.35, zoom)
      const ringR = Math.max(outerHaloR + 3.2 * invZ, r + 5.5 * invZ)
      ctx.strokeStyle = isSearch ? palette.searchRing : spec.ring
      ctx.lineWidth = 1.5 * invZ
      ctx.beginPath()
      ctx.arc(p.x, p.y, ringR, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.restore()
  }
}
