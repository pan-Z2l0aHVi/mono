import { computed, inject, type ComputedRef, type InjectionKey } from 'vue'

export type ExtensionLocale = 'zh-CN' | 'en'

const ZH_CN_MESSAGES = {
  // General & actions
  close: '关闭',
  cancel: '取消',
  save: '保存',
  retry: '重试',
  reload: '重新加载',
  insert: '插入',
  content: '内容',

  // Preview shell & errors
  editorAriaLabel: '富文本编辑器',
  editorPlaceholder: '开始输入内容，或输入 / 插入块…',
  loadingDocument: '正在加载文档…',
  retryLoad: '重试加载',
  fileTooLarge: '文件超过 512KB 上限，无法在编辑器中打开',
  saveTooLarge: '文件内容超过 512KB 上限，无法自动保存',
  conflictPaused: '文件已被外部修改，自动保存已暂停',
  fileUnavailable: '当前文件不可用，无法打开编辑',
  readFailedWithDetail: '加载文件失败：{0}',
  readFailed: '加载文件失败',
  saveFailedWithDetail: '自动保存失败：{0}',
  saveFailed: '自动保存失败',

  // Lossy syntax kinds
  lossyFrontmatter: 'Frontmatter 元数据',
  lossyImage: '图片语法',
  lossyHtmlComment: 'HTML 注释',
  lossyFootnote: '脚注',
  lossyReferenceLink: '引用式链接',
  lossyIndentedCode: '缩进代码块',
  lossySetextHeading: 'Setext 下划线标题',
  lossyAutolink: '尖括号自动链接',
  lossyTableBr: '表格内换行标签',
  lossyTableAlignment: '表格列对齐',
  lossyRawHtml: '原始 HTML 标签',
  lossyWcExtraAttrs: '自定义组件未声明属性',
  lossyWcNestedHtml: '自定义组件嵌套 HTML',

  // Confirm dialogs
  unlockTitle: '检测到未完全建模的 Markdown 语法',
  unlockMessage: '继续使用富文本编辑保存可能会改写或简化以下语法：\n{0}\n\n确认要解锁并继续编辑吗？',
  unlockFindingItem: '• {0}（{1} 处）',
  reloadFileTitle: '重新加载文件',
  reloadFileMessage: '当前存在未保存的修改，重新加载将丢弃本地未保存更改，确认继续吗？',

  // FloatingStatusPill
  protectedHint: '检测到 {0} 类扩展 Markdown 语法，当前为只读保护',
  continueEditing: '继续编辑',
  readonly: '只读',
  saving: '正在保存…',

  // Block types (shared across BlockGutter, FloatingToolbar, SlashCommandMenu)
  blockParagraph: '正文',
  blockParagraphFull: '正文段落',
  blockH1: '标题 1',
  blockH1Full: '一级标题',
  blockH2: '标题 2',
  blockH2Full: '二级标题',
  blockH3: '标题 3',
  blockH3Full: '三级标题',
  blockBullet: '无序列表',
  blockNumber: '有序列表',
  blockCheck: '待办清单',
  blockQuote: '引用',
  blockQuoteFull: '引用块',
  blockCode: '代码块',
  blockTable: '表格 (3×3)',
  blockImage: '图片',
  blockHr: '分隔线',
  blockCustomComponent: '自定义组件 <{0}>',
  plainText: '普通文本',

  // BlockGutter
  insertNewBlockBelow: '在下方插入新块',
  dragOrOpenBlockMenu: '拖拽排序或打开块菜单',
  blockActionsMenu: '块操作菜单',
  turnInto: '转换为',
  insertBlockBelow: '在下方插入块',
  moveBlockUp: '上移一块',
  moveBlockDown: '下移一块',
  duplicateBlock: '复制当前块',
  deleteBlock: '删除当前块',

  // ChecklistControls
  uncheckTodo: '取消勾选待办事项',
  checkTodo: '勾选待办事项',

  // FloatingToolbar
  formattingToolbar: '选区格式工具栏',
  changeBlockType: '切换块类型',
  bold: '加粗',
  italic: '斜体',
  strikethrough: '删除线',
  inlineCode: '行内代码',
  textColorAndBg: '文字颜色与背景色',
  textColor: '文字颜色',
  bgColor: '背景色',
  link: '链接',
  linkPlaceholder: '输入 https:// 链接地址',
  linkUrl: '链接地址',
  applyLink: '确认链接',
  removeLink: '移除链接',
  colorDefault: '默认',
  colorGray: '灰色',
  colorBrown: '棕色',
  colorOrange: '橙色',
  colorYellow: '黄色',
  colorGreen: '绿色',
  colorBlue: '蓝色',
  colorPurple: '紫色',
  colorRed: '红色',
  bgNone: '无背景',
  bgGray: '灰色背景',
  bgBrown: '棕色背景',
  bgOrange: '橙色背景',
  bgYellow: '黄色背景',
  bgGreen: '绿色背景',
  bgBlue: '蓝色背景',
  bgPurple: '紫色背景',
  bgRed: '红色背景',

  // SlashCommandMenu
  insertBlockMenu: '插入块命令菜单',
  insertImage: '插入图片',
  imageUrlPlaceholder: '输入图片 URL 或 data:image/...',
  imageUrl: '图片地址',
  imageAltPlaceholder: '可选：图片说明（alt）',
  imageAlt: '图片说明',
  imageUrlError: '请输入有效的 http(s) 图片地址',

  // TableControls
  tableRowActions: '表格行操作（可拖拽排序）',
  insertRowAbove: '在上方插入行',
  insertRowBelow: '在下方插入行',
  moveRowUp: '上移一行',
  moveRowDown: '下移一行',
  deleteRow: '删除该行',
  deleteTable: '删除表格',
  tableColActions: '表格列操作（可拖拽排序）',
  insertColLeft: '在左侧插入列',
  insertColRight: '在右侧插入列',
  moveColLeft: '左移一列',
  moveColRight: '右移一列',
  deleteCol: '删除该列',

  // WebComponentEditPopover
  editCustomComponent: '编辑自定义组件',

  // ImageNode
  imageToolbar: '图片排版工具栏',
  imageResizeLeft: '向左拖拽调整图片宽度',
  imageResizeRight: '向右拖拽调整图片宽度',
  alignLeft: '左对齐',
  alignLeftShort: '左',
  alignCenter: '居中',
  alignCenterShort: '中',
  alignRight: '右对齐',
  alignRightShort: '右',
  width50: '宽度 50%',
  width75: '宽度 75%',
  widthAuto100: '自适应 100%',
  deleteImage: '删除图片',
  deleteImageShort: '删除'
} as const

export type MessageKey = keyof typeof ZH_CN_MESSAGES

const EN_MESSAGES: Record<MessageKey, string> = {
  close: 'Close',
  cancel: 'Cancel',
  save: 'Save',
  retry: 'Retry',
  reload: 'Reload',
  insert: 'Insert',
  content: 'Content',

  editorAriaLabel: 'Rich Text Editor',
  editorPlaceholder: 'Start typing, or press / to insert a block…',
  loadingDocument: 'Loading document…',
  retryLoad: 'Retry loading',
  fileTooLarge: 'File exceeds the 512KB limit and cannot be opened in the editor',
  saveTooLarge: 'File exceeds the 512KB limit and cannot be auto-saved',
  conflictPaused: 'File modified externally; auto-save paused',
  fileUnavailable: 'This file is unavailable and cannot be edited',
  readFailedWithDetail: 'Failed to load file: {0}',
  readFailed: 'Failed to load file',
  saveFailedWithDetail: 'Auto-save failed: {0}',
  saveFailed: 'Auto-save failed',

  lossyFrontmatter: 'Frontmatter metadata',
  lossyImage: 'Image syntax',
  lossyHtmlComment: 'HTML comments',
  lossyFootnote: 'Footnotes',
  lossyReferenceLink: 'Reference-style links',
  lossyIndentedCode: 'Indented code blocks',
  lossySetextHeading: 'Setext underlined headings',
  lossyAutolink: 'Angle-bracket autolinks',
  lossyTableBr: 'Line-break tags inside tables',
  lossyTableAlignment: 'Table column alignment',
  lossyRawHtml: 'Raw HTML tags',
  lossyWcExtraAttrs: 'Undeclared custom component attributes',
  lossyWcNestedHtml: 'Nested HTML in custom components',

  unlockTitle: 'Partially unsupported Markdown syntax detected',
  unlockMessage:
    'Saving in the rich text editor may rewrite or simplify the following syntax:\n{0}\n\nUnlock and continue editing?',
  unlockFindingItem: '• {0} ({1})',
  reloadFileTitle: 'Reload file',
  reloadFileMessage: 'You have unsaved changes. Reloading will discard them. Continue?',

  protectedHint: 'Detected {0} extended Markdown syntax type(s); read-only protection active',
  continueEditing: 'Continue editing',
  readonly: 'Read-only',
  saving: 'Saving…',

  blockParagraph: 'Text',
  blockParagraphFull: 'Paragraph',
  blockH1: 'Heading 1',
  blockH1Full: 'Heading 1',
  blockH2: 'Heading 2',
  blockH2Full: 'Heading 2',
  blockH3: 'Heading 3',
  blockH3Full: 'Heading 3',
  blockBullet: 'Bulleted list',
  blockNumber: 'Numbered list',
  blockCheck: 'To-do list',
  blockQuote: 'Quote',
  blockQuoteFull: 'Blockquote',
  blockCode: 'Code block',
  blockTable: 'Table (3×3)',
  blockImage: 'Image',
  blockHr: 'Divider',
  blockCustomComponent: 'Custom component <{0}>',
  plainText: 'Plain text',

  insertNewBlockBelow: 'Insert new block below',
  dragOrOpenBlockMenu: 'Drag to reorder or open block menu',
  blockActionsMenu: 'Block actions menu',
  turnInto: 'Turn into',
  insertBlockBelow: 'Insert block below',
  moveBlockUp: 'Move up',
  moveBlockDown: 'Move down',
  duplicateBlock: 'Duplicate block',
  deleteBlock: 'Delete block',

  uncheckTodo: 'Uncheck to-do item',
  checkTodo: 'Check to-do item',

  formattingToolbar: 'Selection formatting toolbar',
  changeBlockType: 'Change block type',
  bold: 'Bold',
  italic: 'Italic',
  strikethrough: 'Strikethrough',
  inlineCode: 'Inline code',
  textColorAndBg: 'Text color & background',
  textColor: 'Text color',
  bgColor: 'Background color',
  link: 'Link',
  linkPlaceholder: 'Enter https:// URL',
  linkUrl: 'Link URL',
  applyLink: 'Apply link',
  removeLink: 'Remove link',
  colorDefault: 'Default',
  colorGray: 'Gray',
  colorBrown: 'Brown',
  colorOrange: 'Orange',
  colorYellow: 'Yellow',
  colorGreen: 'Green',
  colorBlue: 'Blue',
  colorPurple: 'Purple',
  colorRed: 'Red',
  bgNone: 'No background',
  bgGray: 'Gray background',
  bgBrown: 'Brown background',
  bgOrange: 'Orange background',
  bgYellow: 'Yellow background',
  bgGreen: 'Green background',
  bgBlue: 'Blue background',
  bgPurple: 'Purple background',
  bgRed: 'Red background',

  insertBlockMenu: 'Insert block command menu',
  insertImage: 'Insert image',
  imageUrlPlaceholder: 'Enter image URL or data:image/...',
  imageUrl: 'Image URL',
  imageAltPlaceholder: 'Optional: image description (alt)',
  imageAlt: 'Image description',
  imageUrlError: 'Please enter a valid http(s) image URL',

  tableRowActions: 'Table row actions (drag to reorder)',
  insertRowAbove: 'Insert row above',
  insertRowBelow: 'Insert row below',
  moveRowUp: 'Move row up',
  moveRowDown: 'Move row down',
  deleteRow: 'Delete row',
  deleteTable: 'Delete table',
  tableColActions: 'Table column actions (drag to reorder)',
  insertColLeft: 'Insert column left',
  insertColRight: 'Insert column right',
  moveColLeft: 'Move column left',
  moveColRight: 'Move column right',
  deleteCol: 'Delete column',

  editCustomComponent: 'Edit custom component',

  imageToolbar: 'Image layout toolbar',
  imageResizeLeft: 'Drag left to resize image width',
  imageResizeRight: 'Drag right to resize image width',
  alignLeft: 'Align left',
  alignLeftShort: 'L',
  alignCenter: 'Align center',
  alignCenterShort: 'C',
  alignRight: 'Align right',
  alignRightShort: 'R',
  width50: 'Width 50%',
  width75: 'Width 75%',
  widthAuto100: 'Auto 100%',
  deleteImage: 'Delete image',
  deleteImageShort: 'Delete'
}

const MESSAGES: Record<ExtensionLocale, Record<MessageKey, string>> = {
  'zh-CN': ZH_CN_MESSAGES,
  en: EN_MESSAGES
}

export function resolveLocale(locale?: string | null): ExtensionLocale {
  return locale?.toLowerCase().startsWith('en') ? 'en' : 'zh-CN'
}

export function translate(
  locale: string | null | undefined,
  key: MessageKey,
  params?: ReadonlyArray<string | number>
): string {
  const dict = MESSAGES[resolveLocale(locale)]
  let text = dict[key] ?? ZH_CN_MESSAGES[key]
  if (params) {
    params.forEach((value, index) => {
      text = text.replaceAll(`{${index}}`, String(value))
    })
  }
  return text
}

export const RTE_LOCALE_KEY: InjectionKey<ComputedRef<ExtensionLocale>> = Symbol('iw-rte-locale')

export function useRteI18n() {
  const fallback = computed<ExtensionLocale>(() => 'zh-CN')
  const locale = inject(RTE_LOCALE_KEY, fallback)
  const t = (key: MessageKey, params?: ReadonlyArray<string | number>) => translate(locale.value, key, params)
  return { locale, t }
}
