import { Command } from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/menu'
import * as MenuService from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/menu/service'
import { hasWailsRuntime } from '../runtime'

/**
 * 菜单可用性上报。
 *
 * 菜单形状在 Go，前端侧禁用判据在 Vue：路由、历史栈、选区、可编辑焦点与模态弹窗状态
 * 均由前端计算后推给 Go，再与 Go 拥有的缩放边界/更新器状态合并。
 */
export interface MenuStateRuntime {
  readonly isAvailable: boolean
  reportDisabled(disabled: Command[]): Promise<void>
}

class WailsMenuStateRuntime implements MenuStateRuntime {
  get isAvailable(): boolean {
    return hasWailsRuntime()
  }

  async reportDisabled(disabled: Command[]): Promise<void> {
    if (!this.isAvailable) return
    await MenuService.ReportDisabledCommands(disabled)
  }
}

const runtime = new WailsMenuStateRuntime()

export function createMenuStateRuntime(): MenuStateRuntime {
  return runtime
}

/** 资源库页独有的命令：离开资源库页后没有可作用的对象。 */
const LIBRARY_ONLY_COMMANDS: readonly Command[] = [Command.CommandFocusSearch]

/** 资源库与画廊共享的筛选栏折叠命令。 */
const FILTER_BAR_PATHS = new Set(['/library', '/gallery'])

/** 阻止性顶层模态框（如设置弹窗、更换资源弹窗）打开时需置灰的应用操作。 */
const MODAL_BLOCKED_COMMANDS: readonly Command[] = [
  Command.CommandAddResource,
  Command.CommandImportFromClipboard,
  Command.CommandImportFromLink,
  Command.CommandToggleSidebar,
  Command.CommandToggleFilterBar,
  Command.CommandFocusSearch,
  Command.CommandOpenSettings,
  Command.CommandOpenExtensions
]

export interface MenuAvailabilityInput {
  /** 当前路由的 path；资源库页是 `/library`。 */
  path: string
  canGoBack: boolean
  canGoForward: boolean
  /** 是否有非空白选区（缺省按可用处理，保持兼容）。 */
  hasNonEmptySelection?: boolean
  /** 焦点是否落在可编辑控件上（缺省按可用处理，保持兼容）。 */
  hasEditableFocus?: boolean
  /** 设置弹窗是否已打开。 */
  settingsOpen?: boolean
  /** 是否有阻止性顶层模态框（含设置弹窗、更换资源弹窗）已打开。 */
  hasBlockingModal?: boolean
}

/**
 * 按当前前端状态算禁用集合。纯函数，可在 Node 环境单测。
 *
 * 输出按固定顺序去重排列，调用方因此可以按数组序列化结果去重。
 */
export function computeDisabledCommands(input: MenuAvailabilityInput): Command[] {
  const disabled = new Set<Command>()
  if (!FILTER_BAR_PATHS.has(input.path)) {
    disabled.add(Command.CommandToggleFilterBar)
  }
  if (input.path !== '/library') {
    for (const cmd of LIBRARY_ONLY_COMMANDS) disabled.add(cmd)
  }
  if (!input.canGoBack) disabled.add(Command.CommandNavigateBack)
  if (!input.canGoForward) disabled.add(Command.CommandNavigateForward)
  if (input.hasNonEmptySelection === false) disabled.add(Command.CommandCopyAsPlainText)
  if (input.hasEditableFocus === false) disabled.add(Command.CommandPasteAsPlainText)
  if (input.settingsOpen) disabled.add(Command.CommandOpenSettings)
  if (input.hasBlockingModal) {
    for (const cmd of MODAL_BLOCKED_COMMANDS) disabled.add(cmd)
  }
  return [...disabled]
}

/**
 * 把禁用集合推给 Go；与上一次**成功推送**的集合相同就不调用。
 *
 * 只在成功后才记住集合：推送失败时菜单还停在旧状态，下一次相同输入必须重试。
 */
export function createMenuStateReporter(report: (disabled: Command[]) => Promise<void>) {
  let last: string | null = null
  return async function sync(input: MenuAvailabilityInput): Promise<void> {
    const disabled = computeDisabledCommands(input)
    const key = disabled.join('\n')
    if (key === last) return
    await report(disabled)
    last = key
  }
}
