import {
  autoUpdate,
  computePosition,
  flip,
  offset,
  platform,
  shift,
  size,
  type Middleware,
  type Placement,
  type Strategy
} from '@floating-ui/dom'
import { definePlugin } from '@greypan/js-kit'

import { PAGE_SHIFT_SETTLED_EVENT } from './page-shift-event'
import { defineOverlayPositioningGeneration, type OverlayPositioningGeneration } from './positioning-generation'

export interface OverlayOptions {
  placement?: Placement
  offset?: number
  flip?: boolean
  shift?: boolean
  /** panel 宽度与锚点宽度保持一致。 */
  matchWidth?: boolean
  /** panel 至少与锚点同宽，同时允许内容将 panel 撑宽。 */
  minAnchorWidth?: boolean
  strategy?: Strategy
}

/** 虚拟锚点：无对应 DOM 元素的定位基准。context-menu 未走 defineOverlay（私有定位路径的准入见 ADR-0004 §2）。 */
export interface OverlayVirtualAnchor {
  getBoundingClientRect(): DOMRect
}

export type OverlayAnchor = HTMLElement | OverlayVirtualAnchor

export interface OverlayApi {
  isOpen(): boolean
  readonly options: Required<OverlayOptions>
  open(): void
  close(): void
  toggle(): void
  update(options: Partial<OverlayOptions>): void
  updateAnchor(anchor: OverlayAnchor): void
  dispose(): void
}

const DEFAULT_OVERLAY_MIN_WIDTH = 120
const OVERLAY_MIN_WIDTH_VARIABLE = '--wui-overlay-min-width'
const OVERLAY_AVAILABLE_HEIGHT_VARIABLE = '--wui-internal-overlay-available-height'

const DEFAULT_OPTIONS: Required<OverlayOptions> = {
  placement: 'bottom-start',
  offset: 4,
  flip: true,
  shift: true,
  matchWidth: false,
  minAnchorWidth: false,
  strategy: 'absolute'
}

interface WidthStyleState {
  hasManagedStyles: boolean
}

function readOverlayMinWidth(overlay: HTMLElement): number {
  if (typeof getComputedStyle !== 'function') return DEFAULT_OVERLAY_MIN_WIDTH

  const minWidth = Number.parseFloat(getComputedStyle(overlay).getPropertyValue(OVERLAY_MIN_WIDTH_VARIABLE))
  return Number.isFinite(minWidth) ? minWidth : DEFAULT_OVERLAY_MIN_WIDTH
}

function clearManagedWidthStyles(overlay: HTMLElement) {
  overlay.style.removeProperty('width')
  overlay.style.removeProperty('min-width')
}

function createSizeMiddleware(
  overlay: HTMLElement,
  options: Required<OverlayOptions>,
  widthStyles: WidthStyleState,
  positioningGeneration: OverlayPositioningGeneration,
  generation: number
): Middleware {
  const isCurrentGeneration = () => positioningGeneration.isCurrent(generation)
  let minWidth = DEFAULT_OVERLAY_MIN_WIDTH

  if (options.matchWidth) {
    // matchWidth 必须移除之前 minAnchorWidth 写入的 min-width，才能精确跟随 trigger。
    overlay.style.removeProperty('min-width')
    widthStyles.hasManagedStyles = true
  } else if (options.minAnchorWidth) {
    minWidth = readOverlayMinWidth(overlay)
    widthStyles.hasManagedStyles = true
  } else if (widthStyles.hasManagedStyles) {
    clearManagedWidthStyles(overlay)
    widthStyles.hasManagedStyles = false
  }

  return size({
    padding: 8,
    apply({ rects, availableHeight }) {
      if (!isCurrentGeneration()) return
      if (options.matchWidth) {
        overlay.style.width = `${rects.reference.width}px`
      } else if (options.minAnchorWidth) {
        // max-content 让内容决定宽度，min-width 再提供 trigger 与 floor 两个下限。
        overlay.style.width = 'max-content'
        overlay.style.minWidth = `${Math.max(rects.reference.width, minWidth)}px`
      }
      if (Number.isFinite(availableHeight)) {
        overlay.style.setProperty(OVERLAY_AVAILABLE_HEIGHT_VARIABLE, `${Math.max(0, Math.floor(availableHeight))}px`)
      }
    }
  })
}

function createPositioningMiddleware(
  overlay: HTMLElement,
  options: Required<OverlayOptions>,
  widthStyles: WidthStyleState,
  positioningGeneration: OverlayPositioningGeneration,
  generation: number
): Middleware[] {
  const middleware: Middleware[] = [offset(options.offset)]
  if (options.flip) middleware.push(flip())
  if (options.shift) {
    const side = options.placement.split('-')[0]
    middleware.push(shift({ padding: 8, crossAxis: side === 'left' || side === 'right' }))
  }

  middleware.push(createSizeMiddleware(overlay, options, widthStyles, positioningGeneration, generation))

  return middleware
}

function getTransformOrigin(placement: Placement): string {
  const [side, alignment] = placement.split('-')
  const horizontalOrigin = alignment === 'start' ? 'left' : alignment === 'end' ? 'right' : 'center'
  const verticalOrigin = alignment === 'start' ? 'top' : alignment === 'end' ? 'bottom' : 'center'

  if (side === 'top') return `bottom ${horizontalOrigin}`
  if (side === 'bottom') return `top ${horizontalOrigin}`
  if (side === 'left') return `right ${verticalOrigin}`
  return `left ${verticalOrigin}`
}

function isInModalDialog(element: Element): boolean {
  let node: Node | null = element
  while (node) {
    if (node instanceof HTMLDialogElement && node.matches(':modal')) return true
    node = node.parentNode ?? (node instanceof ShadowRoot ? node.host : null)
  }
  return false
}

// Floating UI 把 html 的水平 translate 当成滚动条偏移；模态层的 fixed 子节点以视口为基准。
export const modalPlatform: typeof platform = {
  ...platform,
  async getElementRects(args) {
    const rects = await platform.getElementRects.call(this, args)
    if (args.strategy !== 'fixed' || !isInModalDialog(args.floating)) return rects
    if ((await platform.getOffsetParent(args.floating)) !== args.floating.ownerDocument.defaultView) return rects

    const root = args.floating.ownerDocument.documentElement
    const translate = getComputedStyle(root).translate.split(' ')[0]
    const amount = Number.parseFloat(translate)
    if (!Number.isFinite(amount)) return rects
    const x = translate.endsWith('%') ? (amount * root.getBoundingClientRect().width) / 100 : amount
    return { ...rects, reference: { ...rects.reference, x: rects.reference.x + x } }
  }
}

export const defineOverlay = () =>
  definePlugin<OverlayApi, { anchor: OverlayAnchor; overlay: HTMLElement } & OverlayOptions>(ctx => {
    const options: Required<OverlayOptions> = {
      placement: ctx.placement ?? DEFAULT_OPTIONS.placement,
      offset: ctx.offset ?? DEFAULT_OPTIONS.offset,
      flip: ctx.flip ?? DEFAULT_OPTIONS.flip,
      shift: ctx.shift ?? DEFAULT_OPTIONS.shift,
      matchWidth: ctx.matchWidth ?? DEFAULT_OPTIONS.matchWidth,
      minAnchorWidth: ctx.minAnchorWidth ?? DEFAULT_OPTIONS.minAnchorWidth,
      strategy: ctx.strategy ?? DEFAULT_OPTIONS.strategy
    }

    const overlay = ctx.overlay
    const widthStyles: WidthStyleState = { hasManagedStyles: false }
    let isOpen = false
    let cleanupAutoUpdate: (() => void) | null = null
    let currentAnchor = ctx.anchor
    // 每次刷新都是新定位代；open 期间 autoUpdate 的多次回调属于同一代。
    // reposition/close 会让上一代 promise 失效，避免乱序完成覆盖最新坐标。
    const positioningGeneration = defineOverlayPositioningGeneration().make()

    function updatePosition() {
      const generation = positioningGeneration.next()
      const middleware = createPositioningMiddleware(overlay, options, widthStyles, positioningGeneration, generation)

      const applyPosition = () => {
        void computePosition(currentAnchor, overlay, {
          placement: options.placement,
          strategy: options.strategy,
          platform: modalPlatform,
          middleware
        }).then(({ x, y, placement }) => {
          if (!positioningGeneration.isCurrent(generation) || !isOpen) return
          overlay.style.left = `${x}px`
          overlay.style.top = `${y}px`
          overlay.style.setProperty('--wui-internal-overlay-transform-origin', getTransformOrigin(placement))
        })
      }

      // 立即定位一次，避免 overlay 首帧出现在左上角；autoUpdate 与 visualViewport 共同负责后续滚动/尺寸/软键盘变化。
      applyPosition()
      cleanupAutoUpdate?.()
      const stopAutoUpdate = autoUpdate(currentAnchor, overlay, applyPosition)
      const visualViewport = overlay.ownerDocument.defaultView?.visualViewport
      if (visualViewport) {
        visualViewport.addEventListener('resize', applyPosition)
        visualViewport.addEventListener('scroll', applyPosition)
      }
      cleanupAutoUpdate = () => {
        stopAutoUpdate()
        if (visualViewport) {
          visualViewport.removeEventListener('resize', applyPosition)
          visualViewport.removeEventListener('scroll', applyPosition)
        }
      }
    }

    return {
      isOpen() {
        return isOpen
      },
      options,

      open() {
        if (isOpen) return
        isOpen = true
        overlay.style.display = ''
        overlay.ownerDocument.documentElement.addEventListener(PAGE_SHIFT_SETTLED_EVENT, updatePosition)
        updatePosition()
      },

      close() {
        if (!isOpen) return
        isOpen = false
        overlay.ownerDocument.documentElement.removeEventListener(PAGE_SHIFT_SETTLED_EVENT, updatePosition)
        positioningGeneration.invalidate()
        cleanupAutoUpdate?.()
        cleanupAutoUpdate = null
        overlay.style.removeProperty(OVERLAY_AVAILABLE_HEIGHT_VARIABLE)
      },

      toggle() {
        if (isOpen) this.close()
        else this.open()
      },

      update(nextOptions) {
        Object.assign(options, nextOptions)
        if (isOpen) updatePosition()
      },

      updateAnchor(newAnchor: OverlayAnchor) {
        currentAnchor = newAnchor
        if (isOpen) updatePosition()
      },

      dispose() {
        this.close()
        overlay.style.removeProperty(OVERLAY_AVAILABLE_HEIGHT_VARIABLE)
      }
    }
  })
