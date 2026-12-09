import type { MetaNode } from '@greypan/md-to-meta'
import { describe, expect, it } from 'vite-plus/test'

import { resolveReadmeLinks } from '../content/readme'

const MARKER = '<span aria-hidden="true">↗</span>'

describe('README 链接', () => {
  it('将嵌套节点中的相对链接指向文档源，并为源文件链接补外链语义', () => {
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
      `<a href="https://example.com/repo/docs/button.md" target="_blank" rel="noopener noreferrer">Button ${MARKER}</a> <a href="https://example.com">External</a>`
    )
    expect(nodes[0]?.children?.[0]?.content).toContain('href="./docs/button.md"')
  })

  it('重复应用不会叠加外链属性或标识', () => {
    const nodes: MetaNode[] = [{ label: 'p', content: '<a href="./docs/button.md">Button</a>' }]
    const once = resolveReadmeLinks(nodes, 'https://example.com/repo')
    const twice = resolveReadmeLinks(once, 'https://example.com/repo')
    expect(twice).toEqual(once)

    const content = twice[0]?.content ?? ''
    expect(content.match(/target="_blank"/g)).toHaveLength(1)
    expect(content.match(/rel="noopener noreferrer"/g)).toHaveLength(1)
    expect(content.match(/↗/g)).toHaveLength(1)
  })

  it('不会把 data-href / data-target / data-rel 误认为真实属性', () => {
    const nodes: MetaNode[] = [
      {
        label: 'p',
        content: '<a href="./docs/button.md" data-href="legacy" data-target="x" data-rel="y">Button</a>'
      }
    ]
    const result = resolveReadmeLinks(nodes, 'https://example.com/repo')
    expect(result[0]?.content).toBe(
      `<a href="https://example.com/repo/docs/button.md" data-href="legacy" data-target="x" data-rel="y" target="_blank" rel="noopener noreferrer">Button ${MARKER}</a>`
    )
  })

  it('已有 rel 时合并 noopener noreferrer，而不是整体跳过', () => {
    const nodes: MetaNode[] = [{ label: 'p', content: '<a href="./docs/button.md" rel="nofollow">Button</a>' }]
    const result = resolveReadmeLinks(nodes, 'https://example.com/repo')
    expect(result[0]?.content).toBe(
      `<a href="https://example.com/repo/docs/button.md" rel="nofollow noopener noreferrer" target="_blank">Button ${MARKER}</a>`
    )
    expect(resolveReadmeLinks(result, 'https://example.com/repo')).toEqual(result)
  })

  it('单引号或无引号的 rel 也能合并，不产生重复属性', () => {
    const nodes: MetaNode[] = [
      { label: 'p', content: `<a href="./a.md" rel='nofollow'>A</a>` },
      { label: 'p', content: '<a href="./b.md" rel=nofollow>B</a>' }
    ]
    const result = resolveReadmeLinks(nodes, 'https://example.com/repo')
    for (const [index, name] of ['a', 'b'].entries()) {
      const content = result[index]?.content ?? ''
      expect(content).toBe(
        `<a href="https://example.com/repo/${name}.md" rel="nofollow noopener noreferrer" target="_blank">${name.toUpperCase()} ${MARKER}</a>`
      )
      expect(content.match(/rel=/g)).toHaveLength(1)
    }
  })

  it('非 http(s) 基址只改写路径，不补外链语义', () => {
    const nodes: MetaNode[] = [{ label: 'p', content: '<a href="./docs/button.md">Button</a>' }]
    const result = resolveReadmeLinks(nodes, '../repo/')
    expect(result[0]?.content).toBe('<a href="../repo/docs/button.md">Button</a>')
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

  it('将链接图片的相对 src 与 href 一起解析到仓库位置', () => {
    const nodes: MetaNode[] = [{ label: 'img', src: './docs/preview.jpg', alt: 'overview', href: './docs/button.md' }]
    const result = resolveReadmeLinks(nodes, 'https://github.com/pan-Z2l0aHVi/mono/blob/main/packages/web-ui')
    expect(result[0]).toEqual({
      label: 'img',
      src: 'https://github.com/pan-Z2l0aHVi/mono/blob/main/packages/web-ui/docs/preview.jpg?raw=1',
      alt: 'overview',
      href: 'https://github.com/pan-Z2l0aHVi/mono/blob/main/packages/web-ui/docs/button.md'
    })
    expect(nodes[0]?.href).toBe('./docs/button.md')
  })
})
