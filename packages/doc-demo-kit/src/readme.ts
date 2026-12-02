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

/**
 * 给指向仓库源文件的链接补外链语义：新标签页打开并追加外链标识，避免被误认为站内切换。
 * 只处理落在仓库基址下的锚点；外部链接与非绝对基址保持原样。
 */
function annotateExternalAnchors(content: string, base: string): string {
  if (!/^https?:\/\//i.test(base)) return content
  const prefix = `${base}/`
  return content.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (whole, attrs: string, inner: string) => {
    const href = /\bhref="([^"]*)"/i.exec(attrs)?.[1]
    if (!href || !href.startsWith(prefix)) return whole
    let nextAttrs = attrs
    if (!/\btarget\s*=/i.test(nextAttrs)) nextAttrs += ' target="_blank"'
    if (!/\brel\s*=/i.test(nextAttrs)) nextAttrs += ' rel="noopener noreferrer"'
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
    ...(node.children ? { children: resolveReadmeLinks(node.children, normalizedBase) } : {})
  }))
}
