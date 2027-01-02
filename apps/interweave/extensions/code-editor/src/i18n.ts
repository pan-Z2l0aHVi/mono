export type ExtensionLocale = 'zh-CN' | 'en'

const ZH_CN_MESSAGES = {
  placeholder: '开始输入代码…',
  ariaLabel: '代码编辑器',
  loading: '正在加载代码…',
  readonly: '只读',
  reload: '重新加载',
  retry: '重试',
  fileUnavailable: '本地文件当前不可用，无法编辑。',
  conflictPaused: '文件已被外部修改，自动保存已暂停。',
  saveTooLarge: '文件内容超过 512KB 上限，无法自动保存',
  autoSaveFailed: '自动保存失败：{0}'
} as const

export type MessageKey = keyof typeof ZH_CN_MESSAGES

const EN_MESSAGES: Record<MessageKey, string> = {
  placeholder: 'Start typing code…',
  ariaLabel: 'Code editor',
  loading: 'Loading code…',
  readonly: 'Read-only',
  reload: 'Reload',
  retry: 'Retry',
  fileUnavailable: 'Local file is currently unavailable for editing.',
  conflictPaused: 'The file was modified externally; auto-save has been paused.',
  saveTooLarge: 'File exceeds the 512KB limit and cannot be auto-saved',
  autoSaveFailed: 'Auto-save failed: {0}'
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
