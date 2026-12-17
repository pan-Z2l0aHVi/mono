import '@/assets/global.css'
import 'virtual:mdm-theme.css'

import { MDM_TABLE_SHELL_CLASS } from '@greypan/doc-demo-kit'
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

function viewportOf(wrap: HTMLElement): HTMLElement {
  return wrap.querySelector<HTMLElement>('[data-overlayscrollbars-viewport]') ?? wrap
}

describe('示例文档表格（浏览器）', () => {
  it('窄视口下表格按结构渲染，由 app-scrollbars 滚动容器包裹且不撑宽页面', async () => {
    await setViewport(320, 700)
    await loadDemoLocale('en', false)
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

    const tableWrap = tableElement.closest<HTMLElement>(`.${MDM_TABLE_WRAP_CLASS}`)
    expect(tableWrap).not.toBeNull()
    const tableShell = tableWrap!.closest<HTMLElement>(`.${MDM_TABLE_SHELL_CLASS}`)
    expect(tableShell).not.toBeNull()
    const section = tableShell!.parentElement as HTMLElement
    expect(tableShell!.getBoundingClientRect().width).toBeLessThanOrEqual(section.clientWidth + 0.5)
    expect(document.documentElement.scrollWidth).toBe(document.documentElement.clientWidth)
  })

  it('320px 英文 Theme 颜色与阴影 token 表溢出时显示右缘 wui-glow 晕染并随滚动动态切换', async () => {
    await setViewport(320, 700)
    await loadDemoLocale('en', false)
    await ensureExampleDoc('theme')
    wrapper = mount(ExampleDoc, { props: { component: 'theme' }, attachTo: document.body })
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))

    const shells = wrapper.findAll(`.${MDM_TABLE_SHELL_CLASS}`)
    expect(shells.length).toBeGreaterThan(0)
    const overflowingShell = shells.find(s => {
      const wrap = s.element.querySelector<HTMLElement>(`.${MDM_TABLE_WRAP_CLASS}`)!
      const vp = viewportOf(wrap)
      return vp.scrollWidth > vp.clientWidth + 1
    })
    expect(overflowingShell).toBeDefined()

    const shellEl = overflowingShell!.element as HTMLElement
    const vp = viewportOf(shellEl.querySelector<HTMLElement>(`.${MDM_TABLE_WRAP_CLASS}`)!)

    await expect.poll(() => shellEl.hasAttribute('data-overflow-right')).toBe(true)
    expect(shellEl.hasAttribute('data-overflow-left')).toBe(false)

    vp.scrollLeft = vp.scrollWidth
    vp.dispatchEvent(new Event('scroll'))
    await expect.poll(() => shellEl.hasAttribute('data-overflow-left')).toBe(true)
    expect(shellEl.hasAttribute('data-overflow-right')).toBe(false)
    expect(document.documentElement.scrollWidth).toBe(document.documentElement.clientWidth)
  })

  it('390px 英文 Theme API 表单元格顶部对齐，td > code 自然折行且不撑宽页面', async () => {
    await setViewport(390, 844)
    await loadDemoLocale('en', false)
    await ensureExampleDoc('theme')
    wrapper = mount(ExampleDoc, { props: { component: 'theme' }, attachTo: document.body })

    const codeCell = wrapper.find('td > code')
    expect(codeCell.exists()).toBe(true)
    expect(getComputedStyle(codeCell.element).whiteSpace).toBe('normal')

    const td = wrapper.find('td')
    expect(td.exists()).toBe(true)
    expect(getComputedStyle(td.element).verticalAlign).toBe('top')
    expect(getComputedStyle(td.element).overflowWrap).toBe('break-word')
    expect(document.documentElement.scrollWidth).toBe(document.documentElement.clientWidth)
  })

  it('横向溢出时滚动视口 tabIndex === 0，无溢出时不引入多余 tab 停靠点', async () => {
    await setViewport(320, 700)
    await loadDemoLocale('en', false)
    await ensureExampleDoc('theme')
    wrapper = mount(ExampleDoc, { props: { component: 'theme' }, attachTo: document.body })

    const wraps = wrapper.findAll(`.${MDM_TABLE_WRAP_CLASS}`)
    const viewports = wraps.map(w => viewportOf(w.element as HTMLElement))
    const overflowing = viewports.filter(vp => vp.scrollWidth > vp.clientWidth + 1)
    expect(overflowing.length).toBeGreaterThan(0)
    await expect
      .poll(() => overflowing.every(vp => vp.tabIndex === 0 && vp.getAttribute('role') === 'region'))
      .toBe(true)

    await setViewport(1280, 900)
    await expect
      .poll(() => {
        const nonOverflowing = viewports.filter(vp => vp.scrollWidth <= vp.clientWidth + 1)
        return (
          nonOverflowing.length > 0 &&
          nonOverflowing.every(vp => !vp.hasAttribute('tabindex') && !vp.hasAttribute('role'))
        )
      })
      .toBe(true)
  })
})
