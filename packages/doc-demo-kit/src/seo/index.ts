import { findComponentRoute, findComponentSubdoc, NAV_SECTIONS, type NavSectionId } from '../web-ui-catalog'

export interface SyncDocumentSeoMetaInput {
  readonly title: string
  readonly description: string
  /**
   * 首次落地为默认语言（`zh-CN`）时保留静态 HTML 中由 `seoStaticPagesPlugin` 生成的路由级中文描述，
   * 同时用该静态描述同步对齐 `og:description` 与 `twitter:description`。
   */
  readonly preserveExistingDescription?: boolean
  /** 仅用于测试或自定义宿主文档；默认取全局 `document`。 */
  readonly doc?: Document | null
}

export interface SyncDocumentSeoMetaResult {
  readonly title: string
  readonly description: string
  readonly preservedExistingDescription: boolean
}

function upsertHeadMeta(head: HTMLHeadElement, attr: 'name' | 'property', key: string, content: string): void {
  const selector = `meta[${attr}="${key}"]`
  const matches = head.querySelectorAll<HTMLMetaElement>(selector)
  let el = matches[0]
  if (!el) {
    el = head.ownerDocument.createElement('meta')
    el.setAttribute(attr, key)
    head.appendChild(el)
  }
  el.setAttribute('content', content)
  // 若历史 DOM 残留同名重复标签，清理多余节点确保严格唯一
  for (let i = 1; i < matches.length; i += 1) {
    matches[i]?.remove()
  }
}

/**
 * 原地同步 `document.head` 中的 `description`、`og:title`、`og:description`、
 * `twitter:title`、`twitter:description` 标签，避免重复注入并兼容静态预生成 HTML。
 */
export function syncDocumentSeoMeta(input: SyncDocumentSeoMetaInput): SyncDocumentSeoMetaResult {
  const doc = input.doc === undefined ? (typeof document !== 'undefined' ? document : null) : input.doc
  if (!doc?.head) {
    return {
      title: input.title,
      description: input.description,
      preservedExistingDescription: false
    }
  }

  const head = doc.head
  const existingDescEl = head.querySelector<HTMLMetaElement>('meta[name="description"]')
  const existingDesc = existingDescEl?.getAttribute('content')?.trim() ?? ''
  const shouldPreserve = Boolean(input.preserveExistingDescription && existingDesc)
  const effectiveDescription = shouldPreserve ? existingDesc : input.description

  if (shouldPreserve) {
    const descMatches = head.querySelectorAll<HTMLMetaElement>('meta[name="description"]')
    for (let i = 1; i < descMatches.length; i += 1) {
      descMatches[i]?.remove()
    }
  } else {
    upsertHeadMeta(head, 'name', 'description', effectiveDescription)
  }
  upsertHeadMeta(head, 'property', 'og:title', input.title)
  upsertHeadMeta(head, 'property', 'og:description', effectiveDescription)
  upsertHeadMeta(head, 'name', 'twitter:title', input.title)
  upsertHeadMeta(head, 'name', 'twitter:description', effectiveDescription)

  return {
    title: input.title,
    description: effectiveDescription,
    preservedExistingDescription: shouldPreserve
  }
}

export interface InitialStaticDescriptionGuard {
  /**
   * 返回本次同步是否应保留静态 HTML 中的初始 `description`。
   * 仅当首次同步命中已知路由且当前语种为默认语种（默认 `zh-CN`）时返回 `true`；
   * 一旦命中未知路由（404）、发生路由跳转或语种切换即永久关闭，避免后续交互被旧静态文案或 404 文案锁定。
   */
  shouldPreserve(locale: string, pathname: string, isKnownRoute?: boolean): boolean
}

export function createInitialStaticDescriptionGuard(defaultLocale = 'zh-CN'): InitialStaticDescriptionGuard {
  let initialPath: string | null = null
  let lockedOut = false

  return {
    shouldPreserve(locale: string, pathname: string, isKnownRoute = true): boolean {
      if (lockedOut) {
        return false
      }
      if (!isKnownRoute) {
        lockedOut = true
        return false
      }
      const normalizedPath = pathname.replace(/\/+$/, '') || '/'
      if (initialPath === null) {
        initialPath = normalizedPath
        if (locale !== defaultLocale) {
          lockedOut = true
          return false
        }
        return true
      }
      if (locale !== defaultLocale || normalizedPath !== initialPath) {
        lockedOut = true
        return false
      }
      return true
    }
  }
}

export interface WebUiRouteSeoDescriptionInput {
  readonly framework: 'React 19' | 'Vue 3'
  readonly locale: 'zh-CN' | 'en'
  readonly pathname: string
  readonly componentSlug?: string
  readonly subdocSlug?: string
}

const WEB_UI_SECTION_LABELS_ZH: Record<NavSectionId, string> = {
  general: '通用组件',
  layout: '布局组件',
  form: '表单组件',
  display: '展示组件',
  feedback: '反馈组件'
}

const WEB_UI_SECTION_LABELS_EN: Record<NavSectionId, string> = {
  general: 'General component',
  layout: 'Layout component',
  form: 'Form component',
  display: 'Display component',
  feedback: 'Feedback component'
}

function findComponentNavMeta(componentSlug: string): { sectionId: NavSectionId; zhName?: string } | undefined {
  const targetPath = `/components/${componentSlug}`
  for (const section of NAV_SECTIONS) {
    const matched = section.items.find(item => item.path === targetPath)
    if (matched) {
      return { sectionId: section.id, zhName: matched.zhName }
    }
  }
  return undefined
}

/**
 * 为 `react-web-ui-demo` 与 `vue-web-ui-demo` 统一派生路由级双语 SEO description。
 * 复用 `@greypan/doc-demo-kit/web-ui-catalog` 单一目录源，避免两套演示站文案漂移。
 */
export function resolveWebUiRouteSeoDescription(input: WebUiRouteSeoDescriptionInput): string {
  const { framework, locale, pathname, componentSlug, subdocSlug } = input
  const normalizedPath = pathname.replace(/\/+$/, '') || '/'
  const isEn = locale === 'en'

  if (normalizedPath === '/' || normalizedPath === '/home') {
    return isEn
      ? `@greypan/web-ui interactive ${framework} documentation and live demos for 37+ cross-framework Web Components with light/dark themes and accessibility support.`
      : `基于 ${framework} 开发的 Web UI 组件库演示文档，组件一览无余。`
  }

  if (normalizedPath === '/components') {
    return isEn
      ? `@greypan/web-ui visual component matrix (${framework}): browse live previews of all general, layout, form, display, and feedback components on one page.`
      : `@greypan/web-ui 组件视觉矩阵总览（${framework}）：一页浏览通用、布局、表单、展示与反馈全量原子组件实时效果。`
  }

  if (normalizedPath === '/getting-started') {
    return isEn
      ? `@greypan/web-ui ${framework} getting started guide: installation, tree-shaking imports, custom themes, and Agent Skill integration.`
      : `@greypan/web-ui 快速开始指南（${framework}）：安装配置、按需引入、自定义主题与 Agent Skill 接入。`
  }

  if (normalizedPath === '/changelog') {
    return isEn
      ? `@greypan/web-ui release notes and changelog history (${framework} demo site).`
      : `@greypan/web-ui 版本更新日志与特性演进记录（${framework} 演示站）。`
  }

  if (componentSlug && subdocSlug) {
    const subdoc = findComponentSubdoc(componentSlug, subdocSlug)
    if (subdoc) {
      return isEn
        ? `@greypan/web-ui ${subdoc.title} (${framework}) sub-component documentation: live examples, properties, slots, and events.`
        : `@greypan/web-ui ${subdoc.title}（${subdoc.zhName}）子组件 ${framework} 文档与活体示例：属性、插槽与事件参考。`
    }
  }

  if (componentSlug) {
    const comp = findComponentRoute(componentSlug)
    if (comp) {
      const navMeta = findComponentNavMeta(componentSlug)
      const sectionLabel = navMeta
        ? isEn
          ? WEB_UI_SECTION_LABELS_EN[navMeta.sectionId]
          : WEB_UI_SECTION_LABELS_ZH[navMeta.sectionId]
        : isEn
          ? 'UI component'
          : 'UI 组件'
      const zhSubject = navMeta?.zhName
        ? `${comp.title}（${navMeta.zhName}，${sectionLabel}）`
        : `${comp.title}（${sectionLabel}）`
      return isEn
        ? `@greypan/web-ui ${comp.title} (${sectionLabel}) ${framework} documentation and interactive examples: API, keyboard navigation, and theme customization.`
        : `@greypan/web-ui ${zhSubject}${framework} 交互文档与活体示例：API、键盘导航与主题定制。`
    }
  }

  return isEn
    ? `Page not found · @greypan/web-ui ${framework} documentation.`
    : `页面未找到 · @greypan/web-ui ${framework} 文档。`
}
