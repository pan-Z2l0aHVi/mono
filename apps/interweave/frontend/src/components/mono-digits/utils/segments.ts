/** 全局等宽数字样式类，供 `<MonoDigits>` 及其语义宿主元素（如 `<strong>`/`<small>`）复用。 */
export const MONO_DIGITS_CLASS = 'font-mono tabular-nums'

export interface TextSegment {
  text: string
  numeric: boolean
}

// 与 apps/interweave/extensions/rich-text-editor/src/components/numeric-segments.ts 的
// splitNumericSegments 保持同构；扩展独立打包无法导入宿主实现，修改规则时两处同步。
const NUMERIC_SEGMENT_PATTERN = /\d+(?:[.,:-]\d+)*(?:\s*\/\s*\d+(?:[.,:-]\d+)*)*/g

/**
 * 将含数字的动态文案拆分为普通文本与数字片段（支持小数、千分位、时间 `3:31`、日期 `2026-01-15`
 * 及 `done / total` 进度比值），便于仅对数字应用等宽字体而不改变周围非数字文本与空格的字体。
 */
export function splitNumericSegments(text: string): TextSegment[] {
  if (!text) return []
  const segments: TextSegment[] = []
  let lastIndex = 0
  for (const match of text.matchAll(NUMERIC_SEGMENT_PATTERN)) {
    const index = match.index
    if (index > lastIndex) {
      segments.push({ text: text.slice(lastIndex, index), numeric: false })
    }
    segments.push({ text: match[0], numeric: true })
    lastIndex = index + match[0].length
  }
  if (lastIndex < text.length) {
    segments.push({ text: text.slice(lastIndex), numeric: false })
  }
  return segments
}
