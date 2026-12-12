import '@/assets/global.css'
import '@greypan/web-ui/components/icon'
import '@greypan/web-ui/components/theme'
import 'virtual:mdm-theme.css'

import type { MetaNode } from '@greypan/md-to-meta'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createApp, h } from 'vue'

import MetaComp from '@/components/meta/index.vue'

/*
 * 深色模式下标题锚点（.mdm-heading-link）不得被 md-to-meta 的深色通用链接规则染成 accent 色。
 *
 * 根因：md-to-meta 生成的深色规则 `web-ui-theme[resolved-appearance='dark'] .mdm-markdown a`
 * 特异性为 (0, 2, 2)，高于原本 `.mdm-markdown .mdm-heading-link` 的 (0, 2, 0)，导致浅色正常继承
 * 标题色、深色反被覆写成蓝色链接色。
 *
 * 通过真实 MetaComp 渲染管线生成标题与正文链接，确保测试夹具与生产 DOM 结构完全一致。
 */
const cleanups: (() => void)[] = []

afterEach(() => {
  while (cleanups.length > 0) {
    cleanups.pop()?.()
  }
  document.body.replaceChildren()
})

const FIXTURE_NODES: readonly MetaNode[] = [
  { label: 'h1', id: 'toast', content: 'Toast' },
  { label: 'p', content: '<a class="body-link" href="#other">Body link</a>' }
]

function mountMarkdownHeading(appearance: 'light' | 'dark'): {
  theme: HTMLElement
  heading: HTMLElement
  link: HTMLAnchorElement
  bodyLink: HTMLAnchorElement
} {
  const theme = document.createElement('web-ui-theme')
  theme.setAttribute('appearance', appearance)
  theme.setAttribute('motion', 'none')
  const container = document.createElement('div')
  container.className = 'mdm-markdown'
  theme.appendChild(container)
  document.body.appendChild(theme)

  const app = createApp({
    render: () => h(MetaComp, { nodes: FIXTURE_NODES, preview: false })
  })
  app.mount(container)
  cleanups.push(() => app.unmount())

  const heading = container.querySelector<HTMLElement>('h1.mdm-heading')!
  const link = container.querySelector<HTMLAnchorElement>('a.mdm-heading-link')!
  const bodyLink = container.querySelector<HTMLAnchorElement>('a.body-link')!
  return { theme, heading, link, bodyLink }
}

describe('Markdown 标题锚点配色（浏览器）', () => {
  it('浅色与深色模式下，标题锚点文字均继承标题文字色而非正文链接 accent 色', async () => {
    for (const appearance of ['light', 'dark'] as const) {
      document.body.replaceChildren()
      const { theme, heading, link, bodyLink } = mountMarkdownHeading(appearance)
      await customElements.whenDefined('web-ui-theme')
      await (theme as unknown as { updateComplete?: Promise<unknown> }).updateComplete

      expect(heading.contains(link)).toBe(true)

      const headingColor = getComputedStyle(heading).color
      const linkColor = getComputedStyle(link).color
      const bodyLinkColor = getComputedStyle(bodyLink).color

      expect(linkColor, `${appearance} 模式下标题链接应继承标题文字色`).toBe(headingColor)
      expect(linkColor, `${appearance} 模式下标题链接不应使用正文链接 accent 色`).not.toBe(bodyLinkColor)
    }
  })
})
