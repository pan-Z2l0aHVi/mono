import '@greypan/web-ui'

import { radixIconsReset } from '@greypan/icons/radix-icons'
import { EXTENSION_THEME_TOKENS, type ExtensionHost } from '@greypan/interweave-extension-sdk'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick, ref } from 'vue'

import documentEditorManifest from '../../manifest.json'
import PlainTextEditor from '../preview.vue'

function makeHost(overrides: Partial<ExtensionHost> = {}): ExtensionHost {
  const controller = new AbortController()
  return {
    context: {
      slot: 'preview',
      locale: 'zh-CN',
      resource: {
        id: 'res-1',
        sourceId: 'src-1',
        title: 'notes.txt',
        path: '/tmp/notes.txt',
        mediaUrl: '/media/notes.txt',
        available: true
      }
    },
    fs: {
      readText: vi.fn<ExtensionHost['fs']['readText']>(async () => ({
        content: 'Initial line\n',
        revision: 'rev-1',
        lineEnding: '\n',
        hasBOM: false
      })),
      writeText: vi.fn<ExtensionHost['fs']['writeText']>(async () => ({
        revision: 'rev-2',
        sizeBytes: 12
      }))
    },
    ui: {
      toast: vi.fn<ExtensionHost['ui']['toast']>(),
      confirm: vi.fn<ExtensionHost['ui']['confirm']>(async () => true),
      theme: {
        appearance: 'system',
        accent: '',
        onAccent: '',
        reducedMotion: false,
        tokens: EXTENSION_THEME_TOKENS
      }
    },
    invoke: vi.fn<(...args: any[]) => any>(),
    setDirty: vi.fn<ExtensionHost['setDirty']>(),
    onSaved: vi.fn<NonNullable<ExtensionHost['onSaved']>>(),
    signal: controller.signal,
    ...overrides
  }
}

async function flushMicrotasks() {
  await Promise.resolve()
  await nextTick()
  await Promise.resolve()
  await nextTick()
}

let container: HTMLElement | null = null

afterEach(() => {
  vi.useRealTimers()
  container?.remove()
  container = null
})

describe('builtin.document-editor preview UI & manifest', () => {
  it('declares localized manifest summary and description metadata for zh-CN and en', () => {
    expect(documentEditorManifest.summary.trim().length).toBeGreaterThan(0)
    expect(documentEditorManifest.description.trim().length).toBeGreaterThan(0)
    expect(documentEditorManifest.locales['zh-CN'].name.trim().length).toBeGreaterThan(0)
    expect(documentEditorManifest.locales['zh-CN'].summary.trim().length).toBeGreaterThan(0)
    expect(documentEditorManifest.locales['zh-CN'].description.trim().length).toBeGreaterThan(0)
    expect(documentEditorManifest.locales.en.name.trim().length).toBeGreaterThan(0)
    expect(documentEditorManifest.locales.en.summary.trim().length).toBeGreaterThan(0)
    expect(documentEditorManifest.locales.en.description.trim().length).toBeGreaterThan(0)
  })

  it('renders icon-only undo/redo button group, inherits drawer background, uses host accent caret, and uses reset icon for revert', async () => {
    const customAccentToken = 'rgb(1, 2, 3)'
    const baseHost = makeHost()
    const host: ExtensionHost = {
      ...baseHost,
      ui: {
        ...baseHost.ui,
        theme: {
          ...baseHost.ui.theme,
          tokens: { ...EXTENSION_THEME_TOKENS, accent: customAccentToken }
        }
      }
    }
    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({ render: () => h(PlainTextEditor, { host }) })
    app.mount(container)
    await flushMicrotasks()

    const root = container.querySelector('[data-extension-id="builtin.document-editor"]') as HTMLElement
    expect(root).not.toBeNull()
    expect(root.className).not.toContain('bg-(--wui-color-surface)')

    const buttonGroup = root.querySelector('web-ui-button-group')
    expect(buttonGroup).not.toBeNull()
    expect(buttonGroup?.getAttribute('aria-label')).toBe('编辑历史')

    const undoBtn = buttonGroup?.querySelector('[data-action="undo"]') as HTMLElement
    const redoBtn = buttonGroup?.querySelector('[data-action="redo"]') as HTMLElement
    expect(undoBtn).not.toBeNull()
    expect(redoBtn).not.toBeNull()
    expect(undoBtn.hasAttribute('icon')).toBe(true)
    expect(redoBtn.hasAttribute('icon')).toBe(true)
    expect(undoBtn.textContent?.trim()).toBe('')
    expect(redoBtn.textContent?.trim()).toBe('')
    expect(undoBtn.getAttribute('aria-label')).toBe('撤销')
    expect(redoBtn.getAttribute('aria-label')).toBe('重做')
    expect((undoBtn.closest('web-ui-tooltip') as (HTMLElement & { content?: string }) | null)?.content).toBe('撤销')
    expect((redoBtn.closest('web-ui-tooltip') as (HTMLElement & { content?: string }) | null)?.content).toBe('重做')

    // 禁用态点击不触发历史变更
    expect(undoBtn.hasAttribute('disabled')).toBe(true)
    expect(redoBtn.hasAttribute('disabled')).toBe(true)
    undoBtn.click()
    redoBtn.click()
    await flushMicrotasks()
    const textarea = root.querySelector('textarea') as HTMLTextAreaElement
    expect(textarea.value).toBe('Initial line\n')

    // 光标颜色来自 host.ui.theme.tokens.accent（以自定义值验证确实经宿主透传而非硬编码）
    expect(textarea.style.caretColor).toBe(customAccentToken)

    // 撤销改动按钮使用 reset 图标
    const revertIcon = root.querySelector('[data-action="revert"] web-ui-icon') as HTMLElement & { icon?: unknown }
    expect(revertIcon).not.toBeNull()
    expect(revertIcon.icon).toBe(radixIconsReset)

    app.unmount()
  })

  it('keeps save status stable without flicker on fast saves and shows saving indicator only on slow saves', async () => {
    vi.useFakeTimers()

    let resolveWrite: ((result: { revision: string; sizeBytes: number }) => void) | null = null
    let writeCount = 0
    const writeText = vi.fn<ExtensionHost['fs']['writeText']>(async () => {
      writeCount += 1
      if (writeCount === 1) {
        // 第 1 次为快速保存（立即完成）
        return { revision: 'rev-fast', sizeBytes: 15 }
      }
      // 第 2 次为慢速保存（手动控制完成时机）
      return new Promise(resolve => {
        resolveWrite = resolve
      })
    })
    const host = makeHost({
      fs: {
        readText: vi.fn<ExtensionHost['fs']['readText']>(async () => ({
          content: 'Hello',
          revision: 'rev-1',
          lineEnding: '\n',
          hasBOM: false
        })),
        writeText
      }
    })

    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({ render: () => h(PlainTextEditor, { host }) })
    app.mount(container)
    await flushMicrotasks()

    const statusSlot = container.querySelector('[data-save-status-slot]')
    expect(statusSlot).not.toBeNull()
    expect(statusSlot?.querySelector('[data-save-status="saved"]')?.textContent?.trim()).toBe('已保存')

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    textarea.value = 'Hello!'
    textarea.dispatchEvent(new Event('input'))
    await flushMicrotasks()

    // 防抖期诚实显示「未保存」，不伪装「已保存」也不闪现「保存中…」
    expect(statusSlot?.querySelector('[data-save-status="unsaved"]')?.textContent?.trim()).toBe('未保存')
    expect(statusSlot?.querySelector('[data-save-status="saving"]')).toBeNull()

    // 触发快速保存并完成：直接回到「已保存」，全程不出现「保存中…」
    await vi.advanceTimersByTimeAsync(300)
    await flushMicrotasks()
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(statusSlot?.querySelector('[data-save-status="saved"]')?.textContent?.trim()).toBe('已保存')
    expect(statusSlot?.querySelector('[data-save-status="saving"]')).toBeNull()

    // 第 2 次慢速保存：在 180ms 内仍保持「未保存」，超过 180ms 后显示「保存中…」
    textarea.value = 'Hello!!'
    textarea.dispatchEvent(new Event('input'))
    await flushMicrotasks()
    await vi.advanceTimersByTimeAsync(300)
    await flushMicrotasks()
    expect(writeText).toHaveBeenCalledTimes(2)
    expect(statusSlot?.querySelector('[data-save-status="saving"]')).toBeNull()

    await vi.advanceTimersByTimeAsync(180)
    await flushMicrotasks()
    expect(statusSlot?.querySelector('[data-save-status="saving"]')?.textContent?.trim()).toBe('保存中…')

    resolveWrite!({ revision: 'rev-slow', sizeBytes: 16 })
    await flushMicrotasks()
    expect(statusSlot?.querySelector('[data-save-status="saved"]')?.textContent?.trim()).toBe('已保存')

    app.unmount()
  })

  it('shows honest status for conflict and read-only salvage states while keeping status slot mounted', async () => {
    vi.useFakeTimers()

    const writeText = vi.fn<ExtensionHost['fs']['writeText']>(async () => {
      throw new Error('EXTENSION_REVISION_CONFLICT: file modified externally')
    })
    const activeHost = ref<ExtensionHost>(
      makeHost({
        fs: {
          readText: vi.fn<ExtensionHost['fs']['readText']>(async () => ({
            content: 'Start',
            revision: 'rev-1',
            lineEnding: '\n',
            hasBOM: false
          })),
          writeText
        }
      })
    )

    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({ render: () => h(PlainTextEditor, { host: activeHost.value }) })
    app.mount(container)
    await flushMicrotasks()

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    textarea.value = 'Start edited'
    textarea.dispatchEvent(new Event('input'))
    await flushMicrotasks()

    // 切入只读抢救态且存在未保存内容：必须显示「只读 · 未保存」，绝不显示「已保存」
    activeHost.value = { ...activeHost.value, readonly: true }
    await flushMicrotasks()
    const statusSlot = container.querySelector('[data-save-status-slot]')
    expect(statusSlot).not.toBeNull()
    expect(statusSlot?.querySelector('[data-save-status="readonly-unsaved"]')?.textContent?.trim()).toBe(
      '只读 · 未保存'
    )
    expect(statusSlot?.querySelector('[data-save-status="saved"]')).toBeNull()

    // 恢复可写并触发冲突：显示「已暂停」且槽位保持挂载
    activeHost.value = { ...activeHost.value, readonly: false }
    await flushMicrotasks()
    textarea.value = 'Start edited again'
    textarea.dispatchEvent(new Event('input'))
    await flushMicrotasks()
    await vi.advanceTimersByTimeAsync(300)
    await flushMicrotasks()

    expect(container.querySelector('[data-conflict-banner="true"]')).not.toBeNull()
    expect(statusSlot?.querySelector('[data-save-status="conflict"]')?.textContent?.trim()).toBe('已暂停')

    app.unmount()
  })

  it('clears stale saving timer across back-to-back saves and shows retry button on save failure', async () => {
    vi.useFakeTimers()

    let callIndex = 0
    let resolveFirst: ((r: { revision: string; sizeBytes: number }) => void) | null = null
    let resolveSecond: ((r: { revision: string; sizeBytes: number }) => void) | null = null
    const writeText = vi.fn<ExtensionHost['fs']['writeText']>(async () => {
      callIndex += 1
      if (callIndex === 1) {
        return new Promise(resolve => {
          resolveFirst = resolve
        })
      }
      if (callIndex === 2) {
        return new Promise(resolve => {
          resolveSecond = resolve
        })
      }
      throw new Error('disk full')
    })

    const host = makeHost({
      fs: {
        readText: vi.fn<ExtensionHost['fs']['readText']>(async () => ({
          content: 'Base',
          revision: 'rev-1',
          lineEnding: '\n',
          hasBOM: false
        })),
        writeText
      }
    })

    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({ render: () => h(PlainTextEditor, { host }) })
    app.mount(container)
    await flushMicrotasks()

    const statusSlot = container.querySelector('[data-save-status-slot]')
    const textarea = container.querySelector('textarea') as HTMLTextAreaElement

    // 第 1 次写入持续 150ms（未满 180ms）后完成，期间不应泄漏定时器到第 2 次写入
    textarea.value = 'Base 1'
    textarea.dispatchEvent(new Event('input'))
    await flushMicrotasks()
    await vi.advanceTimersByTimeAsync(300)
    await flushMicrotasks()
    await vi.advanceTimersByTimeAsync(150)
    resolveFirst!({ revision: 'rev-2', sizeBytes: 6 })
    await flushMicrotasks()
    expect(statusSlot?.querySelector('[data-save-status="saving"]')).toBeNull()

    // 紧接着触发第 2 次写入，仅推进 50ms（若第 1 次 180ms 定时器未清理，此时已超 200ms 会错误提前亮起）
    textarea.value = 'Base 2'
    textarea.dispatchEvent(new Event('input'))
    await flushMicrotasks()
    await vi.advanceTimersByTimeAsync(300)
    await flushMicrotasks()
    await vi.advanceTimersByTimeAsync(50)
    await flushMicrotasks()
    expect(statusSlot?.querySelector('[data-save-status="saving"]')).toBeNull()

    // 再推进 130ms（累计满 180ms）才应显示「保存中…」
    await vi.advanceTimersByTimeAsync(130)
    await flushMicrotasks()
    expect(statusSlot?.querySelector('[data-save-status="saving"]')?.textContent?.trim()).toBe('保存中…')

    resolveSecond!({ revision: 'rev-3', sizeBytes: 6 })
    await flushMicrotasks()
    expect(statusSlot?.querySelector('[data-save-status="saved"]')?.textContent?.trim()).toBe('已保存')

    // 第 3 次写入失败：应展示「保存失败 · 重试」按钮且状态槽位保持挂载
    textarea.value = 'Base 3'
    textarea.dispatchEvent(new Event('input'))
    await flushMicrotasks()
    await vi.advanceTimersByTimeAsync(300)
    await flushMicrotasks()
    const retryBtn = statusSlot?.querySelector('[data-action="retry-save"]')
    expect(retryBtn).not.toBeNull()
    expect(retryBtn?.textContent?.trim()).toBe('保存失败 · 重试')

    app.unmount()
  })

  it('shows persistent readonly badge and blocks input when host.readonly is true', async () => {
    const writeText = vi.fn<ExtensionHost['fs']['writeText']>(async () => ({ revision: 'rev-2', sizeBytes: 1 }))
    const host = makeHost({
      readonly: true,
      fs: {
        readText: vi.fn<ExtensionHost['fs']['readText']>(async () => ({
          content: 'locked content',
          revision: 'rev-1',
          lineEnding: '\n',
          hasBOM: false,
          readOnly: true
        })),
        writeText
      }
    })

    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({ render: () => h(PlainTextEditor, { host }) })
    app.mount(container)
    await flushMicrotasks()

    const badge = container.querySelector('[data-testid="status-readonly"]')
    expect(badge?.textContent?.trim()).toBe('只读')
    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    expect(textarea.readOnly).toBe(true)

    textarea.value = 'mutated'
    textarea.dispatchEvent(new Event('input'))
    await flushMicrotasks()
    expect(textarea.value).toBe('locked content')
    expect(writeText).not.toHaveBeenCalled()

    app.unmount()
  })
})
