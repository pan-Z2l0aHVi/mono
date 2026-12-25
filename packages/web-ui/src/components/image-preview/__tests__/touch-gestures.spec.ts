import { afterEach, describe, expect, it } from 'vite-plus/test'

import type { TestableElement } from '@/shared/test-utils'

import { imagePreview } from '..'
import { defineImagePreviewInteraction } from '../interaction-controller'

afterEach(() => {
  document.body.replaceChildren()
})

function pointer(type: string, init: PointerEventInit): PointerEvent {
  return new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerType: 'touch',
    isPrimary: true,
    button: 0,
    ...init
  })
}

function createControllerHarness(stage: HTMLElement, img: HTMLImageElement) {
  return defineImagePreviewInteraction().make({
    isOpen: () => true,
    getDialog: () => null,
    getStage: () => stage,
    getCurrentImage: () => img,
    getItems: () => [{ src: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7' }],
    isLooping: () => false,
    isSwipeEnabled: () => false,
    isBackdropCloseEnabled: () => false,
    requestClose: () => {},
    onViewChange: () => {}
  })
}

describe('image-preview touch double-tap & iOS gesture interception', () => {
  it('single-finger touch double-tap toggles zoom and dedupes trailing synthetic dblclick', () => {
    const stage = document.createElement('div')
    const img = document.createElement('img')
    stage.appendChild(img)
    document.body.appendChild(stage)

    let now = 1000
    const origNow = performance.now.bind(performance)
    performance.now = () => now

    const controller = createControllerHarness(stage, img)
    controller.configure(0)
    stage.addEventListener('pointerdown', controller.handlePointerDown)
    stage.addEventListener('dblclick', controller.handleDoubleClick)

    try {
      // First tap on image
      img.dispatchEvent(pointer('pointerdown', { pointerId: 1, clientX: 100, clientY: 100 }))
      window.dispatchEvent(pointer('pointerup', { pointerId: 1, clientX: 100, clientY: 100 }))
      expect(controller.view.scale).toBe(1)

      // Second tap within 300ms and 24px
      now = 1200
      img.dispatchEvent(pointer('pointerdown', { pointerId: 2, clientX: 108, clientY: 104 }))
      window.dispatchEvent(pointer('pointerup', { pointerId: 2, clientX: 108, clientY: 104 }))
      expect(controller.view.scale).toBe(2)

      // Trailing synthetic dblclick within 400ms must be ignored
      now = 1250
      img.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))
      expect(controller.view.scale).toBe(2)

      // Another double-tap after window toggles back to 1
      now = 1700
      img.dispatchEvent(pointer('pointerdown', { pointerId: 3, clientX: 100, clientY: 100 }))
      window.dispatchEvent(pointer('pointerup', { pointerId: 3, clientX: 100, clientY: 100 }))

      now = 1850
      img.dispatchEvent(pointer('pointerdown', { pointerId: 4, clientX: 102, clientY: 102 }))
      window.dispatchEvent(pointer('pointerup', { pointerId: 4, clientX: 102, clientY: 102 }))
      expect(controller.view.scale).toBe(1)
    } finally {
      controller.destroy()
      performance.now = origNow
    }
  })

  it('dragging cancels double-tap detection', () => {
    const stage = document.createElement('div')
    const img = document.createElement('img')
    stage.appendChild(img)
    document.body.appendChild(stage)

    let now = 2000
    const origNow = performance.now.bind(performance)
    performance.now = () => now

    const controller = createControllerHarness(stage, img)
    controller.configure(0)

    try {
      stage.addEventListener('pointerdown', controller.handlePointerDown)

      // First tap
      img.dispatchEvent(pointer('pointerdown', { pointerId: 1, clientX: 100, clientY: 100 }))
      window.dispatchEvent(pointer('pointerup', { pointerId: 1, clientX: 100, clientY: 100 }))

      // Intervening drag must clear pending first tap
      now = 2100
      img.dispatchEvent(pointer('pointerdown', { pointerId: 2, clientX: 100, clientY: 100 }))
      window.dispatchEvent(pointer('pointermove', { pointerId: 2, clientX: 160, clientY: 100 }))
      window.dispatchEvent(pointer('pointerup', { pointerId: 2, clientX: 160, clientY: 100 }))
      expect(controller.view.scale).toBe(1)

      // Tap still within 300ms & 24px of first tap must NOT zoom (since drag cleared first tap)
      now = 2200
      img.dispatchEvent(pointer('pointerdown', { pointerId: 3, clientX: 100, clientY: 100 }))
      window.dispatchEvent(pointer('pointerup', { pointerId: 3, clientX: 100, clientY: 100 }))
      expect(controller.view.scale).toBe(1)

      // Subsequent tap within 300ms pairs with tap #3 and zooms to 2x
      now = 2320
      img.dispatchEvent(pointer('pointerdown', { pointerId: 4, clientX: 102, clientY: 102 }))
      window.dispatchEvent(pointer('pointerup', { pointerId: 4, clientX: 102, clientY: 102 }))
      expect(controller.view.scale).toBe(2)
    } finally {
      controller.destroy()
      performance.now = origNow
    }
  })

  it('prevents default on synthetic iOS gesture* events on stage while open and unbinds on close', async () => {
    const handle = imagePreview({
      images: [{ src: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7' }]
    })
    try {
      const overlayRoot = document.querySelector<HTMLElement>('[data-wui-overlay-root]')?.shadowRoot
      const preview =
        overlayRoot?.querySelector<TestableElement>('web-ui-image-preview') ??
        document.querySelector<TestableElement>('web-ui-image-preview')
      expect(preview).toBeTruthy()
      await preview!.updateComplete

      const stage = preview!.shadowRoot?.querySelector<HTMLElement>('.wui-image-preview-stage')
      expect(stage).toBeTruthy()

      for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
        const event = new Event(type, { bubbles: true, cancelable: true })
        stage!.dispatchEvent(event)
        expect(event.defaultPrevented, `${type} should be prevented while open`).toBe(true)
      }

      handle.close()
      await preview!.updateComplete

      for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
        const event = new Event(type, { bubbles: true, cancelable: true })
        stage!.dispatchEvent(event)
        expect(event.defaultPrevented, `${type} should not be prevented after close`).toBe(false)
      }
    } finally {
      handle.close()
    }
  })
})
