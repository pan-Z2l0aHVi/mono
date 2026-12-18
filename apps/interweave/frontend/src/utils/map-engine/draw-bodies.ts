import { hashString32, hashUnitByte } from './hash'
import { planetOrbitKey } from './kinematics'
import {
  computeMicroPlanetRingMetrics,
  computeSpiralStrokeMetrics,
  FOCUS_DIM_ALPHAS,
  SPIRAL_ARMS,
  SPIRAL_K,
  SPIRAL_R0,
  type HighlightSets,
  type ViewWorldBounds
} from './metrics'
import { getKindColorSpec, getNodeColorSpec, type CanvasThemePalette } from './palette'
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
    const rx = r * (1.48 + m * 0.28) + hashUnitByte(h, (m * 8) % 24) * r * 0.14
    const ry = rx * (0.42 + hashUnitByte(h, (m * 7 + 3) % 24) * 0.48)
    const orbitTilt = hashUnitByte(h, (m * 11 + 5) % 24) * Math.PI
    const dir = (h & (1 << (m + 1))) === 0 ? 1 : -1
    const moonSpeed = dir * (0.75 + hashUnitByte(h, (m * 6 + 4) % 24) * 0.9)
    const moonAngle = (m * Math.PI * 2) / moonCount + hashUnitByte(h, 4) * Math.PI + moonSpeed * t
    const isFront = Math.sin(moonAngle) >= 0

    // 轨道按前后半弧分层绘制：背面弧 (π..2π) 在行星之后，正面弧 (0..π) 在行星之前
    ctx.save()
    ctx.strokeStyle = ringColor
    ctx.globalAlpha *= 0.15
    ctx.lineWidth = 0.6
    ctx.setLineDash([2, 3])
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
    const moonR = Math.max(1.5, r * (0.16 - m * 0.015))

    ctx.save()
    ctx.fillStyle = moonColor
    ctx.beginPath()
    ctx.arc(mx, my, moonR, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = ringColor
    ctx.lineWidth = 0.55
    ctx.stroke()
    ctx.restore()
  }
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
    // 俯视土星环质感：径向渐变连续环带（内纱 C 环 → 主亮 B 环 → 卡西尼环缝 → 淡外 A 环）
    const tilt = hashUnitByte(h, 8) * Math.PI
    const outerR = r * (1.74 + hashUnitByte(h, 16) * 0.14)
    const innerR = r * 1.16
    const aspect = 0.88 + hashUnitByte(h, 24) * 0.1

    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(tilt)
    ctx.scale(1, aspect)

    if (typeof ctx.createRadialGradient === 'function') {
      const grad = ctx.createRadialGradient(0, 0, innerR, 0, 0, outerR)
      grad.addColorStop(0, 'rgba(255, 255, 255, 0)')
      grad.addColorStop(0.14, ringColor)
      grad.addColorStop(0.44, ringColor)
      grad.addColorStop(0.54, 'rgba(255, 255, 255, 0)')
      grad.addColorStop(0.62, ringColor)
      grad.addColorStop(0.84, ringColor)
      grad.addColorStop(1, 'rgba(255, 255, 255, 0)')

      ctx.globalAlpha *= 0.36
      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.arc(0, 0, outerR, 0, Math.PI * 2)
      ctx.arc(0, 0, innerR, 0, Math.PI * 2, true)
      ctx.fill()

      // 叠加一层柔和亮环脊强化 B 环与 A 环主轮廓
      ctx.globalAlpha *= 0.72
      ctx.strokeStyle = ringColor
      ctx.lineWidth = Math.max(1.2, (outerR - innerR) * 0.24)
      ctx.beginPath()
      ctx.arc(0, 0, innerR + (outerR - innerR) * 0.34, 0, Math.PI * 2)
      ctx.stroke()
    } else {
      ctx.strokeStyle = ringColor
      ctx.globalAlpha *= 0.42
      ctx.lineWidth = Math.max(1.4, r * 0.15)
      ctx.beginPath()
      ctx.ellipse(0, 0, outerR * 0.85, outerR * 0.85, 0, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.restore()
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
  drawPlanetMoonsLayer(ctx, x, y, r, planetId, ringColor, moonColor, t, zoom, 'front')
}

function drawPlanetShadingOverlay(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  zoom: number,
  lightAngle = -Math.PI * 0.75
): void {
  if (r * zoom < 4.5 || typeof ctx.createRadialGradient !== 'function') return
  // 球面明暗体积光影（受光面始终朝向宿主恒星 → 背星面为晨昏线暗面）+ 向光面大气边缘微光
  const lx = x + Math.cos(lightAngle) * r * 0.36
  const ly = y + Math.sin(lightAngle) * r * 0.36
  const shade = ctx.createRadialGradient(lx, ly, r * 0.12, x, y, r)
  shade.addColorStop(0, 'rgba(255, 255, 255, 0.24)')
  shade.addColorStop(0.52, 'rgba(255, 255, 255, 0)')
  shade.addColorStop(1, 'rgba(10, 14, 28, 0.28)')
  ctx.fillStyle = shade
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()

  ctx.save()
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)'
  ctx.lineWidth = Math.max(0.7, r * 0.06)
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.arc(x, y, r - ctx.lineWidth * 0.5, lightAngle - 0.9, lightAngle + 0.9)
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
  // 轻扁平绘本风地表细节（高光弧斑 + 陨石坑点 + 可选云带），随星体自转同步旋转
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(spinAngle)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.28)'
  ctx.beginPath()
  ctx.arc(r * 0.34, -r * 0.22, r * 0.22, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = 'rgba(0, 0, 0, 0.12)'
  ctx.beginPath()
  ctx.arc(-r * 0.3, r * 0.28, r * 0.15, 0, Math.PI * 2)
  ctx.fill()
  if ((h & 3) === 1 && r * zoom >= 7) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)'
    ctx.lineWidth = Math.max(1, r * 0.12)
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(-r * 0.55, -r * 0.06)
    ctx.quadraticCurveTo(0, r * 0.08, r * 0.55, -r * 0.06)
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
      drawPlanetShadingOverlay(ctx, x, y, r, zoom, lightAngle)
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
    // 背景挖空外边，保持轨道线与圆盘之间的清晰呼吸感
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

/**
 * 1. 银心微光核与三旋臂双层渐隐星云光带 + 沿旋臂散布的确定性微尘星点。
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

  const rot = (masterTime - galacticPauseOffset) * universe.galacticAngularSpeed
  const maxT = Math.min(universe.maxSpiralT, Math.log((universe.systemsEnvelopeRadius + 180) / SPIRAL_R0) / SPIRAL_K)
  const spiralMetrics = computeSpiralStrokeMetrics()
  const tSpan = maxT - spiralMetrics.minT
  ctx.save()
  if (hasActiveHighlight) ctx.globalAlpha = FOCUS_DIM_ALPHAS.spiral

  // 银心柔和微光核（扩大核球范围，自然汇拢三条旋臂）
  if (typeof ctx.createRadialGradient === 'function') {
    const coreGlowR = SPIRAL_R0 * 1.45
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
  const startR = SPIRAL_R0 * Math.exp(SPIRAL_K * spiralMetrics.minT)
  const endR = SPIRAL_R0 * Math.exp(SPIRAL_K * maxT)
  const swirlFade = theme === 'dark' ? 'rgba(148, 168, 232, 0)' : 'rgba(112, 126, 168, 0)'
  let armStroke: string | CanvasGradient = palette.swirlBand
  if (typeof ctx.createRadialGradient === 'function' && endR > startR) {
    const grad = ctx.createRadialGradient(0, 0, startR, 0, 0, endR)
    grad.addColorStop(0, swirlFade)
    grad.addColorStop(0.16, palette.swirlBand)
    grad.addColorStop(0.72, palette.swirlBand)
    grad.addColorStop(1, swirlFade)
    armStroke = grad
  }

  const steps = 96
  for (let arm = 0; arm < SPIRAL_ARMS; arm++) {
    const baseAng = (arm * 2 * Math.PI) / SPIRAL_ARMS + rot
    ctx.beginPath()
    for (let i = 0; i <= steps; i++) {
      const t = spiralMetrics.minT + (i / steps) * tSpan
      const r = SPIRAL_R0 * Math.exp(SPIRAL_K * t)
      const x = Math.cos(baseAng + t) * r
      const y = Math.sin(baseAng + t) * r
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    // 外层宽弥散星云晕 + 内层核心星云脊
    ctx.strokeStyle = armStroke
    ctx.lineWidth = spiralMetrics.bandWorldWidth * 2.2
    ctx.stroke()

    ctx.lineWidth = spiralMetrics.bandWorldWidth * 0.9
    ctx.stroke()
  }

  // 沿旋臂散布的确定性微尘星点（合批绘制，随银河同步逆时针旋转，增强真实银河系纵深感）
  const dustAlpha = hasActiveHighlight ? 0.04 : 0.14
  ctx.fillStyle = theme === 'dark' ? `rgba(210, 224, 255, ${dustAlpha})` : `rgba(112, 126, 168, ${dustAlpha})`
  ctx.beginPath()
  const dustPerArm = 28
  for (let arm = 0; arm < SPIRAL_ARMS; arm++) {
    const baseAng = (arm * 2 * Math.PI) / SPIRAL_ARMS + rot
    for (let k = 0; k < dustPerArm; k++) {
      const hDust = hashString32(`dust:${arm}:${k}`)
      const u = 0.06 + (k / dustPerArm) * 0.88 + (hashUnitByte(hDust, 0) - 0.5) * 0.03
      const t = spiralMetrics.minT + u * tSpan
      const rBase = SPIRAL_R0 * Math.exp(SPIRAL_K * t)
      const spread = spiralMetrics.bandWorldWidth * 0.85 * (hashUnitByte(hDust, 8) - 0.5)
      const angJitter = (hashUnitByte(hDust, 16) - 0.5) * 0.34
      const r = Math.max(40, rBase + spread)
      const ang = baseAng + t + angJitter
      const dx = Math.cos(ang) * r
      const dy = Math.sin(ang) * r
      if (dx < viewBounds.minX || dx > viewBounds.maxX || dy < viewBounds.minY || dy > viewBounds.maxY) continue
      const dotR = Math.max(1.2, (1.4 + hashUnitByte(hDust, 24) * 1.8) / Math.max(0.35, Math.sqrt(zoom)))
      ctx.moveTo(dx + dotR, dy)
      ctx.arc(dx, dy, dotR, 0, Math.PI * 2)
    }
  }
  ctx.fill()
  ctx.restore()
}

/**
 * 1.5 高亮彗星大椭圆轨道（仅 hover/focus 彗星时在全 LOD 显现）。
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
  ctx.strokeStyle = palette.orbitHighlight
  ctx.globalAlpha = 0.55 + 0.45 * focusAlpha
  ctx.lineWidth = 1.6 / zoomScale
  ctx.setLineDash([8 / zoomScale, 6 / zoomScale])
  for (const cm of universe.comets) {
    if (!highlightedCometOrbits.has(cm.id)) continue
    if (cm.orbit.semiMajor <= 0 || cm.orbit.semiMinor <= 0) continue
    const cosR = Math.cos(cm.orbit.rotation)
    const sinR = Math.sin(cm.orbit.rotation)
    const cx = cm.orbit.focusShift * cosR
    const cy = cm.orbit.focusShift * sinR
    ctx.beginPath()
    ctx.ellipse(cx, cy, cm.orbit.semiMajor, cm.orbit.semiMinor, cm.orbit.rotation, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.setLineDash([])
  ctx.restore()
}

/**
 * 2. 行星公转轨道（仅在 hover 对应节点或轨道自身时于中观/微观下展示，重合轨道去重）。
 */
export function drawHighlightedPlanetOrbits(
  ctx: CanvasRenderingContext2D,
  palette: CanvasThemePalette,
  universe: RenderUniverse,
  positions: EvaluatedUniversePositions,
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
  ctx.strokeStyle = palette.orbitHighlight
  ctx.globalAlpha = hoveredOrbitPlanetId && !hl.hasActive ? 0.72 : 0.55 + 0.45 * focusAlpha
  ctx.lineWidth = 1.7 / Math.max(0.45, Math.sqrt(zoom))
  const drawnHlOrbits = new Set<string>()
  for (const pl of universe.planets) {
    if (!hl.highlightedOrbits.has(pl.id)) continue
    const key = orbitGeomKey(pl)
    if (drawnHlOrbits.has(key)) continue
    drawnHlOrbits.add(key)
    const cosR = Math.cos(pl.orbit.rotation)
    const sinR = Math.sin(pl.orbit.rotation)
    ctx.beginPath()
    if (pl.shared) {
      const sp = positions.systems.get(pl.systemId)
      if (!sp) continue
      ctx.setLineDash([6, 5])
      ctx.ellipse(sp.x, sp.y, pl.orbit.semiMajor, pl.orbit.semiMinor, pl.orbit.rotation, 0, Math.PI * 2)
    } else {
      const starId = pl.starIds[0]
      const sp = starId ? positions.stars.get(starId) : undefined
      if (!sp) continue
      ctx.setLineDash([])
      ctx.ellipse(
        sp.x + pl.orbit.focusShift * cosR,
        sp.y + pl.orbit.focusShift * sinR,
        pl.orbit.semiMajor,
        pl.orbit.semiMinor,
        pl.orbit.rotation,
        0,
        Math.PI * 2
      )
    }
    ctx.stroke()
  }
  ctx.setLineDash([])
  ctx.restore()
}

/**
 * 4. 引力线（GravityLinks）。
 */
export function drawGravityLinks(
  ctx: CanvasRenderingContext2D,
  palette: CanvasThemePalette,
  universe: RenderUniverse,
  positions: EvaluatedUniversePositions,
  zoom: number,
  lod: LodTier,
  focusAlpha: number,
  hl: HighlightSets,
  visibleSystemIds: ReadonlySet<number>
): void {
  ctx.save()
  const idleLinkWidth =
    (lod === 'macro' ? 1.1 : 0.85) / (lod === 'macro' ? Math.max(0.22, zoom) : Math.max(0.6, Math.sqrt(zoom)))
  ctx.strokeStyle = hl.hasActive ? palette.gravityDim : lod === 'macro' ? palette.gravityMacro : palette.gravityMeso
  if (hl.hasActive) ctx.globalAlpha = FOCUS_DIM_ALPHAS.gravity
  ctx.lineWidth = idleLinkWidth
  ctx.beginPath()
  for (const link of universe.gravityLinks) {
    if (!visibleSystemIds.has(link.systemId) || hl.highlightedLinks.has(link.id)) continue
    const a = positions.stars.get(link.sourceId)
    const b = positions.stars.get(link.targetId)
    if (!a || !b) continue
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)
  }
  ctx.stroke()

  if (hl.highlightedLinks.size > 0) {
    ctx.strokeStyle = palette.orbitHighlight
    ctx.lineWidth = idleLinkWidth * 1.5
    ctx.globalAlpha = 0.65 + 0.35 * focusAlpha
    ctx.beginPath()
    for (const link of universe.gravityLinks) {
      if (!hl.highlightedLinks.has(link.id)) continue
      const a = positions.stars.get(link.sourceId)
      const b = positions.stars.get(link.targetId)
      if (!a || !b) continue
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
    }
    ctx.stroke()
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

        const tailLen = Math.max(drawR * 4.2, 11 / zoom)
        const tailSeg = {
          x1: p.x,
          y1: p.y,
          x2: p.x + Math.cos(p.tailAngle) * tailLen,
          y2: p.y + Math.sin(p.tailAngle) * tailLen,
          w: Math.max(drawR * 0.72, 1.4 / zoom)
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
        ctx.strokeStyle = palette.cometTail
        ctx.lineCap = 'round'
        for (const t of tails) {
          ctx.lineWidth = t.w
          ctx.beginPath()
          ctx.moveTo(t.x1, t.y1)
          ctx.lineTo(t.x2, t.y2)
          ctx.stroke()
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
      flushCometTails(activeTails, 0.78)
      flushCometDots(activeCometsByColor, 0.78)
    }

    drawMacroCometBatch(normalComets)

    // 宏观 LOD：行星按公转父星绘制蛋糕图切分色盘，保证远景归属一目了然
    for (const pl of visiblePlanets) {
      const p = positions.planets.get(pl.id)
      if (!p) continue
      const isHl = hl.highlightedPlanets.has(pl.id)
      const isSearch = searchPreviewIds.has(pl.id)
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
    ctx.save()
    ctx.globalAlpha = hl.hasActive && !isHl && !isSearch ? FOCUS_DIM_ALPHAS.body : 1

    // 真实彗星双层银白渐变拖尾（外层宽尘埃尾 + 内层高光离子脊）+ 柔光彗发
    ctx.save()
    ctx.translate(p.x, p.y)
    ctx.rotate(p.tailAngle)
    const tailLen = cm.radius * 10.5
    const headX = 0
    const headHalfW = cm.radius * 0.98
    const tailHalfW = cm.radius * 3.6
    const tailFade = theme === 'dark' ? 'rgba(200, 232, 255, 0)' : 'rgba(170, 218, 255, 0)'

    if (typeof ctx.createLinearGradient === 'function') {
      const dustGrad = ctx.createLinearGradient(headX, 0, tailLen, 0)
      dustGrad.addColorStop(0, palette.cometTail)
      dustGrad.addColorStop(0.32, palette.cometTailSub)
      dustGrad.addColorStop(1, tailFade)
      ctx.fillStyle = dustGrad
    } else {
      ctx.fillStyle = palette.cometTail
    }
    ctx.beginPath()
    ctx.moveTo(headX, -headHalfW)
    ctx.quadraticCurveTo(tailLen * 0.42, -tailHalfW * 0.62, tailLen, -tailHalfW)
    ctx.lineTo(tailLen, tailHalfW)
    ctx.quadraticCurveTo(tailLen * 0.42, tailHalfW * 0.62, headX, headHalfW)
    ctx.closePath()
    ctx.fill()

    // 内层较窄、更亮的核心离子尾脊
    const coreTailLen = tailLen * 0.82
    const coreHeadW = cm.radius * 0.52
    const coreTailW = cm.radius * 1.45
    if (typeof ctx.createLinearGradient === 'function') {
      const ionGrad = ctx.createLinearGradient(headX, 0, coreTailLen, 0)
      ionGrad.addColorStop(0, palette.cometTail)
      ionGrad.addColorStop(0.5, palette.cometTailSub)
      ionGrad.addColorStop(1, tailFade)
      ctx.fillStyle = ionGrad
    } else {
      ctx.fillStyle = palette.cometTailSub
    }
    ctx.beginPath()
    ctx.moveTo(headX, -coreHeadW)
    ctx.quadraticCurveTo(coreTailLen * 0.4, -coreTailW * 0.55, coreTailLen, -coreTailW)
    ctx.lineTo(coreTailLen, coreTailW)
    ctx.quadraticCurveTo(coreTailLen * 0.4, coreTailW * 0.55, headX, coreHeadW)
    ctx.closePath()
    ctx.fill()
    ctx.restore()

    // 柔光彗发（Coma），使彗核自然融入拖尾
    if (typeof ctx.createRadialGradient === 'function') {
      const comaR = cm.radius * 1.65
      const comaGrad = ctx.createRadialGradient(p.x, p.y, cm.radius * 0.4, p.x, p.y, comaR)
      comaGrad.addColorStop(0, palette.cometTail)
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
    ctx.lineWidth = isHl || isSearch ? 2.6 : 1.9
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
 * 6. 恒星绘制（指数衰减多段日冕 + 炽热光球层临边昏暗 + 极细渐隐天文衍射星芒）。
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
  for (const s of visibleStars) {
    const p = positions.stars.get(s.id)
    if (!p) continue
    const spec = getNodeColorSpec(theme, s.color)
    const isHl = hl.highlightedStars.has(s.id)
    const isSearch = searchPreviewIds.has(s.id)
    const r = s.radius
    const h = hashString32(s.id)

    ctx.save()
    ctx.globalAlpha = hl.hasActive && !isHl && !isSearch ? FOCUS_DIM_ALPHAS.body : 1

    // 1) 多段指数衰减日冕光晕（平滑融入背景，彻底消除硬边套环）
    const coronaR = r * (isHl ? 2.45 : 2.15)
    if (typeof ctx.createRadialGradient === 'function') {
      const corona = ctx.createRadialGradient(p.x, p.y, r * 0.25, p.x, p.y, coronaR)
      corona.addColorStop(0, spec.glow)
      corona.addColorStop(0.45, spec.glow)
      corona.addColorStop(0.62, spec.fillSoft)
      corona.addColorStop(1, 'rgba(255, 255, 255, 0)')
      ctx.fillStyle = corona
    } else {
      ctx.fillStyle = spec.fillSoft
    }
    ctx.beginPath()
    ctx.arc(p.x, p.y, coronaR, 0, Math.PI * 2)
    ctx.fill()

    // 2) 极细渐隐天文衍射星芒（仅作外围微光点缀，中心不堆叠刺眼白点）
    if (r * zoom >= 8) {
      const rayRot = hashUnitByte(h, 4) * (Math.PI * 0.25)
      const rayLong = r * (isHl ? 2.05 : 1.72)
      const rayShort = r * 1.25
      const rayWidth = Math.max(0.8, 1.2 / Math.max(0.5, zoom))
      const rayColor = theme === 'dark' ? 'rgba(255, 255, 255, 0.22)' : 'rgba(255, 255, 255, 0.34)'
      const rayFade = 'rgba(255, 255, 255, 0)'

      ctx.save()
      ctx.translate(p.x, p.y)
      ctx.rotate(rayRot)
      ctx.lineCap = 'round'
      for (let axis = 0; axis < 4; axis++) {
        const len = axis < 2 ? rayLong : rayShort
        const ang = axis < 2 ? (axis * Math.PI) / 2 : Math.PI / 4 + ((axis - 2) * Math.PI) / 2
        const dx = Math.cos(ang) * len
        const dy = Math.sin(ang) * len
        if (typeof ctx.createLinearGradient === 'function') {
          const g = ctx.createLinearGradient(-dx, -dy, dx, dy)
          g.addColorStop(0, rayFade)
          g.addColorStop(0.28, rayColor)
          g.addColorStop(0.5, rayColor)
          g.addColorStop(0.72, rayColor)
          g.addColorStop(1, rayFade)
          ctx.strokeStyle = g
        } else {
          ctx.strokeStyle = rayColor
        }
        ctx.lineWidth = axis < 2 ? rayWidth : rayWidth * 0.72
        ctx.beginPath()
        ctx.moveTo(-dx, -dy)
        ctx.lineTo(dx, dy)
        ctx.stroke()
      }
      ctx.restore()
    }

    // 3) 炽热光球层（色相饱满统一，无刺眼中心白点，带柔和临边昏暗）
    if (typeof ctx.createRadialGradient === 'function' && r * zoom >= 4) {
      const coreGrad = ctx.createRadialGradient(p.x - r * 0.16, p.y - r * 0.16, r * 0.08, p.x, p.y, r)
      coreGrad.addColorStop(0, spec.fill)
      coreGrad.addColorStop(0.72, spec.fill)
      coreGrad.addColorStop(1, spec.stroke)
      ctx.fillStyle = coreGrad
    } else {
      ctx.fillStyle = spec.fill
    }
    ctx.beginPath()
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2)
    ctx.fill()

    if (typeof ctx.createRadialGradient === 'function' && r * zoom >= 5) {
      const warmCore = ctx.createRadialGradient(p.x - r * 0.18, p.y - r * 0.18, 0, p.x, p.y, r * 0.85)
      warmCore.addColorStop(0, theme === 'dark' ? 'rgba(255, 255, 255, 0.22)' : 'rgba(255, 255, 255, 0.2)')
      warmCore.addColorStop(1, 'rgba(255, 255, 255, 0)')
      ctx.fillStyle = warmCore
      ctx.beginPath()
      ctx.arc(p.x, p.y, r * 0.85, 0, Math.PI * 2)
      ctx.fill()
    }

    // 极细日冕内缘微光（勾勒光球边界但不死板）
    if (r * zoom >= 8) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)'
      ctx.lineWidth = 0.8
      ctx.beginPath()
      ctx.arc(p.x, p.y, r - 0.4, 0, Math.PI * 2)
      ctx.stroke()
    }

    if (isHl || isSearch) {
      ctx.strokeStyle = isSearch ? palette.searchRing : spec.ring
      ctx.lineWidth = 2.0 / Math.max(0.35, zoom)
      ctx.beginPath()
      ctx.arc(p.x, p.y, r + 4.5 / Math.max(0.35, zoom), 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.restore()
  }
}
