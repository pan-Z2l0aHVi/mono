import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, describe, expect, it } from 'vite-plus/test'

import { siteStorage } from '../storage'
import { THEME_STORAGE_FULL_KEY, THEME_STORAGE_KEY } from '../theme'

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')

afterEach(() => {
  localStorage.clear()
})

describe('official-website theme storage contract', () => {
  it('persists theme under THEME_STORAGE_FULL_KEY using the _pkg envelope', () => {
    siteStorage.set(THEME_STORAGE_KEY, 'dark')

    const raw = localStorage.getItem(THEME_STORAGE_FULL_KEY)
    expect(raw).not.toBeNull()

    const parsed = JSON.parse(raw!) as { m?: string; v?: unknown }
    expect(parsed.m).toBe('_pkg')
    expect(parsed.v).toBe('dark')
  })

  it('keeps index.html skeleton theme probe synchronized with THEME_STORAGE_FULL_KEY', () => {
    const html = fs.readFileSync(path.join(appRoot, 'index.html'), 'utf8')
    expect(html).toContain(`readPkgString('${THEME_STORAGE_FULL_KEY}')`)
  })
})
