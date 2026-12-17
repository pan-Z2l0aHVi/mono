import '..'
import '@/components/theme'

import { afterEach, describe, expect, it } from 'vite-plus/test'

import { afterRenderStep, query } from '@/shared/test-utils'

import type { WebUiTextarea } from '..'

afterEach(() => document.body.replaceChildren())

function createTextarea(attrs: Record<string, string> = {}): WebUiTextarea {
  const el = document.createElement('web-ui-textarea')
  el.setAttribute('full', '')
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value)
  document.body.append(el)
  return el
}

function nativeTextarea(el: WebUiTextarea): HTMLTextAreaElement {
  return query(el.shadowRoot, 'textarea')
}

// 高度是内联 px，跟一个完整渲染步进走才稳；autosize 自身同步，但字体与布局、
// ResizeObserver 回调要等这一步落定（裸 rAF 不保证这批通知已投递）。
const nextFrame = afterRenderStep

const heightOf = (el: WebUiTextarea) => Math.round(el.getBoundingClientRect().height)

// 宿主比原生 textarea 多一圈 wrapper padding，行高要从原生控件上量，
// 直接拿宿主高度除以行数会把 padding 算进行内。
const lineHeightOf = (el: WebUiTextarea) => parseFloat(getComputedStyle(nativeTextarea(el)).lineHeight)

describe('WebUiTextarea autosize 高度跟随值变化', () => {
  it('rows 作为下限：短内容不低于 rows 行，长内容撑高', async () => {
    const el = createTextarea({ rows: '2', autosize: '' })
    await el.updateComplete
    await nextFrame()

    // 空内容也应占满 rows 行：_autosize 走 height:auto 后读 scrollHeight，
    // 换成 height:0px（editable-text 的做法）会塌成一行，下限就没了。
    const lineHeight = lineHeightOf(el)
    // 量原生控件而不是宿主：宿主带 15px wrapper padding，拿它比会多出容差，
    // padding 一涨这条断言就悄悄失效。
    const emptyHeight = heightOf(el)
    expect(nativeTextarea(el).getBoundingClientRect().height).toBeGreaterThanOrEqual(lineHeight * 2)

    el.value = '内容'.repeat(120)
    await el.updateComplete
    await nextFrame()
    expect(heightOf(el)).toBeGreaterThan(emptyHeight)
  })

  it('外部改 rows 后高度跟着重算', async () => {
    const el = createTextarea({ rows: '2', autosize: '' })
    await el.updateComplete
    await nextFrame()
    const before = heightOf(el)

    // 内联 px 高度会盖掉 rows 的自然高度，ResizeObserver 又看不到盒子尺寸变化，
    // 所以只能由 updated() 自己重算。
    el.rows = 6
    await el.updateComplete
    await nextFrame()
    expect(heightOf(el)).toBeGreaterThan(before)
  })

  it('外部改写 value 后高度跟着重算，长内容撑高、短内容回落', async () => {
    const el = createTextarea({ rows: '2', autosize: '' })
    await el.updateComplete
    await nextFrame()

    const shortHeight = heightOf(el)

    el.value = '内容'.repeat(120)
    await el.updateComplete
    await nextFrame()
    const tallHeight = heightOf(el)

    el.value = '短'
    await el.updateComplete
    await nextFrame()

    // 回落而非停在长内容高度：render() 的 .value 绑定先把新值写进 DOM，
    // ResizeObserver 又看不到"盒子尺寸没变"的换值，这里必须由组件自己重算。
    expect(tallHeight).toBeGreaterThan(shortHeight)
    expect(heightOf(el)).toBe(shortHeight)
    expect(nativeTextarea(el).value).toBe('短')
  })

  it('属性改写 value 同样触发重算', async () => {
    const el = createTextarea({ rows: '2', autosize: '' })
    await el.updateComplete
    await nextFrame()
    const shortHeight = heightOf(el)

    // attributeChangedCallback → value setter → _value，与 Vue 的 :value 绑定同源。
    el.setAttribute('value', '内容'.repeat(120))
    await el.updateComplete
    await nextFrame()
    expect(heightOf(el)).toBeGreaterThan(shortHeight)
  })

  it('autosize 时隐藏自绘 resize handle 且禁用原生 resize，高度只由 autosize 决定', async () => {
    const el = createTextarea({ autosize: '' })
    await el.updateComplete
    await nextFrame()

    // 自绘 resize handle 与 autosize 是两套高度来源：用户拖高后，下一次内容变化
    // 又会被 autosize 拉回去，拖拽变成假动作。
    expect(getComputedStyle(nativeTextarea(el)).resize).toBe('none')
    expect(el.shadowRoot?.querySelector('.wui-textarea-resize')).toBeNull()
  })

  it('未开 autosize 时禁用原生 resize，改由自绘 resize handle 承接', async () => {
    const el = createTextarea()
    await el.updateComplete

    expect(getComputedStyle(nativeTextarea(el)).resize).toBe('none')
    expect(el.shadowRoot?.querySelector('.wui-textarea-resize')).not.toBeNull()
  })

  it('挂载在隐藏容器内时不写死 0px 高度，容器显隐后保持自然行高', async () => {
    const wrapper = document.createElement('div')
    wrapper.style.display = 'none'
    document.body.appendChild(wrapper)
    const el = document.createElement('web-ui-textarea')
    el.setAttribute('rows', '2')
    el.setAttribute('autosize', '')
    el.setAttribute('placeholder', '暂无备注')
    wrapper.appendChild(el)
    await new Promise(resolve => requestAnimationFrame(resolve))
    wrapper.style.display = 'block'
    await new Promise(resolve => requestAnimationFrame(resolve))
    const native = el.shadowRoot?.querySelector('textarea')
    expect(native?.getBoundingClientRect().height ?? 0).toBeGreaterThan(20)
    wrapper.remove()
  })

  it('节点移除再重新挂载后，容器宽度变化仍能触发 autosize 重算', async () => {
    const wrapper = document.createElement('div')
    wrapper.style.width = '400px'
    document.body.appendChild(wrapper)

    const el = document.createElement('web-ui-textarea') as HTMLElement & {
      value: string
      updateComplete: Promise<boolean>
    }
    el.setAttribute('rows', '1')
    el.setAttribute('autosize', '')
    el.setAttribute('full', '')
    el.value = '一段足够长的中文文本用于在容器变窄时触发多行换行并撑高输入框高度'
    wrapper.appendChild(el)
    await el.updateComplete
    await nextFrame()

    // 模拟框架重排或 KeepAlive 移出再挂回
    el.remove()
    wrapper.appendChild(el)
    await el.updateComplete
    await nextFrame()

    const wideHeight = query(el.shadowRoot, 'textarea').getBoundingClientRect().height
    wrapper.style.width = '120px'
    await nextFrame()
    await nextFrame()

    const narrowHeight = query(el.shadowRoot, 'textarea').getBoundingClientRect().height
    expect(narrowHeight).toBeGreaterThan(wideHeight)
    wrapper.remove()
  })
})
