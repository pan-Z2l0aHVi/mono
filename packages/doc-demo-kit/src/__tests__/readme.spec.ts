import type { MetaNode } from '@greypan/md-to-meta'
import { describe, expect, it } from 'vite-plus/test'

import { resolveReadmeLinks } from '../readme'

describe('README 链接', () => {
  it('将嵌套节点中的相对链接指向文档源，保留外部链接和原始数据', () => {
    const nodes: MetaNode[] = [
      {
        label: 'ul',
        children: [
          { label: 'li', content: '<a href="./docs/button.md">Button</a> <a href="https://example.com">External</a>' }
        ]
      }
    ]
    const result = resolveReadmeLinks(nodes, 'https://example.com/repo')
    expect(result[0]?.children?.[0]?.content).toBe(
      '<a href="https://example.com/repo/docs/button.md">Button</a> <a href="https://example.com">External</a>'
    )
    expect(nodes[0]?.children?.[0]?.content).toContain('href="./docs/button.md"')
  })

  it('将相对图片路径解析到仓库原始地址，保留外部图片地址', () => {
    const nodes: MetaNode[] = [
      { label: 'img', src: './docs/preview.jpg', alt: 'overview' },
      { label: 'img', src: 'https://example.com/logo.png', alt: 'logo' }
    ]
    const ghResult = resolveReadmeLinks(nodes, 'https://github.com/pan-Z2l0aHVi/mono/blob/main/packages/web-ui')
    expect(ghResult[0]?.src).toBe(
      'https://github.com/pan-Z2l0aHVi/mono/blob/main/packages/web-ui/docs/preview.jpg?raw=1'
    )
    expect(ghResult[1]?.src).toBe('https://example.com/logo.png')

    const customResult = resolveReadmeLinks(nodes, 'https://example.com/repo/')
    expect(customResult[0]?.src).toBe('https://example.com/repo/docs/preview.jpg')
    expect(nodes[0]?.src).toBe('./docs/preview.jpg')
  })
})
