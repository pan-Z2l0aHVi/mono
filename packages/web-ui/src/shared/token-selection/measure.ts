import { definePlugin } from '@greypan/js-kit'

import { observeInlineSize } from '@/shared/resize-observer'

export interface TokenLayoutMeasureHost {
  getContainer(): HTMLElement | null
  getMeasureTrack(): HTMLElement | null
  getTotalCount(): number
  getMaxTags(): number | undefined
  getReservedWidth(): number
  isConnected(): boolean
  onVisibleCountChange(visibleCount: number): void
}

export interface TokenLayoutMeasureApi {
  connect(): void
  disconnect(): void
  schedule(): void
  measureNow(): void
  getVisibleCount(): number
}

/**
 * 轻量单行 Token 折叠测量插件：
 * - 通过共享 `observeInlineSize` 监听容器宽度，仅做测量、不驱动布局；
 * - 隐藏测量轨道只渲染纯文本与固定图标宽占位，避免双份实例化图标；
 * - 按 `N = total - visibleCount` 对应位数的真实 `+N` 胶囊宽度从大到小迭代收敛；
 * - `width <= 0`（如隐藏容器）时跳过折叠重算，断连时取消挂起的 `rAF`。
 */
export function defineTokenLayoutMeasure() {
  return definePlugin<TokenLayoutMeasureApi, TokenLayoutMeasureHost>(host => {
    let disposeResize: (() => void) | null = null
    let rafId: number | null = null
    let lastWidth = -1
    let visibleCount = 0
    let initialized = false

    const applyVisibleCount = (next: number) => {
      if (initialized && next === visibleCount) return
      initialized = true
      visibleCount = next
      host.onVisibleCountChange(next)
    }

    const cancelRaf = () => {
      if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId)
      }
      rafId = null
    }

    const getContainerInnerWidth = (container: HTMLElement): number => {
      const rawWidth = container.getBoundingClientRect().width || container.clientWidth
      if (rawWidth <= 0) return 0
      const containerStyle = getComputedStyle(container)
      const padInline = (parseFloat(containerStyle.paddingLeft) || 0) + (parseFloat(containerStyle.paddingRight) || 0)
      return Math.max(0, rawWidth - padInline)
    }

    const resolveOverflowWidth = (track: HTMLElement, hiddenCount: number): number => {
      const digits = Math.min(3, Math.max(1, String(hiddenCount).length))
      const badge =
        track.querySelector<HTMLElement>(`.token-measure-overflow[data-digits="${digits}"]`) ??
        track.querySelector<HTMLElement>('.token-measure-overflow')
      return badge ? badge.getBoundingClientRect().width : 30
    }

    const measureNow = () => {
      cancelRaf()
      const total = host.getTotalCount()
      if (total <= 0) {
        applyVisibleCount(0)
        return
      }

      const rawMax = host.getMaxTags()
      const hardCap = typeof rawMax === 'number' && Number.isFinite(rawMax) ? Math.max(0, Math.floor(rawMax)) : total
      if (hardCap === 0) {
        applyVisibleCount(0)
        return
      }

      const container = host.getContainer()
      const track = host.getMeasureTrack()
      if (!container || !track) {
        applyVisibleCount(Math.min(total, hardCap))
        return
      }

      const measuredWidth = lastWidth > 0 ? lastWidth : getContainerInnerWidth(container)
      if (measuredWidth <= 0) {
        // 隐藏容器（display: none / width === 0）跳过折叠重算，仅在首次未初始化时给保底值
        if (!initialized) applyVisibleCount(Math.min(total, hardCap))
        return
      }

      const itemEls = Array.from(track.querySelectorAll<HTMLElement>('.token-measure-item'))
      if (itemEls.length === 0) {
        applyVisibleCount(Math.min(total, hardCap))
        return
      }

      const computed = getComputedStyle(track)
      const gap = parseFloat(computed.columnGap || computed.gap) || 4
      const itemWidths = itemEls.map(el => el.getBoundingClientRect().width)
      // jsdom 等无真实排版引擎环境测得全 0 宽时，不触发错误折叠
      if (itemWidths.every(w => w <= 0)) {
        applyVisibleCount(Math.min(total, hardCap))
        return
      }

      const available = Math.max(0, measuredWidth - host.getReservedWidth())
      const measuredCount = itemWidths.length
      const maxCandidate = Math.min(total, hardCap, measuredCount)

      // 预计算后缀和：suffixSum[k] 表示末尾 k 个（最新选中）Token 的总宽度（不含 gap）
      const suffixSum = Array.from({ length: maxCandidate + 1 }, () => 0)
      for (let i = 0; i < maxCandidate; i += 1) {
        suffixSum[i + 1] = suffixSum[i] + itemWidths[measuredCount - 1 - i]
      }

      // 从大到小迭代收敛，按实际隐藏数量 N 的真实位数宽精确扣减左侧 +N 胶囊占用
      let fitted = 1
      for (let candidate = maxCandidate; candidate >= 1; candidate -= 1) {
        const hidden = total - candidate
        const tokensWidth = suffixSum[candidate] + Math.max(0, candidate - 1) * gap
        const overflowWidth = hidden > 0 ? gap + resolveOverflowWidth(track, hidden) : 0
        if (tokensWidth + overflowWidth <= available + 0.5) {
          fitted = candidate
          break
        }
      }

      applyVisibleCount(fitted)
    }

    const schedule = () => {
      if (!host.isConnected()) return
      if (rafId !== null) return
      if (typeof requestAnimationFrame !== 'function') {
        measureNow()
        return
      }
      rafId = requestAnimationFrame(() => {
        rafId = null
        if (!host.isConnected()) return
        measureNow()
      })
    }

    const connect = () => {
      disconnect()
      const container = host.getContainer()
      if (container) {
        disposeResize = observeInlineSize(container, width => {
          lastWidth = width
          if (width > 0) schedule()
        })
      }
      document.fonts?.ready
        ?.then(() => {
          if (host.isConnected()) schedule()
        })
        .catch(() => {})
      schedule()
    }

    const disconnect = () => {
      cancelRaf()
      disposeResize?.()
      disposeResize = null
    }

    const getVisibleCount = () => visibleCount

    return {
      connect,
      disconnect,
      schedule,
      measureNow,
      getVisibleCount
    }
  })
}
