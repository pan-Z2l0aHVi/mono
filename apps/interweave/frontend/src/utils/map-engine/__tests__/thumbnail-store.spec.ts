// @vitest-environment jsdom
import { fromAny } from '@total-typescript/shoehorn'
import { describe, expect, it } from 'vite-plus/test'

import { createMapThumbnailStore } from '../thumbnail-store'

const CF_ORIGIN = 'https://cdn.greypan.com'
const CF_BASE = `${CF_ORIGIN}/cdn-cgi/image/width=480,quality=95,format=webp/interweave/samples/a.webp`

class FakeImage {
  src = ''
  crossOrigin: string | null = null
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
}

function asImage(value: FakeImage): HTMLImageElement {
  return fromAny<HTMLImageElement, unknown>(value)
}

function createFakeImages() {
  const images: FakeImage[] = []
  return {
    images,
    createImage: () => {
      const image = new FakeImage()
      images.push(image)
      return asImage(image)
    }
  }
}

function cfBase(file: string): string {
  return CF_BASE.replace('a.webp', file)
}

describe('map thumbnail store', () => {
  it('同一帧内为共享 baseUrl 聚合最大需求档位，只发一次请求', () => {
    const fake = createFakeImages()
    const store = createMapThumbnailStore({ createImage: fake.createImage, dpr: 1 })

    store.beginFrame()
    expect(store.getOrRequest(CF_BASE, 100)).toBeNull()
    expect(store.getOrRequest(CF_BASE, 400)).toBeNull()
    store.flush()

    expect(fake.images).toHaveLength(1)
    expect(fake.images[0]?.src).toBe(
      `${CF_ORIGIN}/cdn-cgi/image/width=480,quality=95,format=webp/interweave/samples/a.webp`
    )
    expect(fake.images[0]?.crossOrigin).toBe('anonymous')
  })

  it('旧档位请求晚到不会覆盖新档位图片，回缩放时复用已完成的旧档位', () => {
    const fake = createFakeImages()
    const store = createMapThumbnailStore({ createImage: fake.createImage, dpr: 1 })

    store.beginFrame()
    store.getOrRequest(CF_BASE, 400)
    store.flush()
    const oldImage = fake.images[0]!

    store.beginFrame()
    store.getOrRequest(CF_BASE, 1600)
    store.flush()
    const newImage = fake.images[1]!
    expect(newImage.src).toContain('/width=1600,quality=95,format=webp/')

    newImage.onload?.()
    oldImage.onload?.()

    store.beginFrame()
    expect(store.getOrRequest(CF_BASE, 1600)).toBe(asImage(newImage))
    expect(store.getOrRequest(CF_BASE, 1600)).not.toBe(asImage(oldImage))

    store.beginFrame()
    store.getOrRequest(CF_BASE, 400)
    store.flush()
    expect(fake.images).toHaveLength(2)

    store.beginFrame()
    expect(store.getOrRequest(CF_BASE, 400)).toBe(asImage(oldImage))
  })

  it('回访旧项会刷新 LRU 顺序，且总缓存有界', () => {
    const fake = createFakeImages()
    const store = createMapThumbnailStore({ createImage: fake.createImage, maxEntries: 2, dpr: 1 })
    const backend = '/resource-thumbnail/shared'
    const baseA = cfBase('a.webp')
    const baseB = cfBase('b.webp')
    const baseC = cfBase('c.webp')

    store.beginFrame()
    store.getOrRequest(baseA, 400)
    store.getOrRequest(baseB, 400)
    store.flush()
    expect(fake.images).toHaveLength(2)

    store.beginFrame()
    store.getOrRequest(baseA, 400)
    store.flush()
    expect(fake.images).toHaveLength(2)

    store.beginFrame()
    store.getOrRequest(baseC, 400)
    store.flush()
    expect(fake.images).toHaveLength(3)

    store.beginFrame()
    store.getOrRequest(baseA, 400)
    store.flush()
    expect(fake.images).toHaveLength(3)

    store.beginFrame()
    store.getOrRequest(baseB, 400)
    store.flush()
    expect(fake.images).toHaveLength(4)

    store.beginFrame()
    store.getOrRequest(backend, 400)
    store.flush()
    expect(fake.images).toHaveLength(5)
    expect(fake.images[4]?.src).toBe('/resource-thumbnail/shared?size=640')
  })

  it('淘汰最新变体时清理该 baseUrl 的旧图和迟滞档位', () => {
    const fake = createFakeImages()
    const store = createMapThumbnailStore({ createImage: fake.createImage, maxEntries: 1, dpr: 1 })
    const baseA = cfBase('a.webp')
    const baseB = cfBase('b.webp')

    store.beginFrame()
    store.getOrRequest(baseA, 600)
    store.flush()
    const oldImage = fake.images[0]!
    expect(oldImage.src).toContain('/width=640,quality=95,format=webp/')
    oldImage.onload?.()

    store.beginFrame()
    store.getOrRequest(baseB, 400)
    store.flush()
    expect(fake.images).toHaveLength(2)
    const bImage = fake.images[1]!
    bImage.onload?.()

    store.beginFrame()
    expect(store.getOrRequest(baseA, 300)).toBeNull()
    store.flush()
    expect(fake.images[2]?.src).toContain('/width=320,quality=95,format=webp/')

    store.beginFrame()
    expect(store.getOrRequest(baseB, 400)).toBeNull()
  })

  it('同一 baseUrl 档位切换保留迟滞：边界内不降档，降到阈值以下才换档', () => {
    const fake = createFakeImages()
    const store = createMapThumbnailStore({ createImage: fake.createImage, dpr: 1 })

    store.beginFrame()
    store.getOrRequest(CF_BASE, 600)
    store.flush()
    expect(fake.images[0]?.src).toContain('/width=640,quality=95,format=webp/')

    store.beginFrame()
    store.getOrRequest(CF_BASE, 440)
    store.flush()
    expect(fake.images[1]?.src).toContain('/width=480,quality=95,format=webp/')

    store.beginFrame()
    store.getOrRequest(CF_BASE, 300)
    store.flush()
    expect(fake.images).toHaveLength(2)

    store.beginFrame()
    store.getOrRequest(CF_BASE, 280)
    store.flush()
    expect(fake.images[2]?.src).toContain('/width=320,quality=95,format=webp/')
  })

  it('reset 后忽略旧 epoch 的迟到回调并清空档位迟滞', () => {
    const fake = createFakeImages()
    const store = createMapThumbnailStore({ createImage: fake.createImage, dpr: 1 })
    store.beginFrame()
    store.getOrRequest(CF_BASE, 400)
    store.flush()
    const oldImage = fake.images[0]!
    store.reset()

    store.beginFrame()
    expect(store.getOrRequest(CF_BASE, 100)).toBeNull()
    store.flush()
    expect(fake.images[1]?.src).toContain('/width=160,quality=95,format=webp/')
    oldImage.onload?.()
    store.beginFrame()
    expect(store.getOrRequest(CF_BASE, 100)).toBeNull()
  })
})
