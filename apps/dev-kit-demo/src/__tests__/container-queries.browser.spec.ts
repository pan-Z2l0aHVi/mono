import '@/assets/global.css'

import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createApp, nextTick, type Component } from 'vue'

import DomDemo from '@/demos/browser-kit/dom/DomDemo.vue'
import EnvDemo from '@/demos/browser-kit/env/EnvDemo.vue'
import StorageDemo from '@/demos/browser-kit/storage/StorageDemo.vue'
import NumberHelpersDemo from '@/demos/js-kit/number/NumberHelpersDemo.vue'
import TimerPlaygroundDemo from '@/demos/js-kit/timer/TimerPlaygroundDemo.vue'

/*
 * 五个 demo 的列数只由预览容器自身宽度决定：容器宽度直接写在 wrapper 上，
 * 视口保持宽屏。容器查询断点见 Tailwind 默认容器刻度（@sm=384px、@lg=512px）。
 */
const mounted: Array<() => void> = []

afterEach(() => {
  for (const cleanup of mounted.splice(0)) cleanup()
})

async function mountDemo(component: Component): Promise<{ wrapper: HTMLElement; grid: HTMLElement }> {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(component)
  app.mount(host)
  mounted.push(() => {
    app.unmount()
    host.remove()
  })
  await nextTick()

  const wrapper = host.querySelector<HTMLElement>('[class*="@container/demo"]')
  if (!wrapper) throw new Error('demo 缺少 @container/demo wrapper')
  const grid = wrapper.firstElementChild as HTMLElement | null
  if (!grid) throw new Error('demo wrapper 缺少 grid')
  return { wrapper, grid }
}

function columnCount(grid: HTMLElement): number {
  const template = getComputedStyle(grid).gridTemplateColumns
  return template === 'none' ? 1 : template.split(' ').length
}

async function columnsAt(wrapper: HTMLElement, grid: HTMLElement, width: number): Promise<number> {
  wrapper.style.width = `${width}px`
  await nextTick()
  expect(wrapper.clientWidth).toBe(width)
  return columnCount(grid)
}

describe('demo 容器查询列数', () => {
  it('Env 按容器宽度 2/3/4 列，且 @lg 需要 512px 而不是视口', async () => {
    const { wrapper, grid } = await mountDemo(EnvDemo)

    expect(getComputedStyle(wrapper).containerType).toBe('inline-size')
    expect(getComputedStyle(wrapper).containerName).toBe('demo')

    expect(await columnsAt(wrapper, grid, 320)).toBe(2)
    expect(await columnsAt(wrapper, grid, 383)).toBe(2)
    expect(await columnsAt(wrapper, grid, 384)).toBe(3)
    expect(await columnsAt(wrapper, grid, 511)).toBe(3)
    expect(await columnsAt(wrapper, grid, 512)).toBe(4)
    expect(await columnsAt(wrapper, grid, 768)).toBe(4)
  })

  it('Dom 在 384px 处从 2 列切到 4 列', async () => {
    const { wrapper, grid } = await mountDemo(DomDemo)

    expect(await columnsAt(wrapper, grid, 320)).toBe(2)
    expect(await columnsAt(wrapper, grid, 383)).toBe(2)
    expect(await columnsAt(wrapper, grid, 384)).toBe(4)
  })

  it('Storage 在 384px 处从单列切到 3 列', async () => {
    const { wrapper, grid } = await mountDemo(StorageDemo)

    expect(await columnsAt(wrapper, grid, 320)).toBe(1)
    expect(await columnsAt(wrapper, grid, 383)).toBe(1)
    expect(await columnsAt(wrapper, grid, 384)).toBe(3)
  })

  it('NumberHelpers 与 Timer 在 384px 处从单列切到 2 列', async () => {
    for (const demo of [NumberHelpersDemo, TimerPlaygroundDemo]) {
      const { wrapper, grid } = await mountDemo(demo)

      expect(await columnsAt(wrapper, grid, 320)).toBe(1)
      expect(await columnsAt(wrapper, grid, 383)).toBe(1)
      expect(await columnsAt(wrapper, grid, 384)).toBe(2)
    }
  })

  it('wrapper 成为容器后不引入新的定位包含块消费者', async () => {
    for (const demo of [EnvDemo, DomDemo, StorageDemo, NumberHelpersDemo, TimerPlaygroundDemo]) {
      const { wrapper } = await mountDemo(demo)

      for (const element of wrapper.querySelectorAll('*')) {
        expect(['fixed', 'sticky', 'absolute']).not.toContain(getComputedStyle(element).position)
      }
    }
  })
})
