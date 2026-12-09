import '@/assets/global.css'
import 'virtual:mdm-theme.css'

import { setViewport } from '@greypan/doc-demo-kit/testing/viewport'
import { MDM_TABLE_WRAP_CLASS } from '@greypan/md-to-meta/contract'
import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import ExampleDoc from '@/components/example-doc/index.vue'
import { ensureExampleDoc, loadDemoLocale } from '@/i18n/locale'

let wrapper: VueWrapper | null = null

afterEach(async () => {
  wrapper?.unmount()
  wrapper = null
  await setViewport(1280, 900)
})

describe('示例文档表格（浏览器）', () => {
  it('窄视口下表格按结构渲染，在自身列宽内换行而不撑宽页面', async () => {
    await setViewport(320, 700)
    await loadDemoLocale('en', false)
    // 示例文档按组件异步装载；先等到本次所需文档落定，避免用固定超时赌并行测试下的加载耗时。
    await ensureExampleDoc('progress')
    wrapper = mount(ExampleDoc, { props: { component: 'progress' }, attachTo: document.body })

    const table = wrapper.find('table')
    expect(table.exists()).toBe(true)
    const tableElement = table.element as HTMLTableElement
    const rows = tableElement.querySelectorAll('tbody > tr')
    expect(rows.length).toBeGreaterThan(1)

    const header = rows[0].querySelectorAll('th')
    expect(header.length).toBe(4)
    expect([...header].map(cell => cell.textContent?.trim())).toEqual(['Name', 'Description', 'Type', 'Default'])
    expect(rows[1].querySelectorAll('td').length).toBe(4)

    // 表格外层由滚动容器包裹，容器不超正文宽度且窄屏可横向滚动，保留原生表格语义。
    const tableWrap = tableElement.parentElement as HTMLElement
    expect(tableWrap.classList.contains(MDM_TABLE_WRAP_CLASS)).toBe(true)
    const section = tableWrap.parentElement as HTMLElement
    expect(tableWrap.getBoundingClientRect().width).toBeLessThanOrEqual(section.clientWidth + 0.5)
    expect(tableElement.scrollWidth).toBeGreaterThanOrEqual(tableWrap.clientWidth)
    expect(document.documentElement.scrollWidth).toBe(document.documentElement.clientWidth)
  })

  it('320px 英文 Theme 颜色与阴影 token 表通过滚动容器完整可读且无右侧裁切或页面溢出', async () => {
    await setViewport(320, 700)
    await loadDemoLocale('en', false)
    await ensureExampleDoc('theme')
    wrapper = mount(ExampleDoc, { props: { component: 'theme' }, attachTo: document.body })
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))

    const wraps = wrapper.findAll(`.${MDM_TABLE_WRAP_CLASS}`)
    expect(wraps.length).toBeGreaterThan(0)
    for (const wrap of wraps) {
      const wrapEl = wrap.element as HTMLElement
      const parentEl = wrapEl.parentElement as HTMLElement
      expect(getComputedStyle(wrapEl).overflowX).toBe('auto')
      expect(wrapEl.getBoundingClientRect().width).toBeLessThanOrEqual(parentEl.clientWidth + 0.5)
      expect(wrapEl.querySelector('table')).not.toBeNull()
    }
    expect(wraps.some(wrap => wrap.element.scrollWidth > wrap.element.clientWidth)).toBe(true)
    expect(document.documentElement.scrollWidth).toBe(document.documentElement.clientWidth)
  })

  it('390px 英文 Theme API 表中 td > code 禁止词中断行且说明列使用 break-word', async () => {
    await setViewport(390, 844)
    await loadDemoLocale('en', false)
    await ensureExampleDoc('theme')
    wrapper = mount(ExampleDoc, { props: { component: 'theme' }, attachTo: document.body })

    const codeCell = wrapper.find('td > code')
    expect(codeCell.exists()).toBe(true)
    expect(getComputedStyle(codeCell.element).whiteSpace).toBe('nowrap')

    const td = wrapper.find('td')
    expect(td.exists()).toBe(true)
    expect(getComputedStyle(td.element).overflowWrap).toBe('break-word')
    expect(document.documentElement.scrollWidth).toBe(document.documentElement.clientWidth)
  })

  it('横向溢出时滚动容器 tabIndex === 0，无溢出时不引入多余 tab 停靠点', async () => {
    await setViewport(320, 700)
    await loadDemoLocale('en', false)
    await ensureExampleDoc('theme')
    wrapper = mount(ExampleDoc, { props: { component: 'theme' }, attachTo: document.body })

    const wraps = wrapper.findAll(`.${MDM_TABLE_WRAP_CLASS}`)
    const overflowing = wraps.filter(w => w.element.scrollWidth > w.element.clientWidth + 1)
    expect(overflowing.length).toBeGreaterThan(0)
    await expect
      .poll(() =>
        overflowing.every(w => (w.element as HTMLElement).tabIndex === 0 && w.element.getAttribute('role') === 'region')
      )
      .toBe(true)

    await setViewport(1280, 900)
    await expect
      .poll(() => {
        const nonOverflowing = wraps.filter(w => w.element.scrollWidth <= w.element.clientWidth + 1)
        return (
          nonOverflowing.length > 0 &&
          nonOverflowing.every(
            w => !(w.element as HTMLElement).hasAttribute('tabindex') && !w.element.hasAttribute('role')
          )
        )
      })
      .toBe(true)
  })
})
