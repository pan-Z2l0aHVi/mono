import type { TagColor } from '@/stores/library'

import type { MapTheme } from './types'

export interface NodeColorSpec {
  fill: string
  fillSoft: string
  stroke: string
  glow: string
  ring: string
  labelText: string
}

export interface KindColorSpec {
  fill: string
  fg: string
}

export interface CanvasThemePalette {
  background: string
  orbitHighlight: string
  orbitGlow: string
  cometOrbitGlow: string
  swirlBand: string
  gravityMacro: string
  gravityMeso: string
  gravityDim: string
  hierarchyOrbit: string
  hierarchyOrbitActive: string
  hierarchyLink: string
  hierarchyLinkActive: string
  hierarchyBarycenter: string
  hierarchyBarycenterActive: string
  hierarchyBarycenterRoot: string
  hierarchyBarycenterRootActive: string
  hierarchyBarycenterDot: string
  cometBody: string
  cometBodyFg: string
  cometTail: string
  cometTailSub: string
  cometIon: string
  cometRim: string
  rimCutout: string
  labelHover: string
  planetLabel: string
  cometLabel: string
  searchRing: string
  nodes: Record<TagColor, NodeColorSpec>
  kinds: Record<string, KindColorSpec>
}

function parseHexRgb(hex: string): [number, number, number] | null {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex
  if (clean.length === 3) {
    const r = Number.parseInt(clean[0] + clean[0], 16)
    const g = Number.parseInt(clean[1] + clean[1], 16)
    const b = Number.parseInt(clean[2] + clean[2], 16)
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b]
    return null
  }
  if (clean.length === 6) {
    const r = Number.parseInt(clean.slice(0, 2), 16)
    const g = Number.parseInt(clean.slice(2, 4), 16)
    const b = Number.parseInt(clean.slice(4, 6), 16)
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b]
  }
  return null
}

const rgbaCache = new Map<string, string>()

export function hexToRgba(hex: string, alpha: number): string {
  const a = Math.max(0, Math.min(1, Math.round(alpha * 1000) / 1000))
  const key = `${hex}|${a}`
  const cached = rgbaCache.get(key)
  if (cached) return cached
  const rgb = parseHexRgb(hex)
  const result = rgb ? `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${a})` : hex
  rgbaCache.set(key, result)
  return result
}

export function mixHex(hexA: string, hexB: string, t: number): string {
  const clamped = Math.max(0, Math.min(1, t))
  const a = parseHexRgb(hexA)
  const b = parseHexRgb(hexB)
  if (!a || !b) return hexA
  const r = Math.round(a[0] + (b[0] - a[0]) * clamped)
  const g = Math.round(a[1] + (b[1] - a[1]) * clamped)
  const bl = Math.round(a[2] + (b[2] - a[2]) * clamped)
  return `rgb(${r}, ${g}, ${bl})`
}

const LIGHT_NODES: Record<TagColor, NodeColorSpec> = {
  '': {
    fill: '#8e92a4',
    fillSoft: '#e4e6ee',
    stroke: '#707589',
    glow: 'rgba(142, 146, 164, 0.34)',
    ring: '#5d6276',
    labelText: '#6d7285'
  },
  gray: {
    fill: '#8e92a4',
    fillSoft: '#e6e8ef',
    stroke: '#72768a',
    glow: 'rgba(142, 146, 164, 0.32)',
    ring: '#5d6276',
    labelText: '#6d7285'
  },
  blue: {
    fill: '#5b8ff9',
    fillSoft: '#dce8ff',
    stroke: '#3b71e8',
    glow: 'rgba(91, 143, 249, 0.38)',
    ring: '#2c5fd4',
    labelText: '#3b71e8'
  },
  emerald: {
    fill: '#34c38f',
    fillSoft: '#d5f5e8',
    stroke: '#1fa372',
    glow: 'rgba(52, 195, 143, 0.36)',
    ring: '#158a5f',
    labelText: '#1a9e6e'
  },
  teal: {
    fill: '#2bb7b3',
    fillSoft: '#d2f4f2',
    stroke: '#199794',
    glow: 'rgba(43, 183, 179, 0.36)',
    ring: '#127c7a',
    labelText: '#14928f'
  },
  cyan: {
    fill: '#38b6e6',
    fillSoft: '#d6f2fc',
    stroke: '#1896c7',
    glow: 'rgba(56, 182, 230, 0.36)',
    ring: '#0f7ca8',
    labelText: '#148fc0'
  },
  sky: {
    fill: '#4ea8f5',
    fillSoft: '#daeefe',
    stroke: '#2b88da',
    glow: 'rgba(78, 168, 245, 0.36)',
    ring: '#1d71bd',
    labelText: '#2683d6'
  },
  indigo: {
    fill: '#7077f2',
    fillSoft: '#e1e3fe',
    stroke: '#5158dc',
    glow: 'rgba(112, 119, 242, 0.38)',
    ring: '#4047c4',
    labelText: '#5158dc'
  },
  violet: {
    fill: '#8f6df2',
    fillSoft: '#e9e1fe',
    stroke: '#704cd9',
    glow: 'rgba(143, 109, 242, 0.38)',
    ring: '#5b39c2',
    labelText: '#704cd9'
  },
  purple: {
    fill: '#ae6ef0',
    fillSoft: '#f0e1fd',
    stroke: '#8e4cd4',
    glow: 'rgba(174, 110, 240, 0.38)',
    ring: '#7636ba',
    labelText: '#8e4cd4'
  },
  pink: {
    fill: '#ef6ca8',
    fillSoft: '#fde0ee',
    stroke: '#d6488a',
    glow: 'rgba(239, 108, 168, 0.38)',
    ring: '#bd3374',
    labelText: '#d9488c'
  },
  red: {
    fill: '#f16c6c',
    fillSoft: '#fde2e2',
    stroke: '#d94848',
    glow: 'rgba(241, 108, 108, 0.38)',
    ring: '#bf3434',
    labelText: '#d94848'
  },
  orange: {
    fill: '#f48c46',
    fillSoft: '#fee8d6',
    stroke: '#dc6d24',
    glow: 'rgba(244, 140, 70, 0.38)',
    ring: '#c25915',
    labelText: '#dc6820'
  },
  amber: {
    fill: '#f0ad38',
    fillSoft: '#fef0d3',
    stroke: '#d48d17',
    glow: 'rgba(240, 173, 56, 0.38)',
    ring: '#b8760b',
    labelText: '#c9820e'
  },
  yellow: {
    fill: '#e6c229',
    fillSoft: '#fcf5ce',
    stroke: '#c49f0e',
    glow: 'rgba(230, 194, 41, 0.36)',
    ring: '#a68406',
    labelText: '#b59008'
  }
}

const DARK_NODES: Record<TagColor, NodeColorSpec> = {
  '': {
    fill: '#9aa0b4',
    fillSoft: '#2e313d',
    stroke: '#c0c5d8',
    glow: 'rgba(154, 160, 180, 0.36)',
    ring: '#d8dce9',
    labelText: '#a8aec2'
  },
  gray: {
    fill: '#9aa0b4',
    fillSoft: '#2e313d',
    stroke: '#c0c5d8',
    glow: 'rgba(154, 160, 180, 0.34)',
    ring: '#d8dce9',
    labelText: '#a8aec2'
  },
  blue: {
    fill: '#6b9eff',
    fillSoft: '#1f2d4d',
    stroke: '#9ec0ff',
    glow: 'rgba(107, 158, 255, 0.44)',
    ring: '#bdd5ff',
    labelText: '#7dabff'
  },
  emerald: {
    fill: '#45d49f',
    fillSoft: '#193b2f',
    stroke: '#80e8c0',
    glow: 'rgba(69, 212, 159, 0.42)',
    ring: '#a6f2d4',
    labelText: '#52dfa9'
  },
  teal: {
    fill: '#3ecbc6',
    fillSoft: '#173a39',
    stroke: '#7ee4e0',
    glow: 'rgba(62, 203, 198, 0.42)',
    ring: '#a4f0ed',
    labelText: '#4cd6d1'
  },
  cyan: {
    fill: '#4cc4f0',
    fillSoft: '#183747',
    stroke: '#8adbf7',
    glow: 'rgba(76, 196, 240, 0.42)',
    ring: '#b0e8fb',
    labelText: '#5cccf5'
  },
  sky: {
    fill: '#60b6fa',
    fillSoft: '#1a344c',
    stroke: '#99d1fc',
    glow: 'rgba(96, 182, 250, 0.42)',
    ring: '#bce2fe',
    labelText: '#72c0fc'
  },
  indigo: {
    fill: '#838af7',
    fillSoft: '#252852',
    stroke: '#b0b5fb',
    glow: 'rgba(131, 138, 247, 0.44)',
    ring: '#cbd0fd',
    labelText: '#949bfa'
  },
  violet: {
    fill: '#a182f7',
    fillSoft: '#2d2452',
    stroke: '#c5b0fb',
    glow: 'rgba(161, 130, 247, 0.44)',
    ring: '#dacbfd',
    labelText: '#b094fa'
  },
  purple: {
    fill: '#be84f7',
    fillSoft: '#35224f',
    stroke: '#d8b2fb',
    glow: 'rgba(190, 132, 247, 0.44)',
    ring: '#e8cdfd',
    labelText: '#ca96fa'
  },
  pink: {
    fill: '#f582b7',
    fillSoft: '#4a2137',
    stroke: '#fab0d2',
    glow: 'rgba(245, 130, 183, 0.44)',
    ring: '#fccbe2',
    labelText: '#f894c2'
  },
  red: {
    fill: '#f68282',
    fillSoft: '#4a2222',
    stroke: '#fab0b0',
    glow: 'rgba(246, 130, 130, 0.44)',
    ring: '#fccbcb',
    labelText: '#f89494'
  },
  orange: {
    fill: '#f79e5e',
    fillSoft: '#4a2c18',
    stroke: '#fbc196',
    glow: 'rgba(247, 158, 94, 0.44)',
    ring: '#fdd7ba',
    labelText: '#faac73'
  },
  amber: {
    fill: '#f4bc52',
    fillSoft: '#473514',
    stroke: '#f8d58f',
    glow: 'rgba(244, 188, 82, 0.44)',
    ring: '#fbe4b5',
    labelText: '#f7c768'
  },
  yellow: {
    fill: '#edd047',
    fillSoft: '#423a14',
    stroke: '#f5e287',
    glow: 'rgba(237, 208, 71, 0.42)',
    ring: '#f9edb0',
    labelText: '#f2d95c'
  }
}

// 与 utils/library/presentation.ts 的 ResourceKind 语义色逐一对齐
const LIGHT_KINDS: Record<string, KindColorSpec> = {
  image: { fill: '#2EB857', fg: '#ffffff' },
  video: { fill: '#AF52DE', fg: '#ffffff' },
  audio: { fill: '#FF2D55', fg: '#ffffff' },
  document: { fill: '#007AFF', fg: '#ffffff' },
  archive: { fill: '#FF9500', fg: '#ffffff' },
  web: { fill: '#1FA2C4', fg: '#ffffff' },
  json: { fill: '#1D6F63', fg: '#ffffff' },
  file: { fill: '#E6A100', fg: '#ffffff' }
}

const DARK_KINDS: Record<string, KindColorSpec> = {
  image: { fill: '#30D158', fg: '#ffffff' },
  video: { fill: '#BF5AF2', fg: '#ffffff' },
  audio: { fill: '#FF375F', fg: '#ffffff' },
  document: { fill: '#0A84FF', fg: '#ffffff' },
  archive: { fill: '#FF9F0A', fg: '#ffffff' },
  web: { fill: '#32B4D6', fg: '#ffffff' },
  json: { fill: '#258577', fg: '#ffffff' },
  file: { fill: '#F2B01E', fg: '#ffffff' }
}

export const MAP_PALETTES: Record<MapTheme, CanvasThemePalette> = {
  light: {
    background: '#f7f7fa',
    orbitHighlight: 'rgba(59, 113, 232, 0.62)',
    orbitGlow: 'rgba(91, 143, 249, 0.12)',
    cometOrbitGlow: 'rgba(56, 182, 230, 0.14)',
    swirlBand: 'rgba(112, 126, 168, 0.013)',
    gravityMacro: 'rgba(98, 108, 140, 0.16)',
    gravityMeso: 'rgba(116, 126, 156, 0.11)',
    gravityDim: 'rgba(120, 126, 148, 0.05)',
    hierarchyOrbit: 'rgba(98, 108, 140, 0.16)',
    hierarchyOrbitActive: 'rgba(59, 113, 232, 0.46)',
    hierarchyLink: 'rgba(98, 108, 140, 0.22)',
    hierarchyLinkActive: 'rgba(59, 113, 232, 0.42)',
    hierarchyBarycenter: 'rgba(98, 108, 140, 0.28)',
    hierarchyBarycenterActive: 'rgba(44, 95, 212, 0.58)',
    hierarchyBarycenterRoot: 'rgba(60, 78, 120, 0.5)',
    hierarchyBarycenterRootActive: 'rgba(28, 82, 196, 0.68)',
    hierarchyBarycenterDot: '#ffffff',
    cometBody: '#84c6fa',
    cometBodyFg: '#ffffff',
    cometTail: 'rgba(128, 198, 252, 0.56)',
    cometTailSub: 'rgba(164, 214, 255, 0.22)',
    cometIon: 'rgba(196, 234, 255, 0.64)',
    cometRim: '#bce2ff',
    rimCutout: '#ffffff',
    labelHover: '#111827',
    planetLabel: '#45495c',
    cometLabel: '#676e85',
    searchRing: '#2c5fd4',
    nodes: LIGHT_NODES,
    kinds: LIGHT_KINDS
  },
  dark: {
    background: '#13141a',
    orbitHighlight: 'rgba(138, 186, 255, 0.68)',
    orbitGlow: 'rgba(130, 177, 255, 0.14)',
    cometOrbitGlow: 'rgba(148, 214, 255, 0.15)',
    swirlBand: 'rgba(148, 168, 232, 0.015)',
    gravityMacro: 'rgba(192, 206, 245, 0.30)',
    gravityMeso: 'rgba(192, 206, 245, 0.22)',
    gravityDim: 'rgba(176, 188, 226, 0.08)',
    hierarchyOrbit: 'rgba(192, 206, 245, 0.19)',
    hierarchyOrbitActive: 'rgba(138, 186, 255, 0.56)',
    hierarchyLink: 'rgba(205, 218, 255, 0.2)',
    hierarchyLinkActive: 'rgba(138, 186, 255, 0.5)',
    hierarchyBarycenter: 'rgba(170, 186, 224, 0.3)',
    hierarchyBarycenterActive: 'rgba(164, 196, 244, 0.62)',
    hierarchyBarycenterRoot: 'rgba(200, 214, 242, 0.55)',
    hierarchyBarycenterRootActive: 'rgba(196, 216, 248, 0.76)',
    hierarchyBarycenterDot: '#dbe5fa',
    cometBody: '#9ad2ff',
    cometBodyFg: '#0f172a',
    cometTail: 'rgba(154, 212, 255, 0.58)',
    cometTailSub: 'rgba(204, 232, 255, 0.22)',
    cometIon: 'rgba(230, 246, 255, 0.72)',
    cometRim: '#d6ecff',
    rimCutout: '#1c1e29',
    labelHover: '#ffffff',
    planetLabel: '#ccd1e4',
    cometLabel: '#969db5',
    searchRing: '#82b1ff',
    nodes: DARK_NODES,
    kinds: DARK_KINDS
  }
}

export function getNodeColorSpec(theme: MapTheme, color: TagColor | string | null | undefined): NodeColorSpec {
  const palette = MAP_PALETTES[theme].nodes
  if (color && Object.hasOwn(palette, color)) {
    return palette[color as TagColor]
  }
  return palette['']
}

export function getKindColorSpec(theme: MapTheme, kind: string | null | undefined): KindColorSpec {
  const kinds = MAP_PALETTES[theme].kinds
  if (kind && Object.hasOwn(kinds, kind)) {
    return kinds[kind]
  }
  return kinds.file
}
