import type { LitElement } from 'lit'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import { cleanupElement, getDialog, query, queryA11y } from '@/shared/test-utils'

import { imagePreview } from '..'

const IMAGES = [
  { src: 'https://example.test/a.png', alt: '图 A' },
  { src: 'https://example.test/b.png', alt: '图 B' },
  { src: 'https://example.test/c.png' }
]

// 默认挂载到 fallback overlay root 的 shadow DOM 内（公开结构见 test-utils.getPortalPanel）。
function hostElement(): LitElement {
  const host = document
    .querySelector('[data-wui-overlay-root]')
    ?.shadowRoot?.querySelector('[data-wui-overlay-container] web-ui-image-preview')
  if (!host) throw new Error('image preview host is not mounted')
  return host as LitElement
}

function isMounted(): boolean {
  return (
    document
      .querySelector('[data-wui-overlay-root]')
      ?.shadowRoot?.querySelector('[data-wui-overlay-container] web-ui-image-preview') !== null
  )
}

function dialogElement(): HTMLDialogElement {
  return getDialog(hostElement())
}

/** 图片所在的舞台：单 track 结构下图片的父元素是 slide，舞台上溯一层。 */
function stageOf(image: HTMLImageElement): HTMLElement {
  return (image.closest('.wui-image-preview-stage') as HTMLElement) ?? image.parentElement!
}

/** 当前图片：相邻图渲染下首张 img 是 prev 邻居，必须按 is-current 槽取当前图。 */
function currentImage(host: HTMLElement): HTMLImageElement {
  return query<HTMLImageElement>(host.shadowRoot, '.wui-image-preview-slide.is-current .wui-image-preview-image')
}

async function openPreview(options: Partial<Parameters<typeof imagePreview>[0]> = {}) {
  const handle = imagePreview({ images: IMAGES, ...options })
  await hostElement().updateComplete
  return handle
}

/**
 * 有可访问名的 button 形元素（对齐 dialog/drawer 套件政策）：可访问名必须存在是 AT 契约，
 * 具体文案走内置英文回退（ADR-0003）、可被 `ariaLabels` 覆盖——按名字字面量定位是假红类，
 * 因此这里只按「button 且有名」收集（本组件的 button 都是 `web-ui-button`，宿主元素直接
 * 挂 aria-label），逐个 button 的定位交给显式设置 `ariaLabels` 的用例按设置值断言。
 */
function labeledButtons(host: HTMLElement): HTMLElement[] {
  return [...(host.shadowRoot?.querySelectorAll<HTMLElement>('web-ui-button, button, [role="button"]') ?? [])].filter(
    node => Boolean(node.getAttribute('aria-label')?.trim())
  )
}

/** 合成触摸指针事件；捏合依赖 pointerId 区分两指。 */
function touchPointer(type: string, init: PointerEventInit): PointerEvent {
  return new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'touch', ...init })
}

// 这里刻意**不**补 `HTMLDialogElement.prototype.showModal` / `close`。共享的
// native-dialog-presence 用 `dialog.showModal?.()` 防御性调用：jsdom 下这两个方法不存在，
// 调用被跳过，本文件的用例据此断言「没有 top layer 语义」下的既有行为。补上之后组件会
// 走进模态路径，转而等待 jsdom 永远不会派发的退场信号，整份 spec 挂死（实测 23 例超时）。
// 需要 modal dialog 的 spec 应在自己的文件顶部局部补齐（见 context-menu 与 theme 的 spec）。

afterEach(() => document.body.replaceChildren())
describe('imagePreview 命令式 API', () => {
  it('images 为空时抛出可诊断错误', () => {
    expect(() => imagePreview({ images: [] })).toThrowError(/at least one image/)
  })

  it('归一化条目并把 alt 缺省为空字符串', async () => {
    const handle = await openPreview()

    expect(handle.images).toEqual([
      { src: 'https://example.test/a.png', alt: '图 A' },
      { src: 'https://example.test/b.png', alt: '图 B' },
      { src: 'https://example.test/c.png', alt: '' }
    ])

    handle.close()
    await handle.closed
  })

  it('placeholder：原图加载前渲染占位图，原图 load 后标记隐藏；无 placeholder 时不渲染', async () => {
    const handle = await openPreview({
      images: [{ src: 'https://example.test/full.png', alt: '原图', placeholder: 'https://example.test/thumb.png' }]
    })
    const host = hostElement()
    const placeholder = query<HTMLImageElement>(host.shadowRoot, '.wui-image-preview-placeholder')

    expect(placeholder.getAttribute('src')).toBe('https://example.test/thumb.png')
    expect(placeholder.getAttribute('aria-hidden')).toBe('true')
    expect(placeholder.classList.contains('is-hidden')).toBe(false)
    expect(handle.images[0].placeholder).toBe('https://example.test/thumb.png')

    currentImage(host).dispatchEvent(new Event('load'))
    await host.updateComplete
    expect(
      query<HTMLImageElement>(host.shadowRoot, '.wui-image-preview-placeholder').classList.contains('is-hidden')
    ).toBe(true)

    handle.close()
    await handle.closed

    const plain = await openPreview()
    expect(hostElement().shadowRoot?.querySelector('.wui-image-preview-placeholder')).toBeNull()
    plain.close()
    await plain.closed
  })

  it('placeholder 传入有效 width / height 时按原图尺寸与宽高比设置内联样式，无效或缺失时不设置', async () => {
    const sized = await openPreview({
      images: [
        {
          src: 'https://example.test/small.png',
          placeholder: 'https://example.test/small-thumb.png',
          width: 400,
          height: 300
        }
      ]
    })
    const ph = query<HTMLImageElement>(hostElement().shadowRoot, '.wui-image-preview-placeholder')
    const styleAttr = ph.getAttribute('style') ?? ''
    const widthMatch = styleAttr.match(/width:\s*min\(100cqw,\s*400px,\s*calc\(100cqh\s*\*\s*([\d.]+)\)\)/)
    expect(widthMatch).not.toBeNull()
    expect(Number(widthMatch![1])).toBeCloseTo(4 / 3, 5)
    expect(ph.style.height).toBe('auto')
    expect(ph.style.maxWidth).toBe('100%')
    expect(ph.style.maxHeight).toBe('100%')
    expect(ph.style.aspectRatio).toBe('400 / 300')
    expect(sized.images[0].width).toBe(400)
    expect(sized.images[0].height).toBe(300)
    sized.close()
    await sized.closed

    const invalid = await openPreview({
      images: [
        {
          src: 'https://example.test/invalid.png',
          placeholder: 'https://example.test/invalid-thumb.png',
          width: 0,
          height: 300
        }
      ]
    })
    const invalidPh = query<HTMLImageElement>(hostElement().shadowRoot, '.wui-image-preview-placeholder')
    expect(invalidPh.style.width).toBe('')
    expect(invalidPh.style.aspectRatio).toBe('')
    invalid.close()
    await invalid.closed
  })

  it('初始索引越界时钳制到有效区间', async () => {
    const handle = await openPreview({ index: 99 })
    expect(handle.index).toBe(IMAGES.length - 1)

    handle.close()
    await handle.closed
  })

  // 打开时锁滚动、关闭时释放并卸载宿主并兑现 closed：漏掉任一半，调用方的
  // `await handle.closed` 要么挂死，要么在 overlay 已经消失后仍被通知。
  it('打开时挂载宿主并锁定页面滚动，关闭后移除宿主并兑现 closed', async () => {
    const handle = await openPreview()

    expect(isMounted()).toBe(true)
    expect(document.documentElement.style.overflow).toBe('hidden')

    handle.close()
    await handle.closed

    expect(isMounted()).toBe(false)
    expect(document.documentElement.style.overflow).toBe('')
  })

  it('noScrollLock 时打开期间不锁定页面滚动', async () => {
    const handle = await openPreview({ noScrollLock: true })

    expect(isMounted()).toBe(true)
    expect(document.documentElement.style.overflow).toBe('')

    handle.close()
    await handle.closed
  })

  describe('索引导航', () => {
    it('next/prev 默认首尾循环', async () => {
      const handle = await openPreview({ index: IMAGES.length - 1 })

      handle.next()
      expect(handle.index).toBe(0)

      handle.prev()
      expect(handle.index).toBe(IMAGES.length - 1)

      handle.close()
      await handle.closed
    })

    it('loop 为 false 时在边界处保持不动', async () => {
      const handle = await openPreview({ index: 0, loop: false })

      handle.prev()
      expect(handle.index).toBe(0)

      handle.goTo(IMAGES.length - 1)
      handle.next()
      expect(handle.index).toBe(IMAGES.length - 1)

      handle.close()
      await handle.closed
    })

    it('goTo 越界时按 loop 环绕或钳制', async () => {
      const looping = await openPreview()
      looping.goTo(IMAGES.length)
      expect(looping.index).toBe(0)
      looping.close()
      await looping.closed

      const bounded = await openPreview({ loop: false })
      bounded.goTo(IMAGES.length + 5)
      expect(bounded.index).toBe(IMAGES.length - 1)
      bounded.close()
      await bounded.closed
    })

    it('方向键切换图片', async () => {
      const handle = await openPreview()

      dialogElement().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
      expect(handle.index).toBe(1)

      dialogElement().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
      expect(handle.index).toBe(0)

      handle.close()
      await handle.closed
    })
  })

  describe('缩放', () => {
    it('缩小不会低于 1x', async () => {
      const handle = await openPreview()

      handle.zoomOut()
      expect(handle.scale).toBe(1)

      handle.close()
      await handle.closed
    })

    it('放大钳制在 4x', async () => {
      const handle = await openPreview()

      for (let step = 0; step < 20; step += 1) handle.zoomIn()
      expect(handle.scale).toBe(4)

      handle.close()
      await handle.closed
    })

    it('切图回到 1x', async () => {
      const handle = await openPreview()

      handle.zoomIn()
      handle.next()
      expect(handle.scale).toBe(1)

      handle.close()
      await handle.closed
    })

    it('resetZoom 回到 1x', async () => {
      const handle = await openPreview()

      handle.zoomIn()
      handle.resetZoom()
      expect(handle.scale).toBe(1)

      handle.close()
      await handle.closed
    })

    it('双指拉开按距离比例放大，捏合到下限时复位为 1x', async () => {
      const handle = await openPreview()
      const stage = stageOf(currentImage(hostElement()))

      // 两指相距 100px 落下即进入捏合。第一根手指在真实浏览器里一定是主指针。
      stage.dispatchEvent(touchPointer('pointerdown', { pointerId: 11, clientX: 100, clientY: 100, isPrimary: true }))
      stage.dispatchEvent(touchPointer('pointerdown', { pointerId: 12, clientX: 200, clientY: 100, isPrimary: false }))

      window.dispatchEvent(touchPointer('pointermove', { pointerId: 12, clientX: 300, clientY: 100 }))
      await hostElement().updateComplete
      expect(handle.scale).toBe(2)

      window.dispatchEvent(touchPointer('pointermove', { pointerId: 12, clientX: 125, clientY: 100 }))
      await hostElement().updateComplete
      expect(handle.scale).toBe(1)

      window.dispatchEvent(touchPointer('pointerup', { pointerId: 11, clientX: 100, clientY: 100 }))
      window.dispatchEvent(touchPointer('pointerup', { pointerId: 12, clientX: 125, clientY: 100 }))

      handle.close()
      await handle.closed
    })

    // 退场期间宿主还在文档里、监听还挂着，但已关闭的 overlay 不该再被手势改写。
    it('关闭后不再响应仍在进行中的双指缩放', async () => {
      const handle = await openPreview()
      const stage = stageOf(currentImage(hostElement()))

      stage.dispatchEvent(touchPointer('pointerdown', { pointerId: 31, clientX: 100, clientY: 100, isPrimary: true }))
      stage.dispatchEvent(touchPointer('pointerdown', { pointerId: 32, clientX: 200, clientY: 100, isPrimary: false }))
      window.dispatchEvent(touchPointer('pointermove', { pointerId: 32, clientX: 300, clientY: 100 }))
      await hostElement().updateComplete
      expect(handle.scale).toBe(2)

      handle.close()
      window.dispatchEvent(touchPointer('pointermove', { pointerId: 32, clientX: 500, clientY: 100 }))
      await handle.closed

      expect(handle.scale).toBe(2)
    })
  })

  describe('关闭路径', () => {
    it('cancel（Escape）阻止原生默认关闭并走退场管线', async () => {
      const handle = await openPreview()

      const canceled = dialogElement().dispatchEvent(new Event('cancel', { cancelable: true }))
      expect(canceled).toBe(false)

      await handle.closed
      expect(isMounted()).toBe(false)
    })

    // 原生 close 事件只做退场结算；宿主仍处于 open 会话时不把它误判成用户 dismiss。
    it('open 态下外部 dialog.close() 不触发 dismiss', async () => {
      const handle = await openPreview()
      let dismissed = false
      void handle.closed.then(() => {
        dismissed = true
      })

      const dialog = dialogElement()
      // jsdom 未实现 dialog.close()；这里只在该用例内补齐原生语义，避免污染其它 spec。
      dialog.close = () => {
        dialog.open = false
        dialog.dispatchEvent(new Event('close'))
      }
      dialog.close()
      await hostElement().updateComplete

      expect(isMounted()).toBe(true)
      expect(dismissed).toBe(false)

      handle.close()
      await handle.closed
      expect(dismissed).toBe(true)
    })

    it('点击空白区域关闭，点击图片不关闭', async () => {
      const handle = await openPreview()
      const image = query<HTMLImageElement>(hostElement().shadowRoot, 'img')
      const stage = stageOf(image)

      // 真实指针 click 一定带 detail>=1；实现据此排除键盘/程序化激活的 click。
      // 起于图片的按下 + 被重定向到舞台的 click：指针捕获后 click 的真实形态，不得关闭。
      image.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, isPrimary: true }))
      stage.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
      expect(isMounted()).toBe(true)

      stage.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 2, isPrimary: true }))
      stage.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
      await handle.closed
      expect(isMounted()).toBe(false)
    })

    it('noBackdropClose 时点击空白区域不关闭', async () => {
      const handle = await openPreview({ noBackdropClose: true })
      const stage = stageOf(currentImage(hostElement()))

      stage.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, isPrimary: true }))
      // detail>=1 才能走到 noBackdropClose 分支；否则会被「非指针 click」提前拦下，用例就失去意义。
      stage.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
      await hostElement().updateComplete

      expect(isMounted()).toBe(true)

      handle.close()
      await handle.closed
    })

    it('非指针来源的 click（detail 为 0）不当作 backdrop 点击', async () => {
      const handle = await openPreview()
      const stage = stageOf(currentImage(hostElement()))

      // 先留下一次「起于空白」的按下，再模拟键盘激活控件产生的 click：
      // 它不是 backdrop 点击，不得关闭 overlay。
      stage.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, isPrimary: true }))
      dialogElement().dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await hostElement().updateComplete

      expect(isMounted()).toBe(true)

      handle.close()
      await handle.closed
    })

    // 副指针按在图片上时不会产生 click，也不得改写主指针记下的「空白」判定。
    it('副指针的按下不覆盖主指针记录的空白判定', async () => {
      const handle = await openPreview()
      const image = currentImage(hostElement())
      const stage = stageOf(image)

      stage.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, isPrimary: true }))
      image.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 2, isPrimary: false }))
      stage.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
      await handle.closed

      expect(isMounted()).toBe(false)
    })

    // 双指缩放会补发一次兼容 click；它不是 backdrop 点击，不能把 overlay 关掉。
    it('双指缩放不触发 backdrop 关闭，余波 click 被吞掉后 backdrop 关闭仍可用', async () => {
      const handle = await openPreview()
      const stage = stageOf(currentImage(hostElement()))

      // 第一根手指必须标记为主指针：真实浏览器的首指恒为 primary，也只有它会走
      // 「记录空白命中」的分支。漏掉 isPrimary 会让用例绕过该分支而恒真。
      stage.dispatchEvent(touchPointer('pointerdown', { pointerId: 21, clientX: 100, clientY: 100, isPrimary: true }))
      stage.dispatchEvent(touchPointer('pointerdown', { pointerId: 22, clientX: 200, clientY: 100, isPrimary: false }))
      window.dispatchEvent(touchPointer('pointermove', { pointerId: 22, clientX: 300, clientY: 100 }))
      await hostElement().updateComplete
      expect(isMounted()).toBe(true)

      window.dispatchEvent(touchPointer('pointerup', { pointerId: 21, clientX: 100, clientY: 100 }))
      window.dispatchEvent(touchPointer('pointerup', { pointerId: 22, clientX: 300, clientY: 100 }))
      // 混合输入可能补发一次兼容 click，它不是 backdrop 点击，不得关闭 overlay。
      stage.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
      await hostElement().updateComplete
      expect(isMounted()).toBe(true)

      stage.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 23, isPrimary: true }))
      stage.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
      await handle.closed
      expect(isMounted()).toBe(false)
    })

    /*
     * jsdom 没有布局（offsetWidth / stage.clientWidth 均为 0），位移边界恒为 0，
     * 因此这里只覆盖 1x 已进入手势路径这一可观察事实：拖拽结束会置位「已拖动」，
     * 同一次指针交互补发的 click 不再被当作 backdrop 点击。位移本身由浏览器用例断言。
     */
    it('1x 拖拽进入平移手势路径，释放后的余波 click 不关闭 overlay', async () => {
      const handle = await openPreview()
      const stage = stageOf(currentImage(hostElement()))

      stage.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          button: 0,
          pointerId: 1,
          isPrimary: true,
          clientX: 400,
          clientY: 300
        })
      )
      stage.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          cancelable: true,
          pointerId: 1,
          isPrimary: true,
          clientX: 200,
          clientY: 300
        })
      )
      stage.dispatchEvent(
        new PointerEvent('pointerup', { bubbles: true, pointerId: 1, isPrimary: true, clientX: 200, clientY: 300 })
      )
      await hostElement().updateComplete

      stage.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
      await hostElement().updateComplete
      expect(isMounted()).toBe(true)

      stage.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 2, isPrimary: true }))
      stage.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
      await handle.closed
      expect(isMounted()).toBe(false)
    })
  })

  describe('可访问性与展示 option', () => {
    it('原生 dialog 暴露可访问名称，计数器宣告当前位置', async () => {
      const handle = await openPreview({ indicator: true })
      const host = hostElement()

      expect(queryA11y(host, 'dialog')?.getAttribute('aria-label')).toBe('Image preview')
      expect(queryA11y(host, '[aria-live]')?.textContent?.trim()).toBe(`1 / ${IMAGES.length}`)

      handle.next()
      await host.updateComplete
      expect(queryA11y(host, '[aria-live]')?.textContent?.trim()).toBe(`2 / ${IMAGES.length}`)

      handle.close()
      await handle.closed
    })

    it('展示类 option 默认全关，只渲染图片本身', async () => {
      const handle = await openPreview()
      const host = hostElement()

      expect(queryA11y(host, 'img')).not.toBeNull()
      expect(queryA11y(host, '[aria-live]')).toBeNull()
      // 不钉内置文案字面量（helper 注释）：默认关掉的是「所有有名字的 button」。
      expect(labeledButtons(host)).toEqual([])

      handle.close()
      await handle.closed
    })

    // 每个 option 独立渲染自己的 button 组：nav 2 个（前后切换）、toolbar 3 个
    // （缩小/放大/重置）、closable 1 个（关闭）、indicator 0 个（只上 aria-live）。
    // 逐 option 单开计数，既不钉文案字面量，也压住「A 关掉时渲染了 B 的 button」类串线。
    it('nav / toolbar / closable / indicator 各自独立开启对应 UI', async () => {
      const nav = await openPreview({ nav: true })
      expect(labeledButtons(hostElement())).toHaveLength(2)
      nav.close()
      await nav.closed

      const toolbar = await openPreview({ toolbar: true })
      expect(labeledButtons(hostElement())).toHaveLength(3)
      toolbar.close()
      await toolbar.closed

      const closable = await openPreview({ closable: true })
      expect(labeledButtons(hostElement())).toHaveLength(1)
      closable.close()
      await closable.closed

      const indicator = await openPreview({ indicator: true })
      expect(labeledButtons(hostElement())).toEqual([])
      expect(queryA11y(hostElement(), '[aria-live]')?.textContent?.trim()).toBe(`1 / ${IMAGES.length}`)
      indicator.close()
      await indicator.closed

      const all = await openPreview({ nav: true, toolbar: true, closable: true, indicator: true })
      expect(queryA11y(hostElement(), '[aria-live]')?.textContent?.trim()).toBe(`1 / ${IMAGES.length}`)
      expect(labeledButtons(hostElement())).toHaveLength(6)
      all.close()
      await all.closed
    })

    it('ariaLabels 覆盖内置英文文案', async () => {
      const handle = await openPreview({
        closable: true,
        toolbar: true,
        ariaLabels: { close: '关闭预览', resetZoom: '重置缩放' }
      })
      const host = hostElement()

      // 覆盖的 key 按设置值断言；未覆盖的 key 不钉内置文案，只断言其余 button 仍带着
      // 非空可访问名（回退文案可本地化，不回退到「无名 button」）。closable 1 + toolbar 3。
      expect(queryA11y(host, '[aria-label="关闭预览"]')).not.toBeNull()
      expect(queryA11y(host, '[aria-label="重置缩放"]')).not.toBeNull()
      expect(labeledButtons(host)).toHaveLength(4)

      handle.close()
      await handle.closed
    })

    it('closable 时点击关闭 button 关闭 overlay', async () => {
      const handle = await openPreview({ closable: true })

      const buttons = labeledButtons(hostElement())
      expect(buttons).toHaveLength(1)
      buttons[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))

      await handle.closed
      expect(isMounted()).toBe(false)
    })

    // 只有一张图时前后切换是死路，nav 不渲染 button。
    it('nav 在只有一张图时不渲染切换 button', async () => {
      const handle = await openPreview({ nav: true, images: [IMAGES[0]] })

      expect(labeledButtons(hostElement())).toEqual([])

      handle.close()
      await handle.closed
    })

    it('显式 container 决定挂载位置', async () => {
      const container = document.createElement('div')
      document.body.append(container)

      const handle = imagePreview({ images: IMAGES, container })
      expect(container.querySelector('web-ui-image-preview')).not.toBeNull()

      handle.close()
      await handle.closed
      cleanupElement(container)
    })

    it('打开态收到外部原生 dialog close 事件不会误触发 preview-dismissed', async () => {
      const handle = await openPreview()
      let settled = false
      void handle.closed.then(() => {
        settled = true
      })

      dialogElement().dispatchEvent(new Event('close'))
      await Promise.resolve()
      await hostElement().updateComplete

      expect(settled).toBe(false)
      expect(isMounted()).toBe(true)

      handle.close()
      await handle.closed
      expect(settled).toBe(true)
      expect(isMounted()).toBe(false)
    })

    it('placeholder 原图加载完成前展示 variant="box" 全局 spinner，load/error 后移除，支持 ariaLabels.loading', async () => {
      const handle = await openPreview({
        images: [
          { src: 'https://example.test/pending-full.png', alt: '原图', placeholder: 'https://example.test/thumb.png' }
        ],
        ariaLabels: { loading: '加载原图中' }
      })
      const host = hostElement()
      const spinner = query<HTMLElement>(
        host.shadowRoot,
        '.wui-image-preview-controls > web-ui-spinner.wui-image-preview-spinner'
      )
      expect(spinner.getAttribute('variant')).toBe('box')
      expect(spinner.getAttribute('aria-label')).toBe('加载原图中')

      currentImage(host).dispatchEvent(new Event('load'))
      await host.updateComplete
      expect(host.shadowRoot?.querySelector('web-ui-spinner.wui-image-preview-spinner')).toBeNull()

      handle.close()
      await handle.closed

      // error 态同样视为已结算，移除 spinner 避免卡死
      const errHandle = await openPreview({
        images: [{ src: 'https://example.test/broken-full.png', placeholder: 'https://example.test/thumb.png' }]
      })
      const errHost = hostElement()
      const errSpinner = query<HTMLElement>(errHost.shadowRoot, 'web-ui-spinner.wui-image-preview-spinner')
      expect(errSpinner.getAttribute('variant')).toBe('box')
      expect(errSpinner.getAttribute('aria-label')).toBe('Loading')
      currentImage(errHost).dispatchEvent(new Event('error'))
      await errHost.updateComplete
      expect(errHost.shadowRoot?.querySelector('web-ui-spinner.wui-image-preview-spinner')).toBeNull()
      errHandle.close()
      await errHandle.closed

      // 无 placeholder 时不渲染 spinner
      const plain = await openPreview()
      expect(hostElement().shadowRoot?.querySelector('web-ui-spinner.wui-image-preview-spinner')).toBeNull()
      plain.close()
      await plain.closed
    })
  })
})
