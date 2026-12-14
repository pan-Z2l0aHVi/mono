import '..'

import { afterEach, describe, expect, it } from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser'

import { pollUntil, query, waitForFrame, waitForUpdate } from '@/shared/test-utils'

import type { WebUiSegmented } from '..'
import type { WebUiSegmentedTrigger } from '../../segmented-trigger'

afterEach(() => document.body.replaceChildren())

describe('WebUiSegmented 初始 value 与子 trigger 升级时序（浏览器）', () => {
  it('indicator 的 --wui-glass-corner-radius 随 --wui-control-size 同心计算', async () => {
    await import('../../segmented-trigger')
    const group = document.createElement('web-ui-segmented')
    group.value = 'a'
    group.innerHTML =
      '<web-ui-segmented-trigger value="a">A</web-ui-segmented-trigger><web-ui-segmented-trigger value="b">B</web-ui-segmented-trigger>'
    document.body.append(group)
    await waitForUpdate(group)
    const indicator = query<HTMLElement>(group.shadowRoot, '.wui-segmented-indicator')
    const resolveGlassCornerRadiusPx = (el: HTMLElement) => {
      const probe = document.createElement('div')
      probe.style.width = 'var(--wui-glass-corner-radius)'
      el.append(probe)
      const px = Number.parseFloat(getComputedStyle(probe).width)
      probe.remove()
      return px
    }
    const initialIndicatorHeight = indicator.getBoundingClientRect().height
    const initialGroupHeight = group.getBoundingClientRect().height
    expect(resolveGlassCornerRadiusPx(indicator)).toBeCloseTo(initialIndicatorHeight / 2, 1)

    const delta = 8
    group.style.setProperty('--wui-control-size', `${initialGroupHeight + delta}px`)
    await waitForFrame()
    const nextIndicatorHeight = indicator.getBoundingClientRect().height
    expect(nextIndicatorHeight).toBeCloseTo(initialIndicatorHeight + delta, 1)
    expect(resolveGlassCornerRadiusPx(indicator)).toBeCloseTo(nextIndicatorHeight / 2, 1)
  })

  it('缩放的祖先内，选中背景仍对齐选中项', async () => {
    await import('../../segmented-trigger')
    const wrapper = document.createElement('div')
    wrapper.style.transform = 'scale(1.1)'
    wrapper.innerHTML = `<web-ui-segmented value="a"><web-ui-segmented-trigger value="a">A</web-ui-segmented-trigger><web-ui-segmented-trigger value="b">B</web-ui-segmented-trigger></web-ui-segmented>`
    document.body.append(wrapper)
    const group = wrapper.firstElementChild as WebUiSegmented
    await waitForUpdate(group)
    await pollUntil(() => Number.parseFloat(group.style.getPropertyValue('--indicator-width')) > 0, '选中背景未定位')
    const selected = group.querySelector('web-ui-segmented-trigger')!.getBoundingClientRect()
    const indicator = query<HTMLElement>(group.shadowRoot, '.wui-segmented-indicator').getBoundingClientRect()
    expect(indicator.left).toBeCloseTo(selected.left, 0)
    expect(indicator.right).toBeCloseTo(selected.right, 0)
  })
  it('从隐藏状态显示时定位已选中的 indicator', async () => {
    await import('../../segmented-trigger')
    const wrapper = document.createElement('div')
    wrapper.style.display = 'none'
    wrapper.innerHTML = `<web-ui-segmented value="a"><web-ui-segmented-trigger value="a">A</web-ui-segmented-trigger><web-ui-segmented-trigger value="b">B</web-ui-segmented-trigger></web-ui-segmented>`
    document.body.append(wrapper)
    const group = wrapper.firstElementChild as WebUiSegmented
    group.style.setProperty('--wui-duration-trigger', '2s')
    await waitForUpdate(group)
    await waitForFrame()
    await waitForFrame()
    wrapper.style.display = 'block'
    await pollUntil(
      () => Number.parseFloat(group.style.getPropertyValue('--indicator-width')) > 0,
      '显示后选中 indicator 未定位'
    )
    const selected = group.querySelector('web-ui-segmented-trigger')!
    await waitForFrame()
    const indicator = query<HTMLElement>(group.shadowRoot, '.wui-segmented-indicator')
    expect(indicator.getBoundingClientRect().width).toBeCloseTo(selected.getBoundingClientRect().width, 0)
    expect(indicator.getAnimations().filter(animation => animation instanceof CSSTransition)).toHaveLength(0)
    expect(Number.parseFloat(group.style.getPropertyValue('--indicator-width'))).toBeCloseTo(
      selected.getBoundingClientRect().width
    )
  })
  it('子 trigger 晚于宿主升级时，indicator 与 Tab stop 仍按 value 定位', async () => {
    const before = document.createElement('button')
    const markup = document.createElement('div')
    markup.innerHTML = `
      <web-ui-segmented value="b">
        <web-ui-segmented-trigger value="a">A</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="b">B</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="c">C</web-ui-segmented-trigger>
      </web-ui-segmented>
    `
    const group = markup.firstElementChild as WebUiSegmented
    const after = document.createElement('button')
    document.body.append(before, group, after)

    await waitForUpdate(group)
    expect(group.value).toBe('b')

    await import('../../segmented-trigger')

    const triggers = [...group.querySelectorAll<WebUiSegmentedTrigger>('web-ui-segmented-trigger')]
    await Promise.all(triggers.map(trigger => trigger.updateComplete))
    const option = (trigger: WebUiSegmentedTrigger) => trigger.shadowRoot?.querySelector<HTMLElement>('[role="option"]')

    await pollUntil(
      () => triggers.map(trigger => option(trigger)?.getAttribute('tabindex')).join(',') === '-1,0,-1',
      'trigger 定义后 tab stop 未同步到 host value 指向的项'
    )
    await pollUntil(
      () => Number.parseFloat(group.style.getPropertyValue('--indicator-width')) > 0,
      'trigger 定义后 indicator 仍未定位到 host value 指向的项'
    )

    // 换渲染 rect 锚（同文件 :25-26 的现成写法）：--indicator-* 是内部测量变量，
    // indicator 的渲染几何才是用户看见的后果。
    const indicator = query<HTMLElement>(group.shadowRoot, '.wui-segmented-indicator')
    const selectedRect = triggers[1]?.getBoundingClientRect()
    expect(selectedRect).toBeDefined()
    const indicatorRect = indicator.getBoundingClientRect()
    expect(indicatorRect.left).toBeCloseTo(selectedRect?.left ?? 0, 0)
    expect(indicatorRect.width).toBeCloseTo(selectedRect?.width ?? 0, 0)

    before.focus()
    await userEvent.keyboard('{Tab}')
    expect(document.activeElement).toBe(triggers[1])
    expect(triggers[1]?.shadowRoot?.activeElement).toBe(option(triggers[1] as WebUiSegmentedTrigger))

    await userEvent.keyboard('{Tab}')
    expect(document.activeElement).toBe(after)
  })
})
