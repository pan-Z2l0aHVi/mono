import type { MetaNode } from '@greypan/md-to-meta'

/** 外链标识：箭头只做视觉提示，`aria-hidden` 保证它不进入链接的可访问名。 */
const EXTERNAL_MARKER = '<span aria-hidden="true">↗</span>'

function resolveImageSrc(src: string, base: string): string {
  if (!src.startsWith('./')) return src
  const normalizedBase = base.replace(/\/+$/, '')
  const resolved = `${normalizedBase}/${src.slice(2)}`
  if (/^https:\/\/github\.com\/[^/]+\/[^/]+\/blob\//.test(normalizedBase)) {
    return `${resolved}?raw=1`
  }
  return resolved
}

/** 链接图片的 `href` 只做相对路径解析；指向仓库文件时保留 blob 页，不追加 raw 查询。 */
function resolveLinkHref(href: string, base: string): string {
  if (!href.startsWith('./')) return href
  return `${base}/${href.slice(2)}`
}

/** 匹配双引号、单引号或无引号的 `rel`，避免只认一种写法而追加出重复属性。 */
const REL_ATTR = /(^|\s)rel\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i

/** 在已有 `rel` 上合并外链 token；没有 `rel` 时整段补上，避免整体跳过丢失 `noopener`。 */
function withRelTokens(attrs: string): string {
  const match = REL_ATTR.exec(attrs)
  if (!match) return `${attrs} rel="noopener noreferrer"`
  const tokens = (match[2] ?? match[3] ?? match[4] ?? '').split(/\s+/).filter(Boolean)
  for (const token of ['noopener', 'noreferrer']) if (!tokens.includes(token)) tokens.push(token)
  const end = match.index + match[0].length
  return `${attrs.slice(0, match.index)}${match[1]}rel="${tokens.join(' ')}"${attrs.slice(end)}`
}

/**
 * 给指向仓库源文件的链接补外链语义：新标签页打开并追加外链标识，避免被误认为站内切换。
 * 只处理落在仓库基址下的锚点；外部链接与非绝对基址保持原样。
 */
function annotateExternalAnchors(content: string, base: string): string {
  if (!/^https?:\/\//i.test(base)) return content
  const prefix = `${base}/`
  return content.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (whole, attrs: string, inner: string) => {
    const href = /(^|\s)href="([^"]*)"/i.exec(attrs)?.[2]
    if (!href || !href.startsWith(prefix)) return whole
    let nextAttrs = attrs
    if (!/(^|\s)target\s*=/i.test(nextAttrs)) nextAttrs += ' target="_blank"'
    nextAttrs = withRelTokens(nextAttrs)
    const nextInner = inner.includes(EXTERNAL_MARKER) ? inner : `${inner} ${EXTERNAL_MARKER}`
    return `<a${nextAttrs}>${nextInner}</a>`
  })
}

/** 将 README 中相对文件链接与图片路径指向其仓库位置。 */
export function resolveReadmeLinks(nodes: readonly MetaNode[], base: string): MetaNode[] {
  const normalizedBase = base.replace(/\/+$/, '')
  return nodes.map(node => ({
    ...node,
    ...(node.content
      ? {
          content: annotateExternalAnchors(
            node.content.replaceAll('href="./', `href="${normalizedBase}/`),
            normalizedBase
          )
        }
      : {}),
    ...(node.src ? { src: resolveImageSrc(node.src, normalizedBase) } : {}),
    ...(node.href ? { href: resolveLinkHref(node.href, normalizedBase) } : {}),
    ...(node.children ? { children: resolveReadmeLinks(node.children, normalizedBase) } : {})
  }))
}
