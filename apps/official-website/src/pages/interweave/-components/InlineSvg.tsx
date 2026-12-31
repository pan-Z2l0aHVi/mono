export interface InlineSvgProps {
  markup: string
  className?: string
}

/**
 * 渲染以 `?raw` 引入的本地 SVG 资产。
 *
 * 保持真实 DOM 内联而不是 `<img src>`：这些图形使用 `currentColor`、`var(--site-*)`
 * 主题变量，并且不额外发请求；资产本身放在独立 `.svg` 文件中维护。
 */
export function InlineSvg({ markup, className = 'inline-flex' }: InlineSvgProps) {
  return <span className={className} aria-hidden="true" dangerouslySetInnerHTML={{ __html: markup }} />
}
