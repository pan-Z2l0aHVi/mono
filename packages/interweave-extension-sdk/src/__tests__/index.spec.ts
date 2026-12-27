import { describe, expect, it } from 'vite-plus/test'

import {
  EXTENSION_THEME_TOKENS,
  HOST_SHARED_RUNTIME_MODULES,
  MAX_TEXT_FILE_BYTES,
  resolveExtensionManifestText
} from '../index'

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
    expect(specifiers).toEqual(['vue', '@greypan/web-ui', '@greypan/interweave-extension-sdk'])
    for (const item of HOST_SHARED_RUNTIME_MODULES) {
      expect(Object.isFrozen(item)).toBe(true)
      expect(item.runtimePath).toMatch(/^runtime\/[a-z0-9-]+\.js$/)
    }
  })

  describe('resolveExtensionManifestText', () => {
    const manifest = {
      name: '纯文本编辑',
      summary: '在预览中直接编辑纯文本，支持自动保存',
      description: '在预览中直接编辑纯文本文件，自动保存并支持撤销重做。',
      locales: {
        en: {
          name: 'Text Editor',
          summary: 'Edit plain text inline with auto-save',
          description: 'Edit plain text files directly in preview with auto-save and undo/redo.'
        },
        'zh-CN': {
          name: '纯文本编辑',
          summary: '在预览中直接编辑纯文本，支持自动保存',
          description: '在预览中直接编辑纯文本文件，自动保存并支持撤销重做。'
        }
      }
    }

    it('matches exact locale case-insensitively and handles underscores', () => {
      expect(resolveExtensionManifestText(manifest, 'en')).toEqual({
        name: 'Text Editor',
        summary: 'Edit plain text inline with auto-save',
        description: 'Edit plain text files directly in preview with auto-save and undo/redo.'
      })
      expect(resolveExtensionManifestText(manifest, 'zh_cn')).toEqual({
        name: '纯文本编辑',
        summary: '在预览中直接编辑纯文本，支持自动保存',
        description: '在预览中直接编辑纯文本文件，自动保存并支持撤销重做。'
      })
    })

    it('falls back from region tag to primary language subtag', () => {
      expect(resolveExtensionManifestText(manifest, 'en-US').name).toBe('Text Editor')
    })

    it('falls back from primary language tag to matching region entry when exact primary key is absent', () => {
      expect(resolveExtensionManifestText(manifest, 'zh').name).toBe('纯文本编辑')
    })

    it('falls back per-field to default manifest values and falls back summary to description', () => {
      const partial = {
        name: 'Default Name',
        description: 'Default long description',
        locales: {
          en: {
            name: 'English Name',
            summary: '   '
          }
        }
      }
      expect(resolveExtensionManifestText(partial, 'en')).toEqual({
        name: 'English Name',
        summary: 'Default long description',
        description: 'Default long description'
      })
    })

    it('returns default fields when locale is unmatched or omitted', () => {
      expect(resolveExtensionManifestText(manifest, 'ja-JP').name).toBe('纯文本编辑')
      expect(resolveExtensionManifestText(manifest).name).toBe('纯文本编辑')
    })
  })
})
