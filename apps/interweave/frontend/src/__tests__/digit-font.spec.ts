// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { DIGIT_FONT_TIMEOUT_MS, waitForDigitFont } from '@/utils/digit-font'

const originalFontsDescriptor = Object.getOwnPropertyDescriptor(document, 'fonts')

afterEach(() => {
  if (originalFontsDescriptor) {
    Object.defineProperty(document, 'fonts', originalFontsDescriptor)
  } else {
    Reflect.deleteProperty(document, 'fonts')
  }
})

function setFonts(fonts: { load: (font: string, text?: string) => Promise<unknown> }): void {
  Object.defineProperty(document, 'fonts', { configurable: true, value: fonts })
}

describe('waitForDigitFont', () => {
  it('环境不提供 document.fonts 时直接放行', async () => {
    Reflect.deleteProperty(document, 'fonts')
    await expect(waitForDigitFont()).resolves.toBeUndefined()
  })

  it('并行加载各字重样本并等待全部完成', async () => {
    const resolvers: Array<() => void> = []
    const load = vi.fn<(font: string, text?: string) => Promise<unknown>>(
      () =>
        new Promise<void>(resolve => {
          resolvers.push(resolve)
        })
    )
    setFonts({ load })

    const pending = waitForDigitFont()
    expect(load).toHaveBeenCalledTimes(3)
    for (const [font, text] of load.mock.calls) {
      expect(font).toContain('Interweave Digits')
      expect(font).toMatch(/^(400 14px|500 12px|700 13px) /)
      expect(text).toBe('0123456789')
    }
    expect(resolvers).toHaveLength(3)

    let settled = false
    void pending.then(() => {
      settled = true
    })
    await Promise.resolve()
    expect(settled).toBe(false)

    for (const resolve of resolvers) resolve()
    await expect(pending).resolves.toBeUndefined()
  })

  it('字体加载失败或抛错时静默放行，不阻塞启动', async () => {
    setFonts({ load: vi.fn<() => Promise<never>>(() => Promise.reject(new Error('font fetch failed'))) })
    await expect(waitForDigitFont()).resolves.toBeUndefined()

    setFonts({
      load: vi.fn<() => never>(() => {
        throw new Error('FontFaceSet unavailable')
      })
    })
    await expect(waitForDigitFont()).resolves.toBeUndefined()
  })

  it('字体请求长期 pending 时在超时后放行并清理定时器', async () => {
    vi.useFakeTimers()
    try {
      const load = vi.fn<(font: string, text?: string) => Promise<unknown>>(() => new Promise<void>(() => {}))
      setFonts({ load })
      const pending = waitForDigitFont()
      let settled = false
      void pending.then(() => {
        settled = true
      })

      await vi.advanceTimersByTimeAsync(DIGIT_FONT_TIMEOUT_MS - 1)
      expect(settled).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      await expect(pending).resolves.toBeUndefined()
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })
})
