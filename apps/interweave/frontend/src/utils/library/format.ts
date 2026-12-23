import type { ResourceView } from '@/stores/library'

/**
 * 从首选 Source 的 location 提取小写文件扩展名（不含点，如 jpg / mp4 / mp3）。
 * URL 自动忽略 query/hash 并裁剪尾斜杠（与后端 core.ExtractSourceFormat 保持一致）；无扩展名返回空串。
 */
export function extractSourceFormat(resource: Pick<ResourceView, 'preferred'>): string {
  const location = resource.preferred?.location ?? ''
  if (!location) return ''
  let path = location
  if (resource.preferred?.type === 'url') {
    try {
      path = new URL(location).pathname
    } catch {
      path = location.split(/[?#]/)[0] ?? location
    }
    path = path.replace(/\/+$/, '')
  }
  const base = path.split(/[\\/]/).pop() ?? ''
  const dot = base.lastIndexOf('.')
  if (dot <= 0 || dot === base.length - 1) return ''
  return base.slice(dot + 1).toLowerCase()
}
