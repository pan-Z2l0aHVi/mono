// @vitest-environment jsdom
import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick } from 'vue'

import GalleryCardVideoOverlay from '../components/gallery-card-video-overlay/index.vue'

let cleanup: (() => void) | null = null

afterEach(() => {
  cleanup?.()
  cleanup = null
})

describe('GalleryCardVideoOverlay 悬停时间提示', () => {
  it('scrub 目标时间提示显示目标时间且不使用 font-mono', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({
      render: () => h(GalleryCardVideoOverlay, { active: true, src: '', effectiveDurationMs: 60000 })
    })
    app.mount(host)
    cleanup = () => {
      app.unmount()
      host.remove()
    }
    await nextTick()

    const track = host.querySelector<HTMLElement>('.cursor-ew-resize')
    expect(track).not.toBeNull()
    vi.spyOn(track!, 'getBoundingClientRect').mockReturnValue(
      fromPartial<DOMRect>({ left: 0, top: 0, right: 100, bottom: 24, width: 100, height: 24, x: 0, y: 0 })
    )
    track!.dispatchEvent(new MouseEvent('pointerenter', { clientX: 50, bubbles: true }))
    await nextTick()

    const tooltip = [...host.querySelectorAll<HTMLElement>('div')].find(
      node => node.textContent?.trim() === '00:30' && node.classList.contains('tabular-nums')
    )
    expect(tooltip).toBeDefined()
    expect(tooltip?.textContent?.trim()).toBe('00:30')
    expect(tooltip?.classList.contains('tabular-nums')).toBe(true)
    expect(tooltip?.classList.contains('font-mono')).toBe(false)
  })
})
