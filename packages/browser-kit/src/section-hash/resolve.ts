export const DEFAULT_SECTION_SELECTOR = 'h1[id], h2[id], h3[id]'

const TOP_CLEAR_THRESHOLD_PX = 2
const BOTTOM_MATCH_THRESHOLD_PX = 2

export interface SectionSnapshot {
  readonly id: string
  readonly top: number
}

export interface ResolveActiveSectionOptions {
  readonly sections: readonly SectionSnapshot[]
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

/**
 * 纯函数判定当前视口对应的活跃章节 id：
 * - 返回 `undefined`：无可见章节元素，调用方不得修改 URL hash。
 * - 返回 `null`：位于页首或尚未到达首个章节激活线，应清除章节 hash。
 * - 返回 `string`：当前活跃章节 id。
 */
export function resolveActiveSectionId({
  sections,
  scrollTop,
  maxScrollTop,
  activationLine
}: ResolveActiveSectionOptions): string | null | undefined {
  if (sections.length === 0) return undefined
  if (scrollTop <= TOP_CLEAR_THRESHOLD_PX) return null
  if (maxScrollTop > BOTTOM_MATCH_THRESHOLD_PX && scrollTop >= maxScrollTop - BOTTOM_MATCH_THRESHOLD_PX) {
    return sections[sections.length - 1]!.id
  }

  let activeId: string | null = null
  for (const section of sections) {
    if (section.top <= activationLine) {
      activeId = section.id
    } else {
      break
    }
  }
  return activeId
}
