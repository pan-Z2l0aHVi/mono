import { describe, expect, it } from 'vite-plus/test'

import { clusterEnds } from '..'

const ZWJ = '\u200D'
const ACUTE = 'e\u0301'
const PARTY = '\u{1F389}'
const FAMILY = `\u{1F468}${ZWJ}\u{1F469}${ZWJ}\u{1F467}`

describe('clusterEnds', () => {
  it('空串没有簇', () => {
    expect(clusterEnds('')).toEqual([])
  })

  it('代理对不拆开', () => {
    // PARTY 占 2 个 UTF-16 单元，但只是 1 个簇
    expect(clusterEnds(`a${PARTY}b`)).toEqual([1, 3, 4])
  })

  it('组合符不与其基字符分开', () => {
    expect(clusterEnds(`${ACUTE}x`)).toEqual([2, 3])
  })

  it('ZWJ 序列算一个簇', () => {
    expect(clusterEnds(`${FAMILY}!`)).toEqual([8, 9])
  })
})
