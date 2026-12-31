import { describe, expect, it } from 'vite-plus/test'

import { splitNumericSegments } from '../components/numeric-segments'

describe('splitNumericSegments（rich-text-editor 本地副本）', () => {
  it('切分整数、小数、比值、时间、日期与混合文案，保持与宿主 MonoDigits 同构', () => {
    expect(splitNumericSegments('')).toEqual([])
    expect(splitNumericSegments('确认导入')).toEqual([{ text: '确认导入', numeric: false }])
    expect(splitNumericSegments('3 / 20')).toEqual([{ text: '3 / 20', numeric: true }])
    expect(splitNumericSegments('今天下午 3:31')).toEqual([
      { text: '今天下午 ', numeric: false },
      { text: '3:31', numeric: true }
    ])
    expect(splitNumericSegments('2026-01-15')).toEqual([{ text: '2026-01-15', numeric: true }])
    expect(splitNumericSegments('已检查 1,234.5 项')).toEqual([
      { text: '已检查 ', numeric: false },
      { text: '1,234.5', numeric: true },
      { text: ' 项', numeric: false }
    ])
    expect(splitNumericSegments('检测到 2 类扩展 Markdown 语法')).toEqual([
      { text: '检测到 ', numeric: false },
      { text: '2', numeric: true },
      { text: ' 类扩展 Markdown 语法', numeric: false }
    ])
  })
})
