// cspell:words llms
import {
  buildCanonicalUrl,
  escapeHtmlText,
  normalizeSiteOrigin,
  resolveAbsoluteAssetUrl,
  type SeoRouteEntry,
  type SeoStaticPagesOptions
} from '@greypan/monorepo-kit/vite'

const SITE_NAME = 'GreyPan Dev Kit'
const REPO_URL = 'https://github.com/pan-Z2l0aHVi/mono'

interface DevKitDocMeta {
  readonly path: string
  readonly title: string
  readonly description: string
  readonly pkg: string
  readonly section: string
}

export const DEV_KIT_CANONICAL_DOCS: readonly DevKitDocMeta[] = [
  {
    path: '/home/',
    title: '总览 · Dev Kit',
    description:
      'GreyPan Dev Kit 零框架依赖 TypeScript 工具库与构建插件文档中心：涵盖 @greypan/js-kit、@greypan/browser-kit、deps-reload、unplugin-web-components 与 codeblock-sandbox。',
    pkg: 'dev-kit',
    section: '概览'
  },
  // @greypan/js-kit
  {
    path: '/js-kit/getting-started/',
    title: '快速开始 · js-kit · Dev Kit',
    description: '@greypan/js-kit 安装与快速上手指南：适用于浏览器、Node.js 与 Worker 的零依赖 TypeScript 通用工具集。',
    pkg: 'js-kit',
    section: '@greypan/js-kit'
  },
  {
    path: '/js-kit/changelog/',
    title: '更新日志 · js-kit · Dev Kit',
    description: '@greypan/js-kit 版本发布记录与变更说明。',
    pkg: 'js-kit',
    section: '@greypan/js-kit'
  },
  {
    path: '/js-kit/plugin-system/',
    title: 'plugin-system · js-kit · Dev Kit',
    description: '@greypan/js-kit plugin-system 模块文档：类型安全插件组合、批量聚合事件与 ACK 确认队列。',
    pkg: 'js-kit',
    section: '@greypan/js-kit'
  },
  {
    path: '/js-kit/url/',
    title: 'url · js-kit · Dev Kit',
    description: '@greypan/js-kit url 模块文档：查询参数解析、拼接与 URL 规范化工具。',
    pkg: 'js-kit',
    section: '@greypan/js-kit'
  },
  {
    path: '/js-kit/date/',
    title: 'date · js-kit · Dev Kit',
    description: '@greypan/js-kit date 模块文档：时间戳归一化与中英文相对时间格式化。',
    pkg: 'js-kit',
    section: '@greypan/js-kit'
  },
  {
    path: '/js-kit/number/',
    title: 'number · js-kit · Dev Kit',
    description: '@greypan/js-kit number 模块文档：数值范围裁剪、精度处理与格式化工具。',
    pkg: 'js-kit',
    section: '@greypan/js-kit'
  },
  {
    path: '/js-kit/string/',
    title: 'string · js-kit · Dev Kit',
    description: '@greypan/js-kit string 模块文档：文件扩展名提取与常用字符串处理工具。',
    pkg: 'js-kit',
    section: '@greypan/js-kit'
  },
  {
    path: '/js-kit/timer/',
    title: 'timer · js-kit · Dev Kit',
    description: '@greypan/js-kit timer 模块文档：可取消防抖控制对象与可控定时器插件。',
    pkg: 'js-kit',
    section: '@greypan/js-kit'
  },
  {
    path: '/js-kit/paradigm/',
    title: 'paradigm · js-kit · Dev Kit',
    description: '@greypan/js-kit paradigm 模块文档：Result 类型、错误兜底与异步链式组合。',
    pkg: 'js-kit',
    section: '@greypan/js-kit'
  },
  {
    path: '/js-kit/shortcut/',
    title: 'shortcut · js-kit · Dev Kit',
    description: '@greypan/js-kit shortcut 模块文档：同步与异步安全执行包装（safeCall）。',
    pkg: 'js-kit',
    section: '@greypan/js-kit'
  },
  {
    path: '/js-kit/utility-types/',
    title: 'utility-types · js-kit · Dev Kit',
    description: '@greypan/js-kit utility-types 模块文档：只读、深度可选与品牌类型 TypeScript 工具类型集。',
    pkg: 'js-kit',
    section: '@greypan/js-kit'
  },
  // @greypan/browser-kit
  {
    path: '/browser-kit/getting-started/',
    title: '快速开始 · browser-kit · Dev Kit',
    description: '@greypan/browser-kit 安装与快速上手指南：面向现代浏览器的零依赖运行时与交互工具集。',
    pkg: 'browser-kit',
    section: '@greypan/browser-kit'
  },
  {
    path: '/browser-kit/changelog/',
    title: '更新日志 · browser-kit · Dev Kit',
    description: '@greypan/browser-kit 版本发布记录与变更说明。',
    pkg: 'browser-kit',
    section: '@greypan/browser-kit'
  },
  {
    path: '/browser-kit/storage/',
    title: '存储 · browser-kit · Dev Kit',
    description: '@greypan/browser-kit storage 模块文档：命名空间存储、TTL 过期机制与跨标签页变更监听。',
    pkg: 'browser-kit',
    section: '@greypan/browser-kit'
  },
  {
    path: '/browser-kit/tracker/',
    title: 'tracker · browser-kit · Dev Kit',
    description: '@greypan/browser-kit tracker 模块文档：可组合前端埋点内核、自动采集插件与离线队列。',
    pkg: 'browser-kit',
    section: '@greypan/browser-kit'
  },
  {
    path: '/browser-kit/env/',
    title: 'env · browser-kit · Dev Kit',
    description: '@greypan/browser-kit env 模块文档：SSR 安全守卫、浏览器与设备环境检测。',
    pkg: 'browser-kit',
    section: '@greypan/browser-kit'
  },
  {
    path: '/browser-kit/dom/',
    title: 'dom · browser-kit · Dev Kit',
    description: '@greypan/browser-kit dom 模块文档：视口尺寸、滚动位置与基础 DOM 查询工具。',
    pkg: 'browser-kit',
    section: '@greypan/browser-kit'
  },
  {
    path: '/browser-kit/file/',
    title: 'file · browser-kit · Dev Kit',
    description: '@greypan/browser-kit file 模块文档：Base64 校验解析与浏览器文件下载工具。',
    pkg: 'browser-kit',
    section: '@greypan/browser-kit'
  },
  {
    path: '/browser-kit/copy/',
    title: 'copy · browser-kit · Dev Kit',
    description: '@greypan/browser-kit copy 模块文档：文本与 Blob 剪贴板写入及兼容降级兜底。',
    pkg: 'browser-kit',
    section: '@greypan/browser-kit'
  },
  {
    path: '/browser-kit/history-nav/',
    title: 'history-nav · browser-kit · Dev Kit',
    description: '@greypan/browser-kit history-nav 模块文档：同文档导航拦截与浏览器前进后退状态管理。',
    pkg: 'browser-kit',
    section: '@greypan/browser-kit'
  },
  {
    path: '/browser-kit/section-hash/',
    title: 'section-hash · browser-kit · Dev Kit',
    description: '@greypan/browser-kit section-hash 模块文档：防抖滚动章节 hash 同步与锚点定位恢复。',
    pkg: 'browser-kit',
    section: '@greypan/browser-kit'
  },
  // @greypan/deps-reload
  {
    path: '/deps-reload/getting-started/',
    title: '快速开始 · deps-reload · Dev Kit',
    description: '@greypan/deps-reload 安装与快速上手指南：本地依赖构建产物变化时自动刷新开发页面。',
    pkg: 'deps-reload',
    section: '@greypan/deps-reload'
  },
  {
    path: '/deps-reload/changelog/',
    title: '更新日志 · deps-reload · Dev Kit',
    description: '@greypan/deps-reload 版本发布记录与变更说明。',
    pkg: 'deps-reload',
    section: '@greypan/deps-reload'
  },
  {
    path: '/deps-reload/vite/',
    title: 'vite · deps-reload · Dev Kit',
    description: '@greypan/deps-reload Vite 插件文档：监听工作区包 dist 产物变更并触发按需重载。',
    pkg: 'deps-reload',
    section: '@greypan/deps-reload'
  },
  {
    path: '/deps-reload/webpack/',
    title: 'webpack · deps-reload · Dev Kit',
    description: '@greypan/deps-reload Webpack 插件文档：在 Webpack 开发服务器中消费真实本地包产物并自动刷新。',
    pkg: 'deps-reload',
    section: '@greypan/deps-reload'
  },
  // @greypan/unplugin-web-components
  {
    path: '/unplugin-web-components/getting-started/',
    title: '快速开始 · unplugin-web-components · Dev Kit',
    description:
      '@greypan/unplugin-web-components 快速上手：在 Vue、React（JSX/TSX）与 Vite HTML 中按标签自动注入 Web Components 导入。',
    pkg: 'unplugin-web-components',
    section: '@greypan/unplugin-web-components'
  },
  {
    path: '/unplugin-web-components/changelog/',
    title: '更新日志 · unplugin-web-components · Dev Kit',
    description: '@greypan/unplugin-web-components 版本发布记录与变更说明。',
    pkg: 'unplugin-web-components',
    section: '@greypan/unplugin-web-components'
  },
  {
    path: '/unplugin-web-components/module-transforms/',
    title: 'module-transforms · unplugin-web-components · Dev Kit',
    description: '@greypan/unplugin-web-components 模块转换机制：自动识别自定义元素标签并按需注入 ESM 导入。',
    pkg: 'unplugin-web-components',
    section: '@greypan/unplugin-web-components'
  },
  {
    path: '/unplugin-web-components/html-injection/',
    title: 'html-injection · unplugin-web-components · Dev Kit',
    description:
      '@greypan/unplugin-web-components HTML 注入文档：在 Vite HTML 入口静态扫描并注入 Web Components 依赖。',
    pkg: 'unplugin-web-components',
    section: '@greypan/unplugin-web-components'
  },
  // @greypan/codeblock-sandbox
  {
    path: '/codeblock-sandbox/getting-started/',
    title: '快速开始 · codeblock-sandbox · Dev Kit',
    description:
      '@greypan/codeblock-sandbox 快速上手：在同源 iframe 沙箱中隔离运行文档交互示例，支持自动调高与主题同步。',
    pkg: 'codeblock-sandbox',
    section: '@greypan/codeblock-sandbox'
  },
  {
    path: '/codeblock-sandbox/changelog/',
    title: '更新日志 · codeblock-sandbox · Dev Kit',
    description: '@greypan/codeblock-sandbox 版本发布记录与变更说明。',
    pkg: 'codeblock-sandbox',
    section: '@greypan/codeblock-sandbox'
  },
  {
    path: '/codeblock-sandbox/host/',
    title: 'host · codeblock-sandbox · Dev Kit',
    description: '@greypan/codeblock-sandbox 宿主端 API 文档：iframe 挂载、高度自适应、主题传递与控制台日志转发。',
    pkg: 'codeblock-sandbox',
    section: '@greypan/codeblock-sandbox'
  },
  {
    path: '/codeblock-sandbox/client/',
    title: 'client · codeblock-sandbox · Dev Kit',
    description: '@greypan/codeblock-sandbox 客户端运行时文档：沙箱内模块执行、样式隔离与双向通信协议。',
    pkg: 'codeblock-sandbox',
    section: '@greypan/codeblock-sandbox'
  },
  {
    path: '/codeblock-sandbox/vite/',
    title: 'vite · codeblock-sandbox · Dev Kit',
    description: '@greypan/codeblock-sandbox Vite 插件文档：自动生成隔离沙箱入口并按需分包示例模块。',
    pkg: 'codeblock-sandbox',
    section: '@greypan/codeblock-sandbox'
  }
]

const PACKAGE_ROOT_ALIASES: readonly { pkg: string; label: string }[] = [
  { pkg: 'js-kit', label: '@greypan/js-kit' },
  { pkg: 'browser-kit', label: '@greypan/browser-kit' },
  { pkg: 'deps-reload', label: '@greypan/deps-reload' },
  { pkg: 'unplugin-web-components', label: '@greypan/unplugin-web-components' },
  { pkg: 'codeblock-sandbox', label: '@greypan/codeblock-sandbox' }
]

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
        name: SITE_NAME,
        description:
          '纯 TypeScript 零框架依赖工具库与构建插件集合，包含 js-kit、browser-kit、deps-reload、unplugin-web-components 与 codeblock-sandbox。',
        programmingLanguage: 'TypeScript',
        codeRepository: REPO_URL,
        url: homeUrl,
        image: coverUrl,
        author: { '@id': `${origin}/#organization` }
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Dev Kit', item: homeUrl }]
      }
    ]
  }
}

function buildDocJsonLd(origin: string, base: string, doc: DevKitDocMeta): Record<string, unknown> {
  const homeUrl = buildCanonicalUrl(origin, base, '/home/')
  const pageUrl = buildCanonicalUrl(origin, base, doc.path)
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'TechArticle',
        headline: doc.title,
        description: doc.description,
        url: pageUrl,
        inLanguage: 'zh-CN',
        isPartOf: { '@id': `${homeUrl}#website` },
        author: { '@id': `${origin}/#organization` }
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Dev Kit', item: homeUrl },
          { '@type': 'ListItem', position: 2, name: doc.section, item: pageUrl }
        ]
      }
    ]
  }
}

function buildHomeNoscriptHtml(): string {
  return [
    '<main style="max-width:860px;margin:2rem auto;padding:0 1.25rem;font-family:system-ui,sans-serif;line-height:1.7">',
    '  <h1>GreyPan Dev Kit</h1>',
    '  <p>纯 TypeScript 零框架依赖工具库与构建插件交互文档，覆盖 @greypan/js-kit（9 模块）、@greypan/browser-kit（8 模块）、@greypan/deps-reload、@greypan/unplugin-web-components 与 @greypan/codeblock-sandbox。</p>',
    '  <ul>',
    '    <li>@greypan/js-kit：plugin-system、url、date、number、string、timer、paradigm、shortcut、utility-types</li>',
    '    <li>@greypan/browser-kit：storage、tracker、env、dom、file、copy、history-nav、section-hash</li>',
    '    <li>构建插件：deps-reload（Vite/Webpack）、unplugin-web-components、codeblock-sandbox</li>',
    '  </ul>',
    '</main>'
  ].join('\n')
}

export function createDevKitSeoOptions(siteOrigin?: string, basePath = '/'): SeoStaticPagesOptions {
  const origin = normalizeSiteOrigin(siteOrigin)
  const canonicalRoutes: SeoRouteEntry[] = DEV_KIT_CANONICAL_DOCS.map(doc => {
    const isHome = doc.path === '/home/'
    return {
      path: doc.path,
      title: doc.title,
      description: doc.description,
      ogType: isHome ? 'website' : 'article',
      priority: isHome ? 1.0 : doc.path.endsWith('/getting-started/') ? 0.9 : 0.8,
      changefreq: doc.path.endsWith('/changelog/') ? 'monthly' : 'weekly',
      llmsSection: doc.section,
      jsonLd: isHome ? buildHomeJsonLd(origin, basePath) : buildDocJsonLd(origin, basePath, doc),
      noscriptHtml: isHome
        ? buildHomeNoscriptHtml()
        : `<main style="max-width:860px;margin:2rem auto;padding:0 1.25rem;font-family:system-ui,sans-serif;line-height:1.7"><h1>${escapeHtmlText(doc.title)}</h1><p>${escapeHtmlText(doc.description)}</p></main>`
    }
  })

  const aliasRoutes: SeoRouteEntry[] = PACKAGE_ROOT_ALIASES.map(({ pkg, label }) => ({
    path: `/${pkg}/`,
    title: `快速开始 · ${pkg} · Dev Kit`,
    description: `${label} 快速开始与文档入口。`,
    canonicalPath: `/${pkg}/getting-started/`,
    robots: 'noindex,follow'
  }))

  return {
    siteOrigin: origin,
    siteName: SITE_NAME,
    defaultLocale: 'zh_CN',
    alternateLocale: 'en_US',
    ogImage: {
      path: 'og-cover.png',
      width: 1200,
      height: 630,
      alt: 'GreyPan Dev Kit — Zero-Framework TypeScript Toolkits & Build Plugins'
    },
    rootRedirectTarget: '/home/',
    routes: [...canonicalRoutes, ...aliasRoutes],
    robotsDisallow: ['/*__codeblock-sandbox.html'],
    noindexHtmlFiles: ['__codeblock-sandbox.html'],
    stripImagePreloadOnSubroutes: true,
    llmsSummary:
      'GreyPan Dev Kit 提供零框架依赖的 TypeScript 工具库与构建插件，涵盖通用工具（js-kit）、浏览器运行时（browser-kit）以及 Vite/Webpack 构建与文档沙箱插件。',
    llmsHighlights: [
      '@greypan/js-kit：9 个零依赖通用模块（plugin-system、url、date、number、string、timer、paradigm、shortcut、utility-types）',
      '@greypan/browser-kit：8 个现代浏览器工具（storage TTL、tracker 埋点、env、dom、file、copy、history-nav、section-hash）',
      '构建插件矩阵：deps-reload（真实 dist 产物热重载）、unplugin-web-components（按标签自动注入）、codeblock-sandbox（同源 iframe 示例隔离）'
    ]
  }
}
