/**
 * 与后端 `normalize.TagName` 对齐的标签归一化：
 * Unicode NFC 归一化 + 去首尾空白 + 折叠连续空白为单空格，保留大小写。
 */
export function normalizeTagName(raw: string): string {
  return raw.normalize('NFC').trim().replace(/\s+/g, ' ')
}

/**
 * 与后端 `normalizeTagNames` 对齐的精确去重：
 * 逐项归一化，跳过空字符串，按精确名称保序去重。
 */
export function dedupeTagNamesExact(tags: string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of tags) {
    const tag = normalizeTagName(raw)
    if (!tag) continue
    if (seen.has(tag)) continue
    seen.add(tag)
    result.push(tag)
  }
  return result
}

/** 供单资源标签弹窗使用的大小写不敏感去重，保留首次出现的大小写。 */
export function dedupeTagsCaseInsensitive(tags: string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of tags) {
    const tag = normalizeTagName(raw)
    if (!tag) continue
    const key = tag.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(tag)
  }
  return result
}

export type BatchTagsMode = 'add' | 'remove'

export interface BatchTagsSubmitPayload {
  mode: BatchTagsMode
  resourceIds: string[]
  tagNames: string[]
}
