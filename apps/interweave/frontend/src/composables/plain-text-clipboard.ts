/**
 * 「复制为纯文本 / 粘贴为纯文本」的 WebView 侧动作与编辑菜单可用性判定。
 *
 * 选区与插入点只在 WebView 里可见，Go 读不到；剪贴板的系统写入/读取则统一走 Go，
 * 避免 WebView 的 navigator.clipboard 受安全上下文与权限约束。分工因此是：
 * 复制 = 前端取选区 + Go 写剪贴板，粘贴 = Go 读剪贴板 + 前端插入到焦点处。
 */

/** 支持文本编辑与粘贴的 `<input>` type 白名单（排除 checkbox/radio/button/range/file 等）。 */
const TEXT_INPUT_TYPES = new Set(['text', 'search', 'url', 'tel', 'email', 'password', 'number'])

/**
 * 判断元素是否是可以编辑并接受文本输入/粘贴的控件。
 * 排除 `disabled`、`readOnly` 以及非文本型 `<input>`。
 */
export function isEditableElement(element: Element | null): element is HTMLElement {
  if (!(element instanceof HTMLElement)) return false
  if (element instanceof HTMLTextAreaElement) {
    return !element.disabled && !element.readOnly
  }
  if (element instanceof HTMLInputElement) {
    const inputType = (element.type || 'text').toLowerCase()
    return TEXT_INPUT_TYPES.has(inputType) && !element.disabled && !element.readOnly
  }
  return Boolean(element.isContentEditable) || element.matches('[contenteditable="true"], [contenteditable=""]')
}

/**
 * 取当前选区文本。
 *
 * 先看焦点：web-ui 的编辑控件封在自己的 shadow root 里，`document.activeElement` 只会
 * 是 host，必须下钻到 `shadowRoot.activeElement` 才拿得到那个 input/textarea 的选区。
 * 只有焦点不在文本控件上时才退回 `window.getSelection()`（页面正文的选区）。
 */
export function readSelectionText(root: Document = document): string {
  const active = deepestActiveElement(root)
  if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
    try {
      const start = active.selectionStart
      const end = active.selectionEnd
      if (start !== null && end !== null) {
        return active.value.slice(start, end)
      }
    } catch {
      // 部分 input type（如 email/number/checkbox）不支持 selectionStart/selectionEnd。
    }
  }
  return root.getSelection()?.toString() ?? ''
}

/** 沿着 shadow root 的 activeElement 链下钻，拿到真正持有焦点的元素。 */
export function deepestActiveElement(root: Document = document): Element | null {
  let current: Element | null = root.activeElement
  while (current?.shadowRoot?.activeElement) current = current.shadowRoot.activeElement
  return current
}

/**
 * 判断焦点是否落在可编辑元素上。用同一条下钻链：编辑控件封在 web-ui 的 shadow root 里，
 * activeElement 只会是 shadow host，host 上的 closest() 不跨 shadow 边界。
 */
export function hasEditableFocus(root: Document = document): boolean {
  return isEditableElement(deepestActiveElement(root))
}

export interface EditMenuStateSnapshot {
  activeElement: Element | null
  hasEditableFocus: boolean
  /** 是否有任意非空选区（含空白字符，用于原生复制/剪切）。 */
  hasAnySelection: boolean
  /** 是否有去除首尾空白后仍非空的选区（用于「复制为纯文本」）。 */
  hasNonEmptySelection: boolean
  /** 仅对 `contentEditable` 查询 `document.queryCommandEnabled('undo' | 'redo')`。 */
  canUndo: boolean
  canRedo: boolean
}

function queryContentEditableCommand(command: 'undo' | 'redo', root: Document): boolean {
  if (typeof root.queryCommandEnabled !== 'function') return true
  try {
    return root.queryCommandEnabled(command)
  } catch {
    return true
  }
}

/** 采集当前文档的编辑态快照，供顶部菜单与 Windows 自定义顶栏复用。 */
export function captureEditMenuState(root: Document = document): EditMenuStateSnapshot {
  const activeElement = deepestActiveElement(root)
  const editable = isEditableElement(activeElement)
  const selectionText = readSelectionText(root)
  const isContentEditable =
    editable &&
    activeElement.isContentEditable &&
    !(activeElement instanceof HTMLInputElement) &&
    !(activeElement instanceof HTMLTextAreaElement)
  return {
    activeElement,
    hasEditableFocus: editable,
    hasAnySelection: selectionText.length > 0,
    hasNonEmptySelection: selectionText.trim().length > 0,
    // WebView2 对原生 <input>/<textarea> 常把 queryCommandEnabled('undo'/'redo') 误报为 false，
    // 因此仅对 contentEditable 查询该 API；普通输入框聚焦且可编辑时保持可用。
    canUndo: editable ? (isContentEditable ? queryContentEditableCommand('undo', root) : true) : false,
    canRedo: editable ? (isContentEditable ? queryContentEditableCommand('redo', root) : true) : false
  }
}

/** 统一计算编辑类菜单项（7 个 Role + 2 个纯文本命令）的禁用态，避免 Windows 自定义顶栏与 Go 快照裂脑。 */
export function computeEditDisabledMap(snapshot: EditMenuStateSnapshot): Record<string, boolean> {
  return {
    undo: !snapshot.hasEditableFocus || !snapshot.canUndo,
    redo: !snapshot.hasEditableFocus || !snapshot.canRedo,
    cut: !snapshot.hasEditableFocus || !snapshot.hasAnySelection,
    copy: !snapshot.hasAnySelection,
    'copy-as-plain-text': !snapshot.hasNonEmptySelection,
    paste: !snapshot.hasEditableFocus,
    'paste-as-plain-text': !snapshot.hasEditableFocus,
    delete: !snapshot.hasEditableFocus,
    'select-all': false
  }
}

/**
 * 把文本插到当前焦点处。只在 hasEditableFocus 为真时调用：
 * execCommand('insertText') 在没有可编辑目标时会静默失败，那是「什么都没发生」，
 * 调用方需要提前给出提示。
 *
 * 用 execCommand 而不是 ClipboardEvent 合成：合成事件需要 DataTransfer 写入权限，
 * 而 execCommand 的 insertText 仍被 Chromium / WebKit 支持，且会正常进入 undo 栈。
 */
export function insertTextAtFocus(text: string, root: Document = document): boolean {
  if (!hasEditableFocus(root)) return false
  return root.execCommand('insertText', false, text)
}
