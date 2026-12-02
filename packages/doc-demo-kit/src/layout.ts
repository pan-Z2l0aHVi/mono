/**
 * 文档正文容器的共享版式：三端同一套左右 gutter 与底部留白。
 *
 * `xl:pr-(--demo-content-end-gutter)` 只登记类名，具体值由宿主用
 * `contentEndGutter()` 写到该自定义属性上（侧栏宽度是运行时状态）。
 */
export const DOC_CONTENT_CLASS = 'p-3 pb-12 sm:px-6 sm:pb-16 md:px-8 lg:px-16 xl:pr-(--demo-content-end-gutter)'

/** 宽屏右侧留白镜像侧栏的一半，再叠加与左侧一致的 4rem 正文 gutter。 */
export function contentEndGutter(sidebarWidth: string, navCollapsed: boolean): string {
  return `calc(${navCollapsed ? '60px' : sidebarWidth} / 2 + 4rem)`
}

/** 吸顶 header 52px + 20px 呼吸间距：标题 hash 落点与 CSS scroll-margin-top 同值。 */
export const DOC_HEADING_SCROLL_MARGIN = 72

/**
 * 标题左侧 permalink 图标的级别：h1–h6 都有，非标题节点返回 null。
 *
 * 图标本身来自 `@greypan/web-ui/icons` 的生成资产（coolicons:heading-1-bulk … 6-bulk）；
 * 这里只集中 label→level 判定，具体图标与级别的对应关系仍由各宿主维护。
 */
export function headingMarkLevel(label: string): 1 | 2 | 3 | 4 | 5 | 6 | null {
  const level = Number(label.slice(1))
  return level === 1 || level === 2 || level === 3 || level === 4 || level === 5 || level === 6 ? level : null
}
