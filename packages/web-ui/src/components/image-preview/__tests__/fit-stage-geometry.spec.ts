import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import { defineImagePreviewInteraction, type ImagePreviewInteractionAdapter } from '../interaction-controller'

const STAGE_WIDTH = 1280
const STAGE_HEIGHT = 720

function createHarness() {
  const stage = document.createElement('div')
  Object.defineProperty(stage, 'clientWidth', { configurable: true, value: STAGE_WIDTH })
  Object.defineProperty(stage, 'clientHeight', { configurable: true, value: STAGE_HEIGHT })
  stage.getBoundingClientRect = () => fromPartial<DOMRect>({ width: STAGE_WIDTH, height: STAGE_HEIGHT })

  const image = document.createElement('img')
  image.classList.add('is-fit-stage')
  Object.defineProperty(image, 'offsetWidth', { configurable: true, value: STAGE_WIDTH })
  Object.defineProperty(image, 'offsetHeight', { configurable: true, value: STAGE_HEIGHT })
  let naturalWidth = 0
  let naturalHeight = 0
  Object.defineProperty(image, 'naturalWidth', { configurable: true, get: () => naturalWidth })
  Object.defineProperty(image, 'naturalHeight', { configurable: true, get: () => naturalHeight })
  stage.appendChild(image)
  document.body.appendChild(stage)

  const adapter: ImagePreviewInteractionAdapter = {
    isOpen: () => true,
    getDialog: () => null,
    getStage: () => stage,
    getCurrentImage: () => image,
    getItems: () => [{ src: 'data:image/svg+xml,<svg/>', placeholder: 'data:image/svg+xml,<svg/>' }],
    isLooping: () => false,
    isSwipeEnabled: () => false,
    isBackdropCloseEnabled: () => false,
    requestClose: () => {},
    onViewChange: () => {}
  }
  const controller = defineImagePreviewInteraction().make(adapter)
  controller.configure(0)
  stage.addEventListener('pointerdown', controller.handlePointerDown)

  return {
    controller,
    setNaturalSize: (width: number, height: number) => {
      naturalWidth = width
      naturalHeight = height
    }
  }
}

function dispatchDrag(target: HTMLElement, pointerId: number, startY: number, endY: number) {
  const init = { bubbles: true, cancelable: true, button: 0, pointerId, isPrimary: true, pointerType: 'mouse' }
  target.dispatchEvent(new PointerEvent('pointerdown', { ...init, clientX: 640, clientY: startY }))
  target.dispatchEvent(new PointerEvent('pointermove', { ...init, clientX: 640, clientY: endY }))
  target.dispatchEvent(new PointerEvent('pointerup', { ...init, clientX: 640, clientY: endY }))
}

afterEach(() => document.body.replaceChildren())

describe('image-preview fit-stage 平移边界', () => {
  it('原图未加载完成时边界收敛为 0；加载后按内容框而不是舞台盒计算', () => {
    const { controller, setNaturalSize } = createHarness()
    const image = document.querySelector('img')
    if (!image) throw new Error('测试夹具失败：找不到 img')

    controller.zoomIn()
    controller.zoomIn()
    expect(controller.view.scale).toBe(2)

    // 未加载时 naturalWidth=0：若用舞台盒兜底，2x 下允许 360px 纵向偏移。
    dispatchDrag(image, 1, 360, 36_000)
    expect(controller.view.offsetY).toBe(0)

    // 800×100 原图在 1280×720 舞台 contain 后高 160px；2x 下边界为 (720 - 320) / 2 = 200px。
    setNaturalSize(800, 100)
    dispatchDrag(image, 2, 360, 36_000)
    expect(controller.view.offsetY).toBeCloseTo(200, 5)
  })
})
