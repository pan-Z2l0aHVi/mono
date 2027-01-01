import '@/components/theme'

import type { LitElement } from 'lit'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser'

import { getDialog, pollUntil, query, waitForFrame, waitForSettledLayout } from '@/shared/test-utils'
import { setViewport } from '@/shared/test-utils/viewport'

import { imagePreview, type ImagePreviewOptions } from '..'

const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900"><rect width="1200" height="900" fill="#08f"/></svg>'
const IMAGE_SRC = `data:image/svg+xml,${encodeURIComponent(SVG)}`
const SINGLE_IMAGE = [{ src: IMAGE_SRC, alt: '单图' }]
const IMAGES = [
  { src: IMAGE_SRC, alt: '图 A' },
  { src: IMAGE_SRC, alt: '图 B' },
  { src: IMAGE_SRC, alt: '图 C' }
]

/*
 * 1x 平移只在图片两个方向都不顶满舞台时才有余量：图片被宽度或高度约束时，
 * 该轴上的尺寸差为 0、拖不动。小图在 1x 下按原始尺寸渲染，两个方向都留有余量。
 */
const SMALL_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="#fb0"/></svg>'
const SMALL_IMAGE_SRC = `data:image/svg+xml,${encodeURIComponent(SMALL_SVG)}`
const SMALL_IMAGES = [
  { src: SMALL_IMAGE_SRC, alt: '小图 A' },
  { src: SMALL_IMAGE_SRC, alt: '小图 B' },
  { src: SMALL_IMAGE_SRC, alt: '小图 C' }
]

afterEach(() => document.body.replaceChildren())

// 默认挂载到 fallback overlay root 的 shadow DOM 内（公开结构见 test-utils.getPortalPanel）。
function overlayRoot(): ShadowRoot | null {
  return document.querySelector('[data-wui-overlay-root]')?.shadowRoot ?? null
}

function hostElement(): LitElement {
  const host = overlayRoot()?.querySelector('[data-wui-overlay-container] web-ui-image-preview')
  if (!host) throw new Error('image preview host is not mounted')
  return host as LitElement
}

function dialogElement(): HTMLDialogElement {
  return getDialog(hostElement())
}

function isMounted(): boolean {
  return overlayRoot()?.querySelector('[data-wui-overlay-container] web-ui-image-preview') != null
}

/** 图片所在的舞台：单 track 结构下图片的父元素是 slide，舞台上溯一层。 */
function stageOf(image: HTMLImageElement): HTMLElement {
  return (image.closest('.wui-image-preview-stage') as HTMLElement) ?? image.parentElement!
}

/** 当前图片：`is-current` 只作定位器，断言对象始终是公开量。 */
function currentImage(host: HTMLElement): HTMLImageElement {
  return query<HTMLImageElement>(host.shadowRoot, '.wui-image-preview-slide.is-current .wui-image-preview-image')
}

/** track 元素：同样只作定位器，用于读取 WAAPI 过渡（不读 transform 取值）。 */
function trackOf(host: HTMLElement): HTMLElement {
  return query<HTMLElement>(host.shadowRoot, '.wui-image-preview-track')
}

async function openPreview(options: Partial<ImagePreviewOptions> = {}) {
  const handle = imagePreview({ images: IMAGES, ...options })
  const host = hostElement()
  await host.updateComplete
  await waitForFrame()
  return { handle, host }
}

function pointer(type: string, init: PointerEventInit) {
  return new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, ...init })
}

/**
 * 带时间戳的指针事件：PointerEventInit 不含 timeStamp，事件创建时间戳无法从构造
 * 参数传入，这里用实例属性遮蔽（defineProperty）注入合成时间线，驱动 drag-gesture
 * 的滑动窗口速度估算（真实浏览器由输入管线提供时间戳）。
 */
function timedPointer(type: string, init: PointerEventInit & { timeStamp?: number }) {
  const { timeStamp, ...rest } = init
  const event = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, ...rest })
  if (timeStamp !== undefined) Object.defineProperty(event, 'timeStamp', { value: timeStamp })
  return event
}

/**
 * 等进场动画把舞台几何稳定下来（动画 + 连续稳定帧，避免开场首个稳定帧停在 0.9x）。
 * rect 既用于「驱动 / 稳定判据」，也用于渲染框几何断言（placeholder 与原图对齐、
 * letterbox 命中）；手势落点换算不是断言对象。
 */
async function waitForStageSettled(stage: HTMLElement): Promise<void> {
  await waitForSettledLayout([stage])
}

/** 舞台中心只用于换算手势落点（驱动，非断言）。 */
function stageCenter(stage: HTMLElement): { x: number; y: number } {
  const rect = stage.getBoundingClientRect()
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
}

describe('imagePreview 命令式 API（浏览器）', () => {
  it('内部关闭 button 可获得焦点', async () => {
    const { handle, host } = await openPreview({ closable: true, nav: true, toolbar: true })

    // class 只作定位器；断言对象是「关闭控件可聚焦」这一 a11y 后果。
    const close = host.shadowRoot?.querySelector<HTMLElement>('.wui-image-preview-close')
    const nativeButton = query<HTMLButtonElement>(close?.shadowRoot, 'button')
    nativeButton.focus()
    expect(close?.shadowRoot?.activeElement).toBe(nativeButton)

    handle.close()
    await handle.closed
  })

  it('退出过渡完成前保持原生 dialog 位于 top layer', async () => {
    const { handle, host } = await openPreview()
    const dialog = dialogElement()
    expect(dialog.open).toBe(true)

    handle.close()
    await host.updateComplete
    expect(dialog.open).toBe(true)

    dialog.dispatchEvent(new TransitionEvent('transitionend', { propertyName: 'transform' }))
    await pollUntil(() => !isMounted(), 'preview did not unmount')
  })

  it('真实键盘方向键切换图片，Escape 关闭', async () => {
    const { handle } = await openPreview()

    await userEvent.keyboard('{ArrowRight}')
    expect(handle.index).toBe(1)

    await userEvent.keyboard('{ArrowLeft}')
    expect(handle.index).toBe(0)

    await userEvent.keyboard('{Escape}')
    await handle.closed
    expect(isMounted()).toBe(false)
  })

  it('单图默认 loop 时只渲染当前图片', async () => {
    const { handle, host } = await openPreview({ images: SINGLE_IMAGE })
    const images = Array.from(host.shadowRoot?.querySelectorAll('.wui-image-preview-track img') ?? [])

    expect(images.map(image => image.getAttribute('data-index'))).toEqual(['0'])

    handle.close()
    await handle.closed
  })

  it('手工 property 配置的相邻图随 images 与 loop 现算', async () => {
    const host = document.createElement('web-ui-image-preview') as LitElement & {
      images: ImagePreviewOptions['images']
      loop: boolean
    }
    host.images = IMAGES
    host.loop = true
    document.body.append(host)
    await host.updateComplete

    const slideImage = (selector: string) =>
      host.shadowRoot?.querySelector(`${selector} img`)?.getAttribute('data-index')
    expect(slideImage('.wui-image-preview-slide.is-prev')).toBe(`${IMAGES.length - 1}`)
    expect(slideImage('.wui-image-preview-slide.is-next')).toBe('1')

    host.loop = false
    await host.updateComplete
    expect(host.shadowRoot?.querySelector('.wui-image-preview-slide.is-prev')).toBeNull()
    expect(slideImage('.wui-image-preview-slide.is-next')).toBe('1')

    host.remove()
  })

  it('打开后焦点进入预览，关闭后回到打开前的元素', async () => {
    const trigger = document.createElement('button')
    trigger.textContent = '打开'
    document.body.append(trigger)
    trigger.focus()

    const { handle } = await openPreview({ target: trigger })
    expect(document.activeElement).not.toBe(trigger)
    // 焦点被移入预览内部（原生 dialog 的模态焦点管理）。
    await pollUntil(() => hostElement().shadowRoot?.activeElement != null, 'focus did not move into the preview')

    handle.close()
    await handle.closed
    expect(document.activeElement).toBe(trigger)
  })

  it('滚轮缩放并受倍率上下限约束', async () => {
    const { handle, host } = await openPreview()
    const dialog = dialogElement()

    dialog.dispatchEvent(new WheelEvent('wheel', { deltaY: -300, bubbles: true, cancelable: true }))
    await host.updateComplete
    expect(handle.scale).toBeGreaterThan(1)

    for (let step = 0; step < 20; step += 1) {
      dialog.dispatchEvent(new WheelEvent('wheel', { deltaY: -300, bubbles: true, cancelable: true }))
    }
    await host.updateComplete
    expect(handle.scale).toBe(4)

    handle.close()
    await handle.closed
  })

  it('双指拉开按距离比例放大图片', async () => {
    const { handle, host } = await openPreview()
    const image = currentImage(host)

    await pollUntil(() => image.complete && image.offsetWidth > 0, 'image did not load')
    const stage = stageOf(image)
    await waitForStageSettled(stage)
    const { x: centerX, y: centerY } = stageCenter(stage)

    // 两指以舞台中心为中点、相距 120px 落下，再对称拉开到 240px。
    stage.dispatchEvent(
      pointer('pointerdown', { pointerId: 11, pointerType: 'touch', clientX: centerX - 60, clientY: centerY })
    )
    stage.dispatchEvent(
      pointer('pointerdown', {
        pointerId: 12,
        pointerType: 'touch',
        isPrimary: false,
        clientX: centerX + 60,
        clientY: centerY
      })
    )
    window.dispatchEvent(
      pointer('pointermove', { pointerId: 11, pointerType: 'touch', clientX: centerX - 120, clientY: centerY })
    )
    window.dispatchEvent(
      pointer('pointermove', {
        pointerId: 12,
        pointerType: 'touch',
        isPrimary: false,
        clientX: centerX + 120,
        clientY: centerY
      })
    )
    await host.updateComplete

    expect(handle.scale).toBeCloseTo(2, 1)

    handle.close()
    await handle.closed
  })

  it('无原图尺寸的 placeholder 与原图同按舞台拟合，加载前后渲染框一致', async () => {
    const thumbSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#fb0"/></svg>'
    const thumbSrc = `data:image/svg+xml,${encodeURIComponent(thumbSvg)}`
    const handle = imagePreview({
      images: [{ src: SMALL_IMAGE_SRC, alt: '小图', placeholder: thumbSrc }]
    })
    const host = hostElement()
    await host.updateComplete
    const image = currentImage(host)
    const stage = stageOf(image)
    const placeholder = query<HTMLImageElement>(
      host.shadowRoot,
      '.wui-image-preview-slide.is-current .wui-image-preview-placeholder'
    )

    // 首帧（进场缩放可能仍在 0.9）两者渲染框同尺寸；原图就绪并稳定后再核对一次。
    const assertAligned = () => {
      const stageRect = stage.getBoundingClientRect()
      const imageRect = image.getBoundingClientRect()
      const placeholderRect = placeholder.getBoundingClientRect()
      expect(imageRect.width).toBeCloseTo(stageRect.width, 1)
      expect(imageRect.height).toBeCloseTo(stageRect.height, 1)
      expect(placeholderRect.width).toBeCloseTo(imageRect.width, 1)
      expect(placeholderRect.height).toBeCloseTo(imageRect.height, 1)
    }
    assertAligned()

    await pollUntil(() => image.complete && image.naturalWidth > 0, 'image did not load')
    await host.updateComplete
    await waitForStageSettled(stage)
    expect(image.naturalWidth).toBe(200)
    expect(image.naturalHeight).toBe(100)
    expect(placeholder.classList.contains('is-hidden')).toBe(true)
    assertAligned()

    handle.close()
    await handle.closed
  })

  it('placeholder 带原图尺寸时保持 min(原图, 舞台) 渲染，占位图与原图重合', async () => {
    const thumbSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#fb0"/></svg>'
    const thumbSrc = `data:image/svg+xml,${encodeURIComponent(thumbSvg)}`
    const { handle, host } = await openPreview({
      images: [{ src: SMALL_IMAGE_SRC, alt: '小图', placeholder: thumbSrc, width: 200, height: 100 }]
    })
    const image = currentImage(host)
    await pollUntil(() => image.complete && image.naturalWidth > 0, 'image did not load')
    const stage = stageOf(image)
    await waitForStageSettled(stage)

    const placeholder = query<HTMLImageElement>(
      host.shadowRoot,
      '.wui-image-preview-slide.is-current .wui-image-preview-placeholder'
    )
    const stageRect = stage.getBoundingClientRect()
    const imageRect = image.getBoundingClientRect()
    const placeholderRect = placeholder.getBoundingClientRect()
    expect(imageRect.width).toBeCloseTo(200, 1)
    expect(imageRect.height).toBeCloseTo(100, 1)
    expect(imageRect.width).toBeLessThan(stageRect.width)
    expect(placeholderRect.width).toBeCloseTo(imageRect.width, 1)
    expect(placeholderRect.height).toBeCloseTo(imageRect.height, 1)

    handle.close()
    await handle.closed
  })

  it('舞台拟合图片：点击 letterbox 留白关闭，点击图片内容不关闭且双击才缩放', async () => {
    const wideSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="100"><rect width="400" height="100" fill="#fb0"/></svg>'
    const wideSrc = `data:image/svg+xml,${encodeURIComponent(wideSvg)}`
    const thumbSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="10"><rect width="40" height="10" fill="#fb0"/></svg>'
    const thumbSrc = `data:image/svg+xml,${encodeURIComponent(thumbSvg)}`
    const options: Partial<ImagePreviewOptions> = {
      images: [{ src: wideSrc, alt: '宽图', placeholder: thumbSrc }]
    }

    const first = await openPreview(options)
    const firstImage = currentImage(first.host)
    await pollUntil(() => firstImage.complete && firstImage.naturalWidth > 0, 'image did not load')
    const firstStage = stageOf(firstImage)
    await waitForStageSettled(firstStage)

    const firstRect = firstStage.getBoundingClientRect()
    const fit = Math.min(firstRect.width / 400, firstRect.height / 100)
    // 前置：4:1 图片在非 4:1 舞台上至少一轴留有 letterbox 空白。
    expect(400 * fit < firstRect.width - 10 || 100 * fit < firstRect.height - 10).toBe(true)
    const letterboxX = firstRect.left + 2
    const letterboxY = firstRect.top + 2
    const letterboxInside =
      Math.abs(letterboxX - (firstRect.left + firstRect.width / 2)) <= (400 * fit) / 2 &&
      Math.abs(letterboxY - (firstRect.top + firstRect.height / 2)) <= (100 * fit) / 2
    expect(letterboxInside).toBe(false)

    firstImage.dispatchEvent(pointer('pointerdown', { pointerType: 'mouse', clientX: letterboxX, clientY: letterboxY }))
    firstImage.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    await first.handle.closed

    const second = await openPreview(options)
    const secondImage = currentImage(second.host)
    await pollUntil(() => secondImage.complete && secondImage.naturalWidth > 0, 'image did not load')
    const secondStage = stageOf(secondImage)
    await waitForStageSettled(secondStage)
    const secondCenter = stageCenter(secondStage)

    secondImage.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 2, clientY: 2 }))
    expect(second.handle.scale).toBe(1)
    secondImage.dispatchEvent(
      pointer('pointerdown', { pointerType: 'mouse', clientX: secondCenter.x, clientY: secondCenter.y })
    )
    secondImage.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    await second.host.updateComplete
    expect(isMounted()).toBe(true)
    secondImage.dispatchEvent(
      new MouseEvent('dblclick', { bubbles: true, clientX: secondCenter.x, clientY: secondCenter.y })
    )
    expect(second.handle.scale).toBeGreaterThan(1)

    second.handle.close()
    await second.handle.closed
  })

  it('舞台拟合图片：平移边界按内容框计算，缩放平移与触摸命中跟随变换', async () => {
    const wideSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="100"><rect width="800" height="100" fill="#fb0"/></svg>'
    const wideSrc = `data:image/svg+xml,${encodeURIComponent(wideSvg)}`
    const thumbSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="10"><rect width="80" height="10" fill="#fb0"/></svg>'
    const thumbSrc = `data:image/svg+xml,${encodeURIComponent(thumbSvg)}`
    const { handle, host } = await openPreview({
      images: [{ src: wideSrc, alt: '宽图', placeholder: thumbSrc }]
    })
    const image = currentImage(host)
    await pollUntil(() => image.complete && image.naturalWidth > 0, 'image did not load')
    const stage = stageOf(image)
    await waitForStageSettled(stage)

    const stageRect = stage.getBoundingClientRect()
    const center = stageCenter(stage)
    const contentHeightAt1x = 100 * Math.min(stageRect.width / 800, stageRect.height / 100)
    const panBoundYAt1x = (stageRect.height - contentHeightAt1x) / 2
    expect(panBoundYAt1x).toBeGreaterThan(40)

    const dragTo = (target: HTMLElement, dx: number, dy: number) => {
      target.dispatchEvent(
        pointer('pointerdown', { pointerType: 'mouse', pointerId: 1, clientX: center.x, clientY: center.y })
      )
      target.dispatchEvent(
        pointer('pointermove', { pointerType: 'mouse', pointerId: 1, clientX: center.x + dx, clientY: center.y + dy })
      )
      target.dispatchEvent(
        pointer('pointerup', { pointerType: 'mouse', pointerId: 1, clientX: center.x + dx, clientY: center.y + dy })
      )
    }
    const translateY = () => {
      const match = /translate3d\([^,]+,\s*([-\d.]+)px/.exec(image.style.transform)
      if (!match) throw new Error(`transform 缺少 translateY：${image.style.transform}`)
      return Number(match[1])
    }

    // 1x 拖到纵向极限：边界应为内容框与舞台的尺寸差一半，而不是舞台级边界。
    dragTo(image, 0, panBoundYAt1x * 4)
    await host.updateComplete
    expect(translateY()).toBeCloseTo(panBoundYAt1x, 1)
    handle.resetZoom()
    await host.updateComplete
    expect(translateY()).toBeCloseTo(0, 1)

    // 放大到 2x 后继续下拖到边界：图片被平移，命中框必须随图片变换。
    handle.zoomIn()
    handle.zoomIn()
    await host.updateComplete
    await waitForSettledLayout([image])
    expect(handle.scale).toBe(2)
    const contentHeightAt2x = contentHeightAt1x * 2
    expect(contentHeightAt2x).toBeLessThan(stageRect.height - 20)
    const letterboxYAt2x = (stageRect.height - contentHeightAt2x) / 2
    dragTo(image, 0, letterboxYAt2x * 4)
    await host.updateComplete
    await waitForSettledLayout([image])
    expect(translateY()).toBeCloseTo(letterboxYAt2x, 1)

    const shiftedContentTop = stageRect.top + letterboxYAt2x * 2
    image.dispatchEvent(
      new MouseEvent('dblclick', { bubbles: true, clientX: center.x, clientY: shiftedContentTop - 5 })
    )
    expect(handle.scale).toBe(2)
    // 2x 平移后内容已铺到底部；底部点只有同时计入 scale 与 offset 才会落在内容框内。
    image.dispatchEvent(
      new MouseEvent('dblclick', { bubbles: true, clientX: center.x, clientY: stageRect.bottom - 10 })
    )
    expect(handle.scale).toBe(1)
    await waitForSettledLayout([image])

    // 触摸：1x 下 letterbox 双轻触不缩放，回到内容中心双轻触才放大。
    const tap = (pointerId: number, clientX: number, clientY: number) => {
      image.dispatchEvent(pointer('pointerdown', { pointerType: 'touch', pointerId, clientX, clientY }))
      image.dispatchEvent(pointer('pointerup', { pointerType: 'touch', pointerId, clientX, clientY }))
    }
    const letterboxTapY = stageRect.top + 5
    tap(21, center.x, letterboxTapY)
    tap(22, center.x, letterboxTapY)
    await host.updateComplete
    expect(handle.scale).toBe(1)
    tap(23, center.x, center.y)
    tap(24, center.x, center.y)
    await host.updateComplete
    expect(handle.scale).toBeGreaterThan(1)

    handle.close()
    await handle.closed
  })

  it('1x 平移后「重置缩放」可用，点击后回到 1x 并重新禁用', async () => {
    // label 走显式覆盖并按设置值定位：内置英文回退可本地化，按字面量定位是假红类。
    const { handle, host } = await openPreview({
      images: SMALL_IMAGES,
      toolbar: true,
      ariaLabels: { resetZoom: '重置缩放' }
    })
    const image = currentImage(host)

    await pollUntil(() => image.complete && image.offsetWidth > 0, 'image did not load')
    const stage = stageOf(image)
    await waitForStageSettled(stage)

    const reset = () => query<HTMLElement>(host.shadowRoot, '[aria-label="重置缩放"]')
    expect(reset().hasAttribute('disabled')).toBe(true)

    stage.dispatchEvent(pointer('pointerdown', { pointerType: 'mouse', clientX: 100, clientY: 100 }))
    await host.updateComplete
    stage.dispatchEvent(pointer('pointermove', { pointerType: 'mouse', clientX: 100_000, clientY: 100_000 }))
    await host.updateComplete

    expect(handle.scale).toBe(1)
    expect(reset().hasAttribute('disabled')).toBe(false)

    stage.dispatchEvent(pointer('pointerup', { pointerType: 'mouse', clientX: 100_000, clientY: 100_000 }))
    await host.updateComplete

    await userEvent.click(reset())
    await host.updateComplete

    expect(handle.scale).toBe(1)
    expect(reset().hasAttribute('disabled')).toBe(true)

    handle.close()
    await handle.closed
  })

  it('放大后连续点击图片不关闭 overlay', async () => {
    const { handle, host } = await openPreview()
    const image = currentImage(host)

    await pollUntil(() => image.complete && image.offsetWidth > 0, 'image did not load')
    handle.zoomIn()
    await host.updateComplete

    for (let attempt = 0; attempt < 3; attempt += 1) {
      await userEvent.click(image)
      await host.updateComplete
      expect(isMounted()).toBe(true)
    }

    handle.close()
    await handle.closed
  })

  it('放大后双击图片仍重置缩放', async () => {
    const { handle, host } = await openPreview()
    const image = currentImage(host)

    await pollUntil(() => image.complete && image.offsetWidth > 0, 'image did not load')
    handle.zoomIn()
    await host.updateComplete
    expect(handle.scale).toBeGreaterThan(1)

    await userEvent.dblClick(image)
    await host.updateComplete
    expect(handle.scale).toBe(1)

    handle.close()
    await handle.closed
  })

  it('toolbar 重置 button 真实点击后回到 1x', async () => {
    const { handle, host } = await openPreview({ toolbar: true, ariaLabels: { resetZoom: '重置缩放' } })

    handle.zoomIn()
    await host.updateComplete
    expect(handle.scale).toBeGreaterThan(1)

    await userEvent.click(query<HTMLElement>(host.shadowRoot, '[aria-label="重置缩放"]'))
    await host.updateComplete
    expect(handle.scale).toBe(1)

    handle.close()
    await handle.closed
  })

  it('toolbar 内 ghost 按钮悬停/按压时收敛玻璃提亮', async () => {
    const { handle, host } = await openPreview({ toolbar: true })
    const readBrightness = (el: HTMLElement) => {
      const filter = getComputedStyle(el).backdropFilter
      const match = /brightness\(([-\d.]+)\)/.exec(filter)
      if (!match) throw new Error(`backdrop-filter 应包含可解析的 brightness：${filter}`)
      return Number(match[1])
    }

    try {
      const toolbar = query<HTMLElement>(host.shadowRoot, '.wui-image-preview-toolbar')
      const button = query<HTMLElement>(toolbar, 'web-ui-button:not([disabled])')
      expect(readBrightness(toolbar)).toBeCloseTo(1.06, 2)

      await userEvent.hover(button)
      expect(readBrightness(toolbar)).toBeCloseTo(1.06 * 0.943, 3)

      await userEvent.pointer([{ target: button, keys: '[MouseLeft>]' }])
      expect(readBrightness(toolbar)).toBeCloseTo(1.06 * 0.943, 3)
      await userEvent.pointer([{ target: button, keys: '[/MouseLeft]' }])

      await userEvent.hover(toolbar)
      expect(readBrightness(toolbar)).toBeCloseTo(1.06, 2)
    } finally {
      handle.close()
      await handle.closed
    }
  })

  it('放大后拖拽平移并释放不关闭 overlay', async () => {
    const { handle, host } = await openPreview()
    const image = currentImage(host)

    await pollUntil(() => image.complete && image.offsetWidth > 0, 'image did not load')
    const stage = stageOf(image)

    handle.zoomIn()
    await host.updateComplete

    stage.dispatchEvent(pointer('pointerdown', { clientX: 400, clientY: 300 }))
    stage.dispatchEvent(pointer('pointermove', { clientX: 300, clientY: 300 }))
    stage.dispatchEvent(pointer('pointerup', { clientX: 300, clientY: 300 }))
    await host.updateComplete

    // 真实浏览器在指针起止于同一元素时会补发 click，拖拽产生的这次不得被当作 backdrop 点击。
    stage.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    await host.updateComplete
    expect(isMounted()).toBe(true)

    handle.close()
    await handle.closed
  })

  it('放大后横向拖拽让位于平移，不切换图片', async () => {
    const { handle, host } = await openPreview({ swipe: true })
    const image = currentImage(host)

    await pollUntil(() => image.complete && image.offsetWidth > 0, 'image did not load')
    const stage = stageOf(image)

    handle.zoomIn()
    await host.updateComplete
    expect(handle.scale).toBeGreaterThan(1)

    stage.dispatchEvent(pointer('pointerdown', { clientX: 400, clientY: 300 }))
    await host.updateComplete
    stage.dispatchEvent(pointer('pointermove', { clientX: 400 - 100_000, clientY: 300 }))
    await host.updateComplete

    stage.dispatchEvent(pointer('pointerup', { clientX: 100, clientY: 300 }))
    await host.updateComplete
    expect(handle.index).toBe(0)

    handle.close()
    await handle.closed
  })

  it('swipe 开启但只有一张图时，横向拖拽不切换图片', async () => {
    const { handle, host } = await openPreview({ swipe: true, images: [SMALL_IMAGES[0]] })
    const image = currentImage(host)

    await pollUntil(() => image.complete && image.offsetWidth > 0, 'image did not load')
    const stage = stageOf(image)
    await waitForStageSettled(stage)

    stage.dispatchEvent(pointer('pointerdown', { clientX: 400, clientY: 300 }))
    await host.updateComplete
    stage.dispatchEvent(pointer('pointermove', { clientX: -100_000, clientY: 300 }))
    await host.updateComplete

    stage.dispatchEvent(pointer('pointerup', { clientX: -100_000, clientY: 300 }))
    await host.updateComplete
    expect(handle.index).toBe(0)

    handle.close()
    await handle.closed
  })

  it('1x + swipe 多图时，纵向拖拽被忽略、横向拖拽仍然切图', async () => {
    const { handle, host } = await openPreview({ swipe: true, images: SMALL_IMAGES })
    const image = currentImage(host)

    await pollUntil(() => image.complete && image.offsetWidth > 0, 'image did not load')
    const stage = stageOf(image)
    await waitForStageSettled(stage)

    stage.dispatchEvent(pointer('pointerdown', { clientX: 400, clientY: 300 }))
    stage.dispatchEvent(pointer('pointermove', { clientX: 400, clientY: 200 }))
    await host.updateComplete
    stage.dispatchEvent(pointer('pointerup', { clientX: 400, clientY: 200 }))
    await host.updateComplete
    await waitForFrame()
    expect(handle.index).toBe(0)

    // 横向拖拽：越过阈值滑入相邻图（swipe 的既有语义不变，提交在滑入过渡后发生）。
    stage.dispatchEvent(pointer('pointerdown', { clientX: 400, clientY: 300, pointerId: 3 }))
    stage.dispatchEvent(pointer('pointermove', { clientX: 200, clientY: 300, pointerId: 3 }))
    stage.dispatchEvent(pointer('pointerup', { clientX: 100, clientY: 300, pointerId: 3 }))
    await pollUntil(() => handle.index === 1, 'swipe did not commit to next image')
    expect(handle.index).toBe(1)

    handle.close()
    await handle.closed
  })

  it('noBackdropClose 时关闭 button 仍可关闭', async () => {
    // label 走显式覆盖并按设置值定位（与 jsdom 套件的 ariaLabels 用例同一政策）。
    const { handle, host } = await openPreview({
      noBackdropClose: true,
      closable: true,
      ariaLabels: { close: '关闭预览' }
    })
    const closeButton = query<HTMLElement>(host.shadowRoot, '[aria-label="关闭预览"]')
    expect(closeButton).not.toBeNull()

    await userEvent.click(closeButton)
    await handle.closed
    expect(isMounted()).toBe(false)
  })

  it('swipe 开启时横向拖拽切换图片', async () => {
    const { handle, host } = await openPreview({ swipe: true })
    const image = currentImage(host)

    await pollUntil(() => image.complete && image.offsetWidth > 0, 'image did not load')
    const stage = stageOf(image)

    stage.dispatchEvent(pointer('pointerdown', { clientX: 400, clientY: 300 }))
    stage.dispatchEvent(pointer('pointermove', { clientX: 200, clientY: 300 }))
    stage.dispatchEvent(pointer('pointerup', { clientX: 100, clientY: 300 }))
    await pollUntil(() => handle.index === 1, 'swipe did not commit to next image')
    expect(handle.index).toBe(1)

    stage.dispatchEvent(pointer('pointerdown', { clientX: 200, clientY: 300, pointerId: 2 }))
    stage.dispatchEvent(pointer('pointermove', { clientX: 380, clientY: 300, pointerId: 2 }))
    stage.dispatchEvent(pointer('pointerup', { clientX: 500, clientY: 300, pointerId: 2 }))
    await pollUntil(() => handle.index === 0, 'swipe did not commit back to previous image')
    expect(handle.index).toBe(0)

    handle.close()
    await handle.closed
  })

  it('swipe 默认关闭时，横向拖拽不切换图片', async () => {
    const { handle, host } = await openPreview({ images: SMALL_IMAGES })
    const image = currentImage(host)

    await pollUntil(() => image.complete && image.offsetWidth > 0, 'image did not load')
    const stage = stageOf(image)
    await waitForStageSettled(stage)

    stage.dispatchEvent(pointer('pointerdown', { clientX: 400, clientY: 300 }))
    await host.updateComplete
    stage.dispatchEvent(pointer('pointermove', { clientX: -100_000, clientY: 300 }))
    await host.updateComplete

    stage.dispatchEvent(pointer('pointerup', { clientX: -100_000, clientY: 300 }))
    await host.updateComplete
    expect(handle.index).toBe(0)

    handle.close()
    await handle.closed
  })

  it('swipe 开启且 loop 关闭时，边界方向的拖拽保持不动', async () => {
    const { handle, host } = await openPreview({ swipe: true, loop: false, index: 0 })
    const image = currentImage(host)

    await pollUntil(() => image.complete && image.offsetWidth > 0, 'image did not load')
    const stage = stageOf(image)

    stage.dispatchEvent(pointer('pointerdown', { clientX: 200, clientY: 300 }))
    stage.dispatchEvent(pointer('pointermove', { clientX: 420, clientY: 300 }))
    stage.dispatchEvent(pointer('pointerup', { clientX: 560, clientY: 300 }))
    await host.updateComplete
    expect(handle.index).toBe(0)

    handle.close()
    await handle.closed
  })

  it('swipe 多图时仅当前图暴露给辅助技术，相邻图对可访问树隐藏', async () => {
    const { handle, host } = await openPreview({ swipe: true })
    const image = currentImage(host)
    await pollUntil(() => image.complete && image.offsetWidth > 0, 'image did not load')

    // class 只作定位器：断言对象是可访问树的暴露面，不是内部 class 名单、
    // 也不是相邻图的几何位置。
    const slides = Array.from(host.shadowRoot?.querySelectorAll<HTMLElement>('.wui-image-preview-slide') ?? [])
    const exposed = slides.filter(slide => slide.getAttribute('aria-hidden') !== 'true')

    expect(exposed).toHaveLength(1)
    expect(exposed[0]!.querySelector('img')?.alt).toBe('图 A')
    expect(handle.index).toBe(0)

    handle.close()
    await handle.closed
  })

  it('swipe loop 首尾环绕：最后一张向左拖，松手滑入首图', async () => {
    const { handle, host } = await openPreview({ swipe: true, index: 2 })
    const image = currentImage(host)
    await pollUntil(() => image.complete && image.offsetWidth > 0, 'image did not load')
    const stage = stageOf(image)
    expect(handle.index).toBe(2)

    stage.dispatchEvent(pointer('pointerdown', { clientX: 400, clientY: 300 }))
    stage.dispatchEvent(pointer('pointermove', { clientX: 220, clientY: 300 }))
    await host.updateComplete
    expect(handle.index).toBe(2)

    stage.dispatchEvent(pointer('pointerup', { clientX: 100, clientY: 300 }))
    await pollUntil(() => handle.index === 0, 'swipe did not wrap to first image')
    expect(handle.index).toBe(0)

    handle.close()
    await handle.closed
  })

  it('swipe 拖拽未松手不提交，松手越过阈值才切图', async () => {
    const { handle, host } = await openPreview({ swipe: true })
    const image = currentImage(host)
    await pollUntil(() => image.complete && image.offsetWidth > 0, 'image did not load')
    const stage = stageOf(image)

    stage.dispatchEvent(pointer('pointerdown', { clientX: 400, clientY: 300 }))
    stage.dispatchEvent(pointer('pointermove', { clientX: 320, clientY: 300 }))
    await host.updateComplete
    expect(handle.index).toBe(0)

    stage.dispatchEvent(pointer('pointermove', { clientX: 150, clientY: 300 }))
    await host.updateComplete
    expect(handle.index).toBe(0)

    stage.dispatchEvent(pointer('pointerup', { clientX: 100, clientY: 300 }))
    await pollUntil(() => handle.index === 1, 'swipe did not commit to next image')

    handle.close()
    await handle.closed
  })

  it('放大后横向拖拽走平移不切图，resetZoom 回到 1x 后 swipe 恢复切图', async () => {
    const { handle, host } = await openPreview({ swipe: true })
    const image = currentImage(host)
    await pollUntil(() => image.complete && image.offsetWidth > 0, 'image did not load')
    const stage = stageOf(image)

    handle.zoomIn()
    await host.updateComplete
    handle.zoomIn()
    await host.updateComplete
    expect(handle.scale).toBeGreaterThan(1)

    stage.dispatchEvent(pointer('pointerdown', { button: 0, clientX: 300, clientY: 300 }))
    stage.dispatchEvent(pointer('pointermove', { clientX: 150, clientY: 300 }))
    await host.updateComplete
    expect(handle.index).toBe(0)
    stage.dispatchEvent(pointer('pointerup', { clientX: 150, clientY: 300 }))
    await host.updateComplete
    expect(handle.index).toBe(0)

    handle.resetZoom()
    await host.updateComplete
    expect(handle.scale).toBe(1)

    stage.dispatchEvent(pointer('pointerdown', { clientX: 400, clientY: 300, pointerId: 2 }))
    stage.dispatchEvent(pointer('pointermove', { clientX: 100, clientY: 300, pointerId: 2 }))
    stage.dispatchEvent(pointer('pointerup', { clientX: 100, clientY: 300, pointerId: 2 }))
    await pollUntil(() => handle.index === 1, 'swipe did not recover after resetting zoom')

    handle.close()
    await handle.closed
  })

  it('swipe 未达阈值释放：弹回原位且不切换图片', async () => {
    const { handle, host } = await openPreview({ swipe: true })
    const image = currentImage(host)
    await pollUntil(() => image.complete && image.offsetWidth > 0, 'image did not load')
    const stage = stageOf(image)

    // 只拖 30px（低于舞台宽度 15% 阈值），松手后弹回原点。
    // 拖拽速度必须确定性低于提交阈值：无时间戳事件的 timeStamp 取构造时刻，速度随
    // 调度间隙漂移，间隙 <~94ms 时会被当作快速轻扫提交切图（CI 实证）。注入慢时间线。
    stage.dispatchEvent(timedPointer('pointerdown', { clientX: 400, clientY: 300, timeStamp: 0 }))
    await host.updateComplete
    stage.dispatchEvent(timedPointer('pointermove', { clientX: 370, clientY: 300, timeStamp: 300 }))
    await host.updateComplete
    stage.dispatchEvent(timedPointer('pointerup', { clientX: 370, clientY: 300, timeStamp: 600 }))

    /*
     * 弹回过渡在松手后的**下一帧**才注册：位移由 Lit 渲染提交，松手同帧读
     * `getAnimations()` 还是 0。先让一帧过去再读 WAAPI，并断言「确实启动了
     * 一条过渡」——否则下面等它收敛就是空转（若把 track 位移直接落位、
     * 不跑过渡，这里会响亮失败）。
     */
    await waitForFrame()
    expect(trackOf(host).getAnimations().length).toBeGreaterThan(0)
    await pollUntil(() => trackOf(host).getAnimations().length === 0, 'swipe bounce-back did not settle')
    expect(handle.index).toBe(0)

    handle.close()
    await handle.closed
  })

  it('快速轻扫（位移低于距离阈值但速度足够）按速度提交切图', async () => {
    const { handle, host } = await openPreview({ swipe: true })
    const image = currentImage(host)
    await pollUntil(() => image.complete && image.offsetWidth > 0, 'image did not load')
    const stage = stageOf(image)
    await waitForStageSettled(stage)

    const threshold = Math.round(stage.clientWidth * 0.15)
    // 位移只有阈值一半：距离不达标，靠 <100ms 内的速度（约 500px/s > 320px/s）提交。
    // 真实触摸事件流可能被合并/延迟稀释（CDP 取证：40px/167ms 被 100ms 速度窗口
    // 低估到 ~164px/s），兜底分支（小距离 + 过半速度）也覆盖该场景。
    const flick = Math.max(16, Math.floor(threshold * 0.5))
    stage.dispatchEvent(timedPointer('pointerdown', { clientX: 400, clientY: 300, timeStamp: 0 }))
    stage.dispatchEvent(timedPointer('pointermove', { clientX: 400 - flick, clientY: 300, timeStamp: 30 }))
    stage.dispatchEvent(timedPointer('pointerup', { clientX: 400 - flick, clientY: 300, timeStamp: 60 }))
    await pollUntil(() => handle.index === 1, 'fast flick did not commit by velocity')
    expect(handle.index).toBe(1)

    handle.close()
    await handle.closed
  })

  it('swipe 距离阈值随舞台宽度按 15% 缩放：不同宽度下越阈提交、未达弹回', async () => {
    try {
      for (const width of [320, 800]) {
        await setViewport(width, 600)
        const { handle, host } = await openPreview({ swipe: true })
        const image = currentImage(host)
        await pollUntil(() => image.complete && image.offsetWidth > 0, 'image did not load')
        const stage = stageOf(image)
        await waitForStageSettled(stage)

        // 舞台宽度只用于换算手势 clientX（驱动，非几何断言）。
        const threshold = Math.round(stage.clientWidth * 0.15)
        const below = Math.max(4, threshold - 8)
        const above = threshold + 8

        stage.dispatchEvent(timedPointer('pointerdown', { clientX: 400, clientY: 300, timeStamp: 0 }))
        stage.dispatchEvent(timedPointer('pointermove', { clientX: 400 - below, clientY: 300, timeStamp: 300 }))
        stage.dispatchEvent(timedPointer('pointerup', { clientX: 400 - below, clientY: 300, timeStamp: 600 }))
        await host.updateComplete
        expect(handle.index).toBe(0)

        stage.dispatchEvent(pointer('pointerdown', { clientX: 400, clientY: 300, pointerId: 2 }))
        stage.dispatchEvent(pointer('pointermove', { clientX: 400 - above, clientY: 300, pointerId: 2 }))
        stage.dispatchEvent(pointer('pointerup', { clientX: 400 - above, clientY: 300, pointerId: 2 }))
        await pollUntil(() => handle.index === 1, `swipe did not commit at ${width}px stage`)

        handle.close()
        await handle.closed
      }
    } finally {
      // 循环中任一断言抛错时也要把视口还回去，否则后续用例带着 320/800px 跑。
      await setViewport(1280, 720)
    }
  })

  /*
   * 进入 pending settle 的驱动路径。先证明 track 已启动过渡，避免下面取消用例
   * 只测到「settle 从未开始」的空集。
   */
  async function startPendingSwipeSettle(options: { fakeSettleTimer?: boolean } = {}) {
    const { handle, host } = await openPreview({ swipe: true })
    const image = currentImage(host)
    await pollUntil(() => image.complete && image.offsetWidth > 0, 'image did not load')
    const stage = stageOf(image)
    await waitForStageSettled(stage)

    if (options.fakeSettleTimer) {
      // 只接管 320ms 兜底 setTimeout，不干预 rAF、CSS 动画和 pollUntil。
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    }
    stage.dispatchEvent(timedPointer('pointerdown', { clientX: 400, clientY: 300, timeStamp: 0 }))
    stage.dispatchEvent(timedPointer('pointermove', { clientX: 100, clientY: 300, timeStamp: 300 }))
    stage.dispatchEvent(timedPointer('pointerup', { clientX: 100, clientY: 300, timeStamp: 600 }))
    await host.updateComplete
    await waitForFrame()

    const track = trackOf(host)
    // 「收尾已启动」由 track 上真实存在的过渡动画承担；stage 的 is-settling 是内部
    // 状态类，不作断言。下面取消用例里「旧收尾已取消」的可观察后果由 goTo 变体的
    // index 稳定性承担（同目标导航的取消本身没有额外的用户可见面）。
    expect(track.getAnimations().length).toBeGreaterThan(0)
    expect(handle.index).toBe(0)
    return { handle, host, image, stage, track }
  }

  // 推进超过 320ms 兜底 timer；给「未取消的旧收尾」留出确定性可失败边界。
  async function advancePastSettleFallback() {
    await vi.advanceTimersByTimeAsync(400)
  }

  it('settle 途中 next() 只前进一张并取消旧收尾', async () => {
    const { handle, host } = await startPendingSwipeSettle({ fakeSettleTimer: true })
    try {
      handle.next()
      await host.updateComplete
      expect(handle.index).toBe(1)

      await advancePastSettleFallback()
      expect(handle.index).toBe(1)
    } finally {
      vi.useRealTimers()
      handle.close()
      await handle.closed
    }
  })

  it('settle 途中 ArrowRight 只前进一张并取消旧收尾', async () => {
    const { handle, host } = await startPendingSwipeSettle({ fakeSettleTimer: true })
    try {
      dialogElement().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
      await host.updateComplete
      expect(handle.index).toBe(1)

      await advancePastSettleFallback()
      expect(handle.index).toBe(1)
    } finally {
      vi.useRealTimers()
      handle.close()
      await handle.closed
    }
  })

  it('goTo(current) 取消带 pending commit 的收尾', async () => {
    const { handle, host } = await startPendingSwipeSettle({ fakeSettleTimer: true })
    try {
      handle.goTo(0)
      await host.updateComplete
      expect(handle.index).toBe(0)

      await advancePastSettleFallback()
      expect(handle.index).toBe(0)
    } finally {
      vi.useRealTimers()
      handle.close()
      await handle.closed
    }
  })

  it('settle 中当前图冒泡的 transform transitionend 不提前提交', async () => {
    const { handle, host, image, track } = await startPendingSwipeSettle()

    image.dispatchEvent(new TransitionEvent('transitionend', { propertyName: 'transform', bubbles: true }))
    await host.updateComplete
    expect(handle.index).toBe(0)
    expect(track.getAnimations().length).toBeGreaterThan(0)

    await pollUntil(() => track.getAnimations().length === 0, 'track settle did not finish naturally')
    expect(handle.index).toBe(1)

    handle.close()
    await handle.closed
  })
})

/*
 * 相对 src 的加载淡入。
 *
 * 缺陷本体：settle 若登记 `image.src` —— 那是 IDL 属性，相对 src 会被解析成绝对 URL；
 * 而 render 侧 `is-loaded` 查的是 `this.images[i].src`（调用方原始串）。相对 src 下两者
 * 永不相等 → `is-loaded` 永不施加 → 图片停在 `opacity: 0`，尽管 img 早已 complete。
 * 表现是「图片加载了但整块空白」，本文件的其余 fixture 全是 data: URI（原始串 == 解析后
 * 串），覆盖不到该形态。
 *
 * 判据只检查当前图是否淡入到 `opacity: 1`。`img.complete` 单独不足以证明 settle 状态已按
 * 原始相对 src 登记并触发 `is-loaded`。
 */
describe('imagePreview 相对 src（浏览器）', () => {
  /**
   * 取 fixture 的**根相对** URL：由本 spec 自身的 URL 解析出路径，dev server 按此
   * 路径直接伺服该 svg。
   *
   * 刻意避开两种会被 vite 内联成 data: URI 的写法（fixture 小于 assetsInlineLimit，
   * 一旦内联就退化成绝对形态、复现不了缺陷）：`import url from './fixtures/…svg'`
   * 与字面量 `new URL('./fixtures/…svg', import.meta.url)`。这里先剥掉 spec URL 上的
   * `?import&browserv=…` 查询串再拼路径，绕开 vite 对该模式的静态重写。
   */
  const relativeSrcOf = (): string => {
    const specPath = import.meta.url.replace(/\?.*$/, '')
    return new URL('fixtures/relative-src.svg', specPath).pathname
  }

  /** 当前图淡入完成后的透明度。 */
  async function currentOpacity(host: LitElement): Promise<number> {
    await pollUntil(() => getComputedStyle(currentImage(host)).opacity === '1', 'the current image never faded in')
    return Number(getComputedStyle(currentImage(host)).opacity)
  }

  it('加载完成后当前图淡入到位', async () => {
    // 前提：确为根相对形态，否则本用例会退化成对绝对 URL 的断言。
    expect(relativeSrcOf().startsWith('/')).toBe(true)

    const handle = imagePreview({ images: [{ src: relativeSrcOf(), alt: '相对 src' }] })
    const host = hostElement()
    await host.updateComplete

    expect(await currentOpacity(host)).toBe(1)

    handle.close()
    await handle.closed
  })

  it('加载失败时同样淡入以回退展示 alt 文案', async () => {
    const handle = imagePreview({ images: [{ src: '/no-such-image-404.png', alt: '缺失图片' }] })
    const host = hostElement()
    await host.updateComplete

    // @error 与 @load 共用 settle 回调，同样要按原始串登记，否则失败态也停在起点。
    expect(await currentOpacity(host)).toBe(1)
    expect(currentImage(host).alt).toBe('缺失图片')

    handle.close()
    await handle.closed
  })
})

describe('imagePreview 键盘焦点陷阱与 dialog aria-label 国际化', () => {
  it('存在工具按钮时 Tab / Shift+Tab 在预览层内部循环，不逃逸到外部按钮', async () => {
    const outside = document.createElement('button')
    outside.textContent = 'Outside'
    document.body.append(outside)
    outside.focus()

    const handle = imagePreview({
      images: [
        { src: IMAGE_SRC, alt: 'First' },
        { src: IMAGE_SRC, alt: 'Second' }
      ],
      nav: true,
      toolbar: true,
      closable: true
    })
    const host = hostElement()
    await host.updateComplete
    const dialog = query<HTMLDialogElement>(host.shadowRoot, 'dialog')
    const buttons = [...dialog.querySelectorAll<HTMLElement>('web-ui-button:not([disabled])')]
    expect(buttons.length).toBeGreaterThan(1)

    const last = buttons.at(-1)!
    last.focus()
    await userEvent.keyboard('{Tab}')
    expect(host.shadowRoot?.activeElement).toBe(buttons[0])

    await userEvent.keyboard('{Shift>}{Tab}{/Shift}')
    expect(host.shadowRoot?.activeElement).toBe(last)
    expect(document.activeElement).not.toBe(outside)

    handle.close()
    await handle.closed
    outside.remove()
  })

  it('无任何可聚焦子按钮时 Tab 仍被拦截在 dialog 内', async () => {
    const outside = document.createElement('button')
    outside.textContent = 'Outside'
    document.body.append(outside)

    const handle = imagePreview({
      images: [{ src: IMAGE_SRC, alt: 'Only' }],
      nav: false,
      toolbar: false,
      closable: false
    })
    const host = hostElement()
    await host.updateComplete
    const dialog = query<HTMLDialogElement>(host.shadowRoot, 'dialog')

    dialog.focus()
    const tabEvent = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    dialog.dispatchEvent(tabEvent)
    expect(tabEvent.defaultPrevented).toBe(true)
    expect(document.activeElement).not.toBe(outside)

    handle.close()
    await handle.closed
    outside.remove()
  })

  it('ariaLabels.imagePreview 可覆盖 dialog 的默认 aria-label', async () => {
    const handle = imagePreview({
      images: [{ src: IMAGE_SRC, alt: 'Sample' }],
      ariaLabels: { imagePreview: '图片预览' }
    })
    const host = hostElement()
    await host.updateComplete
    const dialog = query<HTMLDialogElement>(host.shadowRoot, 'dialog')
    expect(dialog.getAttribute('aria-label')).toBe('图片预览')

    handle.close()
    await handle.closed
  })

  it('backdrop 具备 blur 虚化效果并随 web-ui-theme 明暗主题切换底色', async () => {
    const readBackdrop = async (appearance: 'light' | 'dark') => {
      const theme = document.createElement('web-ui-theme')
      theme.appearance = appearance
      const trigger = document.createElement('button')
      theme.append(trigger)
      document.body.append(theme)
      await theme.updateComplete

      const handle = imagePreview({ images: [{ src: IMAGE_SRC, alt: 'Sample' }], target: trigger })
      const host = theme.shadowRoot?.querySelector<LitElement>('web-ui-image-preview') ?? hostElement()
      await host.updateComplete
      const backdrop = query<HTMLElement>(host.shadowRoot, '.wui-image-preview-backdrop')
      const style = getComputedStyle(backdrop)
      const result = { bg: style.backgroundColor, filter: style.backdropFilter }

      handle.close()
      await handle.closed
      theme.remove()
      return result
    }

    const light = await readBackdrop('light')
    const dark = await readBackdrop('dark')

    const parseBlur = (value: string) => Number(/blur\(([\d.]+)px\)/.exec(value)?.[1] ?? 0)
    expect(parseBlur(light.filter)).toBeGreaterThan(0)
    expect(parseBlur(dark.filter)).toBeGreaterThan(0)
    expect(light.bg).not.toBe(dark.bg)

    const parseLuminance = (color: string) => {
      const srgb = color.match(/color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/)
      if (srgb) return (Number(srgb[1]) + Number(srgb[2]) + Number(srgb[3])) / 3
      const nums = color
        .match(/[\d.]+/g)
        ?.slice(0, 3)
        .map(Number) ?? [0, 0, 0]
      return (nums[0] + nums[1] + nums[2]) / (3 * 255)
    }
    expect(parseLuminance(light.bg)).toBeGreaterThan(parseLuminance(dark.bg))
  })

  it('placeholder 原图加载完成前居中展示 variant="box" spinner 且 pointer-events: none，原图加载完成后消失', async () => {
    const thumbSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#fb0"/></svg>'
    const thumbSrc = `data:image/svg+xml,${encodeURIComponent(thumbSvg)}`
    const fullSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="#09f"/></svg>'
    const fullSrc = `data:image/svg+xml,${encodeURIComponent(fullSvg)}`

    const handle = imagePreview({
      images: [{ src: fullSrc, alt: '待加载原图', placeholder: thumbSrc }]
    })
    const host = hostElement()
    await host.updateComplete

    const image = currentImage(host)
    const placeholder = query<HTMLImageElement>(
      host.shadowRoot,
      '.wui-image-preview-slide.is-current .wui-image-preview-placeholder'
    )
    // 带 placeholder 时原图加载前即保持 opacity: 1（不设 decoding="async"）叠在占位图上方，
    // 让浏览器流式解码从上到下自然覆盖占位图。
    expect(getComputedStyle(image).opacity).toBe('1')
    expect(image.getAttribute('decoding')).not.toBe('async')
    expect(Number(getComputedStyle(image).zIndex)).toBeGreaterThan(Number(getComputedStyle(placeholder).zIndex))
    expect(getComputedStyle(placeholder).opacity).toBe('1')

    const spinnerBeforeLoad = query<HTMLElement>(
      host.shadowRoot,
      '.wui-image-preview-controls > web-ui-spinner.wui-image-preview-spinner'
    )
    expect(spinnerBeforeLoad.getAttribute('variant')).toBe('box')
    expect(getComputedStyle(spinnerBeforeLoad).pointerEvents).toBe('none')
    const dialogRect = query<HTMLDialogElement>(host.shadowRoot, 'dialog').getBoundingClientRect()
    const spinnerRect = spinnerBeforeLoad.getBoundingClientRect()
    expect(spinnerRect.width).toBeGreaterThan(0)
    expect(spinnerRect.height).toBeGreaterThan(0)
    expect(
      Math.abs((spinnerRect.left + spinnerRect.right) / 2 - (dialogRect.left + dialogRect.right) / 2)
    ).toBeLessThanOrEqual(2)
    expect(
      Math.abs((spinnerRect.top + spinnerRect.bottom) / 2 - (dialogRect.top + dialogRect.bottom) / 2)
    ).toBeLessThanOrEqual(2)

    await pollUntil(() => image.complete && image.naturalWidth > 0, 'image did not load')
    await host.updateComplete
    await pollUntil(
      () => host.shadowRoot?.querySelector('web-ui-spinner.wui-image-preview-spinner') === null,
      '原图加载完成后 spinner 应移除'
    )
    expect(getComputedStyle(placeholder).opacity).toBe('0')

    handle.close()
    await handle.closed
  })
})
