import type { NavItem, NavSection } from '../nav'
import { createNavSearchItems, type SearchItem } from '../search/items'

export type NavSectionId = 'general' | 'layout' | 'form' | 'display' | 'feedback'

/** `@greypan/web-ui` README（快速开始页）中 `## Agent Skill` 章节的稳定锚点 id。 */
export const WEB_UI_AGENT_SKILL_SECTION_ID = 'section-18'

/**
 * 章节标题的中文文案（通用 / 布局 / 表单 / 展示 / 反馈）留在宿主：wuchale 只扫宿主 src，
 * 文案进了共享包就既提取不到、也翻译不了。这里只给结构与顺序。
 */
function section(id: NavSectionId, items: NavItem[]): NavSection<NavSectionId> {
  return Object.freeze({
    id,
    items: Object.freeze(
      items.map(item => Object.freeze(item.docs ? { ...item, docs: Object.freeze([...item.docs]) } : item))
    )
  })
}

/** `react-web-ui-demo` 与 `vue-web-ui-demo` 共享的组件导航目录；冻结防止一端误改。 */
export const NAV_SECTIONS: readonly NavSection<NavSectionId>[] = Object.freeze([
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
    { path: '/components/multi-select', label: 'MultiSelect', zhName: '多选下拉', docs: ['multi-select', 'option'] },
    { path: '/components/autocomplete', label: 'Autocomplete', zhName: '自动补全', docs: ['autocomplete', 'option'] },
    { path: '/components/combobox', label: 'Combobox', zhName: '多选组合框', docs: ['combobox', 'option'] },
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
    { path: '/components/progress', label: 'Progress', zhName: '进度' },
    { path: '/components/progress-circle', label: 'ProgressCircle', zhName: '环形进度' }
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
    extraKeywords: 'MultiSelect 多选下拉 Autocomplete 自动补全 Combobox 多选组合框'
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

const LEGACY_COMPONENT_REDIRECTS: ReadonlyMap<string, string> = new Map(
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

/** 聚合页排除的页面级/布局壳组件（非原子控件）。 */
export const COMPONENTS_OVERVIEW_EXCLUDED_SLUGS: readonly string[] = Object.freeze(['layout', 'theme', 'back-top'])

const OVERVIEW_EXCLUDED_SET = new Set<string>(COMPONENTS_OVERVIEW_EXCLUDED_SLUGS)

/** `/components` 视觉矩阵聚合页应覆盖的全部原子控件条目（按 `NAV_SECTIONS` 顺序派生，排除布局/壳组件）。 */
export const COMPONENTS_OVERVIEW_ITEMS: readonly ComponentRouteEntry[] = Object.freeze(
  Array.from(COMPONENT_ROUTES_BY_SLUG.values()).filter(entry => !OVERVIEW_EXCLUDED_SET.has(entry.slug))
)

/** `web-ui` 文档站壳页（首页 / 组件总览 / 快速开始 / 更新日志）的搜索条目。 */
export const WEB_UI_SHELL_PAGES: readonly SearchItem[] = Object.freeze([
  { path: '/home', zh: '首页', en: 'Home' },
  { path: '/components', zh: '组件总览', en: 'Components', keywords: 'overview gallery visual lab' },
  { path: '/getting-started', zh: '快速开始', en: 'Getting Started', keywords: 'quick start' },
  { path: '/changelog', zh: '更新日志', en: 'Changelog' }
])

/** `web-ui` 文档站全量搜索索引（壳页 + 组件导航 + 子组件文档）。 */
export const WEB_UI_SEARCH_ITEMS: readonly SearchItem[] = Object.freeze([
  ...WEB_UI_SHELL_PAGES,
  ...createNavSearchItems(NAV_SECTIONS),
  ...COMPONENT_SUBDOC_CATALOG.map(sub => ({
    path: `/components/${sub.canonicalParent}/${sub.slug}`,
    zh: sub.title,
    en: sub.title,
    keywords: sub.extraKeywords ? `${sub.zhName} ${sub.extraKeywords}` : sub.zhName
  }))
])
