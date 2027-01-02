import type { ReactiveController, ReactiveControllerHost } from 'lit'

export interface HeaderGlowScrollSyncOptions {
  active: boolean
  header: HTMLElement | null
  main: HTMLElement | null
  banner: HTMLElement | null
}

const FADE_DISTANCE_PX = 16
const SUBPIXEL_NOISE_THRESHOLD_PX = 0.5
const SATURATION_SAFETY_MARGIN_PX = 8
const SCROLLABLE_OVERFLOW_VALUES = new Set(['auto', 'scroll', 'overlay'])

function isRootScrollElement(node: Element): boolean {
  return node === document.body || node === document.documentElement || node === document.scrollingElement
}

function getParentAcrossShadow(element: Element): Element | null {
  const direct = element.assignedSlot ?? element.parentElement
  if (direct) return direct
  const root = element.getRootNode()
  return root instanceof ShadowRoot ? root.host : null
}

function findScrollContainer(startElement: Element): HTMLElement | Window {
  let current = getParentAcrossShadow(startElement)

  while (current) {
    if (isRootScrollElement(current)) {
      return window
    }

    if (current instanceof HTMLElement) {
      const overflowY = getComputedStyle(current).overflowY
      if (SCROLLABLE_OVERFLOW_VALUES.has(overflowY)) {
        return current
      }
    }

    current = getParentAcrossShadow(current)
  }

  return window
}

/**
 * 随内容滚动进入 header 下方而渐显 header-glow 的控制器：
 * - 通过 `<header>` 与 `<main>` 的实际几何重叠量驱动透明度，天然兼容 `banner`、`sticky-top`、局部滚动容器与回弹。
 * - 滚过渐显区进入稳态深滚后缓存饱和滚动下界，在文档高度未变且滚动位置高于下界时直接 O(1) 短路，避免每次 scroll 调两次 `getBoundingClientRect()`。
 * - 将 `documentElement` / `body` / `scrollingElement` 归一化为 `window`，兼容 OverlayScrollbars 等场景。
 */
export class HeaderGlowScrollController implements ReactiveController {
  private readonly _host: ReactiveControllerHost & HTMLElement

  private _active = false
  private _header: HTMLElement | null = null
  private _main: HTMLElement | null = null
  private _banner: HTMLElement | null = null
  private _scrollContainer: HTMLElement | Window | null = null
  private _resizeObserver: ResizeObserver | null = null
  private _rafId: number | null = null
  private _lastApplied: string | null = null
  private _saturatedScrollFloor: number | null = null
  private _calibratedScrollHeight: number | null = null
  private _listenersBound = false

  constructor(host: ReactiveControllerHost & HTMLElement) {
    this._host = host
    host.addController(this)
  }

  hostConnected(): void {
    if (this._active && this._header && this._main && !this._listenersBound) {
      this._bindObserversAndListeners()
      this._invalidateCalibration()
      this._applyOpacity(true)
    }
  }

  hostDisconnected(): void {
    this._teardown(true)
  }

  sync(options: HeaderGlowScrollSyncOptions): void {
    const { active, header, main, banner } = options

    if (!active || !header || !main || !this._host.isConnected) {
      if (this._header && this._header !== header) {
        this._header.style.removeProperty('--wui-internal-glow-default-opacity')
      }
      this._teardown(true)
      this._active = active
      this._header = header
      this._main = main
      this._banner = banner
      return
    }

    const headerChanged = this._header !== header
    const mainChanged = this._main !== main
    const bannerChanged = this._banner !== banner
    const becameActive = !this._active

    if (headerChanged && this._header) {
      this._header.style.removeProperty('--wui-internal-glow-default-opacity')
    }

    this._active = true
    this._header = header
    this._main = main
    this._banner = banner

    if (becameActive || headerChanged || mainChanged || bannerChanged || !this._listenersBound) {
      this._teardown(false)
      this._scrollContainer = findScrollContainer(this._host)
      this._bindObserversAndListeners()
      this._lastApplied = null
      this._invalidateCalibration()
      this._applyOpacity(true)
    }
  }

  refresh(): void {
    this._handleLayoutChange()
  }

  private readonly _handleScroll = (): void => {
    if (!this._active || !this._header || !this._main || !this._host.isConnected || !this._listenersBound) return

    if (
      this._lastApplied === '1' &&
      this._saturatedScrollFloor !== null &&
      this._calibratedScrollHeight !== null &&
      this._readScrollHeight() === this._calibratedScrollHeight &&
      this._readScrollTop() >= this._saturatedScrollFloor
    ) {
      return
    }

    this._syncFromGeometry()
  }

  private readonly _handleLayoutChange = (): void => {
    if (!this._active || !this._header || !this._main || !this._host.isConnected || !this._listenersBound) return
    this._invalidateCalibration()
    this._syncFromGeometry()
  }

  private _syncFromGeometry(): void {
    const next = this._computeQuantizedOpacity()
    if (next === this._lastApplied) return

    // 0 / 1 边界值立即落地，避免快速甩滚回顶或越过阈值时滞后一帧
    if (next === '0' || next === '1') {
      this._cancelRaf()
      this._commitOpacity(next)
      return
    }

    if (this._rafId !== null) return
    this._rafId = requestAnimationFrame(() => {
      this._rafId = null
      this._applyOpacity(false)
    })
  }

  private _readScrollTop(): number {
    const container = this._scrollContainer
    if (!container || container === window) {
      return window.scrollY
    }
    return container instanceof HTMLElement ? container.scrollTop : window.scrollY
  }

  private _readScrollHeight(): number {
    const container = this._scrollContainer
    if (!container || container === window) {
      return (document.scrollingElement ?? document.documentElement).scrollHeight
    }
    return container instanceof HTMLElement ? container.scrollHeight : 0
  }

  private _invalidateCalibration(): void {
    this._saturatedScrollFloor = null
    this._calibratedScrollHeight = null
  }

  private _computeQuantizedOpacity(): string {
    if (!this._header || !this._main) return '0'
    const rawOverlap = this._header.getBoundingClientRect().bottom - this._main.getBoundingClientRect().top
    if (rawOverlap >= FADE_DISTANCE_PX) {
      this._saturatedScrollFloor = this._readScrollTop() - (rawOverlap - FADE_DISTANCE_PX) + SATURATION_SAFETY_MARGIN_PX
      this._calibratedScrollHeight = this._readScrollHeight()
    } else {
      this._invalidateCalibration()
    }
    const overlap = rawOverlap < SUBPIXEL_NOISE_THRESHOLD_PX ? 0 : rawOverlap
    const t = Math.min(1, Math.max(0, overlap / FADE_DISTANCE_PX))
    const opacity = 1 - (1 - t) * (1 - t)
    const quantized = Math.round(opacity * 1000) / 1000
    return String(quantized)
  }

  private _applyOpacity(force: boolean): void {
    if (!this._active || !this._header || !this._main) return
    const next = this._computeQuantizedOpacity()
    if (!force && next === this._lastApplied) return
    this._commitOpacity(next)
  }

  private _commitOpacity(value: string): void {
    if (!this._header) return
    this._lastApplied = value
    this._header.style.setProperty('--wui-internal-glow-default-opacity', value)
  }

  private _bindObserversAndListeners(): void {
    const container = this._scrollContainer ?? findScrollContainer(this._host)
    this._scrollContainer = container

    container.addEventListener('scroll', this._handleScroll, { passive: true })
    window.addEventListener('resize', this._handleLayoutChange, { passive: true })

    if (typeof ResizeObserver !== 'undefined') {
      this._resizeObserver = new ResizeObserver(this._handleLayoutChange)
      if (this._header) {
        this._resizeObserver.observe(this._header)
      }
      if (this._main) {
        this._resizeObserver.observe(this._main)
      }
      if (this._banner) {
        this._resizeObserver.observe(this._banner)
      }
      if (
        container instanceof HTMLElement &&
        container !== this._main &&
        container !== this._header &&
        container !== this._banner
      ) {
        this._resizeObserver.observe(container)
      } else if (
        container === window &&
        document.body &&
        document.body !== this._main &&
        document.body !== this._header &&
        document.body !== this._banner
      ) {
        this._resizeObserver.observe(document.body)
      }
    }

    this._listenersBound = true
  }

  private _cancelRaf(): void {
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId)
      this._rafId = null
    }
  }

  private _teardown(clearInlineStyle: boolean): void {
    this._cancelRaf()

    if (this._listenersBound) {
      this._scrollContainer?.removeEventListener('scroll', this._handleScroll)
      window.removeEventListener('resize', this._handleLayoutChange)
      this._resizeObserver?.disconnect()
      this._resizeObserver = null
      this._listenersBound = false
    }

    this._scrollContainer = null
    this._lastApplied = null
    this._invalidateCalibration()

    if (clearInlineStyle && this._header) {
      this._header.style.removeProperty('--wui-internal-glow-default-opacity')
    }
  }
}
