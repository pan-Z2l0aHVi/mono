import { MAX_TEXT_FILE_BYTES } from '@greypan/interweave-extension-sdk'

import type { ResourceKind, ResourceSourceView, ResourceView } from '@/stores/library'

import { fileExtension, primarySource } from './presentation'

export type PreviewMode = 'image' | 'video' | 'audio' | 'text' | 'markdown' | 'code' | 'empty'

export type PreviewEmptyReason =
  | 'no-source'
  | 'empty-location'
  | 'source-unavailable'
  | 'media-unavailable'
  | 'unsupported-kind'

export interface WebPreviewTarget {
  url: string
  title: string
}

export interface PreviewTarget {
  mode: PreviewMode
  source: ResourceSourceView | null
  /** 本地 file 来源经后端返回的 media_url 读取；直链媒体 URL 使用 source.location。 */
  mediaUrl: string | null
  /** 可交还系统默认应用打开的目标；两者都没有可用入口时为 null。 */
  externalTarget: string | null
  emptyReason: PreviewEmptyReason | null
  /** mode === 'code' 时的 shiki 语言名；markdown/text 无此字段。 */
  language?: string
}

/**
 * Markdown 扩展名清单：预览时按文档渲染而不是按字符展示。
 */
const MARKDOWN_EXTENSIONS = new Set(['MD', 'MARKDOWN', 'MDX'])

/**
 * 代码扩展名 → shiki 语言。只收「值得着色且语言在运行时白名单内」的类型；
 * 之外的文本扩展名仍走纯文本预览（见 TEXT_EXTENSIONS）。
 */
const CODE_LANGUAGE_BY_EXTENSION: Record<string, string> = {
  BASH: 'bash',
  C: 'c',
  CC: 'cpp',
  CPP: 'cpp',
  CS: 'csharp',
  CSS: 'css',
  CXX: 'cpp',
  DIFF: 'diff',
  DOCKERFILE: 'dockerfile',
  GEOJSON: 'json',
  GO: 'go',
  H: 'c',
  HPP: 'cpp',
  HTM: 'html',
  HTML: 'html',
  INI: 'ini',
  JAVA: 'java',
  JS: 'javascript',
  JSON: 'json',
  JSONL: 'json',
  JSX: 'jsx',
  KT: 'kotlin',
  LESS: 'less',
  LUA: 'lua',
  MJS: 'javascript',
  NDJSON: 'json',
  PATCH: 'diff',
  PHP: 'php',
  PY: 'python',
  RB: 'ruby',
  RS: 'rust',
  SCSS: 'scss',
  SH: 'bash',
  SQL: 'sql',
  SWIFT: 'swift',
  TOML: 'toml',
  TS: 'ts',
  TSX: 'tsx',
  VUE: 'vue',
  XML: 'xml',
  YAML: 'yaml',
  YML: 'yaml',
  ZSH: 'bash'
}

/** 纯文本扩展名清单（不着色）。刻意只收「以字符为单位阅读」且不在代码词表里的类型：后端
 * `document` / `json` kind 里还混着 pdf、docx、epub 等二进制格式，直接按 kind 铺进 `<pre>`
 * 只会得到乱码。扩展名取自 fileExtension()，统一大写。 */
const TEXT_EXTENSIONS = new Set(['ASC', 'CSV', 'LOG', 'NFO', 'SRT', 'SUB', 'TEX', 'TEXT', 'TSV', 'TXT', 'VTT'])

/** 供语言白名单消费：代码模式的语言集合，运行时只对着色这些语言。 */
export const PREVIEW_LANGUAGES = [...new Set(Object.values(CODE_LANGUAGE_BY_EXTENSION))]

/** 单次文本预览读取的字节上限；超出部分不再下载，drawer 显式标注已截断。 */
export const TEXT_PREVIEW_BYTE_LIMIT = MAX_TEXT_FILE_BYTES

function filePreviewMode(kind: ResourceKind, extension: string): PreviewMode {
  if (kind === 'image') return 'image'
  if (kind === 'video') return 'video'
  if (kind === 'audio') return 'audio'
  // 刻意让 kind==='unknown'（旧客户端或后端未识别的扩展名）也走扩展名判定：
  // 词表按「值得渲染/阅读」收敛，命中即安全展示，比 unknown 直接落进空态更符合预期。
  if (MARKDOWN_EXTENSIONS.has(extension)) return 'markdown'
  if (CODE_LANGUAGE_BY_EXTENSION[extension]) return 'code'
  if (TEXT_EXTENSIONS.has(extension)) return 'text'
  return 'empty'
}

function emptyTarget(
  source: ResourceSourceView | null,
  reason: PreviewEmptyReason,
  externalTarget: string | null = null
): PreviewTarget {
  return { mode: 'empty', source, mediaUrl: null, externalTarget, emptyReason: reason }
}

/**
 * 判定资源触发预览时是否应直接打开独立网页新窗口（退役 iframe，不弹出预览抽屉）：
 * 仅命中非直链媒体（非 image/video/audio）、非压缩包（archive 直链会导致 WebView 白屏）且地址合法的 HTTP(S) URL 来源。
 */
export function resolveWebPreviewTarget(resource: ResourceView | null): WebPreviewTarget | null {
  const source = resource ? primarySource(resource) : null
  if (!resource || !source || source.type !== 'url' || !source.location) return null
  if (
    resource.kind === 'image' ||
    resource.kind === 'video' ||
    resource.kind === 'audio' ||
    resource.kind === 'archive'
  ) {
    return null
  }
  try {
    const parsed = new URL(source.location)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
  } catch {
    return null
  }
  return {
    url: source.location,
    title: resource.title
  }
}

/**
 * 把 Resource 解析成抽屉内的预览形态。file 来源只能经后端给的媒体地址读取，直链媒体 URL
 * 直接使用原始地址；网页页面资源由调用方经 resolveWebPreviewTarget 直接打开独立网页新窗口。
 */
export function resolvePreviewTarget(resource: ResourceView | null): PreviewTarget {
  const source = resource ? primarySource(resource) : null
  if (!resource || !source) return emptyTarget(null, 'no-source')
  if (!source.location.trim()) return emptyTarget(source, 'empty-location')

  if (source.type === 'url') {
    // url 分支刻意排在 available 检查之前：available 只反映上次抓取元数据是否成功，
    // 不代表直链此刻是否可访问；网页页面资源由调用方经 resolveWebPreviewTarget 另开原生窗口。
    if (resource.kind === 'image') {
      // 远程图像优先走 Go 后端流式代理与持久磁盘 LRU 缓存；无后端环境（如 demo）回落直链。
      return {
        mode: 'image',
        source,
        mediaUrl: source.mediaUrl || source.location,
        externalTarget: source.location,
        emptyReason: null
      }
    }
    if (resource.kind === 'video') {
      return { mode: 'video', source, mediaUrl: source.location, externalTarget: source.location, emptyReason: null }
    }
    if (resource.kind === 'audio') {
      return { mode: 'audio', source, mediaUrl: source.location, externalTarget: source.location, emptyReason: null }
    }
    return emptyTarget(source, 'unsupported-kind', source.location)
  }

  // 失效的本地文件交给系统只会报错，不提供外跳入口。
  if (!source.available) return emptyTarget(source, 'source-unavailable')

  const mode = filePreviewMode(resource.kind, fileExtension(source.location))
  if (mode === 'empty') return emptyTarget(source, 'unsupported-kind', source.location)

  const mediaUrl = source.mediaUrl
  if (!mediaUrl) return emptyTarget(source, 'media-unavailable', source.location)

  return {
    mode,
    source,
    mediaUrl,
    externalTarget: source.location,
    emptyReason: null,
    language: mode === 'code' ? CODE_LANGUAGE_BY_EXTENSION[fileExtension(source.location)] : undefined
  }
}

interface TextPreviewStream {
  read(): Promise<{ done: boolean; value?: Uint8Array }>
  cancel(): Promise<void> | void
}

/** fetch Response 的最小结构面，便于用假响应单测截断与解码。 */
export interface TextPreviewBody {
  body: { getReader(): TextPreviewStream } | null
  arrayBuffer(): Promise<ArrayBuffer>
}

export interface TextPreview {
  text: string
  truncated: boolean
  byteLength: number
}

function decodeText(chunks: Uint8Array[], byteLength: number, limit: number, truncated: boolean): TextPreview {
  const kept = Math.min(byteLength, limit)
  const merged = new Uint8Array(kept)
  let offset = 0
  for (const chunk of chunks) {
    if (offset >= kept) break
    const end = Math.min(offset + chunk.byteLength, kept)
    merged.set(chunk.subarray(0, end - offset), offset)
    offset = end
  }
  // 截断可能落在多字节字符中间，TextDecoder 的替换字符是此处可接受的降级。
  return { text: new TextDecoder().decode(merged), truncated, byteLength: offset }
}

/**
 * 逐块读取文本并停在 limit 字节处：媒体端点对任意大小都返回完整文件，不限量就会把
 * 几百 MB 的日志整个拉进内存。流不可用时退化为一次性 arrayBuffer 后本地截断。
 */
export async function readTextPreview(
  response: TextPreviewBody,
  limit: number = TEXT_PREVIEW_BYTE_LIMIT
): Promise<TextPreview> {
  const reader = response.body?.getReader() ?? null
  if (!reader) {
    const buffer = new Uint8Array(await response.arrayBuffer())
    return decodeText([buffer], buffer.byteLength, limit, buffer.byteLength > limit)
  }

  const chunks: Uint8Array[] = []
  let byteLength = 0
  let truncated = false
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value?.byteLength) continue
      chunks.push(value)
      byteLength += value.byteLength
      if (byteLength < limit) continue
      if (byteLength > limit) {
        truncated = true
        break
      }
      // 正好卡在 limit 上时多读一次，才能区分「刚好读满」与「后面还有内容」。
      truncated = !(await reader.read()).done
      break
    }
  } finally {
    if (truncated) await reader.cancel()
  }

  return decodeText(chunks, byteLength, limit, truncated)
}
