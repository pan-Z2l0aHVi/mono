import { fromAny } from '@total-typescript/shoehorn'
import { describe, expect, it } from 'vite-plus/test'

import { bindScrollableWrap } from '../browser/scrollable-table'

describe('md-to-meta SSR / 纯 Node 环境安全', () => {
  it('在无 DOM 的 Node 环境中调用 bindScrollableWrap 不抛错', () => {
    expect(typeof window).toBe('undefined')
    expect(typeof HTMLElement).toBe('undefined')

    expect(bindScrollableWrap(null)).toBeUndefined()
    expect(bindScrollableWrap(fromAny<Element, unknown>({}))).toBeUndefined()
  })
})
