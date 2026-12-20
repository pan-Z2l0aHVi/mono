import type { Placement } from '@floating-ui/dom'

import type { WebUiOption } from '@/components/option'
import type { OverlayDelayHost } from '@/shared/overlay/overlay-props'
import type { OverlayContainer, OverlayPortal } from '@/shared/overlay/portal'

import type { ComboboxNavigation } from './navigation'

export interface OptionListenerHandlers {
  onClick: (event: Event) => void
  onPointerOver: (event: PointerEvent) => void
  onPointerDown: (event: PointerEvent) => void
  onUpdate: () => void
}

export interface ComboboxPortalSpec {
  getContainer(): OverlayContainer | undefined
  style: string
  className: string
  overlayVariables: readonly string[]
  scrollClassName: string
  contentClassName: string
  /** 配置新建 portal.panel 的属性与事件监听（如 role、aria-hidden、pointerdown）。 */
  setupPanel?(panel: HTMLElement): void
  /** 创建 portal 时从宿主迁入 content 的初始节点。 */
  moveInitialContent(portal: OverlayPortal, content: HTMLElement): void
  /** 打开期间 light DOM 新增的待迁移节点（供 syncPortalContent 追加）。 */
  getMigratableNodes(): Node[]
}

export interface ComboboxNavigationSpec {
  /** 单个 option 是否可被导航激活（禁用 / 过滤 / 失联的差异判据）。 */
  isEnabled(option: WebUiOption): boolean
  /** 键盘打开时的初始锚点：返回 enabled 内索引，无可锚定项返回 -1。 */
  getInitialAnchor(enabled: WebUiOption[]): number
  /** 导航起点回退：activeIndex 失效时的锚点，返回 enabled 内索引或 -1。 */
  getFallbackAnchor?(enabled: WebUiOption[]): number
  /** 指针接管门槛：option pointerover 时是否允许清除键盘激活。 */
  canPointerTakeOver(nav: ComboboxNavigation): boolean
}

export interface ComboboxSessionOpenOptions {
  /** 打开时的激活项初始化语义：true 取锚点，false 保留现状。 */
  isKeyboardNavigation?: boolean
  /** 是否派发 `open-change`；声明式写入传 false。 */
  notify?: boolean
  /** 手势或键盘来源；程序式与声明式入口为 false，不受空内容门控拦截。 */
  automatic?: boolean
}

export interface ComboboxSessionCloseOptions {
  /** 是否派发 `open-change`；声明式写入传 false。 */
  notify?: boolean
}

export interface ComboboxSessionHost {
  readonly element: HTMLElement & OverlayDelayHost
  /** option id 前缀；宿主应保证跨实例唯一（如含实例序号）。 */
  readonly idPrefix: string
  getAnchor(): HTMLElement | null
  getLocalPanel(): HTMLElement | null
  getTrigger(): string
  getPlacement(): Placement
  isPortal(): boolean
  isNoScrollLock(): boolean
  /** 禁用态判定（含 host.disabled 与 formDisabled）；置位时自动取消挂起触发并收起已展开面板。 */
  isDisabled(): boolean
  /** 打开总闸（disabled / readonly 等）。 */
  canOpen(): boolean
  /** 关闭总闸，缺省等于 canOpen()。autocomplete 的 readonly 只挡打开不挡关闭。 */
  canClose?(): boolean
  /** 仲裁惰性判定（缺省 false；如 autocomplete 只读态吞掉 Escape 而不关闭，不写 DOM inert 属性）。 */
  isInert?(): boolean
  /** 缺省 false。autocomplete 的输入框点击只开不关。 */
  clickOpensOnly?: boolean
  /**
   * 仅用于宿主附属且已 Portal 的子浮层（如 +N 溢出胶囊 Popover）免于触发 outside-click。
   * 必须在 document click 监听器内同步调用，因 `event.composedPath()` 在派发结束后会被清空。
   */
  isEventInsideExtra?(event: Event): boolean
  /** 宿主是否已完成首次渲染（Lit hasUpdated）。 */
  hasUpdated(): boolean
  /** 宿主刷新入口（Lit requestUpdate）。 */
  requestUpdate(): void
  portal: ComboboxPortalSpec
  navigation: ComboboxNavigationSpec
  optionListeners: OptionListenerHandlers
  /** 自定义 hasOverlayContent 节点分类器（如 autocomplete 排除 data-filtered 与 empty slot）。 */
  hasOverlayContentFilter?: (node: Node) => boolean | undefined
  /** 打开前置钩子（如 autocomplete 在空内容判定前先过滤候选）。 */
  onBeforeOpen?(): void
  /** 状态翻转并派发 open-change 后的打开钩子（如 select _syncSelected、autocomplete markKeyboardNavigation）。 */
  onOpen?(isKeyboardNavigation: boolean): void
  /** 关闭前钩子（如 autocomplete 先收敛 portal 内容）。 */
  onBeforeClose?(): void
  /** 状态层关闭后钩子（如 autocomplete 同步滚动交互监听）。 */
  onAfterClose?(): void
  /** overlay 面板实际打开后钩子（如 autocomplete 同步滚动监听与激活滚动）。 */
  onAfterOverlayOpen?(): void
  /** overlay 面板完全退场关闭后钩子（如 autocomplete 清理滚动监听）。 */
  onAfterOverlayClose?(): void
  /** reconfigure 完成后钩子（如 autocomplete 重新绑定滚动监听）。 */
  onAfterReconfigure?(): void
  /** 打开期微任务即时同步钩子（select 用）。 */
  onImmediateSync?(): void
  /** activeIndex 变化通知（宿主同步 `@state` 镜像）。 */
  onActiveChange?(activeIndex: number): void
  /** isOpen 变化通知（宿主同步 `@state` 镜像）。 */
  onOpenStateChange?(isOpen: boolean): void
  /** 判定某个 option 在 syncActiveOption 时是否应置位 active 属性。 */
  isOptionActive?(option: WebUiOption, index: number, activeIndex: number): boolean
  /** syncActiveOption 完成后钩子（如 autocomplete 把激活项滚入可视区）。 */
  onAfterActiveSync?(): void
}

/**
 * combobox 会话编排层公开接口。
 *
 * 注意：@greypan/js-kit 的 definePlugin 在 make() 中使用对象展开，会立即求值固化 getter；
 * 因此所有动态状态一律以方法暴露，仅稳定对象引用 `nav` 作为直接属性。
 */
export interface ComboboxSessionApi {
  readonly nav: ComboboxNavigation
  getIsOpen(): boolean
  getOptions(): WebUiOption[]
  getActiveIndex(): number
  getPortal(): OverlayPortal | undefined
  getPortalContent(): HTMLElement | undefined
  getPanel(): HTMLElement | null
  show(options?: { instant?: boolean }): void
  hide(options?: { instant?: boolean }): void
  toggle(options?: { instant?: boolean }): void
  applyDeclarativeOpen(open: boolean): void
  handleTriggerClick(event: MouseEvent): void
  open(options?: ComboboxSessionOpenOptions): void
  close(options?: ComboboxSessionCloseOptions): void
  connect(): void
  disconnect(): void
  firstUpdated(): void
  refreshOptions(): void
  ensureOptionIds(): void
  syncPortalContent(): void
  scheduleRefresh(): void
  syncActiveOption(): void
  syncOpenWithContent(): void
  hasOverlayContent(): boolean
  syncScrollLock(open?: boolean): void
  updatePosition(): void
  syncTriggerChange(): void
  syncDisabled(): void
  syncInert(): void
  reconfigure(): void
  scheduleReconfigure(): void
}
