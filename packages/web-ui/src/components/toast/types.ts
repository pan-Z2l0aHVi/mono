export type ToastType = 'success' | 'info' | 'warning' | 'error'
export type ToastCloseReason = 'auto' | 'manual' | 'programmatic' | 'clear'
export type ToastPosition = 'top-left' | 'top-center' | 'top-right' | 'bottom-left' | 'bottom-center' | 'bottom-right'

export interface ToastAction {
  /** 操作按钮文案；空串或纯空白时按钮不渲染。 */
  label: string
  /** 点击按钮时触发；允许返回 Promise。 */
  onClick: () => void | Promise<void>
  /** 点击后是否自动关闭 toast，默认 true。 */
  dismissOnClick?: boolean
}

export interface ToastOptions {
  /** 正文；可省略。快捷入口的第一个字符串参数写进 heading，正文留给可选细节。 */
  message?: string
  type?: ToastType
  duration?: number
  closable?: boolean
  /** 是否显示时间戳，默认隐藏。 */
  showTimestamp?: boolean
  /** 右侧快捷操作按钮；upsert 时传入 undefined 保留原值，传入 null 清除已有按钮。 */
  action?: ToastAction | null
  // 合并键：传入相同 id 的后续调用更新同一条 toast，而不是再建一条。
  id?: string
  /** 标题（粗体，长文本自然换行不截断）；`toast.success/info/warning/error(text)` 的 text 写在这里。 */
  heading?: string
  // 用于解析最近 web-ui-theme 的触发元素。
  target?: Element
  // 显式挂载容器，优先级高于 target 和主题作用域。
  container?: HTMLElement
  /** 关闭回调：toast 退场、被手动/程序关闭、或未挂载即被取消时触发一次。 */
  onClose?: (reason: ToastCloseReason) => void
}

export interface ToastInstanceOptions extends ToastOptions {
  position?: ToastPosition
}
