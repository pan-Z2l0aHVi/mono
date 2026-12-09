import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { bindExpandingField, type ExpandingFieldHandle } from '../expanding-field'

function createFixture() {
  const controls = document.createElement('div')
  const field = document.createElement('input')
  const siblingButton = document.createElement('button')
  const outsideButton = document.createElement('button')
  controls.append(field, siblingButton)
  document.body.append(controls, outsideButton)
  return { controls, field, siblingButton, outsideButton }
}

describe('bindExpandingField', () => {
  const handles: ExpandingFieldHandle[] = []

  afterEach(() => {
    for (const handle of handles) handle.dispose()
    handles.length = 0
    document.body.replaceChildren()
  })

  it('keeps field open and restores focus when clicking a sibling control inside controls', () => {
    const { controls, field, siblingButton } = createFixture()
    const close = vi.fn<() => void>()
    const handle = bindExpandingField({ close })
    handles.push(handle)
    handle.attachControls(controls)
    handle.attachField(field)

    field.focus()
    siblingButton.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    field.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }))
    expect(close).not.toHaveBeenCalled()

    siblingButton.focus()
    siblingButton.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(close).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(field)
  })

  it('closes when clicking a sibling control moves focus outside controls', () => {
    const { controls, field, siblingButton, outsideButton } = createFixture()
    const close = vi.fn<() => void>()
    const handle = bindExpandingField({ close })
    handles.push(handle)
    handle.attachControls(controls)
    handle.attachField(field)

    siblingButton.addEventListener('click', () => {
      outsideButton.focus()
    })

    field.focus()
    siblingButton.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    field.blur()
    expect(close).not.toHaveBeenCalled()
    siblingButton.dispatchEvent(new MouseEvent('click', { bubbles: true }))

    expect(close).toHaveBeenCalledTimes(1)
    expect(document.activeElement).toBe(outsideButton)
  })

  it('closes when focus leaves controls to an outside element or null', () => {
    const { controls, field, outsideButton } = createFixture()
    const close = vi.fn<() => void>()
    const handle = bindExpandingField({ close })
    handles.push(handle)
    handle.attachControls(controls)
    handle.attachField(field)

    field.focus()
    field.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: outsideButton }))
    expect(close).toHaveBeenCalledTimes(1)

    field.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }))
    expect(close).toHaveBeenCalledTimes(2)
  })

  it('stays open when focus moves to another element inside controls via keyboard', () => {
    const { controls, field, siblingButton } = createFixture()
    const close = vi.fn<() => void>()
    const handle = bindExpandingField({ close })
    handles.push(handle)
    handle.attachControls(controls)
    handle.attachField(field)

    field.focus()
    field.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: siblingButton }))
    expect(close).not.toHaveBeenCalled()
  })

  it('clears pressed state when pointer is released outside controls', () => {
    const { controls, field, siblingButton, outsideButton } = createFixture()
    const close = vi.fn<() => void>()
    const handle = bindExpandingField({ close })
    handles.push(handle)
    handle.attachControls(controls)
    handle.attachField(field)

    field.focus()
    siblingButton.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    outsideButton.dispatchEvent(new Event('pointerup', { bubbles: true }))

    field.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: outsideButton }))
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('closes and runs onEscapeClose when pressing Escape on the field', () => {
    const { controls, field } = createFixture()
    const close = vi.fn<() => void>()
    const onEscapeClose = vi.fn<() => void>()
    const handle = bindExpandingField({ close, onEscapeClose })
    handles.push(handle)
    handle.attachControls(controls)
    handle.attachField(field)

    const enterEvent = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true })
    field.dispatchEvent(enterEvent)
    expect(enterEvent.defaultPrevented).toBe(false)
    expect(close).not.toHaveBeenCalled()

    const escapeEvent = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })
    field.dispatchEvent(escapeEvent)
    expect(escapeEvent.defaultPrevented).toBe(true)
    expect(close).toHaveBeenCalledTimes(1)
    expect(onEscapeClose).toHaveBeenCalledTimes(1)
  })

  it('removes listeners on dispose so subsequent events do not fire callbacks', () => {
    const { controls, field, siblingButton, outsideButton } = createFixture()
    const close = vi.fn<() => void>()
    const onEscapeClose = vi.fn<() => void>()
    const handle = bindExpandingField({ close, onEscapeClose })
    handles.push(handle)
    handle.attachControls(controls)
    handle.attachField(field)

    handle.dispose()

    field.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: outsideButton }))
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }))
    siblingButton.dispatchEvent(new MouseEvent('click', { bubbles: true }))

    expect(close).not.toHaveBeenCalled()
    expect(onEscapeClose).not.toHaveBeenCalled()
  })
})
