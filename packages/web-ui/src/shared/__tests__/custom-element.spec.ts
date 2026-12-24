import { describe, expect, it, vi } from 'vite-plus/test'

import { customElement } from '../custom-element'

describe('safe customElement decorator', () => {
  it('registers once and warns instead of throwing NotSupportedError on duplicate definition', () => {
    const tag = 'web-ui-test-idempotent-guard'
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    class FirstEl extends HTMLElement {}
    class SecondEl extends HTMLElement {}

    customElement(tag)(FirstEl)
    expect(customElements.get(tag)).toBe(FirstEl)
    expect(warnSpy).not.toHaveBeenCalled()

    // Same constructor re-applied: no warning, no throw
    customElement(tag)(FirstEl)
    expect(warnSpy).not.toHaveBeenCalled()

    // Different constructor for the same tag: warns and preserves original registration
    expect(() => customElement(tag)(SecondEl)).not.toThrow()
    expect(customElements.get(tag)).toBe(FirstEl)
    expect(warnSpy).toHaveBeenCalledTimes(1)
    expect(warnSpy.mock.calls[0]?.[0]).toContain(tag)

    warnSpy.mockRestore()
  })
})
