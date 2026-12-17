export interface NavItem {
  readonly path: string
  /** 显示名（如组件名 Button / 模块名 shortcut），两版都不译。 */
  readonly label: string
  /** 中文关键词（如按钮 / 输入框）：搜索用，不是渲染文案（wuchale 只扫宿主 src）。 */
  readonly zhName: string
  /** 该路由及其子路由允许挂载的 ExampleDoc 文档键列表；缺省时由路径尾段推导为 `[basename]`。 */
  readonly docs?: readonly string[]
}

export interface NavSection<Id extends string = string> {
  readonly id: Id
  readonly items: readonly NavItem[]
}

/** 章节标题的排版类；折叠时宿主自行追加 `sr-only`，只保留给读屏的标题。 */
export const NAV_SECTION_TITLE_CLASS =
  'px-2.5 pt-3 pb-1 text-[12px] font-medium tracking-wide text-(--wui-color-text-secondary)'

// active 浅色底色直接取更轻透的 control 档，hover 混入 5% #1b1b30，按下混入 15% #1b1b30，越按越深；
// 深色不跟——sidebar 在深色为半透明暗面，active 采用轻透白雾（white/8，hover 11%、按下 15%）。
// 底色不参与过渡：hover / active / selected 之间直接切换，点下与选中的落点立刻可见。
export const NAV_ITEM_CLASS =
  'flex items-center gap-2 min-w-9 min-h-9 px-2.5 border-0 rounded-full cursor-pointer text-left text-(--wui-color-text) active:bg-[rgb(27_27_48/0.12)] dark:active:bg-white/15 data-[active=true]:bg-(--wui-color-surface-control,#eeeef3) data-[active=true]:hover:bg-[color-mix(in_srgb,var(--wui-color-surface-control,#eeeef3)_95%,#1b1b30)] data-[active=true]:active:bg-[color-mix(in_srgb,var(--wui-color-surface-control,#eeeef3)_85%,#1b1b30)] dark:data-[active=true]:bg-white/8 dark:data-[active=true]:hover:bg-white/11 dark:data-[active=true]:active:bg-white/15'

/** 精确匹配当前路径，或匹配它的尾斜杠写法。 */
export function isNavActive(pathname: string, path: string): boolean {
  return pathname === path || pathname === `${path}/`
}

/** 命中父组件路径或其任一子文档路径时返回 true（用于侧栏折叠组自动展开）。 */
export function isComponentGroupActive(pathname: string, path: string): boolean {
  return isNavActive(pathname, path) || pathname.startsWith(`${path}/`)
}
