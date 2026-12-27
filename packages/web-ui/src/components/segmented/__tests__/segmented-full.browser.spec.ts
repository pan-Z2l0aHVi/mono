import '@/components/segmented'
import '@/components/segmented-trigger'

import { afterEach, describe, expect, it } from 'vite-plus/test'

import type { WebUiSegmented } from '@/components/segmented'
import type { WebUiSegmentedTrigger } from '@/components/segmented-trigger'

async function nextFrame() {
  await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
}

describe('web-ui-segmented full prop (browser)', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('fills container width and gives triggers equal width regardless of label length', async () => {
    const container = document.createElement('div')
    container.style.width = '300px'

    const segmented = document.createElement('web-ui-segmented') as WebUiSegmented
    segmented.full = true
    segmented.variant = 'raised'
    segmented.value = 'short'
    segmented.setAttribute('aria-label', 'Equal width segmented')

    const labels = [
      ['short', 'A'],
      ['medium', 'Medium'],
      ['long', 'Much Longer Option']
    ] as const
    const triggers: WebUiSegmentedTrigger[] = []
    for (const [value, text] of labels) {
      const trigger = document.createElement('web-ui-segmented-trigger') as WebUiSegmentedTrigger
      trigger.value = value
      trigger.textContent = text
      triggers.push(trigger)
      segmented.append(trigger)
    }

    container.append(segmented)
    document.body.append(container)

    await segmented.updateComplete
    await Promise.all(triggers.map(t => t.updateComplete))
    await nextFrame()
    await nextFrame()

    const containerRect = container.getBoundingClientRect()
    const segRect = segmented.getBoundingClientRect()
    expect(Math.abs(segRect.width - containerRect.width)).toBeLessThanOrEqual(1)

    const widths = triggers.map(t => t.getBoundingClientRect().width)
    expect(Math.abs(widths[0] - widths[1])).toBeLessThanOrEqual(1)
    expect(Math.abs(widths[1] - widths[2])).toBeLessThanOrEqual(1)

    const indicator = segmented.shadowRoot?.querySelector<HTMLElement>('.wui-segmented-indicator')
    if (!indicator) throw new Error('expected indicator element')
    expect(Math.abs(indicator.getBoundingClientRect().width - widths[0])).toBeLessThanOrEqual(1)

    // Switch value and verify indicator moves and matches new equal-width trigger
    segmented.value = 'long'
    await segmented.updateComplete
    await nextFrame()
    await nextFrame()
    const longRect = triggers[2].getBoundingClientRect()
    const indicatorLeft = Number.parseFloat(segmented.style.getPropertyValue('--indicator-left'))
    const indicatorWidth = Number.parseFloat(segmented.style.getPropertyValue('--indicator-width'))
    expect(Math.abs(indicatorWidth - longRect.width)).toBeLessThanOrEqual(1)
    expect(Math.abs(indicatorLeft - (longRect.left - segRect.left))).toBeLessThanOrEqual(1)
  })

  it('re-measures indicator when toggling full dynamically and keeps content-fit when full is false', async () => {
    const container = document.createElement('div')
    container.style.width = '360px'

    const segmented = document.createElement('web-ui-segmented') as WebUiSegmented
    segmented.value = 'a'
    segmented.setAttribute('aria-label', 'Dynamic full segmented')

    const t1 = document.createElement('web-ui-segmented-trigger') as WebUiSegmentedTrigger
    t1.value = 'a'
    t1.textContent = 'A'
    const t2 = document.createElement('web-ui-segmented-trigger') as WebUiSegmentedTrigger
    t2.value = 'b'
    t2.textContent = 'Very Long Label'
    segmented.append(t1, t2)
    container.append(segmented)
    document.body.append(container)

    await segmented.updateComplete
    await Promise.all([t1.updateComplete, t2.updateComplete])
    await nextFrame()
    await nextFrame()

    // Non-full: shorter label should be narrower than longer label, and segmented narrower than container
    expect(t1.getBoundingClientRect().width).toBeLessThan(t2.getBoundingClientRect().width)
    expect(segmented.getBoundingClientRect().width).toBeLessThan(container.getBoundingClientRect().width)

    // Enable full dynamically
    segmented.full = true
    await segmented.updateComplete
    await nextFrame()
    await nextFrame()

    expect(
      Math.abs(segmented.getBoundingClientRect().width - container.getBoundingClientRect().width)
    ).toBeLessThanOrEqual(1)
    expect(Math.abs(t1.getBoundingClientRect().width - t2.getBoundingClientRect().width)).toBeLessThanOrEqual(1)
    const indicatorWidth = Number.parseFloat(segmented.style.getPropertyValue('--indicator-width'))
    expect(Math.abs(indicatorWidth - t1.getBoundingClientRect().width)).toBeLessThanOrEqual(1)
  })
})
