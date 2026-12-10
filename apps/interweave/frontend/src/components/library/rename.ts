import type { ComponentPublicInstance } from 'vue'

export type NameEditorRef = (element: Element | ComponentPublicInstance | null) => void

export const DRAWER_TITLE_EDITOR_KEY = '__drawer-title__'

/**
 * 归一化重命名编辑器输入值：去除首尾空白，空串回退至原标题，并同步回写编辑器以消除展示残留。
 */
export function normalizeRenameTitle(editor: { value: string }, fallbackTitle: string): string {
  const nextTitle = editor.value.trim() || fallbackTitle
  if (editor.value !== nextTitle) editor.value = nextTitle
  return nextTitle
}

/**
 * 乐观改名协调器：提交瞬间先写入新标题，避免退出编辑态后在异步落库前闪回旧名称；
 * 按资源 ID 维护单调序号与最近已落库基线，防止连续改名乱序完成时旧请求覆盖或误回滚新结果，
 * 同时在最新请求结束后清理全部状态避免 Map 泄漏。
 */
export function createOptimisticRename<TResult>() {
  const latestSeq = new Map<string, number>()
  const committedSeq = new Map<string, number>()
  const committedTitle = new Map<string, string>()

  return async function commitRename(options: {
    id: string
    previousTitle: string
    nextTitle: string
    applyTitle: (title: string) => void
    persist: () => Promise<TResult>
    onSuccess: (result: TResult) => void
  }): Promise<void> {
    if (!latestSeq.has(options.id)) {
      committedTitle.set(options.id, options.previousTitle)
    }
    const seq = (latestSeq.get(options.id) ?? 0) + 1
    latestSeq.set(options.id, seq)
    options.applyTitle(options.nextTitle)

    try {
      const result = await options.persist()
      if (latestSeq.has(options.id) && seq >= (committedSeq.get(options.id) ?? 0)) {
        committedSeq.set(options.id, seq)
        committedTitle.set(options.id, options.nextTitle)
      }
      if (latestSeq.get(options.id) === seq) {
        options.onSuccess(result)
      }
    } catch {
      if (latestSeq.get(options.id) === seq) {
        options.applyTitle(committedTitle.get(options.id) ?? options.previousTitle)
      }
    } finally {
      if (latestSeq.get(options.id) === seq) {
        latestSeq.delete(options.id)
        committedSeq.delete(options.id)
        committedTitle.delete(options.id)
      }
    }
  }
}
