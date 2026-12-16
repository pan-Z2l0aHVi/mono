/**
 * 取一个必须存在的元素，缺失时抛出带选择器的错误。
 *
 * `root` 接受 `null` / `undefined`，`el.shadowRoot` 可以直接传。
 */
export function query<T extends Element = Element>(root: ParentNode | null | undefined, selector: string): T {
  const el = root?.querySelector<T>(selector)
  if (!el) throw new Error(`query("${selector}") 未找到元素`)
  return el
}

/**
 * 按 `ariaDialogLabel` DOM 属性（回退 `aria-dialog-label` attribute）查找弹窗或抽屉。
 */
export function findByAriaDialogLabel<T extends HTMLElement = HTMLElement>(
  root: ParentNode,
  tag: 'web-ui-dialog' | 'web-ui-drawer',
  label: string
): T | undefined {
  return [...root.querySelectorAll<T & { ariaDialogLabel?: string }>(tag)].find(
    el => (el.ariaDialogLabel ?? el.getAttribute('aria-dialog-label')) === label
  )
}
