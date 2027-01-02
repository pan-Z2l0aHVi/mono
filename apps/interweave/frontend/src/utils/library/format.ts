import type { ResourceView } from '@/stores/library'

/**
 * 从首选 Source 的 location 提取小写文件扩展名（不含点，如 jpg / mp4 / mp3）。
 * URL 自动忽略 query/hash 并裁剪尾斜杠（与后端 core.ExtractSourceFormat 保持一致）；无扩展名返回空串。
 */
export function extractSourceFormat(resource: Pick<ResourceView, 'preferred'>): string {
  const preferred = resource.preferred
  const location = preferred?.location
  if (!location) return ''
  let path = location
  if (preferred.type === 'url') {
    try {
      path = new URL(location).pathname
    } catch {
      const qIdx = location.indexOf('?')
      const hIdx = location.indexOf('#')
      const cut = qIdx === -1 ? hIdx : hIdx === -1 ? qIdx : Math.min(qIdx, hIdx)
      path = cut === -1 ? location : location.slice(0, cut)
    }
    let end = path.length
    while (end > 0 && path.charCodeAt(end - 1) === 47) end -= 1
    if (end !== path.length) path = path.slice(0, end)
  }
  const slashIdx = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  const baseStart = slashIdx + 1
  const dot = path.lastIndexOf('.')
  if (dot <= baseStart || dot === path.length - 1) return ''
  return path.slice(dot + 1).toLowerCase()
}
