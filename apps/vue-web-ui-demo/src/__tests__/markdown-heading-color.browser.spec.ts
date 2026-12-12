import '@/assets/global.css'
import '@greypan/web-ui'
import 'virtual:mdm-theme.css'

import { afterEach, describe, expect, it } from 'vite-plus/test'

/*
 * 深色模式下标题锚点（.mdm-heading-link）不得被 md-to-meta 的深色通用链接规则染成 accent 色。
 *
 * 根因：md-to-meta 生成的深色规则 `web-ui-theme[resolved-appearance='dark'] .mdm-markdown a`
 * 特异性为 (0, 2, 2)，高于原本 `.mdm-markdown .mdm-heading-link` 的 (0, 2, 0)，导致浅色正常继承
 * 标题色、深色反被覆写成蓝色链接色。
 */
afterEach(() => {
  document.body.replaceChildren()
})

function mountMarkdownHeading(appearance: 'light' | 'dark'): {
  heading: HTMLElement
  link: HTMLAnchorElement
  bodyLink: HTMLAnchorElement
} {
  const theme = document.createElement('web-ui-theme')
  theme.setAttribute('appearance', appearance)
  theme.setAttribute('motion', 'none')
  theme.innerHTML = `
    <div class="mdm-markdown">
      <h1 class="mdm-heading">
        <a class="mdm-heading-link" href="#toast">Toast</a>
      </h1>
      <p><a class="body-link" href="#other">Body link</a></p>
    </div>
  `
  document.body.appendChild(theme)
  const heading = theme.querySelector<HTMLElement>('h1.mdm-heading')!
  const link = theme.querySelector<HTMLAnchorElement>('a.mdm-heading-link')!
  const bodyLink = theme.querySelector<HTMLAnchorElement>('a.body-link')!
  return { heading, link, bodyLink }
}

describe('Markdown 标题锚点配色（浏览器）', () => {
  it('浅色与深色模式下，标题锚点文字均继承标题文字色而非正文链接 accent 色', async () => {
    for (const appearance of ['light', 'dark'] as const) {
      document.body.replaceChildren()
      const { heading, link, bodyLink } = mountMarkdownHeading(appearance)
      const theme = document.querySelector('web-ui-theme')!
      await customElements.whenDefined('web-ui-theme')
      await (theme as unknown as { updateComplete?: Promise<unknown> }).updateComplete

      const headingColor = getComputedStyle(heading).color
      const linkColor = getComputedStyle(link).color
      const bodyLinkColor = getComputedStyle(bodyLink).color

      expect(linkColor, `${appearance} 模式下标题链接应继承标题文字色`).toBe(headingColor)
      expect(linkColor, `${appearance} 模式下标题链接不应使用正文链接 accent 色`).not.toBe(bodyLinkColor)
    }
  })
})
