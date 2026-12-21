import '@/components/autocomplete'
import '@/components/editable-text'
import '@/components/input-number'
import '@/components/option'
import '@/components/select'

import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { toast } from '@/components/toast'
import { pollUntil } from '@/shared/test-utils'

afterEach(() => {
  toast._reset()
  document.body.replaceChildren()
})

function keyEvent(type: string, key: string, opts: { isComposing?: boolean; keyCode?: number } = {}): KeyboardEvent {
  const event = new KeyboardEvent(type, {
    key,
    bubbles: true,
    cancelable: true,
    composed: true,
    isComposing: opts.isComposing ?? false
  })
  if (opts.keyCode !== undefined) {
    Object.defineProperty(event, 'keyCode', { value: opts.keyCode })
  }
  return event
}

describe('mobile input attributes & IME guards', () => {
  it('input-number sets inputmode="decimal" on its inner numeric input', async () => {
    const el = document.createElement('web-ui-input-number')
    document.body.appendChild(el)
    await el.updateComplete

    const input = el.shadowRoot?.querySelector('input')
    expect(input?.getAttribute('inputmode')).toBe('decimal')
  })

  it('editable-text ignores Enter and Escape during IME composition (isComposing / keyCode 229)', async () => {
    const el = document.createElement('web-ui-editable-text')
    el.value = 'initial'
    document.body.appendChild(el)
    await el.updateComplete

    const changeSpy = vi.fn<() => void>()
    const cancelSpy = vi.fn<() => void>()
    el.addEventListener('change', changeSpy)
    el.addEventListener('cancel', cancelSpy)

    el.focus()
    await el.updateComplete
    const textarea = el.shadowRoot?.querySelector('textarea')
    expect(textarea).toBeTruthy()
    expect(el.hasAttribute('editing')).toBe(true)
    textarea!.value = 'draft'
    textarea!.dispatchEvent(new Event('input', { bubbles: true }))

    textarea!.dispatchEvent(keyEvent('keydown', 'Enter', { isComposing: true }))
    textarea!.dispatchEvent(keyEvent('keydown', 'Enter', { keyCode: 229 }))
    textarea!.dispatchEvent(keyEvent('keydown', 'Escape', { isComposing: true }))
    textarea!.dispatchEvent(keyEvent('keydown', 'Escape', { keyCode: 229 }))
    await el.updateComplete

    expect(el.hasAttribute('editing')).toBe(true)
    expect(changeSpy).not.toHaveBeenCalled()
    expect(cancelSpy).not.toHaveBeenCalled()
  })

  it('autocomplete ignores Enter and ArrowDown during IME composition', async () => {
    const el = document.createElement('web-ui-autocomplete')
    el.innerHTML = '<web-ui-option value="alpha">Alpha</web-ui-option><web-ui-option value="beta">Beta</web-ui-option>'
    document.body.appendChild(el)
    await el.updateComplete

    const webInput = el.shadowRoot?.querySelector('web-ui-input')
    expect(webInput).toBeTruthy()
    await webInput!.updateComplete
    const input = webInput!.shadowRoot?.querySelector('input')
    expect(input).toBeTruthy()
    input!.focus()

    const enterComposing = keyEvent('keydown', 'Enter', { isComposing: true })
    const arrow229 = keyEvent('keydown', 'ArrowDown', { keyCode: 229 })
    input!.dispatchEvent(enterComposing)
    input!.dispatchEvent(arrow229)
    await el.updateComplete

    expect(enterComposing.defaultPrevented).toBe(false)
    expect(arrow229.defaultPrevented).toBe(false)
    expect(el.value).toBe('')
  })

  it('select ignores Enter during IME composition on trigger', async () => {
    const el = document.createElement('web-ui-select')
    el.innerHTML = '<web-ui-option value="a">Apple</web-ui-option><web-ui-option value="b">Banana</web-ui-option>'
    document.body.appendChild(el)
    await el.updateComplete

    const trigger = el.shadowRoot?.querySelector<HTMLElement>('.select-trigger')
    expect(trigger).toBeTruthy()

    const enterComposing = keyEvent('keydown', 'Enter', { isComposing: true })
    const enter229 = keyEvent('keydown', 'Enter', { keyCode: 229 })
    trigger!.dispatchEvent(enterComposing)
    trigger!.dispatchEvent(enter229)
    await el.updateComplete

    expect(enterComposing.defaultPrevented).toBe(false)
    expect(enter229.defaultPrevented).toBe(false)
  })

  it('toast container ignores touch pointerenter and pointerleave for hover pause', async () => {
    const id = toast.info('Touch toast', { id: 'touch-hover-test', duration: 5000 })
    const findToast = () => {
      const root = document.querySelector<HTMLElement>('[data-wui-overlay-root]')?.shadowRoot
      return Array.from(root?.querySelectorAll('web-ui-toast') ?? []).find(el => el.toastId === id)
    }
    await pollUntil(() => findToast()?.visible === true, 'toast did not become visible')

    const el = findToast()!
    const container = el.parentElement!
    expect(container.dataset.hovered).toBeUndefined()

    container.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'touch' }))
    expect(container.dataset.hovered).toBeUndefined()

    container.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }))
    expect(container.dataset.hovered).toBe('true')

    container.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'touch' }))
    expect(container.dataset.hovered).toBe('true')

    container.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }))
    expect(container.dataset.hovered).toBeUndefined()
  })

  it('editable-text enforces identical max(16px, 1em) font-size on both display and edit layers under coarse pointer', () => {
    const here = import.meta.url
    const cssPath = `${fileURLToPath(new URL('../../../../', here))}src/components/editable-text/style.css`
    const css = fs.readFileSync(cssPath, 'utf8')
    const coarseIdx = css.indexOf('@media (pointer: coarse)')
    expect(coarseIdx).toBeGreaterThan(-1)
    const coarseBlock = css.slice(coarseIdx)
    expect(coarseBlock).toMatch(
      /@media \(pointer: coarse\)\s*\{\s*\.layers\s*\{\s*font-size:\s*max\(16px,\s*1em\);\s*\}\s*\}/
    )
    const textRules = [...css.matchAll(/(?:^|\n)\.text\s*\{[^}]*\}/g)].map(m => m[0]).join('\n')
    const editorRules = [...css.matchAll(/(?:^|\n)\.editor\s*\{[^}]*\}/g)].map(m => m[0]).join('\n')
    expect(textRules).not.toContain('font-size:')
    expect(editorRules).toContain('font: inherit;')
    expect(editorRules).not.toContain('font-size:')
  })
})
