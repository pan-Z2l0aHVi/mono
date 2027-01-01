import '@/components/dialog'
import '@/components/drawer'
import '@/components/empty'
import '@/components/theme'

import { afterEach, describe, expect, it } from 'vite-plus/test'

import { WebUiSpinner } from '@/components/spinner'
import { waitForUpdate } from '@/shared/test-utils'

function queryRequired<T extends Element>(root: ParentNode | null | undefined, selector: string): T {
  const node = root?.querySelector<T>(selector)
  if (!node) throw new Error(`Missing required element: ${selector}`)
  return node
}

async function waitNextFrame(): Promise<void> {
  await new Promise(resolve => requestAnimationFrame(resolve))
}

function getComputedTextWrap(el: Element): string {
  return getComputedStyle(el).textWrap
}

afterEach(() => {
  WebUiSpinner.hide()
  document.body.replaceChildren()
})

describe('text-wrap: balance contract across web-ui components', () => {
  it('applies balance to web-ui-empty title, description, and slotted description', async () => {
    const el = document.createElement('web-ui-empty')
    el.title = '暂无符合当前筛选条件的内容'
    el.description = '先在资源库中导入内容，标签与资源会在这里自动汇成星系。'
    document.body.append(el)
    await waitForUpdate(el)
    await waitNextFrame()

    const title = queryRequired<HTMLElement>(el.shadowRoot, '.empty-title')
    const description = queryRequired<HTMLElement>(el.shadowRoot, '.empty-description')
    expect(getComputedTextWrap(title)).toBe('balance')
    expect(getComputedTextWrap(description)).toBe('balance')

    const slotted = document.createElement('span')
    slotted.slot = 'description'
    slotted.textContent = '支持标准 RSS、Atom 与 JSON Feed，订阅后自动识别内容类型。'
    el.append(slotted)
    await waitForUpdate(el)
    await waitNextFrame()

    expect(getComputedTextWrap(slotted)).toBe('balance')
  })

  it('applies balance to vertically stacked web-ui-spinner box and imperative overlay descriptions', async () => {
    const boxProp = document.createElement('web-ui-spinner')
    boxProp.variant = 'box'
    boxProp.description = '正在加载图像并同步元数据，请稍候。'
    document.body.append(boxProp)
    await waitForUpdate(boxProp)
    await waitNextFrame()

    const boxDesc = queryRequired<HTMLElement>(boxProp.shadowRoot, '.spinner-description')
    expect(getComputedTextWrap(boxDesc)).toBe('balance')

    const boxSlotHost = document.createElement('web-ui-spinner')
    boxSlotHost.variant = 'box'
    const slotted = document.createElement('span')
    slotted.slot = 'description'
    slotted.textContent = '正在校验本地目录与远端索引状态'
    boxSlotHost.append(slotted)
    document.body.append(boxSlotHost)
    await waitForUpdate(boxSlotHost)
    await waitNextFrame()

    expect(getComputedTextWrap(slotted)).toBe('balance')

    const overlay = WebUiSpinner.show({ description: '正在执行全量资源索引同步' })
    await waitForUpdate(overlay)
    await waitNextFrame()

    const overlayDesc = queryRequired<HTMLElement>(
      overlay.shadowRoot,
      '.wui-spinner-overlay-content .spinner-description'
    )
    expect(getComputedTextWrap(overlayDesc)).toBe('balance')
  })

  it('does not apply balance to declarative horizontal default variant="icon" web-ui-spinner', async () => {
    const inlineProp = document.createElement('web-ui-spinner')
    inlineProp.description = '正在加载列表'
    document.body.append(inlineProp)
    await waitForUpdate(inlineProp)
    await waitNextFrame()

    const inlineDesc = queryRequired<HTMLElement>(inlineProp.shadowRoot, '.spinner-description')
    expect(getComputedTextWrap(inlineDesc)).not.toBe('balance')

    const inlineSlotHost = document.createElement('web-ui-spinner')
    const slotted = document.createElement('span')
    slotted.slot = 'description'
    slotted.textContent = '正在加载列表'
    inlineSlotHost.append(slotted)
    document.body.append(inlineSlotHost)
    await waitForUpdate(inlineSlotHost)
    await waitNextFrame()

    expect(getComputedTextWrap(slotted)).not.toBe('balance')
  })

  it('applies balance only to prop-rendered .wui-dialog-heading and not custom slot="header"', async () => {
    const withHeading = document.createElement('web-ui-dialog')
    withHeading.heading = '目标位置已被其他资源占用，请确认是否覆盖'
    withHeading.open = true
    document.body.append(withHeading)
    await waitForUpdate(withHeading)
    await waitNextFrame()

    const headingEl = queryRequired<HTMLElement>(withHeading.shadowRoot, '.wui-dialog-heading')
    expect(getComputedTextWrap(headingEl)).toBe('balance')

    const withSlot = document.createElement('web-ui-dialog')
    const customHeader = document.createElement('div')
    customHeader.slot = 'header'
    customHeader.textContent = '自定义弹窗标题栏'
    withSlot.append(customHeader)
    withSlot.open = true
    document.body.append(withSlot)
    await waitForUpdate(withSlot)
    await waitNextFrame()

    expect(withSlot.shadowRoot?.querySelector('.wui-dialog-heading')).toBeNull()
    expect(getComputedTextWrap(customHeader)).not.toBe('balance')
  })

  it('applies balance only to prop-rendered .wui-drawer-heading and not custom slot="header"', async () => {
    const withHeading = document.createElement('web-ui-drawer')
    withHeading.heading = '同步文件夹排除规则与高级选项设置'
    withHeading.open = true
    document.body.append(withHeading)
    await waitForUpdate(withHeading)
    await waitNextFrame()

    const headingEl = queryRequired<HTMLElement>(withHeading.shadowRoot, '.wui-drawer-heading')
    expect(getComputedTextWrap(headingEl)).toBe('balance')

    const withSlot = document.createElement('web-ui-drawer')
    const customHeader = document.createElement('div')
    customHeader.slot = 'header'
    customHeader.textContent = '自定义抽屉标题栏'
    withSlot.append(customHeader)
    withSlot.open = true
    document.body.append(withSlot)
    await waitForUpdate(withSlot)
    await waitNextFrame()

    expect(withSlot.shadowRoot?.querySelector('.wui-drawer-heading')).toBeNull()
    expect(getComputedTextWrap(customHeader)).not.toBe('balance')
  })
})
