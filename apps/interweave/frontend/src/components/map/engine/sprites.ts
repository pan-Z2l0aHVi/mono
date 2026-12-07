import { definePlugin } from '@greypan/js-kit'

import type { TagColor } from '@/stores/library'

import { getNodeColorSpec } from './palette'
import type { MapTheme } from './types'

const GLOW_SPRITE_LOGICAL_SIZE = 128

export interface GlowSpriteCacheOptions {
  theme: MapTheme
  dpr: number
}

export interface GlowSpriteCacheApi {
  updateContext: (theme: MapTheme, dpr: number) => boolean
  getGlow: (color: TagColor | string | null | undefined, strong: boolean) => HTMLCanvasElement | null
  clear: () => void
}

/**
 * 离屏光晕贴图缓存：仅缓存径向渐变柔光（高频昂贵绘制），节点主体圆与孤立虚线圈
 * 保留矢量 arc() 绘制，确保任意缩放倍率下边缘绝对锐利。
 */
export const defineGlowSpriteCache = () =>
  definePlugin<GlowSpriteCacheApi, GlowSpriteCacheOptions>(options => {
    let theme: MapTheme = options.theme
    let dpr = Math.max(1, Math.min(3, options.dpr || 1))
    const cache = new Map<string, HTMLCanvasElement>()

    function updateContext(nextTheme: MapTheme, nextDpr: number): boolean {
      const clampedDpr = Math.max(1, Math.min(3, nextDpr || 1))
      if (theme === nextTheme && dpr === clampedDpr) return false
      theme = nextTheme
      dpr = clampedDpr
      cache.clear()
      return true
    }

    function getGlow(color: TagColor | string | null | undefined, strong: boolean): HTMLCanvasElement | null {
      if (typeof document === 'undefined') return null
      const key = `${color || 'default'}:${strong ? 'strong' : 'soft'}`
      const existing = cache.get(key)
      if (existing) return existing

      const spec = getNodeColorSpec(theme, color)
      const size = Math.round(GLOW_SPRITE_LOGICAL_SIZE * dpr)
      const canvas = document.createElement('canvas')
      canvas.width = size
      canvas.height = size
      const ctx = canvas.getContext('2d')
      if (!ctx) return null

      const half = size / 2
      const grad = ctx.createRadialGradient(half, half, half * 0.12, half, half, half)
      if (strong) {
        grad.addColorStop(0, spec.glow)
        grad.addColorStop(0.5, spec.glow)
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)')
      } else {
        grad.addColorStop(0, spec.glow)
        grad.addColorStop(0.55, 'rgba(0, 0, 0, 0)')
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)')
      }

      ctx.fillStyle = grad
      ctx.fillRect(0, 0, size, size)
      cache.set(key, canvas)
      return canvas
    }

    function clear(): void {
      cache.clear()
    }

    return {
      updateContext,
      getGlow,
      clear
    }
  })
