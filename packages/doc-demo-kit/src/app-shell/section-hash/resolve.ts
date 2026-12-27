export const DOC_SECTION_HEADING_SELECTOR = '.mdm-markdown .mdm-heading[id]'

const TOP_CLEAR_THRESHOLD_PX = 2
const BOTTOM_MATCH_THRESHOLD_PX = 2

export interface ActiveSectionHeadingInput {
  readonly id: string
  readonly top: number
}

export interface ResolveActiveSectionOptions {
  readonly headings: readonly ActiveSectionHeadingInput[]
  readonly scrollTop: number
  readonly maxScrollTop: number
  readonly activationLine: number
}

/** 安全解码 URL hash 为目标元素 id（不含 `#`），非法百分号编码回退原始子串。 */
export function decodeHashId(hash: string): string {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash
  if (!raw) return ''
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

/** 将章节 id 编码为规范 URL hash 片段（含 `#`）。 */
export function encodeHashFragment(id: string): string {
  return `#${encodeURIComponent(id)}`
}

/** 构造统一去重位置键（使用解码后的 hash id 避免编码差异抖动）。 */
export function formatLocationKey(pathname: string, search: string, decodedHashId: string): string {
  return `${pathname}${search}${decodedHashId ? `#${decodedHashId}` : ''}`
}

/** 将任意元素 id 转义为安全的 CSS ID 选择器片段，避免数字开头或特殊字符抛 SyntaxError。 */
export function escapeCssId(id: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(id)
  }
  return id
    .replace(/([^\w-])/g, '\\$1')
    .replace(/^(\d)/, '\\3$1 ')
    .replace(/^-(\d)/, '-\\3$1 ')
    .replace(/^-$/, '\\-')
}

/**
 * 纯函数判定当前视口对应的活跃文档章节 id：
 * - 返回 `undefined`：无可见文档标题（非文档页），调用方不得修改 URL hash。
 * - 返回 `null`：位于页首或尚未到达首个标题激活线，应清除文档章节 hash。
 * - 返回 `string`：当前活跃章节 id。
 */
export function resolveActiveSectionId({
  headings,
  scrollTop,
  maxScrollTop,
  activationLine
}: ResolveActiveSectionOptions): string | null | undefined {
  if (headings.length === 0) return undefined
  if (scrollTop <= TOP_CLEAR_THRESHOLD_PX) return null
  if (maxScrollTop > BOTTOM_MATCH_THRESHOLD_PX && scrollTop >= maxScrollTop - BOTTOM_MATCH_THRESHOLD_PX) {
    return headings[headings.length - 1]!.id
  }

  let activeId: string | null = null
  for (const heading of headings) {
    if (heading.top <= activationLine) {
      activeId = heading.id
    } else {
      break
    }
  }
  return activeId
}
