import '@/components/button'
import '@/components/drawer'
import '@/components/icon'

import type { IconifyIcon } from '@iconify/types'
import { html, LitElement, nothing, type PropertyValues, unsafeCSS } from 'lit'
import { property, state } from 'lit/decorators.js'
import { classMap } from 'lit/directives/class-map.js'
import { styleMap } from 'lit/directives/style-map.js'

import touchStyle from '@/assets/touch.css?inline'
import glass from '@/classes/glass.css?inline'
import glow from '@/classes/glow.css?inline'
import selection from '@/classes/selection.css?inline'
import { customElement } from '@/shared/custom-element'
import { resolveBuiltinLabelSet } from '@/shared/locale/builtin-labels'
import { defineVisibleAreaTracker, VisibleAreaController } from '@/shared/visible-area'

import { HeaderGlowScrollController } from './header-glow-scroll'
import { SidebarResizer } from './sidebar-resizer'
import style from './style.css?inline'

// Derived from @iconify-json/iconmind (MIT): sidebar-outline-regular
const SIDEBAR_TOGGLE_ICON: IconifyIcon = {
  body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><path d="M14 4h5a3 3 0 0 1 3 3v10a3 3 0 0 1 -3 3H5a3 3 0 0 1 -3 -3V7a3 3 0 0 1 3 -3h5"/><path d="M9 4v16"/></g>',
  width: 24,
  height: 24
}

/**
 * Layout 组件 - 提供页面布局框架，支持 collapsible sidebar 与无 sidebar 模式
 *
 * @fires sidebar-collapsed-change - 桌面端侧边栏 collapse 状态变更请求时触发
 * @fires sidebar-open-change - 移动端侧边栏 Drawer toggle 请求时触发
 * @fires sidebar-width-change - 桌面端侧边栏拖拽调宽结束时触发，携带最终宽度（受控请求）
 * @slot banner - 顶部 Banner 区域（全宽，随页面滚动，可选）
 * @slot header - 内容区顶部 header（sticky）
 * @slot sidebar - 侧边栏内容；Consumer 决定其内部固定区域与滚动容器；`no-sidebar` 置位时不渲染
 * @slot tabbar - 底部 tabbar 区域
 * @slot default - 主内容区
 */
/** `web-ui-layout` 内置无障碍名的成组覆盖；每个 key 对应一处图标控件的 accessible name。 */
export interface LayoutAriaLabels {
  collapseSidebar?: string
  expandSidebar?: string
  resizeSidebar?: string
  openNavigationMenu?: string
  mainNavigation?: string
}

@customElement('web-ui-layout')
export class WebUiLayout extends LitElement {
  static override styles = [
    unsafeCSS(touchStyle),
    unsafeCSS(glass),
    unsafeCSS(glow),
    unsafeCSS(selection),
    unsafeCSS(style)
  ]

  /**
   * 关闭整块 sidebar：桌面端不渲染 aside 与 collapse Toggle，移动端不渲染 header Toggle 与 Drawer。
   *
   * 它是布局模式而不是 collapse 的别名：`sidebar-collapsed` 只收窄桌面 aside，本属性把侧边栏
   * 结构本身从树里去掉。`sidebar` slot 随之不渲染（消费方节点仍留在 light DOM），
   * 侧边栏相关事件与属性在该模式下不产生可见效果。
   */
  @property({ type: Boolean, attribute: 'no-sidebar', reflect: true })
  noSidebar = false

  /**
   * 启用桌面端 Sidebar 的 collapse 入口。
   *
   * 只有声明了本属性，layout 才渲染收起 / 展开 Toggle，也才会因为点击而派发
   * `sidebar-collapsed-change`。桌面宽度仍由受控属性 `sidebar-collapsed` 决定，
   * 未声明本属性不会阻止它收窄；移动端 Drawer 的 header Toggle 不受影响。
   */
  @property({ type: Boolean, attribute: 'sidebar-collapsible', reflect: true })
  sidebarCollapsible = false

  /**
   * 桌面端 Sidebar 的持久布局偏好。
   *
   * `true` 只会将桌面 Sidebar 收窄到 `collapsedWidth`，不会影响移动端 Drawer。
   * 它不与 `sidebarOpen` 合并：前者是跨视口保留的密度选择，后者是移动端瞬时的 modal 可见性。
   *
   * 两处渲染的是同一份 `sidebar` slot 内容，所以本属性只负责桌面 aside 的几何：Consumer
   * 若让自己的 slot 内容跟着它变形态（隐藏 label、改排布），必须按 `mobile` 收窄那个条件
   * （例如 `collapsed && !layout.mobile`，或 CSS 的 `web-ui-layout[mobile]`），
   * 否则 collapsed state 会一路渲染进移动端 Drawer（issue #195）。
   */
  @property({ type: Boolean, attribute: 'sidebar-collapsed', reflect: true })
  sidebarCollapsed = false

  @property({ type: String, attribute: 'sidebar-width', reflect: true })
  sidebarWidth = '240px'

  @property({ type: String, attribute: 'collapsed-width', reflect: true })
  collapsedWidth = '60px'

  /** 启用桌面端 Sidebar 拖拽调宽（collapsed state 隐藏 handle）。 */
  @property({ type: Boolean, attribute: 'sidebar-resizable', reflect: true })
  sidebarResizable = false

  /**
   * 拖拽调宽的下限（px，其他单位不解析）；未设置时回退为 `collapsedWidth`，
   * 防止拖到不可用宽度。上限 `sidebar-max-width` 受内置 50vw 硬上限钳制。
   */
  @property({ type: String, attribute: 'sidebar-min-width', reflect: true })
  sidebarMinWidth = ''

  /** 拖拽调宽的上限（px，其他单位不解析）；始终受内置 50vw 硬上限钳制。 */
  @property({ type: String, attribute: 'sidebar-max-width', reflect: true })
  sidebarMaxWidth = ''

  /**
   * 移动端 web-ui-drawer 的瞬时可见性。
   *
   * Drawer Toggle、Escape 和 backdrop 关闭都通过 `sidebar-open-change` 请求更新它；它不会改变桌面端的 collapse preference。
   * 因而不与 `sidebarCollapsed` 合并，避免响应式切换时将一次移动端交互误写为桌面端布局选择。
   */
  @property({ type: Boolean, attribute: 'sidebar-open', reflect: true })
  sidebarOpen = false

  /**
   * 在头部插槽内容背后显示装饰性晕染。
   *
   * 静止位于顶部时默认保持透明（`opacity: 0`），避免首行内容发白遮挡；当正文随滚动进入 `header` 下方（前 `16px`
   * 重叠区间）时平滑渐显至 `1`。如需在顶部常驻显示，可通过 `--wui-glow-opacity: 1` 显式覆盖。
   */
  @property({ type: Boolean, attribute: 'header-glow', reflect: true })
  headerGlow = false

  /** 移动端 header 占满宽度，消费方为悬浮的侧栏开关预留首行空间。 */
  @property({ type: Boolean, attribute: 'mobile-header-full-width', reflect: true })
  mobileHeaderFullWidth = false

  /**
   * 桌面端悬浮侧边栏模式（仅在桌面端且未设置 `no-sidebar` 时生效）。
   *
   * 开启后，侧边栏脱离主文档流悬浮于主内容区上方，`main` 铺满全宽（适合地图、画板、全出血媒体视图）；
   * `header` 与 `footer` 自动通过 `margin-left` 避让侧边栏宽度，并通过只读 CSS 变量
   * `--wui-layout-sidebar-inset` 向外部子树暴露当前侵入宽度（非生效态恒为 `0px`）。
   * 移动端仍由 `web-ui-drawer` 承接，`no-sidebar` 置位时不生效。
   */
  @property({ type: Boolean, attribute: 'sidebar-overlay', reflect: true })
  sidebarOverlay = false

  /** 内置无障碍名的成组覆盖；未提供的 key 回退内置英文文案（见 ADR-0003）。 */
  @property({ attribute: false }) ariaLabels?: LayoutAriaLabels

  /** 由调用方控制是否使用移动端布局。 */
  @property({ type: Boolean, reflect: true })
  mobile = false

  /*
   * 两侧 Toggle 共用同一枚内联的 iconmind:sidebar-outline-regular（MIT）图标：
   * 它的 24 画布自带约 5px 内缩（主体 14×14），16px 会读成比同尺寸满幅图标小一档，
   * 所以显式抬到 18px。图形不带方向语义，故不再按 collapse 状态镜像翻转——镜像后
   * 分隔线跑到右侧，会被读成「右侧栏」（移动端那枚原本就是静态的）。
   */
  private readonly _sidebarToggleIcon = html`<web-ui-icon .icon=${SIDEBAR_TOGGLE_ICON}></web-ui-icon>`

  private readonly _visibleBanner = defineVisibleAreaTracker({
    onVisibleAreaChange: area => {
      this.style.setProperty('--wui-layout-visible-banner-height', `${area.height}px`)
    }
  }).make()

  constructor() {
    super()
    new VisibleAreaController(this, this._visibleBanner)
  }
  private readonly _headerGlowScroll = new HeaderGlowScrollController(this)

  private _toggleSidebar() {
    if (this.mobile) {
      this._emitSidebarOpenChange(!this.sidebarOpen)
      return
    }

    this._emitSidebarCollapsedChange(!this.sidebarCollapsed)
  }

  private _emitSidebarCollapsedChange(collapsed: boolean) {
    this.dispatchEvent(
      new CustomEvent('sidebar-collapsed-change', {
        detail: { collapsed },
        bubbles: true,
        composed: true
      })
    )
  }

  private _emitSidebarOpenChange(open: boolean) {
    this.dispatchEvent(
      new CustomEvent('sidebar-open-change', {
        detail: { open },
        bubbles: true,
        composed: true
      })
    )
  }

  private _onDrawerChange(e: CustomEvent<{ open: boolean }>) {
    e.stopPropagation()
    this._emitSidebarOpenChange(e.detail.open)
  }

  // 拖拽中的临时宽度；由 render 的 styleMap 统一写入，避免与 Lit 样式管理竞争。
  @state() private _resizeWidth: string | null = null

  // 拖拽调宽状态与模式切换瞬态抑过渡标记；同步挂到 .layout-body 供 header/footer 消费。
  @state() private _isResizing = false
  @state() private _suppressOverlayTransition = false

  private _hasComputedOverlayState = false
  private _wasOverlayActive = false
  private _sidebarInsetCss = '0px'
  private _overlayTransitionRaf1: number | null = null
  private _overlayTransitionRaf2: number | null = null

  private readonly _sidebarResizer = new SidebarResizer({
    host: this,
    getAside: () => this.renderRoot.querySelector('aside'),
    onResizeWidthChange: width => {
      this._resizeWidth = width
    },
    onResizingChange: resizing => {
      const wasResizing = this._isResizing
      this._isResizing = resizing
      // 拖拽释放瞬间由受控宿主（Vue/React 等）异步回写 sidebarWidth；
      // 跨帧抑制 header/footer 过渡，避免回写落地前出现向旧宽度的回弹闪动。
      if (wasResizing && !resizing && this._wasOverlayActive) {
        this._triggerSuppressOverlayTransition()
      }
    },
    onWidthCommit: width => {
      this.dispatchEvent(
        new CustomEvent('sidebar-width-change', {
          detail: { width },
          bubbles: true,
          composed: true
        })
      )
    }
  })

  private _handleResizeFocus() {
    this._sidebarResizer.handleFocus()
  }

  private _handleResizePointerDown(e: PointerEvent) {
    this._sidebarResizer.handlePointerDown(e)
  }

  private _handleResizeKeydown(e: KeyboardEvent) {
    this._sidebarResizer.handleKeydown(e)
  }

  override connectedCallback() {
    super.connectedCallback()
    void this.updateComplete.then(() => {
      if (this.isConnected) this._syncBannerPresence()
    })
  }

  override disconnectedCallback() {
    super.disconnectedCallback()
    this._sidebarResizer.reset()
    this._cancelSuppressOverlayTransition()
    this._suppressOverlayTransition = false
  }

  private _cancelSuppressOverlayTransition() {
    if (this._overlayTransitionRaf1 !== null) {
      cancelAnimationFrame(this._overlayTransitionRaf1)
      this._overlayTransitionRaf1 = null
    }
    if (this._overlayTransitionRaf2 !== null) {
      cancelAnimationFrame(this._overlayTransitionRaf2)
      this._overlayTransitionRaf2 = null
    }
  }

  private _triggerSuppressOverlayTransition() {
    this._cancelSuppressOverlayTransition()
    this._suppressOverlayTransition = true
    // 双帧 rAF 确保带 .no-overlay-transition 的一帧先完成样式提交与绘制，再恢复过渡。
    this._overlayTransitionRaf1 = requestAnimationFrame(() => {
      this._overlayTransitionRaf1 = null
      this._overlayTransitionRaf2 = requestAnimationFrame(() => {
        this._overlayTransitionRaf2 = null
        this._suppressOverlayTransition = false
      })
    })
  }

  override firstUpdated() {
    this._syncBannerPresence()
    this._sidebarResizer.syncAria()
  }

  protected override updated(changed: PropertyValues) {
    super.updated(changed)
    this._headerGlowScroll.sync({
      active: this.headerGlow,
      header: this.renderRoot.querySelector('header'),
      main: this.renderRoot.querySelector('main'),
      banner: this.renderRoot.querySelector<HTMLElement>('.layout-banner')
    })
  }

  private _onBannerSlotChange() {
    this._syncBannerPresence()
    this._headerGlowScroll.refresh()
  }

  private _syncBannerPresence() {
    const bannerSlot = this.renderRoot.querySelector<HTMLSlotElement>('slot[name="banner"]')
    const hasBanner =
      bannerSlot
        ?.assignedNodes()
        .some(
          node =>
            node.nodeType === Node.ELEMENT_NODE || (node.nodeType === Node.TEXT_NODE && !!node.textContent?.trim())
        ) ?? false
    const banner = this.shadowRoot?.querySelector<HTMLElement>('.layout-banner') ?? null
    this._visibleBanner.setTarget(hasBanner ? banner : null)
  }

  /*
   * 切到无 sidebar 模式会卸载 aside；先终结进行中的拖拽与未提交的临时宽度，
   * 否则手势悬挂，切回桌面后新拖拽会在 `_isResizing()` 入口被拦下。
   */
  protected override willUpdate(changed: PropertyValues) {
    super.willUpdate(changed)
    if ((changed.has('noSidebar') && this.noSidebar) || (changed.has('mobile') && this.mobile))
      this._sidebarResizer.reset()

    const isOverlayActive = this.sidebarOverlay && !this.mobile && !this.noSidebar
    if (this._hasComputedOverlayState && this._wasOverlayActive !== isOverlayActive) {
      this._triggerSuppressOverlayTransition()
    }
    this._wasOverlayActive = isOverlayActive
    this._hasComputedOverlayState = true

    const inset = isOverlayActive
      ? (() => {
          const raw = (this._resizeWidth ?? (this.sidebarCollapsed ? this.collapsedWidth : this.sidebarWidth)).trim()
          const fallback = this.sidebarCollapsed ? '60px' : '240px'
          return `min(50vw, ${raw || fallback})`
        })()
      : '0px'

    if (this._sidebarInsetCss !== inset || !this.style.getPropertyValue('--wui-layout-sidebar-inset')) {
      this._sidebarInsetCss = inset
      this.style.setProperty('--wui-layout-sidebar-inset', inset)
    }
  }

  override render() {
    const showSidebar = !this.noSidebar
    const isSidebarOpen = !this.sidebarCollapsed
    // 拖拽中的临时宽度优先于 prop 宽度；移动端宽度由 Drawer 内部变量管理。
    const sidebarStyle = this.mobile
      ? {}
      : { width: this._resizeWidth ?? (this.sidebarCollapsed ? this.collapsedWidth : this.sidebarWidth) }

    const toggleLabel = resolveBuiltinLabelSet(this.ariaLabels, isSidebarOpen ? 'collapseSidebar' : 'expandSidebar')

    const desktopToggle = this.sidebarCollapsible
      ? html`
          <web-ui-button
            class="sidebar-toggle"
            icon
            variant="ghost"
            @click="${this._toggleSidebar}"
            aria-label=${toggleLabel}
          >
            ${this._sidebarToggleIcon}
          </web-ui-button>
        `
      : nothing

    const sidebarViewport = html`
      <div class="sidebar-viewport">
        <slot name="sidebar"></slot>
      </div>
    `

    const header = html`
      <header class="${classMap({ 'wui-glow': this.headerGlow, 'wui-glow-bottom': this.headerGlow })}">
        ${
          this.mobile && showSidebar
            ? html`
                <web-ui-button
                  class="mobile-toggle"
                  icon
                  variant="glass"
                  @click="${this._toggleSidebar}"
                  aria-label=${resolveBuiltinLabelSet(this.ariaLabels, 'openNavigationMenu')}
                >
                  ${this._sidebarToggleIcon}
                </web-ui-button>
              `
            : nothing
        }
        <slot name="header"></slot>
      </header>
    `

    const contentLayout = html`
      <div class="layout-content">
        ${header}
        <main><slot></slot></main>
        <footer><slot name="tabbar"></slot></footer>
      </div>
    `

    const resizeAria = this.sidebarResizable && !this.sidebarCollapsed ? this._sidebarResizer.resolveAria() : null
    this._sidebarResizer.recordRenderedAria(resizeAria)

    const desktopLayout = html`
      <div
        class="${classMap({
          'layout-body': true,
          'is-resizing': this._isResizing,
          'no-overlay-transition': this._suppressOverlayTransition
        })}"
        style="${styleMap({
          '--wui-internal-layout-sidebar-inset': this._sidebarInsetCss
        })}"
      >
        <div class="sidebar-wrapper">
          <aside
            class="${classMap({
              collapsed: !isSidebarOpen
            })}"
            style="${styleMap(sidebarStyle)}"
          >
            <div class="aside-panel wui-glass">
              ${sidebarViewport}
              ${this.sidebarCollapsible ? html`<div class="sidebar-toggle-area">${desktopToggle}</div>` : nothing}
            </div>
            ${
              resizeAria
                ? html`
                    <div
                      class="sidebar-resize-handle wui-no-select"
                      role="separator"
                      tabindex="0"
                      aria-orientation="vertical"
                      aria-label=${resolveBuiltinLabelSet(this.ariaLabels, 'resizeSidebar')}
                      aria-valuemin=${String(resizeAria.min)}
                      aria-valuemax=${String(resizeAria.max)}
                      aria-valuenow=${String(resizeAria.now)}
                      @focus=${this._handleResizeFocus}
                      @pointerdown=${this._handleResizePointerDown}
                      @keydown=${this._handleResizeKeydown}
                    ></div>
                  `
                : nothing
            }
          </aside>
        </div>
        ${contentLayout}
      </div>
    `

    const mobileDrawer = html`
      <web-ui-drawer
        placement="left"
        ?open="${this.sidebarOpen}"
        controlled
        draggable
        page-shift
        .ariaDialogLabel=${resolveBuiltinLabelSet(this.ariaLabels, 'mainNavigation')}
        @open-change="${this._onDrawerChange}"
        style="${styleMap({
          '--wui-drawer-width': this.sidebarWidth,
          '--wui-drawer-radius': 'var(--wui-layout-sidebar-radius, 24px)',
          '--wui-drawer-content-padding': 'var(--wui-layout-sidebar-content-padding, var(--wui-space-5, 20px))',
          '--wui-drawer-inset-top': 'var(--wui-layout-sidebar-padding-top, var(--wui-space-2, 8px))',
          '--wui-drawer-inset-left': 'var(--wui-layout-sidebar-padding-left, var(--wui-space-2, 8px))',
          '--wui-drawer-inset-bottom': 'var(--wui-layout-sidebar-padding-bottom, var(--wui-space-2, 8px))'
        })}"
      >
        ${sidebarViewport}
      </web-ui-drawer>
    `

    /*
     * 无 sidebar 模式只留内容列：桌面 aside 与移动端 Toggle / Drawer 都不进树，
     * `sidebar` slot 因而没有渲染出口（消费方节点仍留在 light DOM）。
     */
    const layoutBody = showSidebar
      ? this.mobile
        ? html`${contentLayout}${mobileDrawer}`
        : desktopLayout
      : contentLayout

    return html`
      <div class="layout-page">
        <div class="layout-banner">
          <slot name="banner" @slotchange="${this._onBannerSlotChange}"></slot>
        </div>
        ${layoutBody}
      </div>
    `
  }

  declare readonly $events: {
    'sidebar-collapsed-change': CustomEvent<{ collapsed: boolean }>
    'sidebar-open-change': CustomEvent<{ open: boolean }>
    'sidebar-width-change': CustomEvent<{ width: string }>
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'web-ui-layout': WebUiLayout
  }
}
