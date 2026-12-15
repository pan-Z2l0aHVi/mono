import { attachDragGesture, clamp, type DragGestureHandle } from '@/shared/gesture'

export interface SidebarResizeAria {
  readonly min: number
  readonly max: number
  readonly now: number
}

export interface SidebarResizeHostState {
  readonly sidebarResizable: boolean
  readonly sidebarCollapsed: boolean
  readonly mobile: boolean
  readonly sidebarWidth: string
  readonly collapsedWidth: string
  readonly sidebarMinWidth: string
  readonly sidebarMaxWidth: string
  requestUpdate(): void
}

export interface SidebarResizerOptions {
  readonly host: SidebarResizeHostState
  getAside(): HTMLElement | null
  onResizeWidthChange(width: string | null): void
  onResizingChange?(resizing: boolean): void
  onWidthCommit(width: string): void
}

function parsePx(value: string, fallback: number): number {
  const parsed = Number.parseFloat(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

/**
 * 桌面端 Sidebar 拖拽与键盘（WAI-ARIA splitter）调宽控制器。
 *
 * 私有同级模块，收口边界解析、ARIA valuemin/valuemax/valuenow 同步、指针拖拽手势
 * 与键盘步进逻辑，让 `web-ui-layout` 主文件聚焦于布局与插槽编排。
 */
export class SidebarResizer {
  private _gesture: DragGestureHandle | null = null
  private _startWidth = 0
  private _activeWidth: string | null = null
  private _isResizing = false
  private _lastAria: SidebarResizeAria | null = null

  constructor(private readonly _options: SidebarResizerOptions) {}

  get width(): string | null {
    return this._activeWidth
  }

  isResizing(): boolean {
    return this._gesture?.isDragging() ?? false
  }

  private _resolveMinWidth(): number {
    return this._options.host.sidebarMinWidth
      ? parsePx(this._options.host.sidebarMinWidth, parsePx(this._options.host.collapsedWidth, 68))
      : parsePx(this._options.host.collapsedWidth, 68)
  }

  private _resolveMaxWidth(): number {
    // 组件内置硬上限：Sidebar 最多占视口一半（无需调用方设置）。
    // 调用方 sidebar-max-width 在该上限内生效，防止拖拽占据整个视口。
    const halfViewport = Math.floor(window.innerWidth / 2)
    const configured = this._options.host.sidebarMaxWidth
      ? parsePx(this._options.host.sidebarMaxWidth, halfViewport)
      : halfViewport
    const upper = Math.min(configured, halfViewport)
    return Math.max(upper, this._resolveMinWidth())
  }

  resolveAria(): SidebarResizeAria {
    const min = Math.round(this._resolveMinWidth())
    const max = Math.max(min, Math.round(this._resolveMaxWidth()))

    let rawNow: number
    if (this._activeWidth !== null) {
      rawNow = parsePx(this._activeWidth, min)
    } else {
      const pxMatch = /^\s*(\d+(?:\.\d+)?)px\s*$/i.exec(this._options.host.sidebarWidth)
      if (pxMatch) {
        rawNow = Number.parseFloat(pxMatch[1]!)
      } else {
        const aside = this._options.getAside()
        rawNow = aside
          ? parsePx(window.getComputedStyle(aside).width, min)
          : parsePx(this._options.host.sidebarWidth, min)
      }
    }

    const now = Math.round(clamp(rawNow, min, max))
    return { min, max, now }
  }

  recordRenderedAria(aria: SidebarResizeAria | null): void {
    this._lastAria = aria
  }

  syncAria(): void {
    if (!this._options.host.sidebarResizable || this._options.host.sidebarCollapsed || this._options.host.mobile) return
    const next = this.resolveAria()
    if (
      this._lastAria &&
      this._lastAria.min === next.min &&
      this._lastAria.max === next.max &&
      this._lastAria.now === next.now
    ) {
      return
    }
    this._options.host.requestUpdate()
  }

  handleFocus(): void {
    this.syncAria()
  }

  handlePointerDown(e: PointerEvent): void {
    if (
      !this._options.host.sidebarResizable ||
      this._options.host.sidebarCollapsed ||
      this._options.host.mobile ||
      this.isResizing()
    )
      return
    // jsdom 等环境的 PointerEvent 可能缺失 isPrimary，仅在明确为 false（多点触控副指针）时拒绝。
    if (Object.is(e.isPrimary, false)) return

    const aside = this._options.getAside()
    if (!aside) return

    this.syncAria()

    // 拖拽起点以 computed width 为准，保证零位移松手不会派发陈旧宽度。
    this._startWidth = parsePx(window.getComputedStyle(aside).width, parsePx(this._options.host.sidebarWidth, 240))
    this._setActiveWidth(null)
    this._setResizing(true)
    aside.classList.add('is-resizing')

    this._gesture = attachDragGesture(e, {
      axis: 'x',
      onMove: info => {
        // 向右拖增宽、向左拖收窄（handle 在右缘）；钳制在 [min, max] 与视口内。
        const next = this._startWidth + info.deltaX
        const clamped = clamp(next, this._resolveMinWidth(), this._resolveMaxWidth())
        this._setActiveWidth(`${Math.round(clamped)}px`)
      },
      onEnd: () => {
        // 零位移松手（点击而非拖拽）不视为调宽动作：按 cancel 语义静默收尾。
        if (this._activeWidth === null) {
          this.reset()
          return
        }
        const width = this._activeWidth
        this.reset()
        // 受控契约：松手派发请求并交还 prop 管辖，由 Consumer 回写 sidebar-width。
        this._options.onWidthCommit(width)
      },
      onCancel: () => {
        this.reset()
      }
    })
  }

  // 键盘调宽（WAI-ARIA splitter 模式）：方向键步进 16px（Shift 加速 64px），
  // Home/End 直接到 min/max；每次有效按键立即派发 `sidebar-width-change` 交由
  // 调用方受控回写与持久化，不滞留未提交的临时宽度。
  handleKeydown(e: KeyboardEvent): void {
    if (
      !this._options.host.sidebarResizable ||
      this._options.host.sidebarCollapsed ||
      this._options.host.mobile ||
      this.isResizing()
    )
      return

    this.syncAria()
    const min = this._resolveMinWidth()
    const max = this._resolveMaxWidth()
    const aside = this._options.getAside()
    // 优先读取受控像素 prop，避免连续按键时读到 CSS width 过渡动画中间值；
    // 非 px 表达式（如百分比/clamp）回退到 computed width。
    const pxMatch = /^\s*(\d+(?:\.\d+)?)px\s*$/i.exec(this._options.host.sidebarWidth)
    const current = pxMatch
      ? Number.parseFloat(pxMatch[1]!)
      : parsePx(aside ? window.getComputedStyle(aside).width : this._options.host.sidebarWidth, min)
    const step = e.shiftKey ? 64 : 16
    let next: number

    switch (e.key) {
      case 'ArrowLeft':
        next = clamp(current - step, min, max)
        break
      case 'ArrowRight':
        next = clamp(current + step, min, max)
        break
      case 'Home':
        next = min
        break
      case 'End':
        next = max
        break
      default:
        return
    }
    e.preventDefault()
    const rounded = Math.round(next)
    if (rounded === Math.round(current)) return
    this._options.onWidthCommit(`${rounded}px`)
  }

  // 终结进行中的拖拽：清手势状态、移除跟手 class，宽度过渡回 prop 管辖，不派发事件。
  // pointer cancel、跨越移动端断点和切入 no-sidebar 时共用此收尾。
  reset(): void {
    this._gesture?.destroy()
    this._gesture = null
    this._options.getAside()?.classList.remove('is-resizing')
    this._setResizing(false)
    this._setActiveWidth(null)
  }

  private _setResizing(resizing: boolean): void {
    if (this._isResizing === resizing) return
    this._isResizing = resizing
    this._options.onResizingChange?.(resizing)
  }

  private _setActiveWidth(width: string | null): void {
    this._activeWidth = width
    this._options.onResizeWidthChange(width)
  }
}
