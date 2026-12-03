export interface NavItem {
  readonly path: string
  /** 组件名（Button / Input …），两版都不译。 */
  readonly label: string
  /** 中文关键词（按钮 / 输入框 …）：搜索用，不是渲染文案（wuchale 只扫宿主 src，见下）。 */
  readonly zhName: string
  /** 该路由及其子路由允许挂载的 ExampleDoc 组件列表；缺省时由路径尾段推导为 `[basename]`。 */
  readonly docs?: readonly string[]
}

export type NavSectionId = 'general' | 'layout' | 'form' | 'display' | 'feedback'

export interface NavSection<Id extends string = NavSectionId> {
  readonly id: Id
  readonly items: readonly NavItem[]
}

/**
 * 章节标题的中文文案（通用 / 布局 / 表单 / 展示 / 反馈）留在宿主：wuchale 只扫宿主 src，
 * 文案进了共享包就既提取不到、也翻译不了。这里只给结构与顺序。
 */
function section(id: NavSectionId, items: NavItem[]): NavSection {
  return Object.freeze({
    id,
    items: Object.freeze(
      items.map(item => Object.freeze(item.docs ? { ...item, docs: Object.freeze([...item.docs]) } : item))
    )
  })
}

/** 两端渲染的是同一份导航数据，冻结后一端误改会立即暴露，而不是静默改掉另一端的导航。 */
export const NAV_SECTIONS: readonly NavSection[] = Object.freeze([
  section('general', [
    { path: '/components/button', label: 'Button', zhName: '按钮', docs: ['button', 'button-group'] },
    { path: '/components/icon', label: 'Icon', zhName: '图标' }
  ]),
  section('layout', [
    { path: '/components/layout', label: 'Layout', zhName: '布局' },
    { path: '/components/back-top', label: 'BackTop', zhName: '回到顶部' },
    { path: '/components/theme', label: 'Theme', zhName: '主题' }
  ]),
  section('form', [
    { path: '/components/input', label: 'Input', zhName: '输入框' },
    { path: '/components/textarea', label: 'Textarea', zhName: '多行输入框' },
    { path: '/components/input-number', label: 'InputNumber', zhName: '数字输入框' },
    { path: '/components/select', label: 'Select', zhName: '选择器', docs: ['select', 'option'] },
    { path: '/components/autocomplete', label: 'Autocomplete', zhName: '自动补全', docs: ['autocomplete', 'option'] },
    { path: '/components/switch', label: 'Switch', zhName: '开关' },
    { path: '/components/slider', label: 'Slider', zhName: '滑块' },
    { path: '/components/radio', label: 'Radio', zhName: '单选', docs: ['radio', 'radio-group'] },
    { path: '/components/checkbox', label: 'Checkbox', zhName: '复选', docs: ['checkbox', 'checkbox-group'] },
    { path: '/components/segmented', label: 'Segmented', zhName: '分段控件', docs: ['segmented', 'segmented-trigger'] }
  ]),
  section('display', [
    { path: '/components/collapse', label: 'Collapse', zhName: '折叠' },
    { path: '/components/editable-text', label: 'EditableText', zhName: '可编辑文本' },
    { path: '/components/empty', label: 'Empty', zhName: '空状态' },
    { path: '/components/grouped-text', label: 'GroupedText', zhName: '分组文本' },
    { path: '/components/middle-ellipsis', label: 'MiddleEllipsis', zhName: '中间省略' },
    { path: '/components/svg-draw-lines', label: 'SVGDrawLines', zhName: '绘制线条' },
    { path: '/components/avatar', label: 'Avatar', zhName: '头像' },
    { path: '/components/badge', label: 'Badge', zhName: '徽标' }
  ]),
  section('feedback', [
    { path: '/components/dialog', label: 'Dialog', zhName: '对话框' },
    { path: '/components/drawer', label: 'Drawer', zhName: '抽屉' },
    { path: '/components/tooltip', label: 'Tooltip', zhName: '文字提示' },
    { path: '/components/popover', label: 'Popover', zhName: '弹出层' },
    {
      path: '/components/dropdown',
      label: 'Dropdown',
      zhName: '下拉菜单',
      docs: ['dropdown', 'dropdown-item', 'dropdown-divider', 'dropdown-header']
    },
    {
      path: '/components/context-menu',
      label: 'ContextMenu',
      zhName: '右键菜单',
      docs: ['context-menu', 'dropdown-item', 'dropdown-divider', 'dropdown-header']
    },
    { path: '/components/toast', label: 'Toast', zhName: '通知' },
    { path: '/components/image-preview', label: 'ImagePreview', zhName: '图片预览' },
    { path: '/components/shake', label: 'Shake', zhName: '抖动' },
    { path: '/components/spinner', label: 'Spinner', zhName: '加载' },
    { path: '/components/progress', label: 'Progress', zhName: '进度' }
  ])
])

export interface ComponentSubdocMeta {
  readonly slug: string
  readonly title: string
  readonly zhName: string
  readonly canonicalParent: string
  readonly extraKeywords?: string
}

/** 8 个唯一子组件目录及旧平铺 URL 的规范归属。 */
export const COMPONENT_SUBDOC_CATALOG: readonly ComponentSubdocMeta[] = Object.freeze([
  Object.freeze({ slug: 'button-group', title: 'ButtonGroup', zhName: '按钮组', canonicalParent: 'button' }),
  Object.freeze({ slug: 'checkbox-group', title: 'CheckboxGroup', zhName: '复选组', canonicalParent: 'checkbox' }),
  Object.freeze({ slug: 'radio-group', title: 'RadioGroup', zhName: '单选组', canonicalParent: 'radio' }),
  Object.freeze({
    slug: 'segmented-trigger',
    title: 'SegmentedTrigger',
    zhName: '分段触发器',
    canonicalParent: 'segmented'
  }),
  Object.freeze({
    slug: 'option',
    title: 'Option',
    zhName: '选项',
    canonicalParent: 'select',
    extraKeywords: 'Autocomplete 自动补全'
  }),
  Object.freeze({
    slug: 'dropdown-item',
    title: 'DropdownItem',
    zhName: '下拉菜单项',
    canonicalParent: 'dropdown',
    extraKeywords: 'ContextMenu 右键菜单'
  }),
  Object.freeze({
    slug: 'dropdown-divider',
    title: 'DropdownDivider',
    zhName: '下拉分割线',
    canonicalParent: 'dropdown',
    extraKeywords: 'ContextMenu 右键菜单'
  }),
  Object.freeze({
    slug: 'dropdown-header',
    title: 'DropdownHeader',
    zhName: '下拉分组标题',
    canonicalParent: 'dropdown',
    extraKeywords: 'ContextMenu 右键菜单'
  })
])

const SUBDOC_META_BY_SLUG = new Map(COMPONENT_SUBDOC_CATALOG.map(meta => [meta.slug, meta] as const))

export const LEGACY_COMPONENT_REDIRECTS: ReadonlyMap<string, string> = new Map(
  COMPONENT_SUBDOC_CATALOG.map(meta => [meta.slug, `/components/${meta.canonicalParent}/${meta.slug}`] as const)
)

export interface ComponentSubdocEntry {
  readonly slug: string
  readonly parentSlug: string
  readonly path: string
  readonly title: string
  readonly zhName: string
  readonly doc: string
}

export interface ComponentRouteEntry {
  readonly slug: string
  readonly path: string
  readonly title: string
  readonly docs: readonly string[]
  readonly subdocs: readonly ComponentSubdocEntry[]
}

function extractComponentSlug(slugOrPath: string): string | null {
  if (!slugOrPath) return null
  if (!slugOrPath.includes('/')) return slugOrPath
  if (!slugOrPath.startsWith('/components/')) return null
  const rest = slugOrPath.slice('/components/'.length)
  const slug = rest.endsWith('/') ? rest.slice(0, -1) : rest
  return slug && !slug.includes('/') ? slug : null
}

function extractComponentSubdocPair(path: string): readonly [string, string] | null {
  if (!path.startsWith('/components/')) return null
  const rest = path.slice('/components/'.length)
  const trimmed = rest.endsWith('/') ? rest.slice(0, -1) : rest
  const parts = trimmed.split('/')
  if (parts.length !== 2) return null
  const [parent, subdoc] = parts
  return parent && subdoc ? ([parent, subdoc] as const) : null
}

const COMPONENT_ROUTES_BY_SLUG = (() => {
  const map = new Map<string, ComponentRouteEntry>()
  for (const s of NAV_SECTIONS) {
    for (const item of s.items) {
      if (!item.path.startsWith('/components/')) continue
      const slug = extractComponentSlug(item.path)
      if (!slug) continue
      if (map.has(slug)) {
        throw new Error(`Duplicate component route slug in NAV_SECTIONS: ${slug}`)
      }
      const rawDocs = item.docs ?? [slug]
      const subdocs = Object.freeze(
        rawDocs
          .filter(doc => doc !== slug)
          .map(doc => {
            const meta = SUBDOC_META_BY_SLUG.get(doc)
            if (!meta) {
              throw new Error(`Missing subdoc metadata in COMPONENT_SUBDOC_CATALOG for: ${doc}`)
            }
            return Object.freeze({
              slug: doc,
              parentSlug: slug,
              path: `/components/${slug}/${doc}`,
              title: meta.title,
              zhName: meta.zhName,
              doc
            })
          })
      )
      map.set(
        slug,
        Object.freeze({
          slug,
          path: item.path,
          title: item.label,
          docs: Object.freeze([slug]),
          subdocs
        })
      )
    }
  }
  return map
})()

/** 根据任意导航树构造路由到 ExampleDoc 文档键集合的查询器。 */
export function createRouteExampleDocs<Id extends string>(
  sections: readonly NavSection<Id>[],
  defaultKeyOf: (item: NavItem) => string = item => item.path.split('/').at(-1)!
): (pathname: string) => readonly string[] {
  const routeDocsMap = new Map<string, readonly string[]>(
    sections.flatMap(s => s.items.map(item => [item.path, Object.freeze(item.docs ?? [defaultKeyOf(item)])] as const))
  )
  return (pathname: string): readonly string[] => {
    const normalized = pathname.length > 1 ? pathname.replace(/\/$/, '') : pathname
    return routeDocsMap.get(normalized) ?? []
  }
}

/**
 * 按组件 slug（如 `button`）或路径（`/components/button`、`/components/button/`）查找组件页条目；
 * 仅做精确匹配（不做 trim 或大小写归一化），未登记返回 undefined。
 */
export function findComponentRoute(slugOrPath: string): ComponentRouteEntry | undefined {
  const slug = extractComponentSlug(slugOrPath)
  return slug ? COMPONENT_ROUTES_BY_SLUG.get(slug) : undefined
}

/**
 * 查找组件子文档路由条目（校验父组件与子文档的合法归属）；
 * 支持 `findComponentSubdoc('button', 'button-group')` 与 `findComponentSubdoc('/components/button/button-group')`。
 */
export function findComponentSubdoc(parentOrPath: string, subdoc?: string): ComponentSubdocEntry | undefined {
  let parentSlug: string | undefined
  let subdocSlug: string | undefined
  if (subdoc !== undefined) {
    if (!parentOrPath || parentOrPath.includes('/') || !subdoc || subdoc.includes('/')) return undefined
    parentSlug = parentOrPath
    subdocSlug = subdoc
  } else {
    const pair = extractComponentSubdocPair(parentOrPath)
    if (!pair) return undefined
    ;[parentSlug, subdocSlug] = pair
  }
  const parent = COMPONENT_ROUTES_BY_SLUG.get(parentSlug)
  if (!parent) return undefined
  return parent.subdocs.find(entry => entry.slug === subdocSlug)
}

/** 若传入为旧平铺子组件 slug 或 `/components/<subdoc>` 路径，返回其规范重定向路径。 */
export function resolveLegacyComponentRedirect(slugOrPath: string): string | undefined {
  const slug = extractComponentSlug(slugOrPath)
  return slug ? LEGACY_COMPONENT_REDIRECTS.get(slug) : undefined
}

/** 返回组件文档路由需要预载的 ExampleDoc 组件列表；父路由仅预载 `[parent]`，子路由仅预载 `[subdoc]`，非法组合返回 `[]`。 */
export function routeExampleDocs(pathname: string): readonly string[] {
  if (!pathname.startsWith('/components/')) return []
  const parent = findComponentRoute(pathname)
  if (parent) return parent.docs
  const subdoc = findComponentSubdoc(pathname)
  return subdoc ? [subdoc.doc] : []
}

/** 章节标题的排版类；折叠时宿主自行追加 `sr-only`，只保留给读屏的标题。 */
export const NAV_SECTION_TITLE_CLASS =
  'px-2.5 pt-3 pb-1 text-[12px] font-medium tracking-wide text-(--wui-color-text-secondary)'

// active 浅色底色由 control 档与 #1b1b30 混合：默认 92%，hover 86%，按下 75%，越按越深；
// 深色不跟——sidebar 在深色是 #2c2c2e，亮灰会读成一条高亮带，仍走 control 档。
// 底色不参与过渡：hover / active / selected 之间直接切换，点下与选中的落点立刻可见。
export const NAV_ITEM_CLASS =
  'flex items-center gap-2 min-w-9 min-h-9 px-2.5 border-0 rounded-full cursor-pointer text-left text-(--wui-color-text) active:bg-[rgb(27_27_48/0.12)] dark:active:bg-white/15 data-[active=true]:bg-[color-mix(in_srgb,var(--wui-color-surface-control,#e5e5eb)_92%,#1b1b30)] data-[active=true]:hover:bg-[color-mix(in_srgb,var(--wui-color-surface-control,#e5e5eb)_86%,#1b1b30)] data-[active=true]:active:bg-[color-mix(in_srgb,var(--wui-color-surface-control,#e5e5eb)_75%,#1b1b30)] dark:data-[active=true]:bg-[color-mix(in_srgb,var(--wui-color-surface-control,#dfdfdf)_90%,var(--wui-color-text,#1b1b1b))] dark:data-[active=true]:hover:bg-[color-mix(in_srgb,var(--wui-color-surface-control,#dfdfdf)_90%,var(--wui-color-text,#1b1b1b))] dark:data-[active=true]:active:bg-[color-mix(in_srgb,var(--wui-color-surface-control,#dfdfdf)_70%,var(--wui-color-text,#1b1b1b))]'

/** 精确匹配当前路径，或匹配它的尾斜杠写法。 */
export function isNavActive(pathname: string, path: string): boolean {
  return pathname === path || pathname === `${path}/`
}

/** 命中父组件路径或其任一子文档路径时返回 true（用于侧栏折叠组自动展开）。 */
export function isComponentGroupActive(pathname: string, path: string): boolean {
  return isNavActive(pathname, path) || pathname.startsWith(`${path}/`)
}
