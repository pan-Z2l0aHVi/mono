import type { MetaNode } from '@greypan/md-to-meta'

function resolveImageSrc(src: string, base: string): string {
  if (!src.startsWith('./')) return src
  const normalizedBase = base.replace(/\/+$/, '')
  const resolved = `${normalizedBase}/${src.slice(2)}`
  if (/^https:\/\/github\.com\/[^/]+\/[^/]+\/blob\//.test(normalizedBase)) {
    return `${resolved}?raw=1`
  }
  return resolved
}

/** 将 README 中相对文件链接与图片路径指向其仓库位置。 */
export function resolveReadmeLinks(nodes: readonly MetaNode[], base: string): MetaNode[] {
  const normalizedBase = base.replace(/\/+$/, '')
  return nodes.map(node => ({
    ...node,
    ...(node.content ? { content: node.content.replaceAll('href="./', `href="${normalizedBase}/`) } : {}),
    ...(node.src ? { src: resolveImageSrc(node.src, normalizedBase) } : {}),
    ...(node.children ? { children: resolveReadmeLinks(node.children, normalizedBase) } : {})
  }))
}
