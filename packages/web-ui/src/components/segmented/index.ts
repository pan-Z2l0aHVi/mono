import { html, LitElement, type PropertyValues, unsafeCSS } from 'lit'
import { property, state } from 'lit/decorators.js'
import { classMap } from 'lit/directives/class-map.js'
import { ifDefined } from 'lit/directives/if-defined.js'

import touchStyle from '@/assets/touch.css?inline'
import glass from '@/classes/glass.css?inline'
import { customElement } from '@/shared/custom-element'
import { installPointerFocusSuppression } from '@/shared/focus/pointer-focus'
import { FormAssociated, FormAssociationController } from '@/shared/form-association'
import { attachDragGesture, type DragGestureHandle } from '@/shared/gesture/drag-gesture'
import { clamp, isPointInRect, snapToNearest } from '@/shared/gesture/physics'
import { defineGroupCoordinator, GroupController } from '@/shared/group-management'
import { normalizeLiteral } from '@/shared/normalize'
import { parseDuration } from '@/shared/theme/duration'
import { commitLayout } from '@/shared/transition/commit-layout'

import type { WebUiSegmentedTrigger } from '../segmented-trigger'

import style from './style.css?inline'

installPointerFocusSuppression()

const ALLOWED_VARIANTS = ['inset', 'raised'] as const

/*
 * indicator 移动时长取 `--wui-duration-trigger`，与 CSS 里 left / width 那两条 transition 同一个值。
 * 读不到 token 或格式不符时兜底 160（CSS 的 fallback 同值），负值钳到 0。
 *
 * reduced-motion 下不需要额外分支：theme 已把该 token 归零，settle 窗口随之变成 0，
 * 落定门自动退化成「每一步都直接落定」，而那本来就是 0ms 过渡的观感。
 */
function triggerDuration(el: HTMLElement): number {
  const parsed = parseDuration(getComputedStyle(el).getPropertyValue('--wui-duration-trigger'))
  return parsed === null ? 160 : Math.max(0, parsed)
}

function findSelectedTriggerByValue(
  triggers: Iterable<WebUiSegmentedTrigger>,
  value: string
): WebUiSegmentedTrigger | undefined {
  if (!value) return undefined

  let selected: WebUiSegmentedTrigger | undefined
  for (const trigger of triggers) {
    if (trigger.value !== value) continue
    if (!selected) selected = trigger
    if (trigger.checked) return trigger
  }
  return selected
}

@customElement('web-ui-segmented')
export class WebUiSegmented extends FormAssociated(LitElement) {
  // track 与 glass 按钮同源（.wui-glass 提供 --wui-color-surface-glass、backdrop blur、描边环与投影，
  // 且全状态同值）；indicator 恒挂同一配方，静止态由 surface-segmented 实色
  // 盖住玻璃输出，按压与拖拽态才透出玻璃。
  // variant="raised" 切回经典形态：flat 灰 track（surface-segmented-track、无环无投影）+
  // 实体 indicator（surface-selected + 柔投影；浅色取 #fff、深色取 #1c1c1f，比 track 低一档），
  // 按压/拖拽态两变体同为透明玻璃；
  // 视觉差异全部由 :host([variant=...]) 规则承载，见 style.css。
  static override styles = [unsafeCSS(touchStyle), unsafeCSS(glass), unsafeCSS(style)]
  @property({ type: String, reflect: true }) name = ''

  @property({ type: String, reflect: true })
  get variant(): 'inset' | 'raised' {
    return this._variant
  }
  set variant(v: string) {
    const old = this._variant
    this._variant = normalizeLiteral(v, ALLOWED_VARIANTS, 'inset')
    this.requestUpdate('variant', old)
  }
  private _variant: 'inset' | 'raised' = 'inset'

  @property({ type: Boolean, reflect: true }) disabled = false
  @property({ type: Boolean, reflect: true }) required = false
  @property({ type: Boolean, reflect: true }) full = false

  /**
   * 内部 `role="listbox"` 的可访问名称。分组语义的宿主在 light DOM，而 listbox 在 shadow DOM
   * 内部，宿主上的 `aria-label` 不会自动继承，必须显式转发。
   */
  @property({ type: String, attribute: 'aria-label' }) override ariaLabel: string | null = null

  @state() private _value = ''
  @state() private _indicatorReady = false
  @state() private _settling = false
  @state() private _pressed = false
  @state() private _isDragging = false

  private _dragGestureHandle: DragGestureHandle | null = null
  private readonly _resizeObserver =
    typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => void this._updateIndicator())
  private readonly _glassHoverObserver =
    typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => this._syncGlassHover())
  /*
   * 飞行令牌 + 世代号（与 web-ui-theme 的 View Transition 飞行门同构）。
   *
   * 缺陷形态：indicator 的 left / width 带着 160ms 过渡，而快速连点会连着改 value。若每次改值
   * 都照常起一段过渡，第二段过渡要从**第一段的插值中途**重新起步——indicator 于是永远慢半拍，
   * 连点结束时还要再等一整轮才停到终值，与「已经选到第几项」对不上。
   *
   * 门的作用：上一段移动还在飞行时到达的新值**直接落定**——不排队、不重启插值。
   * 落定这一趟自己也要占一段飞行窗口，否则第三次连点又会在落定途中起一段新过渡。
   * 世代号用来丢弃过期回调：窗口到期时若已经有更新的飞行在跑（快速连点会连开窗口），
   * 旧定时器只能提前退出，否则它会把新一轮的落定状态一并清掉、门形同虚设。
   */
  private _settleFlight: object | null = null
  private _settleRequest = 0
  private _settleTimer: number | undefined

  override connectedCallback() {
    super.connectedCallback()
    this._resizeObserver?.observe(this)
    this._glassHoverObserver?.observe(this, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['disabled', 'checked']
    })
    // HTML 解析可先连接 group、后 upgrade trigger；等子项定义完成后再核对一次选中态。
    void customElements.whenDefined('web-ui-segmented-trigger').then(async () => {
      if (!this.isConnected) return
      const triggers = [...this.querySelectorAll<WebUiSegmentedTrigger>('web-ui-segmented-trigger')]
      // 等待 upgrade 时触发的首轮 Lit 更新完成，再修正连接期间写入的旧值。
      await Promise.all(triggers.map(trigger => trigger.updateComplete))
      if (this.isConnected) this._groupController.sync()
    })
  }

  override disconnectedCallback() {
    super.disconnectedCallback()
    this._setGlassHover(null)
    this._glassHoverObserver?.disconnect()
    this._resizeObserver?.disconnect()
    this._dragGestureHandle?.destroy()
    this._dragGestureHandle = null
    window.clearTimeout(this._settleTimer)
    this._settleTimer = undefined
  }

  private readonly _groupController = new GroupController(
    this,
    defineGroupCoordinator<WebUiSegmentedTrigger, string>({
      host: this,
      getItems: () => [...this.querySelectorAll<WebUiSegmentedTrigger>('web-ui-segmented-trigger')],
      getValue: () => this._value,
      setValue: value => {
        this.value = value
      },
      getDisabled: () => this._isDisabled,
      isItem: (target): target is WebUiSegmentedTrigger =>
        target instanceof HTMLElement && target.matches('web-ui-segmented-trigger'),
      isItemSelected: (trigger, value) =>
        trigger ===
        findSelectedTriggerByValue(this.querySelectorAll<WebUiSegmentedTrigger>('web-ui-segmented-trigger'), value),
      isItemTabStop: (trigger, triggers) => {
        const enabled = triggers.filter(item => !item.disabled)
        const selected = findSelectedTriggerByValue(triggers, this._value)
        const tabStop = selected && !selected.disabled ? selected : enabled[0]
        return trigger === tabStop
      },
      getItemSelected: trigger => trigger.checked,
      getNextValue: (trigger, value) => (trigger.checked ? trigger.value : value),
      valuesEqual: (a, b) => a === b,
      copyValue: value => value,
      setItemSelected: (trigger, selected) => {
        trigger.checked = selected
      },
      resyncOnUnchangedValue: selected => {
        for (const trigger of this.querySelectorAll<WebUiSegmentedTrigger>('web-ui-segmented-trigger')) {
          trigger.checked = trigger === selected
        }
        requestAnimationFrame(() => void this._updateIndicator())
      },
      dispatchValueChange: () => {
        this.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
        this.dispatchEvent(new Event('change', { bubbles: true, composed: true }))
      }
    }).make(),
    {
      observeAttributes: ['disabled'],
      afterSync: () => {
        this._syncGlassHover()
        requestAnimationFrame(() => void this._updateIndicator())
      }
    }
  )

  get value(): string {
    return this._value
  }

  set value(v: string) {
    const old = this._value
    this._value = v
    if (v !== old) this._setGlassHover(null)
    this._formAssociation.sync()
    this.requestUpdate('value', old)
  }

  override updated(changed: PropertyValues) {
    super.updated(changed)
    if (changed.has('full')) void this._updateIndicator()
  }

  private get _isDisabled(): boolean {
    return this.disabled || this._formAssociation.isFormDisabled()
  }

  private _glassHoverTrigger: WebUiSegmentedTrigger | null = null

  /**
   * WebKit 实时合成不会剪裁 backdrop-filter 的 brightness(1.06)，浅色纯白页面上会把
   * 未选中 trigger 的透明 hover/active 状态层洗白。trigger 是 light DOM 子元素，Shadow DOM
   * 样式里的 :host(:has(...)) 在 Chromium 不命中，因此记录当前悬停 trigger 并同步到宿主属性，
   * 由样式收回 track 的 backdrop 提亮；触发器的禁用、选中、移除与宿主禁用变更会在 afterSync
   * 或断连时重算/清理，避免指针停留期间残留陈旧状态。选中项自身不叠状态层，不触发该属性。
   */
  private _setGlassHover(trigger: WebUiSegmentedTrigger | null) {
    this._glassHoverTrigger = trigger
    this._syncGlassHover()
  }

  private _syncGlassHover() {
    const trigger = this._glassHoverTrigger
    if (trigger && (!trigger.isConnected || !this.contains(trigger))) this._glassHoverTrigger = null
    const current = this._glassHoverTrigger
    const active = Boolean(current && !current.checked && !current.disabled && !this._isDisabled)
    if (active) this.setAttribute('data-wui-glass-hover', '')
    else this.removeAttribute('data-wui-glass-hover')
  }

  private handlePointerOver = (e: PointerEvent) => {
    const trigger =
      e
        .composedPath()
        .find(
          (node): node is WebUiSegmentedTrigger =>
            node instanceof HTMLElement && node.matches('web-ui-segmented-trigger')
        ) ?? null
    this._setGlassHover(trigger)
  }

  private async _updateIndicator() {
    const triggers = this.querySelectorAll<WebUiSegmentedTrigger>('web-ui-segmented-trigger')
    let left = 0
    let width = 0
    const selectedTrigger = findSelectedTriggerByValue(triggers, this._value)
    if (selectedTrigger) {
      const triggerRect = selectedTrigger.getBoundingClientRect()
      const groupRect = this.getBoundingClientRect()
      // dialog 的进场缩放会改变屏幕坐标；indicator 使用布局坐标，需还原祖先的缩放比例。
      const layoutWidth = Number.parseFloat(getComputedStyle(this).width)
      const scale = layoutWidth > 0 ? groupRect.width / layoutWidth : 1
      left = scale > 0 ? (triggerRect.left - groupRect.left) / scale : 0
      width = scale > 0 ? triggerRect.width / scale : 0
    }

    // 隐藏或尚未完成布局时不能把零尺寸当成首次定位，否则显示后会从零宽播放过渡。
    if (width <= 0) {
      this._indicatorReady = false
      this.style.setProperty('--indicator-width', '0px')
      return
    }

    if (
      this._indicatorReady &&
      this.style.getPropertyValue('--indicator-left') === `${left}px` &&
      this.style.getPropertyValue('--indicator-width') === `${width}px`
    )
      return

    // 上一段移动还在飞行 → 这次直接落定（_settling 关掉 left / width 过渡，见 style.css）。
    // 落定这一趟自己也要占飞行窗口，所以放在写定位**之前**开窗：窗口一开，第三次连点
    // 落到的仍是本趟的终值，而不是一个刚起步的插值。
    //
    // 首帧定位不开窗：那是初始化而不是一次「移动」，没有前一段飞行可言。开了窗反而会让
    // 「挂载后 160ms 内的第一次点击」直接落定——那次点击本该是用户看到的第一段动画。
    const landing = this._indicatorReady ? this._openSettleFlight() : false

    /*
     * 落定这一趟必须等 `.is-settling` 真的进了 DOM 再写定位。
     *
     * `_settling` 是 Lit 的 reactive state：`classMap` 要等一次异步更新才落到元素上，而
     * `--indicator-left` 是同步写的内联样式。顺序反了的话就是「先改位置、过渡仍开着、
     * 下一帧才补上关过渡的 class」——浏览器已经按插值起跑，异步补上的 class 只是把一段
     * 插值中途掐掉，落定表现为一次跳变而不是直接落定，且掐在哪一帧取决于调度。
     */
    if (landing) await this.updateComplete

    this.style.setProperty('--indicator-left', `${left}px`)
    this.style.setProperty('--indicator-width', `${width}px`)

    // 首帧只完成定位：先把当前定位以「未启用 left/width transition」状态提交为 before 值，
    // 再打开移动动画。若同一趟里 set 定位与启用 transition，浏览器会把 0→option 当作一次过渡。
    if (!this._indicatorReady) {
      const indicator = this.renderRoot.querySelector<HTMLElement>('.wui-segmented-indicator')
      if (indicator) commitLayout(indicator)
      this._indicatorReady = true
    }
  }

  /*
   * 开一段飞行窗口：窗口内到达的改值一律落定，窗口到期才恢复插值过渡。
   *
   * 返回本次是否**落定**（飞行中到达的新值）。
   *
   * 时长取 `--wui-duration-trigger`（与 CSS 里 left / width 那两条过渡同一个值），所以
   * reduced-motion 下它就是 0ms——窗口立即到期，落定门自动退化成「每步都落定」，
   * 那正是 0ms 过渡本来的观感，不需要额外分支。
   *
   * 窗口每次改值都从零重开一整段时长（清掉旧定时器、世代号前进），而不是接着算剩余时长：
   * 剩余时长会让连续落定的窗口越缩越短，最后一次连点反倒拿到一段完整过渡——正是这个门
   * 要消除的那种观感。
   */
  private _openSettleFlight(): boolean {
    const wasFlying = this._settleTimer !== undefined
    const flight = {}
    this._settleFlight = flight
    const request = ++this._settleRequest
    window.clearTimeout(this._settleTimer)

    const duration = triggerDuration(this)
    if (duration === 0) {
      // 没有飞行就没有门可守：直接清掉落定态，让后续改值照常走 CSS 的过渡判定
      //（此时该过渡本身就是 0ms）。
      this._settleTimer = undefined
      this._settleFlight = null
      this._settling = false
      return false
    }

    // 已经在飞行中 → 这一趟是落定，保持落定态；否则是正常起一段过渡，先退出落定态。
    this._settling = wasFlying
    this._settleTimer = window.setTimeout(() => {
      this._settleTimer = undefined
      // 世代号校验：窗口被后续改值重开过，旧回调不得清掉新一轮的落定态。
      if (this._settleRequest !== request || this._settleFlight !== flight) return
      this._settleFlight = null
      this._settling = false
    }, duration)
    return wasFlying
  }

  private handlePointerDown(e: PointerEvent) {
    if (this._isDisabled) return
    const triggers = [...this.querySelectorAll<WebUiSegmentedTrigger>('web-ui-segmented-trigger')]
    const enabledTriggers = triggers.filter(t => !t.disabled)
    if (enabledTriggers.length === 0) return

    const activeTrigger = findSelectedTriggerByValue(triggers, this._value)
    if (!activeTrigger || activeTrigger.disabled) return

    const activeTriggerRect = activeTrigger.getBoundingClientRect()
    const isPressedOnActive = isPointInRect({ x: e.clientX, y: e.clientY }, activeTriggerRect)

    if (!isPressedOnActive) return

    this._pressed = true

    const groupRect = this.getBoundingClientRect()
    const initialTriggerRect = activeTrigger.getBoundingClientRect()
    const initialLeft = initialTriggerRect.left - groupRect.left
    const initialWidth = initialTriggerRect.width
    // indicator 中心跟手：left 与宽度分开写（宽度取 hover 项的），中心才是稳定的那个量——
    // 宽度一变，center = left + width/2 就会漂，用它去选吸附目标会跟着抖。
    const initialCenter = initialLeft + initialWidth / 2

    const firstTriggerRect = triggers[0].getBoundingClientRect()
    const lastTriggerRect = triggers[triggers.length - 1].getBoundingClientRect()
    const minLeft = firstTriggerRect.left - groupRect.left
    const trackRight = lastTriggerRect.right - groupRect.left

    const enabledSlots = enabledTriggers.map(t => {
      const r = t.getBoundingClientRect()
      return { center: r.left - groupRect.left + r.width / 2, width: r.width }
    })
    const enabledCenters = enabledSlots.map(slot => slot.center)

    /*
     * 某一帧的 indicator 几何。
     *
     * 宽度跟随当前 hover 的可用项（#222）：trigger 宽度不等是常态（interweave 设置
     * dialog 顶部即此形），宽度恒等于按下那一项会让 indicator 与它滑过的那项始终对不齐。
     * 取「离 indicator 中心最近的可用项」而不是「离指针最近的项」：松手吸附用的是同一个判据，
     * 于是拖拽中预览到的宽度就是松手会落到的那一项，不会在松手时二次变形。
     *
     * 宽度变了之后 maxLeft 必须跟着换算（`trackRight − width`），否则更宽的 indicator 会被
     * 钳在按初始宽度算出的位置上，从 track 右端探出去。
     *
     * 等宽时 width 恒为 initialWidth，`initialCenter + deltaX − initialWidth/2` 恒等于
     * `initialLeft + deltaX`，这一整套与改动前的逐字行为一致。
     */
    const frameAt = (deltaX: number) => {
      const center = initialCenter + deltaX
      const nearest = snapToNearest(center, enabledCenters)
      const width = nearest === -1 ? initialWidth : (enabledSlots[nearest]?.width ?? initialWidth)
      const left = clamp(center - width / 2, minLeft, trackRight - width)
      return { left, width, center: left + width / 2 }
    }

    this._dragGestureHandle?.destroy()
    this._dragGestureHandle = attachDragGesture(e, {
      axis: 'x',
      threshold: 6,
      onMove: info => {
        this._isDragging = true
        const { left, width } = frameAt(info.deltaX)
        this.style.setProperty('--indicator-left', `${left}px`)
        this.style.setProperty('--indicator-width', `${width}px`)
      },
      onEnd: info => {
        const wasDragging = this._isDragging
        this._isDragging = false
        this._pressed = false

        if (wasDragging) {
          const currentCenter = frameAt(info.deltaX).center

          let targetTrigger = activeTrigger
          if (info.velocityX > 300) {
            const currentIdx = enabledTriggers.indexOf(activeTrigger)
            if (currentIdx !== -1 && currentIdx < enabledTriggers.length - 1) {
              targetTrigger = enabledTriggers[currentIdx + 1]
            } else {
              targetTrigger = enabledTriggers[enabledTriggers.length - 1]
            }
          } else if (info.velocityX < -300) {
            const currentIdx = enabledTriggers.indexOf(activeTrigger)
            if (currentIdx > 0) {
              targetTrigger = enabledTriggers[currentIdx - 1]
            } else {
              targetTrigger = enabledTriggers[0]
            }
          } else {
            const nearestIdx = snapToNearest(currentCenter, enabledCenters)
            if (nearestIdx !== -1 && enabledTriggers[nearestIdx]) {
              targetTrigger = enabledTriggers[nearestIdx]
            }
          }

          if (targetTrigger.value !== this._value) {
            this.value = targetTrigger.value
            this._groupController.sync()
            this.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
            this.dispatchEvent(new Event('change', { bubbles: true, composed: true }))
          } else if (targetTrigger !== activeTrigger) {
            targetTrigger.shadowRoot?.querySelector<HTMLElement>('[role="option"]')?.click()
          } else {
            void this._updateIndicator()
          }
        }
        this.requestUpdate()
      },
      onCancel: () => {
        this._isDragging = false
        this._pressed = false
        void this._updateIndicator()
        this.requestUpdate()
      }
    })
  }

  private handlePointerUp() {
    this._pressed = false
  }

  private handlePointerLeave() {
    this._setGlassHover(null)
    if (!this._dragGestureHandle?.isDragging()) {
      this._pressed = false
    }
  }

  private handleKeyDown(event: KeyboardEvent) {
    if (this._isDisabled || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return

    const current = event
      .composedPath()
      .find(
        (target): target is WebUiSegmentedTrigger =>
          target instanceof HTMLElement && target.matches('web-ui-segmented-trigger')
      )
    if (!current) return

    const triggers = [...this.querySelectorAll<WebUiSegmentedTrigger>('web-ui-segmented-trigger')]
    const enabled = triggers.filter(trigger => !trigger.disabled)
    const currentIndex = triggers.indexOf(current)
    if (currentIndex === -1 || enabled.length === 0) return
    const direction = getComputedStyle(this).direction === 'rtl' ? -1 : 1

    const nextEnabled = (direction: -1 | 1): WebUiSegmentedTrigger => {
      for (let offset = 1; offset <= triggers.length; offset += 1) {
        const index = (currentIndex + direction * offset + triggers.length) % triggers.length
        const candidate = triggers[index]
        if (candidate && !candidate.disabled) return candidate
      }
      return current
    }

    let next: WebUiSegmentedTrigger
    switch (event.key) {
      case 'ArrowRight':
        next = nextEnabled(direction)
        break
      case 'ArrowLeft':
        next = nextEnabled(direction === 1 ? -1 : 1)
        break
      case 'Home':
        next = enabled[0]
        break
      case 'End':
        next = enabled[enabled.length - 1]
        break
      default:
        return
    }

    const option = next.shadowRoot?.querySelector<HTMLElement>('[role="option"]')
    if (!option) return

    event.preventDefault()
    option.focus()
    if (next !== current || !next.checked) option.click()
  }

  private readonly _formAssociation = new FormAssociationController<string>(this, {
    initialize: () => {
      const attrValue = this.getAttribute('value')
      if (attrValue !== null && this._value === '') this._value = attrValue
    },
    getState: () => this._value,
    setState: value => {
      this.value = value
    },
    getFormValue: () => (this.name && this._value ? this._value : null),
    getFormState: () => this._value,
    restoreState: state => {
      if (typeof state === 'string') this.value = state
    },
    onDisabledChange: () => this._groupController.sync()
  })

  override render() {
    return html`
      <div
        class=${classMap({
          'wui-glass': true,
          'wui-segmented': true,
          'is-disabled': this._isDisabled,
          'is-pressed': this._pressed,
          'is-dragging': this._isDragging,
          'is-indicator-ready': this._indicatorReady,
          'is-settling': this._settling
        })}
        role="listbox"
        aria-orientation="horizontal"
        aria-label=${ifDefined(this.ariaLabel)}
        @keydown=${this.handleKeyDown}
        @pointerdown=${this.handlePointerDown}
        @pointerup=${this.handlePointerUp}
        @pointercancel=${this.handlePointerUp}
        @pointerover=${this.handlePointerOver}
        @pointerleave=${this.handlePointerLeave}
      >
        <span class="wui-glass wui-segmented-indicator"></span>
        <slot></slot>
      </div>
    `
  }

  declare readonly $events: {
    input: Event
    change: Event
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'web-ui-segmented': WebUiSegmented
  }
}
