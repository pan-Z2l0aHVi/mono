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

/** 匹配双引号、单引号或无引号的 `href`，且要求前导空白或字符串起始，避免误命中 `data-href`。 */
const HREF_ATTR = /(^|\s)href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i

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

/** 将相对路径 `href="./..."`（兼容双引号与单引号）改写为基于仓库基址的链接。 */
function rewriteRelativeAnchorLinks(content: string, base: string): string {
  return content.replace(/(^|\s)href=(["'])\.\//gi, `$1href=$2${base}/`)
}

/**
 * 给全部 `http(s)` 外部链接补全外链语义：新标签页打开、合并 `noopener noreferrer`，
 * 并对非图片文本链接以不换行空格追加右侧 `↗` 视觉提示（避免窄屏孤立折行）。
 */
function annotateExternalAnchors(content: string): string {
  return content.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (whole, attrs: string, inner: string) => {
    const hrefMatch = HREF_ATTR.exec(attrs)
    const href = hrefMatch?.[2] ?? hrefMatch?.[3] ?? hrefMatch?.[4]
    if (!href || !/^https?:\/\//i.test(href)) return whole
    let nextAttrs = attrs
    if (!/(^|\s)target\s*=/i.test(nextAttrs)) nextAttrs += ' target="_blank"'
    nextAttrs = withRelTokens(nextAttrs)
    const hasImage = /<img\b/i.test(inner)
    const hasArrow = inner.includes(EXTERNAL_MARKER) || /<span\b[^>]*>\s*↗\s*<\/span>\s*$/i.test(inner)
    const nextInner = hasImage || hasArrow ? inner : `${inner}\u00a0${EXTERNAL_MARKER}`
    return `<a${nextAttrs}>${nextInner}</a>`
  })
}

/** 将 README 中相对文件链接与图片路径指向其仓库位置，并统一全部 http(s) 外链的新标签页与箭头样式。 */
export function resolveReadmeLinks(nodes: readonly MetaNode[], base: string): MetaNode[] {
  const normalizedBase = base.replace(/\/+$/, '')
  return nodes.map(node => ({
    ...node,
    ...(node.content
      ? {
          content: annotateExternalAnchors(rewriteRelativeAnchorLinks(node.content, normalizedBase))
        }
      : {}),
    ...(node.src ? { src: resolveImageSrc(node.src, normalizedBase) } : {}),
    ...(node.href ? { href: resolveLinkHref(node.href, normalizedBase) } : {}),
    ...(node.children ? { children: resolveReadmeLinks(node.children, normalizedBase) } : {})
  }))
}
