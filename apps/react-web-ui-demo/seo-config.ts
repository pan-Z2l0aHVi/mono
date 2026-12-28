// cspell:words llms
import {
  COMPONENT_SUBDOC_CATALOG,
  NAV_SECTIONS,
  WEB_UI_SHELL_PAGES,
  type NavSectionId
} from '@greypan/doc-demo-kit/web-ui-catalog'
import {
  buildCanonicalUrl,
  escapeHtmlText,
  normalizeSiteOrigin,
  resolveAbsoluteAssetUrl,
  type SeoRouteEntry,
  type SeoStaticPagesOptions
} from '@greypan/monorepo-kit/vite'

const SITE_NAME = 'GreyPan Web UI (React)'
const REPO_URL = 'https://github.com/pan-Z2l0aHVi/mono'

const SECTION_LABELS: Record<NavSectionId, string> = {
  general: '通用组件',
  layout: '布局组件',
  form: '表单组件',
  display: '展示组件',
  feedback: '反馈组件'
}

const SHELL_DESCRIPTIONS: Record<string, string> = {
  '/home':
    '@greypan/web-ui 基于 Web Components 与 Lit 的跨框架现代 UI 组件库 React 19 交互文档与活体示例，涵盖 37+ 原子控件与无障碍支持。',
  '/components': '@greypan/web-ui 组件视觉矩阵总览（React 19）：一页浏览通用、表单、展示与反馈全量原子组件实时效果。',
  '/getting-started': '@greypan/web-ui 快速开始指南（React 19）：安装配置、按需引入、自定义主题与 Agent Skill 接入。',
  '/changelog': '@greypan/web-ui 版本更新日志与特性演进记录（React 19 演示站）。'
}

const SHELL_TITLES: Record<string, string> = {
  '/home': '首页 · Web UI (React)',
  '/components': '组件总览 · Web UI (React)',
  '/getting-started': '快速开始 · Web UI (React)',
  '/changelog': '更新日志 · Web UI (React)'
}

function buildHomeJsonLd(origin: string, base: string): Record<string, unknown> {
  const homeUrl = buildCanonicalUrl(origin, base, '/home/')
  const coverUrl = resolveAbsoluteAssetUrl(origin, base, 'og-cover.png')
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${origin}/#organization`,
        name: 'GreyPan',
        url: origin,
        sameAs: [REPO_URL]
      },
      {
        '@type': 'WebSite',
        '@id': `${homeUrl}#website`,
        name: SITE_NAME,
        url: homeUrl,
        inLanguage: ['zh-CN', 'en'],
        publisher: { '@id': `${origin}/#organization` }
      },
      {
        '@type': 'SoftwareSourceCode',
        name: '@greypan/web-ui (React 19 Demo)',
        description:
          '基于 Web Components 的跨框架 UI 组件库 React 19 交互示例与文档，内置明暗主题、无障碍键盘导航与丝滑动效。',
        programmingLanguage: ['TypeScript', 'React'],
        codeRepository: REPO_URL,
        url: homeUrl,
        image: coverUrl,
        author: { '@id': `${origin}/#organization` }
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Web UI (React)', item: homeUrl }]
      }
    ]
  }
}

function buildDocJsonLd(
  origin: string,
  base: string,
  routePath: string,
  title: string,
  description: string,
  sectionName: string
): Record<string, unknown> {
  const homeUrl = buildCanonicalUrl(origin, base, '/home/')
  const pageUrl = buildCanonicalUrl(origin, base, routePath)
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'TechArticle',
        headline: title,
        description,
        url: pageUrl,
        inLanguage: 'zh-CN',
        isPartOf: { '@id': `${homeUrl}#website` },
        author: { '@id': `${origin}/#organization` }
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Web UI (React)', item: homeUrl },
          { '@type': 'ListItem', position: 2, name: sectionName, item: pageUrl }
        ]
      }
    ]
  }
}

export function createReactWebUiSeoOptions(siteOrigin?: string, basePath = '/'): SeoStaticPagesOptions {
  const origin = normalizeSiteOrigin(siteOrigin)
  const subdocBySlug = new Map(COMPONENT_SUBDOC_CATALOG.map(meta => [meta.slug, meta] as const))

  const canonicalRoutes: SeoRouteEntry[] = []
  const aliasRoutes: SeoRouteEntry[] = []

  // 1. 4 个壳页
  for (const shell of WEB_UI_SHELL_PAGES) {
    const routePath = `${shell.path}/`
    const isHome = shell.path === '/home'
    const title = SHELL_TITLES[shell.path] ?? `${shell.zh} · Web UI (React)`
    const description =
      SHELL_DESCRIPTIONS[shell.path] ?? `@greypan/web-ui ${shell.zh}（${shell.en}）React 19 文档与交互示例。`
    canonicalRoutes.push({
      path: routePath,
      title,
      description,
      ogType: isHome ? 'website' : 'article',
      priority: isHome ? 1.0 : shell.path === '/components' || shell.path === '/getting-started' ? 0.9 : 0.7,
      changefreq: shell.path === '/changelog' ? 'monthly' : 'weekly',
      llmsSection: '概览',
      jsonLd: isHome
        ? buildHomeJsonLd(origin, basePath)
        : buildDocJsonLd(origin, basePath, routePath, title, description, '概览'),
      noscriptHtml: `<main style="max-width:860px;margin:2rem auto;padding:0 1.25rem;font-family:system-ui,sans-serif;line-height:1.7"><h1>${escapeHtmlText(title)}</h1><p>${escapeHtmlText(description)}</p></main>`
    })
  }

  // 2. 37 个组件主文档 + 6 个多父级别名子文档
  for (const section of NAV_SECTIONS) {
    const sectionLabel = SECTION_LABELS[section.id]
    for (const item of section.items) {
      const parentSlug = item.path.replace(/^\/components\//, '')
      const routePath = `${item.path}/`
      const title = `${item.label} · Web UI (React)`
      const description = `@greypan/web-ui ${item.label}（${item.zhName}）组件 React 19 交互示例、属性 API、事件与无障碍用法文档。`
      canonicalRoutes.push({
        path: routePath,
        title,
        description,
        ogType: 'article',
        priority: 0.8,
        changefreq: 'weekly',
        llmsSection: sectionLabel,
        jsonLd: buildDocJsonLd(origin, basePath, routePath, title, description, sectionLabel),
        noscriptHtml: `<main style="max-width:860px;margin:2rem auto;padding:0 1.25rem;font-family:system-ui,sans-serif;line-height:1.7"><h1>${escapeHtmlText(title)}</h1><p>${escapeHtmlText(description)}</p></main>`
      })

      if (item.docs) {
        for (const docSlug of item.docs) {
          if (docSlug === parentSlug) continue
          const meta = subdocBySlug.get(docSlug)
          if (!meta || meta.canonicalParent === parentSlug) continue
          aliasRoutes.push({
            path: `/components/${parentSlug}/${docSlug}/`,
            title: `${meta.title} · Web UI (React)`,
            description: `@greypan/web-ui ${meta.title}（${meta.zhName}）子组件文档。`,
            canonicalPath: `/components/${meta.canonicalParent}/${meta.slug}/`,
            robots: 'noindex,follow'
          })
        }
      }
    }
  }

  // 3. 8 个规范子文档 + 8 个旧平铺路径别名
  for (const sub of COMPONENT_SUBDOC_CATALOG) {
    const canonicalPath = `/components/${sub.canonicalParent}/${sub.slug}/`
    const title = `${sub.title} · Web UI (React)`
    const description = `@greypan/web-ui ${sub.title}（${sub.zhName}）子组件 React 19 交互示例与属性 API 文档。`
    canonicalRoutes.push({
      path: canonicalPath,
      title,
      description,
      ogType: 'article',
      priority: 0.7,
      changefreq: 'weekly',
      llmsSection: '子组件',
      jsonLd: buildDocJsonLd(origin, basePath, canonicalPath, title, description, '子组件'),
      noscriptHtml: `<main style="max-width:860px;margin:2rem auto;padding:0 1.25rem;font-family:system-ui,sans-serif;line-height:1.7"><h1>${escapeHtmlText(title)}</h1><p>${escapeHtmlText(description)}</p></main>`
    })

    aliasRoutes.push({
      path: `/components/${sub.slug}/`,
      title,
      description,
      canonicalPath,
      robots: 'noindex,follow'
    })
  }

  return {
    siteOrigin: origin,
    siteName: SITE_NAME,
    defaultLocale: 'zh_CN',
    alternateLocale: 'en_US',
    ogImage: {
      path: 'og-cover.png',
      width: 1200,
      height: 630,
      alt: 'GreyPan Web UI (React 19) — Cross-Framework Web Components Library'
    },
    rootRedirectTarget: '/home/',
    routes: [...canonicalRoutes, ...aliasRoutes],
    stripImagePreloadOnSubroutes: true,
    llmsSummary:
      '@greypan/web-ui 是基于 Web Components 与 Lit 构建的跨框架现代 UI 组件库，本站点提供 React 19 完整交互示例、API 文档与无障碍指南。',
    llmsHighlights: [
      '37 个主组件 + 8 个子组件，覆盖通用、布局、表单、展示与反馈全场景',
      '原生 Web Components 封装，在 React 19 与 Vue 3 间共享一致外观与交互行为',
      '内置明暗主题、自定义强调色、键盘导航与 WCAG 无障碍支持'
    ]
  }
}
