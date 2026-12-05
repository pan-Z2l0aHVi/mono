/**
 * 两栏资源对话框共用的表面与队列几何。滚动区域的内边距给焦点环留出空间。
 *
 * 首行顶部收紧：行自带的 py-2 顶距是行间节奏的一部分，但首行上方没有分隔线，
 * 它就是纯空白带。首行 pt 收到 6px——这是首行操作按钮与缩略图按钮键盘焦点环
 * （offset 2 + width 3 = 5px）在滚动容器内不被裁切的余量下限（与 dialog `.desc`
 * 的 6px 约定一致）。行内操作按钮统一 24px 后，标题行 24px + 地址行 16px = 40px
 * 恰好等于缩略图高度，items-start 下文本块上下沿与缩略图自然对齐。
 */
export const resourceDialogColumnClass = 'grid min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)] gap-2.5'
export const resourceDialogQueueClass =
  'h-full min-h-0 overflow-y-auto rounded-[18px] bg-white [--app-scrollbar-padding-axis:12px] dark:bg-(--wui-color-surface-raised) [&_li:first-child>[data-dialog-row]]:pt-[6px]'
export const resourceDialogEmptyClass =
  'grid h-full min-h-0 place-items-center rounded-[18px] bg-white dark:bg-(--wui-color-surface-raised)'
export const resourceDialogRowClass =
  "relative flex min-w-0 items-start justify-between gap-4 px-2.5 py-2 after:absolute after:inset-x-2.5 after:bottom-0 after:h-px after:bg-(--interweave-divider) after:content-['']"
export const resourceDialogScrollbarFocusClass =
  '[&_[data-overlayscrollbars-viewport]:focus-visible]:outline-3 [&_[data-overlayscrollbars-viewport]:focus-visible]:outline-offset-2 [&_[data-overlayscrollbars-viewport]:focus-visible]:outline-(--wui-color-focus-ring,rgb(0_136_255/0.4))'
