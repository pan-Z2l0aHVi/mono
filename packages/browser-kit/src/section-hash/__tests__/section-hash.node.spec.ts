import { describe, expect, it } from 'vite-plus/test'

import {
  createSectionHashController,
  decodeHashId,
  DEFAULT_SECTION_SELECTOR,
  encodeHashFragment,
  resolveActiveSectionId
} from '../index'

describe('section-hash (node / SSR)', () => {
  it('纯函数在 Node 环境正常工作', () => {
    expect(DEFAULT_SECTION_SELECTOR).toBe('h1[id], h2[id], h3[id]')
    expect(decodeHashId('#section-18')).toBe('section-18')
    expect(decodeHashId('#%E4%B8%AD%E6%96%87')).toBe('中文')
    expect(decodeHashId('#%E0%A4%A')).toBe('%E0%A4%A')
    expect(encodeHashFragment('中文 标题')).toBe('#%E4%B8%AD%E6%96%87%20%E6%A0%87%E9%A2%98')

    expect(
      resolveActiveSectionId({
        sections: [],
        scrollTop: 100,
        maxScrollTop: 1000,
        activationLine: 88
      })
    ).toBeUndefined()

    expect(
      resolveActiveSectionId({
        sections: [
          { id: 'intro', top: 40 },
          { id: 'usage', top: 500 }
        ],
        scrollTop: 0,
        maxScrollTop: 1000,
        activationLine: 88
      })
    ).toBeNull()

    expect(
      resolveActiveSectionId({
        sections: [
          { id: 'intro', top: -200 },
          { id: 'usage', top: 60 },
          { id: 'api', top: 420 }
        ],
        scrollTop: 260,
        maxScrollTop: 1000,
        activationLine: 88
      })
    ).toBe('usage')

    expect(
      resolveActiveSectionId({
        sections: [
          { id: 'intro', top: -800 },
          { id: 'api', top: 300 }
        ],
        scrollTop: 1000,
        maxScrollTop: 1000,
        activationLine: 88
      })
    ).toBe('api')
  })

  it('控制器在无 window/document 的 SSR 环境下安全空操作', () => {
    const controller = createSectionHashController()
    expect(() => {
      controller.start()
      controller.syncRoute({ force: true, restoreHash: true })
      controller.flush()
      controller.stop()
    }).not.toThrow()
    expect(controller.getActiveSectionId()).toBeNull()
  })
})
