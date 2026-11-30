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

export interface CanvasThemePalette {
  background: string
  dotColor: string
  edgeIdle: string
  edgeDim: string
  edgeBadgeBg: string
  edgeBadgeBorder: string
  edgeBadgeText: string
  untaggedFill: string
  untaggedLabelText: string
  searchRing: string
  nodes: Record<TagColor, NodeColorSpec>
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

export const MAP_PALETTES: Record<MapTheme, CanvasThemePalette> = {
  light: {
    background: '#f7f7fa',
    dotColor: 'rgba(30, 32, 48, 0.085)',
    edgeIdle: 'rgba(130, 138, 162, 0.28)',
    edgeDim: 'rgba(120, 126, 148, 0.1)',
    edgeBadgeBg: 'rgba(255, 255, 255, 0.94)',
    edgeBadgeBorder: 'rgba(27, 27, 32, 0.12)',
    edgeBadgeText: '#22212a',
    untaggedFill: '#c4c8d4',
    untaggedLabelText: '#7a7f91',
    searchRing: '#2c5fd4',
    nodes: LIGHT_NODES
  },
  dark: {
    background: '#13141a',
    dotColor: 'rgba(255, 255, 255, 0.085)',
    edgeIdle: 'rgba(176, 184, 212, 0.26)',
    edgeDim: 'rgba(176, 184, 212, 0.1)',
    edgeBadgeBg: 'rgba(28, 30, 40, 0.94)',
    edgeBadgeBorder: 'rgba(255, 255, 255, 0.14)',
    edgeBadgeText: '#eef0f6',
    untaggedFill: '#505568',
    untaggedLabelText: '#9197ad',
    searchRing: '#82b1ff',
    nodes: DARK_NODES
  }
}

export function getNodeColorSpec(theme: MapTheme, color: TagColor | string | null | undefined): NodeColorSpec {
  const palette = MAP_PALETTES[theme].nodes
  if (color && Object.hasOwn(palette, color)) {
    return palette[color as TagColor]
  }
  return palette['']
}
