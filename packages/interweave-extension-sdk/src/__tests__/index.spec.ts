import { describe, expect, it } from 'vite-plus/test'

import { EXTENSION_THEME_TOKENS, HOST_SHARED_RUNTIME_MODULES, MAX_TEXT_FILE_BYTES } from '../index'

describe('@greypan/interweave-extension-sdk', () => {
  it('exposes frozen host theme CSS variable tokens including divider', () => {
    expect(Object.isFrozen(EXTENSION_THEME_TOKENS)).toBe(true)
    expect(EXTENSION_THEME_TOKENS.accent).toBe('var(--wui-color-accent)')
    expect(EXTENSION_THEME_TOKENS.divider).toBe('var(--interweave-divider)')
    expect(EXTENSION_THEME_TOKENS.danger).toBe('var(--wui-color-danger)')
  })

  it('matches Go MaxTextFileBytes (512 KiB)', () => {
    expect(MAX_TEXT_FILE_BYTES).toBe(512 * 1024)
  })

  it('lists host-shared importmap runtime modules with deterministic paths', () => {
    expect(Object.isFrozen(HOST_SHARED_RUNTIME_MODULES)).toBe(true)
    const specifiers = HOST_SHARED_RUNTIME_MODULES.map(item => item.specifier)
    expect(specifiers).toEqual(['vue', '@greypan/web-ui', '@greypan/web-ui/icons', '@greypan/interweave-extension-sdk'])
    for (const item of HOST_SHARED_RUNTIME_MODULES) {
      expect(Object.isFrozen(item)).toBe(true)
      expect(item.runtimePath).toMatch(/^runtime\/[a-z0-9-]+\.js$/)
    }
  })
})
