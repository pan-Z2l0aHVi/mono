/** 见 global.css 的 `@font-face`：只覆盖数字与数值标点/符号的等宽字体子集。 */
export const DIGIT_FONT_FAMILY = 'Interweave Digits'

const DIGIT_FONT_LOADS = [
  '400 14px "Interweave Digits"',
  '500 12px "Interweave Digits"',
  '700 13px "Interweave Digits"'
] as const

export const DIGIT_FONT_TIMEOUT_MS = 1000

/**
 * 启动前触发数字字体加载，避免 DOM/Canvas 首帧先以系统字体绘制后再切换宽度。
 * 字体缺失、环境不支持 FontFaceSet 或请求长时间 pending 时静默放行，由全局 `tabular-nums` 兜底。
 */
export function waitForDigitFont(): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve()
  const fontSet = document.fonts
  if (!fontSet || typeof fontSet.load !== 'function') return Promise.resolve()
  try {
    let timer: ReturnType<typeof setTimeout> | undefined
    const loading = Promise.all(DIGIT_FONT_LOADS.map(load => fontSet.load(load, '0123456789')))
      .then(() => undefined)
      .catch(() => undefined)
    const timeout = new Promise<void>(resolve => {
      timer = setTimeout(resolve, DIGIT_FONT_TIMEOUT_MS)
    })
    return Promise.race([loading, timeout]).finally(() => {
      if (timer !== undefined) clearTimeout(timer)
    })
  } catch {
    return Promise.resolve()
  }
}
