import '@/assets/global.css'
import '@greypan/web-ui'

import { afterEach, describe, expect, it } from 'vite-plus/test'

const DIGIT_FONT = '"Interweave Digits"'
const FONT_SAMPLE = '0123456789'
const FONT_STACK = `${DIGIT_FONT}, -apple-system, BlinkMacSystemFont, "PingFang SC", system-ui, sans-serif`

const mounted: HTMLElement[] = []

afterEach(() => {
  for (const element of mounted.splice(0)) element.remove()
})

async function loadDigitFont(): Promise<void> {
  const [regular, bold] = await Promise.all([
    document.fonts.load(`400 64px ${DIGIT_FONT}`, FONT_SAMPLE),
    document.fonts.load(`700 13px ${DIGIT_FONT}`, FONT_SAMPLE)
  ])
  const loaded = [...regular, ...bold].find(
    face => face.status === 'loaded' && face.family.replace(/["']/g, '') === 'Interweave Digits'
  )
  expect(loaded).toBeDefined()
}

function mountSpan(text: string, style: string): HTMLElement {
  const span = document.createElement('span')
  span.textContent = text
  span.style.cssText = `display:inline-block;white-space:nowrap;line-height:normal;${style}`
  document.body.append(span)
  mounted.push(span)
  return span
}

function mountBlock(text: string, style: string): HTMLElement {
  const block = document.createElement('div')
  block.textContent = text
  block.style.cssText = `display:block;white-space:nowrap;line-height:normal;margin:0;${style}`
  document.body.append(block)
  mounted.push(block)
  return block
}

function textWidth(text: string, style = 'font-size:64px'): number {
  return mountSpan(text, style).getBoundingClientRect().width
}

const FALLBACK_STACK = 'font-family:-apple-system, BlinkMacSystemFont, sans-serif;font-variant-numeric:normal;'

describe('全局数字字体（Interweave Digits）', () => {
  it('应用字体栈包含数字子集，DOM 数字等宽且行盒高度稳定', async () => {
    await loadDigitFont()

    expect(getComputedStyle(document.body).fontFamily).toContain('Interweave Digits')

    const widthOne = textWidth('1')
    const widthEight = textWidth('8')
    const digitAdvance = 64 * 0.6
    // 不同平台 FreeType/CoreText 会对 0.6em 做整数像素取整（如 38 vs 38.4），容许 1px 误差。
    expect(Math.abs(widthOne - digitAdvance)).toBeLessThan(1)
    expect(Math.abs(widthEight - widthOne)).toBeLessThan(0.01)
    expect(Math.abs(textWidth('1111') - textWidth('8888'))).toBeLessThan(0.5)
    expect(Math.abs(textWidth('99') - textWidth('00'))).toBeLessThan(0.5)
    expect(Math.abs(textWidth('89') - textWidth('98'))).toBeLessThan(0.5)
    expect(Math.abs(textWidth('1111', 'font-size:64px;font-weight:700') - widthOne * 4)).toBeLessThan(1)

    // 与去掉数字子集的系统栈对比，防止字体缺失时被 tabular-nums 回退掩盖。
    const fallbackWidth = textWidth('1111', `font-size:64px;${FALLBACK_STACK}`)
    expect(Math.abs(textWidth('1111') - fallbackWidth)).toBeGreaterThan(0.5)
    // 非数字字符（单位字母等）仍使用系统 UI 字体，不改变非数字排版。
    const fallbackLetters = textWidth('MB', `font-size:64px;${FALLBACK_STACK}`)
    expect(Math.abs(textWidth('MB') - fallbackLetters)).toBeLessThan(0.5)

    // 位数增长（9→10）仍会增加一个数字位宽，这是已声明的已知限制；等宽只保证同位数不抖动。
    expect(Math.abs(textWidth('10') - textWidth('9') - widthOne)).toBeLessThan(1)

    // 数字字体 metrics 不应撑高 block 级 line-height: normal 行盒（WebKit 对 fallback metrics 更敏感）。
    // 注：纯数字 block 的 line-height: normal 在 Firefox 会按数字字体自身 1.1em 度量收缩；应用全局为
    // html line-height: 1.5 / text-* 显式行高，不使用 normal，下面同时锁定显式行高下纯数字与纯中文等高。
    for (const fontSize of [13, 14]) {
      const plain = mountBlock('纯文本中文', `font-size:${fontSize}px`).getBoundingClientRect().height
      const withDigits = mountBlock('纯文本中文 123', `font-size:${fontSize}px`).getBoundingClientRect().height
      expect(Math.abs(withDigits - plain)).toBeLessThan(0.5)

      const plainExplicit = mountBlock('纯文本中文', `font-size:${fontSize}px;line-height:1.5`).getBoundingClientRect()
        .height
      const digitsExplicit = mountBlock('123', `font-size:${fontSize}px;line-height:1.5`).getBoundingClientRect().height
      expect(Math.abs(digitsExplicit - plainExplicit)).toBeLessThan(0.5)
    }
  })

  it('打包的数字子集为当前 Geist Mono 产物', async () => {
    const response = await fetch('/fonts/interweave-digits.woff2')
    expect(response.ok).toBe(true)
    const digest = await crypto.subtle.digest('SHA-256', await response.arrayBuffer())
    const hash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
    expect(hash).toBe('f00f153d8e2a228922f26f4006bfa4cfeec45725e8e73be2db2fb64ba988a258')
  })

  it('web-ui Shadow DOM 组件继承带数字子集的应用字体栈', async () => {
    await loadDigitFont()

    const button = document.createElement('web-ui-button') as HTMLElement & { updateComplete?: Promise<unknown> }
    button.textContent = '18'
    document.body.append(button)
    mounted.push(button)
    await customElements.whenDefined('web-ui-button')
    await button.updateComplete

    const innerButton = button.shadowRoot?.querySelector<HTMLElement>('button')
    expect(innerButton).not.toBeNull()
    expect(button.textContent).toBe('18')
    expect(getComputedStyle(button).fontFamily).toContain('Interweave Digits')
    expect(getComputedStyle(innerButton!).fontFamily).toContain('Interweave Digits')
  })

  it('Canvas measureText/fillText 使用数字字体，1 与 8 advance 相等且为 0.6em', async () => {
    await loadDigitFont()

    const canvas = document.createElement('canvas')
    canvas.width = 240
    canvas.height = 80
    const ctx = canvas.getContext('2d')
    expect(ctx).not.toBeNull()
    if (!ctx) throw new Error('2D canvas unavailable')

    ctx.font = `700 13px ${FONT_STACK}`
    const widthOne = ctx.measureText('1').width
    const widthEight = ctx.measureText('8').width
    const digitAdvance = 13 * 0.6
    // Linux FreeType 在 13px 可能把 0.6em 取整到 0.8/7.6，容许 0.5px 误差。
    expect(Math.abs(widthOne - digitAdvance)).toBeLessThan(0.5)
    expect(Math.abs(widthEight - widthOne)).toBeLessThan(0.01)
    expect(Math.abs(ctx.measureText('0123456789').width - widthOne * 10)).toBeLessThan(1)

    // 与系统回退栈存在明确宽度差，证明 Canvas 实际命中了数字子集而非回退字体。
    ctx.font = '700 13px -apple-system, BlinkMacSystemFont, "PingFang SC", system-ui, sans-serif'
    const fallbackWidth = ctx.measureText('0123456789').width
    const fallbackOneWidth = ctx.measureText('1').width
    expect(Math.abs(fallbackOneWidth - widthOne)).toBeGreaterThan(0.05)
    expect(Math.abs(fallbackWidth - widthOne * 10)).toBeGreaterThan(0.2)

    ctx.font = `700 13px ${FONT_STACK}`
    ctx.fillStyle = '#000'
    ctx.textBaseline = 'top'
    ctx.fillText('8888', 8, 8)
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    let painted = false
    for (let index = 3; index < data.length; index += 4) {
      if (data[index] !== 0) {
        painted = true
        break
      }
    }
    expect(painted).toBe(true)
  })

  it('Canvas 不对 //、--、... 等数值标点应用编程连字', async () => {
    await loadDigitFont()

    const canvas = document.createElement('canvas')
    canvas.width = 200
    canvas.height = 40
    const ctx = canvas.getContext('2d')
    expect(ctx).not.toBeNull()
    if (!ctx) throw new Error('2D canvas unavailable')

    const render = (text: string, perCharacter: boolean): Uint8ClampedArray => {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.font = `700 13px ${FONT_STACK}`
      ctx.fillStyle = '#000'
      ctx.textBaseline = 'top'
      ctx.textAlign = 'left'
      if (perCharacter) {
        let x = 4
        for (const character of text) {
          ctx.fillText(character, x, 4)
          x += ctx.measureText(character).width
        }
      } else {
        ctx.fillText(text, 4, 4)
      }
      return ctx.getImageData(0, 0, canvas.width, canvas.height).data
    }

    for (const sequence of ['//', '--', '...', '::', '++', '==']) {
      const whole = render(sequence, false)
      const pieces = render(sequence, true)
      expect(whole.length).toBe(pieces.length)
      const identical = whole.every((value, index) => value === pieces[index])
      expect(identical, `"${sequence}" 应与逐字符绘制逐像素一致，不触发 calt 等连字`).toBe(true)
    }
  })
})
