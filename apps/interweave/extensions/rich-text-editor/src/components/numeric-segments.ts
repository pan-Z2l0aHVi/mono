// 与 apps/interweave/frontend/src/components/mono-digits/utils/segments.ts 的
// splitNumericSegments 保持同构；扩展独立打包无法导入宿主实现，修改规则时两处同步。
export interface TextSegment {
  text: string
  numeric: boolean
}

const NUMERIC_SEGMENT_PATTERN = /\d+(?:[.,:-]\d+)*(?:\s*\/\s*\d+(?:[.,:-]\d+)*)*/g

export function splitNumericSegments(text: string): TextSegment[] {
  if (!text) return []
  const segments: TextSegment[] = []
  let lastIndex = 0
  for (const match of text.matchAll(NUMERIC_SEGMENT_PATTERN)) {
    const index = match.index
    if (index > lastIndex) segments.push({ text: text.slice(lastIndex, index), numeric: false })
    segments.push({ text: match[0], numeric: true })
    lastIndex = index + match[0].length
  }
  if (lastIndex < text.length) segments.push({ text: text.slice(lastIndex), numeric: false })
  return segments
}
