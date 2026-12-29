import { boxiconsFile } from '@greypan/icons/boxicons'
import { cooliconsBoxOffRound, cooliconsBoxTaped } from '@greypan/icons/coolicons'
import { fluentFolder24Filled, fluentMusicNoteOff220Regular } from '@greypan/icons/fluent'
import { hugeiconsFileNotFound, hugeiconsLicenseNo, hugeiconsNoInternet } from '@greypan/icons/hugeicons'
import { iconParkOutlineMacFinder } from '@greypan/icons/icon-park-outline'
import type { lucideFile } from '@greypan/icons/lucide'
import {
  lucideCode,
  lucideFileText,
  lucideFilm,
  lucideFolderOpen,
  lucideGlobe,
  lucideLink,
  lucideMusic
} from '@greypan/icons/lucide'
import { tablerMovieOff } from '@greypan/icons/tabler'
import { vadivamImage, vadivamImageOff } from '@greypan/icons/vadivam'
import { formatRelativeTime, timestampMilliseconds } from '@greypan/js-kit'

import { currentLocale } from '@/i18n'
import type { ResourceKind, ResourceSourceView, ResourceView, TagColor } from '@/stores/library'

import { ResourceKind as StorageResourceKind } from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'

const KIND_ICONS: Partial<Record<string, typeof lucideFile>> = {
  image: vadivamImage,
  video: lucideFilm,
  audio: lucideMusic,
  document: lucideFileText,
  archive: cooliconsBoxTaped,
  web: lucideGlobe,
  json: lucideCode,
  file: boxiconsFile,
  unknown: boxiconsFile
}

function getKindLabels(): Partial<Record<string, string>> {
  return {
    image: '图像',
    video: '视频',
    audio: '音乐',
    document: '文档',
    archive: '压缩包',
    web: '网页',
    json: '源码',
    file: '文件',
    unknown: '其他'
  }
}

/**
 * 资源类型 fallback icon 容器语义色（Apple 系统设置纯色白图标范式）：
 * - 多媒体（image / video / audio）：鲜明高辨识度（Apple Green / Purple / Pink）；
 * - 办公 / 网络（document / web）：文档经典 Apple Blue、网页 Safari 青蓝；
 * - 封装 / 源码（archive / file / json）：压缩包暖橘、通用文件暖琥珀金、源码深松石青绿（零灰阶且与文档蓝零重叠）。
 */
const KIND_CONTAINER_BASE = 'text-white ring-1 ring-inset ring-black/6 dark:ring-white/10'

const KIND_CONTAINERS: Partial<Record<string, string>> = {
  image: `${KIND_CONTAINER_BASE} bg-[#2EB857] dark:bg-[#30D158]`,
  video: `${KIND_CONTAINER_BASE} bg-[#AF52DE] dark:bg-[#BF5AF2]`,
  audio: `${KIND_CONTAINER_BASE} bg-[#FF2D55] dark:bg-[#FF375F]`,
  document: `${KIND_CONTAINER_BASE} bg-[#007AFF] dark:bg-[#0A84FF]`,
  archive: `${KIND_CONTAINER_BASE} bg-[#FF9500] dark:bg-[#FF9F0A]`,
  web: `${KIND_CONTAINER_BASE} bg-[#1FA2C4] dark:bg-[#32B4D6]`,
  json: `${KIND_CONTAINER_BASE} bg-[#1D6F63] dark:bg-[#258577]`,
  file: `${KIND_CONTAINER_BASE} bg-[#E6A100] dark:bg-[#F2B01E]`
}

export const DEFAULT_TAG_CLASS = 'bg-(--wui-color-state-layer-hover) text-(--wui-color-text-secondary)'

/**
 * 持久化颜色 key → chip 样式。
 *
 * class 与「标签名 → 样式」映射逐项一致，因此随机色只会落在浅深两态对比度都验过的颜色上。
 *
 * 穷尽 Record<TagColor, string> 是与后端闭集的编译期契约：新增颜色而这里漏了样式
 * 会直接类型报错。TagColor.$zero（Go 零值 ""）对应「库内还没有颜色」，与运行期
 * 兜底同属中性一档。键必须写成字面量字符串：Tailwind 按源码文本扫描类名，
 * 拼出来的类名不会进产物。
 *
 * 用 satisfies 而不是类型标注，是为了让这张表在类型层面被检查、却仍然是普通的
 * 对象字面量——于是本模块对 TagColor 只需要 import type，不必把生成的枚举拖进
 * 运行期产物。这说的是本模块的取舍，不是全项目约定：mock 与测试确实以值的方式
 * import 这个枚举（要 Object.values 枚举全集），那与这张表无关。
 */
const TAG_COLOR_CLASSES = {
  '': DEFAULT_TAG_CLASS,
  blue: 'bg-blue-100 text-blue-700 dark:bg-blue-400/15 dark:text-blue-200',
  emerald: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-200',
  teal: 'bg-teal-100 text-teal-700 dark:bg-teal-400/15 dark:text-teal-200',
  cyan: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-400/15 dark:text-cyan-200',
  sky: 'bg-sky-100 text-sky-700 dark:bg-sky-400/15 dark:text-sky-200',
  indigo: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-400/15 dark:text-indigo-200',
  violet: 'bg-violet-100 text-violet-700 dark:bg-violet-400/15 dark:text-violet-200',
  purple: 'bg-purple-100 text-purple-700 dark:bg-purple-400/15 dark:text-purple-200',
  pink: 'bg-pink-100 text-pink-700 dark:bg-pink-400/15 dark:text-pink-200',
  red: 'bg-red-100 text-red-700 dark:bg-red-400/15 dark:text-red-200',
  orange: 'bg-orange-100 text-orange-700 dark:bg-orange-400/15 dark:text-orange-200',
  amber: 'bg-amber-100 text-amber-700 dark:bg-amber-400/15 dark:text-amber-200',
  yellow: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-400/15 dark:text-yellow-200',
  gray: 'bg-gray-100 text-gray-500 dark:bg-white/10 dark:text-neutral-300'
} satisfies Record<TagColor, string>

export const metadataLabelClass = 'shrink-0 text-xs leading-5 text-(--wui-color-text-secondary)'

const EXTENSION_KIND_MAP: Record<string, ResourceKind> = {
  avif: StorageResourceKind.ResourceKindImage,
  bmp: StorageResourceKind.ResourceKindImage,
  gif: StorageResourceKind.ResourceKindImage,
  heic: StorageResourceKind.ResourceKindImage,
  heif: StorageResourceKind.ResourceKindImage,
  ico: StorageResourceKind.ResourceKindImage,
  jpeg: StorageResourceKind.ResourceKindImage,
  jpg: StorageResourceKind.ResourceKindImage,
  png: StorageResourceKind.ResourceKindImage,
  svg: StorageResourceKind.ResourceKindImage,
  tif: StorageResourceKind.ResourceKindImage,
  tiff: StorageResourceKind.ResourceKindImage,
  webp: StorageResourceKind.ResourceKindImage,
  '3gp': StorageResourceKind.ResourceKindVideo,
  avi: StorageResourceKind.ResourceKindVideo,
  flv: StorageResourceKind.ResourceKindVideo,
  m4v: StorageResourceKind.ResourceKindVideo,
  mkv: StorageResourceKind.ResourceKindVideo,
  mov: StorageResourceKind.ResourceKindVideo,
  mp4: StorageResourceKind.ResourceKindVideo,
  mpeg: StorageResourceKind.ResourceKindVideo,
  mpg: StorageResourceKind.ResourceKindVideo,
  webm: StorageResourceKind.ResourceKindVideo,
  wmv: StorageResourceKind.ResourceKindVideo,
  aac: StorageResourceKind.ResourceKindAudio,
  aif: StorageResourceKind.ResourceKindAudio,
  aiff: StorageResourceKind.ResourceKindAudio,
  alac: StorageResourceKind.ResourceKindAudio,
  flac: StorageResourceKind.ResourceKindAudio,
  m4a: StorageResourceKind.ResourceKindAudio,
  mp3: StorageResourceKind.ResourceKindAudio,
  oga: StorageResourceKind.ResourceKindAudio,
  ogg: StorageResourceKind.ResourceKindAudio,
  opus: StorageResourceKind.ResourceKindAudio,
  wav: StorageResourceKind.ResourceKindAudio,
  wma: StorageResourceKind.ResourceKindAudio,
  csv: StorageResourceKind.ResourceKindDocument,
  doc: StorageResourceKind.ResourceKindDocument,
  docx: StorageResourceKind.ResourceKindDocument,
  epub: StorageResourceKind.ResourceKindDocument,
  html: StorageResourceKind.ResourceKindDocument,
  htm: StorageResourceKind.ResourceKindDocument,
  md: StorageResourceKind.ResourceKindDocument,
  markdown: StorageResourceKind.ResourceKindDocument,
  odp: StorageResourceKind.ResourceKindDocument,
  ods: StorageResourceKind.ResourceKindDocument,
  odt: StorageResourceKind.ResourceKindDocument,
  pages: StorageResourceKind.ResourceKindDocument,
  pdf: StorageResourceKind.ResourceKindDocument,
  ppt: StorageResourceKind.ResourceKindDocument,
  pptx: StorageResourceKind.ResourceKindDocument,
  rtf: StorageResourceKind.ResourceKindDocument,
  tex: StorageResourceKind.ResourceKindDocument,
  tsv: StorageResourceKind.ResourceKindDocument,
  txt: StorageResourceKind.ResourceKindDocument,
  xls: StorageResourceKind.ResourceKindDocument,
  xlsx: StorageResourceKind.ResourceKindDocument,
  xml: StorageResourceKind.ResourceKindDocument,
  yaml: StorageResourceKind.ResourceKindDocument,
  yml: StorageResourceKind.ResourceKindDocument,
  c: StorageResourceKind.ResourceKindJSON,
  cc: StorageResourceKind.ResourceKindJSON,
  cpp: StorageResourceKind.ResourceKindJSON,
  cs: StorageResourceKind.ResourceKindJSON,
  css: StorageResourceKind.ResourceKindJSON,
  geojson: StorageResourceKind.ResourceKindJSON,
  go: StorageResourceKind.ResourceKindJSON,
  h: StorageResourceKind.ResourceKindJSON,
  hpp: StorageResourceKind.ResourceKindJSON,
  java: StorageResourceKind.ResourceKindJSON,
  js: StorageResourceKind.ResourceKindJSON,
  json: StorageResourceKind.ResourceKindJSON,
  jsonl: StorageResourceKind.ResourceKindJSON,
  jsx: StorageResourceKind.ResourceKindJSON,
  kt: StorageResourceKind.ResourceKindJSON,
  less: StorageResourceKind.ResourceKindJSON,
  lua: StorageResourceKind.ResourceKindJSON,
  mjs: StorageResourceKind.ResourceKindJSON,
  ndjson: StorageResourceKind.ResourceKindJSON,
  php: StorageResourceKind.ResourceKindJSON,
  py: StorageResourceKind.ResourceKindJSON,
  rb: StorageResourceKind.ResourceKindJSON,
  rs: StorageResourceKind.ResourceKindJSON,
  sass: StorageResourceKind.ResourceKindJSON,
  scss: StorageResourceKind.ResourceKindJSON,
  sh: StorageResourceKind.ResourceKindJSON,
  sql: StorageResourceKind.ResourceKindJSON,
  svelte: StorageResourceKind.ResourceKindJSON,
  swift: StorageResourceKind.ResourceKindJSON,
  toml: StorageResourceKind.ResourceKindJSON,
  ts: StorageResourceKind.ResourceKindJSON,
  tsx: StorageResourceKind.ResourceKindJSON,
  vue: StorageResourceKind.ResourceKindJSON,
  zsh: StorageResourceKind.ResourceKindJSON,
  '7z': StorageResourceKind.ResourceKindArchive,
  ace: StorageResourceKind.ResourceKindArchive,
  alz: StorageResourceKind.ResourceKindArchive,
  arc: StorageResourceKind.ResourceKindArchive,
  arj: StorageResourceKind.ResourceKindArchive,
  br: StorageResourceKind.ResourceKindArchive,
  bz: StorageResourceKind.ResourceKindArchive,
  bz2: StorageResourceKind.ResourceKindArchive,
  cab: StorageResourceKind.ResourceKindArchive,
  cpio: StorageResourceKind.ResourceKindArchive,
  dar: StorageResourceKind.ResourceKindArchive,
  gz: StorageResourceKind.ResourceKindArchive,
  gzip: StorageResourceKind.ResourceKindArchive,
  kgb: StorageResourceKind.ResourceKindArchive,
  lha: StorageResourceKind.ResourceKindArchive,
  lz: StorageResourceKind.ResourceKindArchive,
  lz4: StorageResourceKind.ResourceKindArchive,
  lzh: StorageResourceKind.ResourceKindArchive,
  lzma: StorageResourceKind.ResourceKindArchive,
  lzo: StorageResourceKind.ResourceKindArchive,
  pea: StorageResourceKind.ResourceKindArchive,
  rar: StorageResourceKind.ResourceKindArchive,
  rz: StorageResourceKind.ResourceKindArchive,
  s7z: StorageResourceKind.ResourceKindArchive,
  shar: StorageResourceKind.ResourceKindArchive,
  sit: StorageResourceKind.ResourceKindArchive,
  sitx: StorageResourceKind.ResourceKindArchive,
  sqx: StorageResourceKind.ResourceKindArchive,
  sz: StorageResourceKind.ResourceKindArchive,
  tar: StorageResourceKind.ResourceKindArchive,
  taz: StorageResourceKind.ResourceKindArchive,
  tbz: StorageResourceKind.ResourceKindArchive,
  tbz2: StorageResourceKind.ResourceKindArchive,
  tgz: StorageResourceKind.ResourceKindArchive,
  tlz: StorageResourceKind.ResourceKindArchive,
  txz: StorageResourceKind.ResourceKindArchive,
  tz: StorageResourceKind.ResourceKindArchive,
  tzst: StorageResourceKind.ResourceKindArchive,
  wim: StorageResourceKind.ResourceKindArchive,
  xar: StorageResourceKind.ResourceKindArchive,
  xz: StorageResourceKind.ResourceKindArchive,
  z: StorageResourceKind.ResourceKindArchive,
  zip: StorageResourceKind.ResourceKindArchive,
  zipx: StorageResourceKind.ResourceKindArchive,
  zoo: StorageResourceKind.ResourceKindArchive,
  zpaq: StorageResourceKind.ResourceKindArchive,
  zst: StorageResourceKind.ResourceKindArchive,
  zstd: StorageResourceKind.ResourceKindArchive,
  zz: StorageResourceKind.ResourceKindArchive
}

/** 根据文件扩展名推断 ResourceKind（对齐后端 resource_metadata.go），用于尚未走后端探测的路径图标兜底。 */
export function inferResourceKindFromPath(location: string): ResourceKind {
  const ext = fileExtension(location).toLowerCase()
  return (ext && EXTENSION_KIND_MAP[ext]) || StorageResourceKind.ResourceKindFile
}

/** 根据网络链接路径扩展名推断 ResourceKind（对齐后端 resourceKindForURLParts），用于尚未走后端探测的链接图标兜底。 */
export function inferResourceKindFromURL(location: string): StorageResourceKind {
  try {
    const pathname = new URL(location).pathname.replace(/\/+$/, '')
    const kind = inferResourceKindFromPath(pathname)
    if (
      kind === StorageResourceKind.ResourceKindImage ||
      kind === StorageResourceKind.ResourceKindVideo ||
      kind === StorageResourceKind.ResourceKindAudio ||
      kind === StorageResourceKind.ResourceKindArchive
    ) {
      return kind
    }
  } catch {
    // 非法 URL 回退 web
  }
  return StorageResourceKind.ResourceKindWeb
}
export function resourceIcon(kind: ResourceKind) {
  return KIND_ICONS[kind] ?? KIND_ICONS.file
}

export function unavailableResourceIcon(kind: ResourceKind) {
  switch (kind) {
    case 'image':
      return vadivamImageOff
    case 'video':
      return tablerMovieOff
    case 'audio':
      return fluentMusicNoteOff220Regular
    case 'document':
      return hugeiconsLicenseNo
    case 'archive':
      return cooliconsBoxOffRound
    case 'web':
      return hugeiconsNoInternet
    default:
      return hugeiconsFileNotFound
  }
}

export function resourceKindLabel(kind: ResourceKind) {
  const labels = getKindLabels()
  return labels[kind] ?? labels.unknown!
}

export function resourceKindClass(kind: ResourceKind) {
  if (!kind || !Object.hasOwn(KIND_CONTAINERS, kind)) {
    return 'bg-(--wui-color-state-layer-hover) text-(--wui-color-text-secondary)'
  }
  return KIND_CONTAINERS[kind] ?? 'bg-(--wui-color-state-layer-hover) text-(--wui-color-text-secondary)'
}

export const DEFAULT_TAG_ICON_CLASS = 'text-(--wui-color-text-secondary) opacity-65'

/** 颜色 key → 标签 # 图标色阶（浅色 -600 保证细笔画清晰，深色 -400 保持通透；未着色退到中性灰）。 */
const TAG_ICON_CLASSES = {
  '': DEFAULT_TAG_ICON_CLASS,
  blue: 'text-blue-600 dark:text-blue-400',
  emerald: 'text-emerald-600 dark:text-emerald-400',
  teal: 'text-teal-600 dark:text-teal-400',
  cyan: 'text-cyan-600 dark:text-cyan-400',
  sky: 'text-sky-600 dark:text-sky-400',
  indigo: 'text-indigo-600 dark:text-indigo-400',
  violet: 'text-violet-600 dark:text-violet-400',
  purple: 'text-purple-600 dark:text-purple-400',
  pink: 'text-pink-600 dark:text-pink-400',
  red: 'text-red-600 dark:text-red-400',
  orange: 'text-orange-600 dark:text-orange-400',
  amber: 'text-amber-600 dark:text-amber-400',
  yellow: 'text-yellow-600 dark:text-yellow-400',
  gray: 'text-gray-500 dark:text-gray-400'
} satisfies Record<TagColor, string>

/**
 * 颜色 key → chip 样式。缺色（""）与闭集之外的意外值都退到中性档。
 *
 * 兜底不是多余的：穷尽类型只在编译期成立，而 key 来自持久化数据，
 * 越界的线上值或尚未归一的历史记录只能在这里挡住。
 *
 * 判空用 Object.hasOwn 而不是「取到 falsy 就兜底」：TAG_COLOR_CLASSES 是对象
 * 字面量，继承着 Object.prototype，所以 'constructor'、'toString'、'valueOf'
 * 这些键取出来是真值（函数或对象），|| 兜底对它们根本不生效，函数会把
 * "function Object() { [native code] }" 当作 class 返回并写进 :class 绑定。
 * 只有「是自有键」才等价于「这个 key 真的登记过 chip 样式」。
 */
export function tagClass(color: TagColor | string | null | undefined) {
  if (!color || !Object.hasOwn(TAG_COLOR_CLASSES, color)) return DEFAULT_TAG_CLASS
  return TAG_COLOR_CLASSES[color as TagColor]
}

export function tagIconClass(color: TagColor | string | null | undefined): string {
  if (!color || !Object.hasOwn(TAG_ICON_CLASSES, color)) return DEFAULT_TAG_ICON_CLASS
  return TAG_ICON_CLASSES[color as TagColor] || DEFAULT_TAG_ICON_CLASS
}

export function sourceTypeLabel(source: ResourceSourceView) {
  return source.type === 'file' ? '本地文件' : '网络链接'
}

export function sourceTypeIcon(source: ResourceSourceView) {
  return source.type === 'file' ? boxiconsFile : lucideLink
}

export function sourceTypeDisplayLabel(source: ResourceSourceView) {
  return source.type === 'file' ? '本地文件' : '网络链接'
}

export function availableFileSource(resource: ResourceView | null | undefined) {
  if (!resource) return null
  if (resource.preferred?.type === 'file' && resource.preferred.available) return resource.preferred
  return resource.sources.find(source => source.type === 'file' && source.available) ?? null
}

export function fileManagerIcon() {
  const platform = (window as Window & { _wails?: { environment?: { OS?: string } } })._wails?.environment?.OS
  if (platform === 'darwin' || (!platform && /Macintosh|Mac OS X/.test(navigator.userAgent)))
    return iconParkOutlineMacFinder
  return platform === 'windows' ? fluentFolder24Filled : lucideFolderOpen
}

export function fileManagerLabel() {
  const platform = (window as Window & { _wails?: { environment?: { OS?: string } } })._wails?.environment?.OS
  if (platform === 'darwin' || (!platform && /Macintosh|Mac OS X/.test(navigator.userAgent))) return '在访达中打开'
  if (platform === 'windows') return '在文件资源管理器中打开'
  return '在文件管理器中打开'
}

export function fileExtension(location: string) {
  let target = location
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(location)) {
    try {
      target = new URL(location).pathname
    } catch {
      target = location.split(/[?#]/, 1)[0] ?? location
    }
  }
  const fileTitle = target.split(/[\\/]/).at(-1) ?? target
  const dot = fileTitle.lastIndexOf('.')
  return dot > 0 && dot < fileTitle.length - 1 ? fileTitle.slice(dot + 1).toUpperCase() : ''
}

export function primarySource(resource: ResourceView) {
  return resource.preferred ?? resource.sources[0] ?? null
}

/**
 * 选取复制/查看位置动作的目标来源：首选有效可用来源，其次任一可用来源，再次带 location 的网络链接。
 */
export function copyableSource(resource: ResourceView | null | undefined): ResourceSourceView | null {
  if (!resource) return null
  const available = activeAvailableSource(resource)
  if (available) return available
  const primary = primarySource(resource)
  if (primary?.type === 'url' && primary.location) return primary
  return null
}

export function copyLocationLabel(source: ResourceSourceView) {
  return source.type === 'file' ? '拷贝文件路径' : '拷贝链接'
}

/**
 * 选取资源当前主动作对应的可用来源：优先首选可用来源，其次任一可用来源。
 */
export function activeAvailableSource(resource: ResourceView | null | undefined): ResourceSourceView | null {
  if (!resource || !resource.available) return null
  if (resource.preferred?.available && resource.preferred.location) return resource.preferred
  return resource.sources.find(source => source.available && source.location) ?? null
}

/**
 * 当资源当前主动作来源为网络链接时返回该来源，用于菜单与详情操作栏展示「下载」并隐藏重复的「拷贝」。
 */
export function downloadableUrlSource(resource: ResourceView | null | undefined): ResourceSourceView | null {
  const source = activeAvailableSource(resource)
  if (!source || source.type !== 'url') return null
  return source
}

/**
 * 判断资源是否支持「转换到本地文件」：
 * 仅当资源正常可用、主可用来源为有效网络链接且非普通网页（即直链媒体与文件类网络链接）时返回该来源。
 */
export function convertibleUrlSource(resource: ResourceView | null | undefined): ResourceSourceView | null {
  if (!resource || !resource.available) return null
  if (resource.kind === StorageResourceKind.ResourceKindWeb) return null
  const source = downloadableUrlSource(resource)
  if (!source || !source.available) return null
  return source
}

/**
 * 判断资源是否应展示「拷贝」动作：仅本地文件类可用资源展示；网络链接资源改用「下载」+「拷贝链接」。
 */
export function canCopyResource(resource: ResourceView | null | undefined): boolean {
  const source = activeAvailableSource(resource)
  return Boolean(source && source.type !== 'url')
}

function sanitizeFilenameSegment(raw: string): string {
  return Array.from(raw, ch => (ch.charCodeAt(0) < 32 ? '_' : ch))
    .join('')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
}

function extractUrlBasename(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl)
    const segment = parsed.pathname.split('/').filter(Boolean).at(-1) ?? ''
    return sanitizeFilenameSegment(decodeURIComponent(segment))
  } catch {
    return ''
  }
}

function extractExtension(filename: string): string {
  const dot = filename.lastIndexOf('.')
  if (dot <= 0 || dot === filename.length - 1) return ''
  const ext = filename.slice(dot)
  return /^\.[a-zA-Z0-9]{1,12}$/.test(ext) ? ext : ''
}

function isKnownFileExtension(ext: string): boolean {
  const key = ext.replace(/^\./, '').toLowerCase()
  return Object.hasOwn(EXTENSION_KIND_MAP, key)
}

function extractKnownExtension(filename: string): string {
  const ext = extractExtension(filename)
  return ext && isKnownFileExtension(ext) ? ext : ''
}

function extractQueryExtension(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl)
    for (const key of ['fm', 'format', 'ext']) {
      const raw = parsed.searchParams.get(key)?.trim().replace(/^\./, '').toLowerCase() ?? ''
      if (raw && /^[a-z0-9]{1,12}$/.test(raw)) {
        return `.${raw}`
      }
    }
    return ''
  } catch {
    return ''
  }
}

/**
 * 为远端网络链接资源推导保存对话框的默认文件名：优先使用资源标题，并尽量补齐链接路径或查询参数中的扩展名。
 */
export function suggestedDownloadFilename(resource: ResourceView, source: ResourceSourceView): string {
  const urlBase = extractUrlBasename(source.location)
  const urlExt = extractKnownExtension(urlBase) || extractQueryExtension(source.location)
  const cleanTitle = sanitizeFilenameSegment(resource.title)
  if (cleanTitle) {
    if (extractKnownExtension(cleanTitle)) return cleanTitle
    if (urlExt) return `${cleanTitle}${urlExt}`
    return resource.kind === 'web' ? `${cleanTitle}.html` : cleanTitle
  }
  if (urlBase) {
    return extractKnownExtension(urlBase) || !urlExt ? urlBase : `${urlBase}${urlExt}`
  }
  return resource.kind === 'web' ? 'page.html' : `download${urlExt}`
}

/**
 * 判断页面当前是否存在非空文本选区，用于避免拖选文字松手时误触发整行点击或扫选。
 */
export function hasActiveTextSelection(): boolean {
  const selection = window.getSelection?.()
  return Boolean(selection && !selection.isCollapsed && selection.toString().trim().length > 0)
}

/**
 * 判断资源是否支持「设为桌面壁纸」：图像资源且首选来源可用（网页图片带 location 即可交由后端尝试）。
 */
export function wallpaperCapableResource(resource: ResourceView | null | undefined): ResourceView | null {
  if (!resource || resource.kind !== 'image') return null
  const source = primarySource(resource)
  if (!source) return null
  if (source.type === 'url') return source.location ? resource : null
  return source.available ? resource : null
}

/** 判断来源是否已被清空为无地址占位（被强制接管后保留的空壳来源）。 */
export function isEmptySource(source: ResourceSourceView | null | undefined): boolean {
  return !source || !source.location.trim()
}

/** 查找资源中第一个不可用且带原始地址的来源（空占位来源走「更换资源」而非「找回资源」）。 */
export function unavailableResourceSource(resource: ResourceView | null | undefined): ResourceSourceView | null {
  return resource?.sources.find(source => !source.available && !isEmptySource(source)) ?? null
}

export { timestampMilliseconds }

/** 接受 Unix 秒或毫秒，按本地日历输出 12 小时制相对时间（委托 @greypan/js-kit）。 */
export function formatDate(timestamp: number): string {
  return formatRelativeTime(timestamp, { locale: currentLocale.value === 'en' ? 'en' : 'zh' })
}

export function formatListJoin(items: readonly string[]): string {
  return items.join(currentLocale.value === 'en' ? ', ' : '、')
}

export function formatSize(sizeBytes: number | null) {
  if (sizeBytes === null || !Number.isFinite(sizeBytes) || sizeBytes < 0) return null
  const megabytes = sizeBytes / (1024 * 1024)
  const value = megabytes >= 1 ? megabytes : sizeBytes / 1024
  const unit = megabytes >= 1 ? 'MB' : 'KB'
  const precision = value < 10 && !Number.isInteger(value) ? 1 : 0
  return `${value.toFixed(precision)} ${unit}`
}

/** 单项入队平均耗时估算（毫秒，含去重查询与排队开销），据此推算大批次预计耗时。 */
export const ESTIMATED_IMPORT_MS_PER_ITEM = 20
/** 预计耗时低于该阈值（10 秒，对应约 500 项）时不展示时间提示，避免短流程噪音。 */
export const ESTIMATE_DISPLAY_MIN_SECONDS = 10

/**
 * 估算大批次操作耗时文案：不足 10 秒返回 null；10–59 秒按 5 秒取整，60 秒及以上按分钟四舍五入。
 */
export function formatBatchTimeEstimate(count: number, msPerItem = ESTIMATED_IMPORT_MS_PER_ITEM): string | null {
  if (!Number.isFinite(count) || count <= 0) return null
  const seconds = (count * msPerItem) / 1000
  if (seconds < ESTIMATE_DISPLAY_MIN_SECONDS) return null
  if (seconds < 60) {
    const rounded = Math.max(10, Math.round(seconds / 5) * 5)
    return `预计需要约 ${rounded} 秒`
  }
  const minutes = Math.max(1, Math.round(seconds / 60))
  return `预计需要约 ${minutes} 分钟`
}
