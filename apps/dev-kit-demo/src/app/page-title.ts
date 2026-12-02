import type { DemoLocale } from '@greypan/doc-demo-kit'
import type { MetaNode } from '@greypan/md-to-meta'

import { DEV_KIT_SHELL_PAGES, type DevKitPkg, isValidModule } from '@/nav'

const APP_TITLE = 'Dev Kit Demo'
const DEV_KIT_PKGS = new Set<DevKitPkg>(['js-kit', 'browser-kit', 'deps-reload', 'unplugin-web-components'])

function isDevKitPkg(value: string): value is DevKitPkg {
  return DEV_KIT_PKGS.has(value as DevKitPkg)
}

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .trim()
}

/** 从已解析的文档节点中提取首个 h1 标题的纯文本。 */
export function extractDocHeading(nodes: readonly MetaNode[] | undefined): string | null {
  if (!nodes) return null
  const h1 = nodes.find(node => node.label === 'h1')
  if (!h1?.content) return null
  const text = stripHtml(h1.content)
  return text || null
}

/** 根据当前路由路径、语种与已加载文档解析页面标题。 */
export function resolveDevKitPageTitle(
  path: string,
  locale: DemoLocale,
  docs: ReadonlyMap<string, readonly MetaNode[]>
): string {
  const normalizedPath = path.replace(/\/+$/, '') || '/'
  const shellPage = DEV_KIT_SHELL_PAGES.find(page => page.path === normalizedPath)
  if (shellPage) {
    const label = locale === 'en' ? shellPage.en : shellPage.zh
    return `${label} — ${APP_TITLE}`
  }

  const segments = normalizedPath.split('/').filter(Boolean)
  if (segments.length === 2) {
    const [pkg, slug] = segments
    if (pkg && slug && isDevKitPkg(pkg) && isValidModule(pkg, slug)) {
      const heading = extractDocHeading(docs.get(`${pkg}/${slug}`)) ?? slug
      return `${heading} · ${pkg} — ${APP_TITLE}`
    }
  }

  const notFound = locale === 'en' ? 'Page Not Found' : '页面未找到'
  return `${notFound} — ${APP_TITLE}`
}
